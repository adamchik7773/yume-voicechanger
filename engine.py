import json
import queue
import sys
import time
import traceback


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
            raise ValueError("Device changed. Refresh devices.")
    vc = None if direct else Converter(p)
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
        vc.convert(history)
    incoming, outgoing = queue.Queue(2), queue.Queue(2)
    pending = np.empty(0, np.float32)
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
        nonlocal pending
        while len(pending) < frames:
            try:
                pending = np.concatenate((pending, outgoing.get_nowait()))
            except queue.Empty:
                break
        data.fill(0)
        data[: min(frames, len(pending))] = pending[:frames, None]
        pending = pending[frames:]

    filters = AudioControls(p, *rates)
    ramp = overlap_ramp(rates[1], p["crossfade"])
    overlap = len(ramp)
    tail = np.zeros(overlap)
    with (
        sd.OutputStream(
            device=out,
            channels=channels[1],
            samplerate=rates[1],
            dtype="float32",
            callback=play,
        ) as speaker,
        sd.InputStream(
            device=mic,
            samplerate=rates[0],
            channels=channels[0],
            dtype="float32",
            blocksize=round(rates[0] * duration),
            callback=capture,
        ),
    ):
        if direct:
            emit(state="live")
        else:
            emit(state="live", device=vc.device, version=vc.version, f0=vc.f0)
        while speaker.active:
            raw = incoming.get(timeout=3)
            start = time.perf_counter()
            raw = filters.capture(raw)
            if direct:
                audio = resample_poly(raw, rates[1], rates[0])
                put(outgoing, filters.playback(audio * (p["gain"] / 100)))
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
            emit(
                level=min(1, volume * 10),
                ms=round((time.perf_counter() - start) * 1000),
            )


if __name__ == "__main__":
    try:
        import sounddevice as sd
    except (ImportError, OSError):
        traceback.print_exc()
        emit(error="setup")
        sys.exit(1)

    try:
        p = json.loads(input())
        if p["op"] == "devices":
            emit(devices=devices())
        else:
            import numpy as np

            if p.get("model"):
                import torch
            live(p)
    except ImportError:
        traceback.print_exc()
        emit(error="setup")
        sys.exit(1)
    except Exception as exc:
        traceback.print_exc()
        emit(error=(type(exc).__name__ + " · " + str(exc))[:300])
        sys.exit(1)
