"""Use synthetic audio and fake devices only. No weights or recordings."""

import unittest
from unittest.mock import patch

import numpy as np

import engine
from audio_controls import AudioControls, controls, pitch_track, smooth_pitch


def sine(hz, seconds=0.4, rate=48000, amplitude=0.1):
    time = np.arange(round(rate * seconds)) / rate
    return (np.sin(time * hz * 2 * np.pi) * amplitude).astype("float32")


def filters(**values):
    return AudioControls(controls(values), 48000, 48000)


def delta_db(y, reference):
    return 20 * np.log10(np.linalg.norm(y) / np.linalg.norm(reference))


class AudioTest(unittest.TestCase):
    def test_existing_profile_is_flat(self):
        f = filters()
        x = sine(250)
        np.testing.assert_array_equal(f.playback(f.capture(x)), x)

    def test_invalid_controls_rejected(self):
        for key, value in [("f0Min", 36), ("smooth", True), ("gate", None),
                           ("trim", 19), ("lowCut", 101), ("crossfade", 0)]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                controls({key: value})

    def test_mic_gain(self):
        x = sine(220)
        self.assertAlmostEqual(delta_db(filters(trim=6).capture(x), x), 6, places=4)

    def test_gate_threshold_and_release_across_blocks(self):
        low = sine(300, amplitude=0.001)
        quiet = filters(gate=-45)
        np.testing.assert_array_equal(quiet.capture(low), 0)
        self.assertGreater(np.max(filters(gate=-70).capture(low)), 0.0009)
        for ms in (20, 200):
            with self.subTest(ms=ms):
                f = filters(gate=-45, release=ms)
                f.capture(sine(300))
                y = f.capture(low)
                n = round(ms * 48)
                self.assertGreater(np.max(np.abs(y[:n])), 0.0005)
                self.assertLess(np.max(np.abs(y[n:])), 1e-8)

    def test_highpass_preserves_speech_band(self):
        low, high = sine(30), sine(1000)
        self.assertLess(delta_db(filters(lowCut=120).capture(low)[5000:], low[5000:]), -20)
        self.assertGreater(delta_db(filters(lowCut=120).capture(high)[5000:], high[5000:]), -0.02)

    def test_eq_centers(self):
        for key, hz, db in [("bass", 180, 5), ("clarity", 3000, -4)]:
            with self.subTest(key=key):
                x = sine(hz)
                y = filters(**{key: db}).playback(x)
                self.assertAlmostEqual(delta_db(y[4000:], x[4000:]), db, places=2)

    def test_ceiling(self):
        x = sine(440, amplitude=0.9)
        self.assertAlmostEqual(np.max(np.abs(filters(ceiling=-6).playback(x))),
                               10 ** (-6 / 20), places=5)

    def test_filter_state_is_continuous(self):
        x = sine(120)
        settings = {"lowCut": 100, "bass": 4, "clarity": 3}
        f = filters(**settings)
        whole = f.playback(f.capture(x))
        f = filters(**settings)
        blocks = np.concatenate([f.playback(f.capture(s)) for s in np.split(x, 10)])
        np.testing.assert_allclose(whole, blocks, atol=1e-6)

    def test_detection_limits_change_real_pitch_tracking(self):
        for hz, key, value in [(85, "f0Min", 150), (700, "f0Max", 300)]:
            with self.subTest(key=key):
                x = sine(hz, 0.8, rate=16000)
                y = pitch_track(x, controls({}))[10:-10]
                self.assertAlmostEqual(float(np.median(y)), hz, delta=1.0)
                constrained = pitch_track(x, controls({key: value}))[10:-10]
                self.assertFalse(np.any(np.abs(constrained - hz) < 5))

    def test_pitch_smoothing_keeps_unvoiced_gaps(self):
        hz = np.array([180, 181, 480, 179, 180, 0, 181, 182])
        self.assertEqual(smooth_pitch(hz, 0)[2], 480)
        self.assertEqual(smooth_pitch(hz, 10)[2], 181)
        self.assertEqual(smooth_pitch(hz, 10)[5], 0)


class Device:
    def __init__(self, callback, **kwargs):
        self.callback = callback
        self.fresh = True

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    @property
    def active(self):
        if self.fresh:
            self.fresh = False
            return True
        return False

    def drain(self):
        self.output = np.zeros((5760, 2), np.float32)
        self.callback(self.output, 5760, None, None)


class Devices:
    def query_devices(self, index):
        return {"default_samplerate": 48000, "max_input_channels": 1, "max_output_channels": 2}

    def InputStream(self, **kwargs):
        mic = Device(**kwargs)
        mic.callback(sine(250, seconds=0.12)[:, None], 5760, None, None)
        return mic

    def OutputStream(self, **kwargs):
        self.speaker = Device(**kwargs)
        return self.speaker


class SyntheticConverter:
    device = "cpu"
    version = "v2"
    rate = 48000
    f0 = True

    def convert(self, samples):
        return np.full(len(samples) * 3, 0.5, np.float32)


class StreamTest(unittest.TestCase):
    def render(self, **options):
        fake = Devices()

        class CallbackEvent:
            accepted = False

            def is_set(self):
                return self.accepted

            def set(self):
                self.accepted = True

            def wait(self, timeout):
                fake.speaker.drain()
                return self.accepted

        config = dict(mic=0, out=1, micName="mic", outName="out", gain=100, mix=0,
                      block=120, pitch=0)
        models = [dict(id=0, name="mic", mic=True), dict(id=1, name="out", out=True)]
        with (
            patch.object(engine, "sd", fake, create=True),
            patch.object(engine, "np", np, create=True),
            patch.object(engine, "devices", return_value=models),
            patch.object(engine, "emit") as events,
            patch.object(engine, "Event", CallbackEvent),
            patch.object(engine, "Converter", return_value=SyntheticConverter()),
        ):
            engine.live({**config, **options})
        result = fake.speaker.output
        self.assertEqual(events.call_args_list[0].kwargs, {"stage": "audio"})
        self.assertEqual(events.call_args_list[1].kwargs["state"], "live")
        self.assertTrue(np.isfinite(result).all())
        np.testing.assert_allclose(result[:, 0], result[:, 1])
        return result[:, 0]

    def test_direct_path(self):
        x = self.render()
        expected = sine(250, seconds=0.12)
        n = round(48000 * 0.008)
        expected[:n] *= np.linspace(0, 1, n)
        np.testing.assert_allclose(x, expected, atol=1e-7)
        np.testing.assert_allclose(x[n:], sine(250, seconds=0.12)[n:])
        self.assertAlmostEqual(delta_db(self.render(trim=3), x), 3, places=4)
        np.testing.assert_array_equal(self.render(gate=-20), 0)

    def test_rvc_crossfade_and_ceiling(self):
        short = self.render(model="synthetic", crossfade=5)
        long = self.render(model="synthetic", crossfade=40)
        self.assertAlmostEqual(short[250], 0.5)
        self.assertLess(long[250], 0.1)
        self.assertAlmostEqual(long[-1], 0.5)
        limited = self.render(model="synthetic", ceiling=-12)
        self.assertAlmostEqual(float(np.max(limited)), 10 ** (-12 / 20), places=5)
