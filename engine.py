import json
import queue
import sys
import time
import traceback
from contextlib import ExitStack
from pathlib import Path
from threading import Event


class EngineError(Exception):
    pass


def stage(name):
    print(f"startup: {name}", file=sys.stderr, flush=True)
    emit(stage=name)


def emit(**event):
    print(json.dumps(event), flush=True)


def devices():
    result = []
    for i, d in enumerate(sd.query_devices()):
        host = sd.query_hostapis(d["hostapi"])["name"]
        if host not in ("Windows WASAPI", "MME", "Windows DirectSound"):
            continue
        result.append(
            dict(
                id=i,
                name=f"{d['name']} · {host}",
                mic=d["max_input_channels"],
                out=d["max_output_channels"],
            )
        )
    return sorted(result, key=lambda x: "WASAPI" not in x["name"])


class Converter:
    def __init__(self, p):
        from transformers import HubertModel
        from rvc_python.lib.infer_pack import models

        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        torch.set_num_threads(4)
        ck = torch.load(p["model"], map_location="cpu", weights_only=True)
        self.version = ck.get("version", "v1")
        if self.version not in ("v1", "v2"):
            raise ValueError("RVC v1/v2 (.pth) required")
        self.f0 = bool(ck.get("f0", 1))
        cfg = list(ck["config"])
        cfg[-3] = ck["weight"]["emb_g.weight"].shape[0]
        self.rate = int(models.sr2sr.get(cfg[-1], cfg[-1]))
        if self.rate not in (32000, 40000, 48000):
            raise ValueError("Sample rate")
        cls = (
            models.SynthesizerTrnMs768NSFsid
            if self.f0
            else models.SynthesizerTrnMs768NSFsid_nono
        )
        if self.version == "v1":
            cls = (
                models.SynthesizerTrnMs256NSFsid
                if self.f0
                else models.SynthesizerTrnMs256NSFsid_nono
            )
        self.net = cls(*cfg, is_half=False)
        del self.net.enc_q
        missing, _ = self.net.load_state_dict(ck["weight"], strict=False)
        if missing:
            raise ValueError(str(missing[:3]))
        self.net.eval().to(self.device)
        self.net.dec.remove_weight_norm()
        self.net.flow.remove_weight_norm()
        self.encoder = (
            HubertModel.from_pretrained("hubert", local_files_only=True)
            .eval()
            .to(self.device)
        )
        if self.version == "v1":
            state = torch.load(
                "hubert/pytorch_model.bin", map_location="cpu", weights_only=True
            )
            self.projection = torch.nn.Linear(768, 256)
            self.projection.load_state_dict(
                {k: state["final_proj." + k] for k in ("weight", "bias")}
            )
            self.projection.to(self.device)
        self.index = None
        self.mix = p["mix"] / 100
        if p.get("index") and self.mix:
            from retrieval import Retrieval

            self.index = Retrieval(p["index"], 768 if self.version == "v2" else 256)
        self.pitch_settings = p
        self.shift = 2 ** (p["pitch"] / 12)
        self.gain = p["gain"] / 100

    def tensor(self, x):
        return torch.as_tensor(x, device=self.device)

    def convert(self, x):
        from audio_controls import pitch_track

        n = len(x) // 160
        with torch.inference_mode():
            if self.version == "v1":
                h = self.projection(
                    self.encoder(
                        self.tensor(x)[None], output_hidden_states=True
                    ).hidden_states[9]
                )
            else:
                h = self.encoder(self.tensor(x)[None]).last_hidden_state
            if self.index is not None:
                retrieved = self.index.lookup(h[0].cpu().numpy())
                h = h.lerp(self.tensor(retrieved)[None], self.mix)
            phone = torch.nn.functional.interpolate(
                h.transpose(1, 2), size=n
            ).transpose(1, 2)
            args = [phone, self.tensor([n])]
            if self.f0:
                hz = pitch_track(x, self.pitch_settings) * self.shift
                # RVC bins use the fixed training scale, not the detector limits.
                low, high = np.log1p(np.array([50, 1100]) / 700)
                bins = 1 + 254 * (np.log1p(hz / 700) - low) / (high - low)
                args.extend(
                    [
                        self.tensor(bins.clip(1, 255).round().astype("int64"))[None],
                        self.tensor(hz)[None],
                    ]
                )
            y = self.net.infer(*args, self.tensor([0]))[0][0, 0].cpu().numpy()
            if not np.all(np.isfinite(y)):
                raise ValueError("Non-finite RVC output")
            return np.clip(y * self.gain, -1, 1)


