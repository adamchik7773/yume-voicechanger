"""Offline installer tests. No uv, model, or network access required."""

import hashlib
import io
import tempfile
import threading
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import setup_engine as setup


class Response(io.BytesIO):
    def __init__(self, data, content_range):
        super().__init__(data)
        self.headers = {"Content-Range": content_range}
        self.status = 206


class Transfers(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.out = root / "payload.bin"
        self.data = bytes(range(37))
        self.digest = hashlib.sha256(self.data).hexdigest()
        self.requests = []
        self.enterContext(redirect_stdout(io.StringIO()))
        self.enterContext(patch.object(setup, "CACHE", root / "cache"))
        self.enterContext(patch.object(setup, "CHUNK", 16))
        self.enterContext(patch.object(setup, "LEGACY_CHUNK", 4))
        self.enterContext(patch.object(setup.time, "sleep"))
        self.http = self.enterContext(
            patch.object(setup.urllib.request, "urlopen", side_effect=self.respond)
        )

    def respond(self, request, timeout):
        start, end = map(int, request.get_header("Range")[6:].split("-"))
        self.requests.append((start, end))
        return Response(
            self.data[start : end + 1], f"bytes {start}-{end}/{len(self.data)}"
        )

    def get(self):
        setup.download("https://example.invalid/file", self.out, self.digest, len(self.data), 1)

    def test_cold_then_verified_cache(self):
        self.get()
        self.assertEqual(self.requests, [(0, 15), (16, 31), (32, 36)])
        self.assertEqual(self.out.read_bytes(), self.data)
        self.http.reset_mock()
        self.get()
        self.http.assert_not_called()

    def test_resume_legacy_cache(self):
        parts = setup.CACHE / self.digest
        parts.mkdir(parents=True)
        (parts / "0").write_bytes(self.data[:4])
        (parts / "4").write_bytes(self.data[4:6])
        self.get()
        self.assertEqual(self.requests[0], (6, 7))
        self.assertEqual(self.out.read_bytes(), self.data)

    def test_resume_new_cache_and_reject_oversized_part(self):
        parts = setup.CACHE / (self.digest + ".16m")
        parts.mkdir(parents=True)
        (parts / "0").write_bytes(self.data[:7])
        (parts / "16").write_bytes(b"x" * 17)
        self.get()
        self.assertEqual(self.requests[:2], [(7, 15), (16, 31)])
        self.assertEqual(self.out.read_bytes(), self.data)

    def test_corrupt_download_never_replaces_output(self):
        self.out.write_bytes(b"previous")
        self.data = bytes(reversed(self.data))
        with self.assertRaisesRegex(OSError, "SHA-256 mismatch"):
            self.get()
        self.assertEqual(self.out.read_bytes(), b"previous")
        self.assertFalse(self.out.with_suffix(".part").exists())

    def test_reject_incorrect_range_end(self):
        self.http.side_effect = lambda *a, **k: Response(self.data, "bytes 0-19/37")
        with self.assertRaisesRegex(OSError, "Unexpected download range"):
            self.get()
        self.assertFalse(self.out.exists())
        self.assertFalse(self.out.with_suffix(".part").exists())

    def test_interruption_resumes_from_last_byte(self):
        def short_read(request, timeout):
            if not self.requests:
                self.requests.append((0, 15))
                return Response(self.data[:3], "bytes 0-15/37")
            return self.respond(request, timeout)

        self.http.side_effect = short_read
        self.get()
        self.assertEqual(self.requests[1], (3, 15))
        self.assertEqual(self.out.read_bytes(), self.data)


class Install(unittest.TestCase):
    @patch.object(setup.subprocess, "run")
    @patch.object(setup, "download")
    @patch.object(setup.shutil, "which", return_value="nvidia-smi")
    def test_cpu_avoids_cuda(self, which, download, run):
        with patch.object(setup, "installed_torch", return_value=None):
            setup.install_dependencies(True, 5)
        download.assert_not_called()
        self.assertEqual(run.call_args.args[0][-1], "torch==2.6.0,!=2.6.0+cu124")

    @patch.object(setup.sys, "version_info", (3, 11))
    @patch.object(setup.sys, "argv", ["setup_engine.py", "--cpu", "--jobs", "1"])
    @patch.object(setup.subprocess, "run")
    def test_single_transfer(self, run):
        calls = []
        with (
            patch.object(setup, "install_dependencies", side_effect=lambda *v: calls.append(v) or True),
            patch.object(setup, "download_hubert", side_effect=lambda *v: calls.append(v)),
        ):
            setup.main()
        self.assertEqual(calls, [(True, 1), (1,)])
        run.assert_called_once()

    @patch.object(setup.sys, "version_info", (3, 11))
    @patch.object(setup.sys, "argv", ["setup_engine.py"])
    @patch.object(setup.subprocess, "run")
    def test_default_downloads_overlap_and_fail_closed(self, run):
        barrier = threading.Barrier(2, timeout=3)

        def hubert(jobs):
            barrier.wait()
            raise OSError("broken model")

        with (
            patch.object(setup, "install_dependencies", side_effect=lambda *_: barrier.wait()),
            patch.object(setup, "download_hubert", side_effect=hubert),
            self.assertRaisesRegex(OSError, "broken model"),
        ):
            setup.main()
        run.assert_not_called()
