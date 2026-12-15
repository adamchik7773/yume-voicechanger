"""Per-stream filters for both monitoring and RVC. All time controls use ms."""

import math

import numpy as np
from scipy import signal
from scipy.ndimage import median_filter

# min, max, step, default. Old profiles use the original flat signal path.
RANGES = {
    "trim": (-18, 18, 1, 0),
    "gate": (-75, -20, 1, -75),  # -75 is off
    "release": (20, 400, 10, 140),
    "lowCut": (0, 200, 10, 0),
    "bass": (-9, 9, 1, 0),
    "clarity": (-9, 9, 1, 0),
    "ceiling": (-12, 0, 1, 0),
    "f0Min": (40, 150, 5, 50),
    "f0Max": (300, 1100, 50, 1100),
    "smooth": (0, 30, 10, 0),
    "crossfade": (5, 40, 5, 20),
}


def controls(p):
    result = {}
    for key, (low, high, step, default) in RANGES.items():
        value = p.get(key, default)
        if type(value) is not int or not low <= value <= high or (value - low) % step:
            raise ValueError(f"Invalid control: {key}")
        result[key] = value
    return result


def _bell(rate, frequency, db):
    """Peaking EQ, one octave either side of the center at roughly half gain."""
    a = 10 ** (db / 40)
    w = 2 * math.pi * min(frequency, rate * 0.4) / rate
    b = -2 * math.cos(w)
    alpha = math.sin(w) / (2 * 0.85)
    a0 = 1 + alpha / a
    return [(1 + alpha * a) / a0, b / a0, (1 - alpha * a) / a0,
            1.0, b / a0, (1 - alpha / a) / a0]


class _Filter:
    def __init__(self, sections):
        self.sos = np.asarray(sections, dtype=np.float64)
        self.state = np.zeros((len(self.sos), 2))

    def apply(self, x):
        if not len(self.sos):
            return x
        y, self.state = signal.sosfilt(self.sos, x, zi=self.state)
        return y.astype(np.float32)


class AudioControls:
    """Keep filter and gate state across callbacks; never run DSP in PortAudio."""

    def __init__(self, p, mic_rate, out_rate):
        self.trim = 10 ** (p["trim"] / 20)
        self.threshold = 0 if p["gate"] == -75 else 10 ** (p["gate"] / 20)
        self.release_samples = p["release"] * mic_rate / 1000
        self.frame = max(1, round(mic_rate * 0.005))
        self.opening = 0.0
        self.ceiling = 10 ** (p["ceiling"] / 20)
        self.hpf = _Filter(
            signal.butter(2, p["lowCut"], "highpass", fs=mic_rate, output="sos")
            if p["lowCut"] else []
        )
        self.eq = _Filter([
            _bell(out_rate, frequency, p[key])
            for key, frequency in (("bass", 180), ("clarity", 3000))
            if p[key]
        ])

    def capture(self, samples):
        x = self.hpf.apply(samples)
        if self.trim != 1:
            x = x * self.trim
        if not self.threshold:
            return x
        # A short RMS window keeps the threshold independent of the RVC block size.
        # Ramp gain over each frame so opening and closing cannot click.
        result = np.empty_like(x)
        for start in range(0, len(x), self.frame):
            frame = x[start : start + self.frame]
            rms = math.sqrt(float(frame @ frame) / len(frame))
            target = 1.0 if rms >= self.threshold else 0.0
            samples_to_change = self.frame if target else self.release_samples
            delta = len(frame) / samples_to_change
            end = min(1.0, self.opening + delta) if target else max(0.0, self.opening - delta)
            if self.opening == end:
                result[start : start + len(frame)] = frame * end
            else:
                ramp = np.linspace(self.opening, end, len(frame) + 1, dtype=np.float32)
                result[start : start + len(frame)] = frame * ramp[1:]
            self.opening = end
        return result

    def playback(self, samples):
        return np.clip(self.eq.apply(samples), -self.ceiling, self.ceiling).astype(
            np.float32, copy=False
        )


def smooth_pitch(hz, radius_ms):
    if not radius_ms:
        return hz
    median = median_filter(hz, size=1 + 2 * (radius_ms // 10), mode="nearest")
    # Keep unvoiced frames unvoiced, and avoid dropping short voiced syllables.
    return np.where((hz > 0) & (median > 0), median, hz)


def pitch_track(samples, p):
    import parselmouth

    track = parselmouth.Sound(samples, 16000).to_pitch_ac(
        time_step=0.01, pitch_floor=p["f0Min"], pitch_ceiling=p["f0Max"]
    )
    hz = np.zeros(len(samples) // 160, np.float32)
    positions = np.rint(track.xs() * 100).astype(int)
    valid = (positions >= 0) & (positions < len(hz))
    hz[positions[valid]] = track.selected_array["frequency"][valid]
    return smooth_pitch(hz, p["smooth"])


def overlap_ramp(rate, ms):
    return np.linspace(0, 1, max(1, round(rate * ms / 1000)))