def live(p):
    from scipy.signal import resample_poly
    from audio_controls import AudioControls, controls, overlap_ramp

    p = {**p, **controls(p)}

    direct = not p.get("model")
    if not (
        20 <= p["block"] <= 800
        and p["block"] % 20 == 0
        and 0 <= p["gain"] <= 200
        and 0 <= p["mix"] <= 100
        and -24 <= p["pitch"] <= 24
    ):
        raise ValueError("Invalid voice controls")
    if not direct and p["block"] < 120:
        raise ValueError("Invalid RVC block size")
    available = {d["id"]: d for d in devices()}
    for key in ("mic", "out"):
        device = available.get(p[key])
        if not device or not device[key] or device["name"] != p[key + "Name"]:
            raise EngineError("deviceChanged")
    try:
        vc = None if direct else Converter(p)
    except ImportError:
        raise
    except Exception as exc:
        raise EngineError("modelFailed") from exc
    duration = p["block"] / 1000
    count = int(16000 * duration)
    mic, out = p["mic"], p["out"]
    info = [sd.query_devices(i) for i in (mic, out)]
    rates = [int(i["default_samplerate"]) for i in info]
    channels = [
        min(2, info[0]["max_input_channels"]),
        min(2, info[1]["max_output_channels"]),
    ]
    if not all(channels):
        raise ValueError("Device unavailable")
    history = np.zeros(count + 6400, np.float32)
    if vc is not None:
        try:
            vc.convert(history)
        except ImportError:
            raise
        except Exception as exc:
            raise EngineError("modelFailed") from exc
    incoming, outgoing = queue.Queue(2), queue.Queue(2)
    pending = np.empty(0, np.float32)
    played = Event()
    # Original has no RVC overlap. Fade its first samples in from silence so
    # starting at a non-zero point in the waveform does not click.
    onset = np.linspace(0, 1, max(2, round(rates[1] * 0.008)), dtype=np.float32) if direct else None
    onset_at = 0
    ready = False
    last_update = 0

    def put(q, data):
        if q.full():
            try:
                q.get_nowait()
            except queue.Empty:
                pass
        q.put_nowait(data)

    def capture(data, frames, timing, status):
        put(incoming, data.mean(axis=1))

    def play(data, frames, timing, status):
        nonlocal pending, onset_at
        while len(pending) < frames:
            try:
                pending = np.concatenate((pending, outgoing.get_nowait()))
            except queue.Empty:
                break
        data.fill(0)
        samples = min(frames, len(pending))
        data[:samples] = pending[:samples, None]
        if onset is not None and onset_at < len(onset):
            count = min(samples, len(onset) - onset_at)
            data[:count] *= onset[onset_at : onset_at + count, None]
            onset_at += count
        pending = pending[samples:]
        if samples and not played.is_set():
            played.set()

    def confirm_playback():
        nonlocal ready
        if ready:
            return
        if not played.wait(timeout=3):
            raise EngineError("noOutputFrames")
        ready = True
        print("startup: ready", file=sys.stderr, flush=True)
        if direct:
            emit(state="live")
        else:
            emit(state="live", device=vc.device, version=vc.version, f0=vc.f0)

    filters = AudioControls(p, *rates)
    ramp = overlap_ramp(rates[1], p["crossfade"])
    overlap = len(ramp)
    tail = np.zeros(overlap)
    stage("audio")
    with ExitStack() as streams:
        try:
            speaker = streams.enter_context(sd.OutputStream(
                device=out, channels=channels[1], samplerate=rates[1],
                dtype="float32", callback=play,
            ))
        except (sd.PortAudioError, ValueError) as exc:
            raise EngineError("outputOpenFailed") from exc
        try:
            streams.enter_context(sd.InputStream(
                device=mic, channels=channels[0], samplerate=rates[0],
                dtype="float32", blocksize=round(rates[0] * duration), callback=capture,
            ))
        except (sd.PortAudioError, ValueError) as exc:
            raise EngineError("inputOpenFailed") from exc
        while speaker.active:
            try:
                raw = incoming.get(timeout=3)
            except queue.Empty as exc:
                raise EngineError("noInputFrames") from exc
            start = time.perf_counter()
            raw = filters.capture(raw)
            if direct:
                audio = resample_poly(raw, rates[1], rates[0])
                put(outgoing, filters.playback(audio * (p["gain"] / 100)))
                confirm_playback()
                if start - last_update > 0.05:
                    emit(level=min(1, float(np.sqrt(np.mean(raw**2))) * 10))
                    last_update = start
                continue
            history[:-count] = history[count:]
            history[-count:] = resample_poly(raw, 16000, rates[0])[:count]
            volume = float(np.sqrt(np.mean(history[-count - 1280 :] ** 2)))
            length = round(duration * rates[1]) + overlap
            if volume < 0.001:
                audio = np.zeros(length)
            else:
                y = resample_poly(vc.convert(history), rates[1], vc.rate)
                end = len(y) - rates[1] * 6 // 100
                # Align neighboring voiced blocks at their most similar phase.
                search = rates[1] // 100
                segment = y[end - length - search : end]
                offset = search
                if np.any(tail):
                    scores = np.correlate(
                        segment[: overlap + search], tail, mode="valid"
                    )
                    power = np.cumsum(np.r_[0.0, segment[: overlap + search] ** 2])
                    offset = int(
                        np.argmax(
                            scores
                            / np.sqrt(
                                np.maximum(power[overlap:] - power[:-overlap], 1e-8)
                            )
                        )
                    )
                audio = segment[offset : offset + length].copy()
            audio[:overlap] = tail * (1 - ramp) + audio[:overlap] * ramp
            tail = audio[-overlap:]
            put(outgoing, filters.playback(audio[:-overlap]))
            confirm_playback()
            emit(
                level=min(1, volume * 10),
                ms=round((time.perf_counter() - start) * 1000),
            )


if __name__ == "__main__":
    try:
        p = json.loads(input())
        scanning = p["op"] == "devices"
        if not scanning:
            stage("engine")
        try:
            import sounddevice as sd
        except (ImportError, OSError) as exc:
            raise EngineError("setup") from exc

        if scanning:
            try:
                emit(devices=devices())
            except sd.PortAudioError as exc:
                raise EngineError("deviceScanFailed") from exc
        else:
            import numpy as np

            if p.get("model"):
                stage("model")
                if not Path(p["model"]).is_file():
                    raise EngineError("modelMissing")
                if not all(Path("hubert", name).is_file() for name in ("config.json", "pytorch_model.bin")):
                    raise EngineError("setup")
                import torch
            live(p)
    except EngineError as exc:
        traceback.print_exc()
        emit(error=str(exc))
        sys.exit(1)
    except ImportError:
        traceback.print_exc()
        emit(error="setup")
        sys.exit(1)
    except Exception:
        traceback.print_exc()
        emit(error="stopped")
        sys.exit(1)
