"""Regressions for partial setup and the quiet startup path."""
import contextlib
import io
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import setup_engine as setup

ROOT = Path(__file__).resolve().parents[1]


class AudioSetup(unittest.TestCase):
    def test_incomplete_venv_reports_setup_not_raw_import_error(self):
        # -S models a Python launcher with no packages installed.
        proc = subprocess.run(
            [sys.executable, "-E", "-s", "-S", str(ROOT / "engine.py")],
            input='{"op":"devices"}\n', text=True, capture_output=True,
        )
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(json.loads(proc.stdout), {"error": "setup"})
        self.assertIn("sounddevice", proc.stderr)

    def test_matching_cuda_install_skips_uv_on_repeat(self):
        with (
            patch.object(setup, "installed_torch", return_value="2.6.0+cu124"),
            patch.object(setup, "requirements_pinned", return_value=True),
            patch.object(setup, "audio_ready", return_value=True),
            patch.object(setup.shutil, "which") as which,
            patch.object(setup.subprocess, "run") as run,
            contextlib.redirect_stdout(io.StringIO()),
        ):
            self.assertFalse(setup.install_dependencies(False, 5))
        which.assert_not_called()
        run.assert_not_called()

    def test_partial_dependencies_reuse_installed_cuda(self):
        with (
            patch.object(setup, "installed_torch", return_value="2.6.0+cu124"),
            patch.object(setup, "requirements_pinned", side_effect=[False, True]),
            patch.object(setup, "audio_ready", side_effect=[False, True]),
            patch.object(setup.shutil, "which", return_value="uv"),
            patch.object(setup, "download") as download,
            patch.object(setup.subprocess, "run") as run,
        ):
            self.assertTrue(setup.install_dependencies(False, 5))
        download.assert_not_called()
        args = run.call_args.args[0]
        self.assertEqual(args[args.index("--python") + 1], sys.executable)
        self.assertIn("torch==2.6.0+cu124", args)
