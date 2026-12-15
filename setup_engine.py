"""Install the local inference engine. All downloaded model files are SHA-256 pinned."""

import argparse
import concurrent.futures
import hashlib
import http.client
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request
from importlib import metadata

ROOT = pathlib.Path(__file__).resolve().parent
CACHE = ROOT / ".downloads"
HUB = "https://huggingface.co/lj1995/VoiceConversionWebUI/resolve/main/hubert_base/"
CUDA = "https://download-r2.pytorch.org/whl/cu124/torch-2.6.0%2Bcu124-cp311-cp311-win_amd64.whl"
CHUNK = 16 << 20
LEGACY_CHUNK = 4 << 20


def valid(path, digest):
    if not path.is_file():
        return False
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest() == digest


def download(url, out, digest, size, jobs=5):
    """Reuse only verified files. Resume partial 4 MiB downloads from older installs."""
    if valid(out, digest):
        print("Verified", out.name, flush=True)
        return
    print("Downloading", out.name, flush=True)
    out.parent.mkdir(exist_ok=True)
    parts = CACHE / digest
    if parts.is_dir():
        step = LEGACY_CHUNK
    else:
        step = CHUNK
        parts = CACHE / (digest + ".16m")
    parts.mkdir(parents=True, exist_ok=True)

    def chunk(offset):
        part = parts / str(offset)
        end = min(offset + step, size)
        if part.exists() and part.stat().st_size > end - offset:
            part.unlink()
        for retry in range(8):
            start = offset + (part.stat().st_size if part.exists() else 0)
            if start == end:
                return part
            try:
                request = urllib.request.Request(
                    url, headers={"Range": f"bytes={start}-{end - 1}", "Accept-Encoding": "identity"}
                )
                with urllib.request.urlopen(request, timeout=60) as response:
                    if response.status == 206:
                        if response.headers.get("Content-Range") != f"bytes {start}-{end - 1}/{size}":
                            raise OSError("Unexpected download range")
                    elif response.status != 200 or start != 0 or end != size:
                        raise OSError("Server does not support byte ranges")
                    with part.open("ab") as f:
                        while start < end:
                            data = response.read(min(256 << 10, end - start))
                            if not data:
                                break
                            f.write(data)
                            start += len(data)
                    if start == end:
                        return part
                    raise OSError("Incomplete response")
            except (OSError, http.client.HTTPException):
                if retry == 7:
                    raise
                time.sleep(min(2 ** retry, 8))
        raise OSError("Incomplete download, run setup again")

    tmp = out.with_suffix(".part")
    checksum = hashlib.sha256()
    try:
        with concurrent.futures.ThreadPoolExecutor(jobs) as pool, tmp.open("wb") as dest:
            futures = [pool.submit(chunk, offset) for offset in range(0, size, step)]
            try:
                for i, future in enumerate(futures):
                    with future.result().open("rb") as source:
                        while data := source.read(1 << 20):
                            dest.write(data)
                            checksum.update(data)
                    if i % 4 == 0 or i + 1 == len(futures):
                        print(f"{out.name}: {dest.tell() * 100 / size:.1f}%", flush=True)
            finally:
                for future in futures:
                    future.cancel()
        if tmp.stat().st_size != size or checksum.hexdigest() != digest:
            shutil.rmtree(parts)
            raise OSError("SHA-256 mismatch: " + out.name)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    tmp.replace(out)
    shutil.rmtree(parts)


def installed_torch():
    try:
        return metadata.version("torch")
    except metadata.PackageNotFoundError:
        return None


def requirements_pinned():
    for line in (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        name, expected = line.split("==", 1)
        try:
            if metadata.version(name) != expected:
                return False
        except metadata.PackageNotFoundError:
            return False
    return True


def audio_ready():
    try:
        import sounddevice as sd

        # Import the native PortAudio backend, but do not open an audio stream.
        sd.get_portaudio_version()
        return True
    except (ImportError, OSError):
        return False


def install_dependencies(cpu, jobs, cuda=False):
    version = installed_torch()
    compatible = (
        version in ("2.6.0", "2.6.0+cpu") and not cuda
        or version == "2.6.0+cu124" and not cpu
    )
    pinned = requirements_pinned()
    audio_ok = pinned and audio_ready()
    if compatible and audio_ok:
        print(f"Using installed audio dependencies (PyTorch {version}).", flush=True)
        return False

    uv = shutil.which("uv")
    if not uv:
        raise SystemExit("Install uv, then rerun setup.cmd: "
                         "https://docs.astral.sh/uv/getting-started/installation/")
    if compatible:
        # Preserve a working install when another package is missing.
        torch = f"torch=={version}"
    elif cuda or (not cpu and shutil.which("nvidia-smi")):
        wheel = CACHE / "torch-2.6.0+cu124-cp311-cp311-win_amd64.whl"
        download(
            CUDA,
            wheel,
            "6a1fb2714e9323f11edb6e8abf7aad5f79e45ad25c081cde87681a18d99c29eb",
            2532350702,
            jobs,
        )
        torch = str(wheel)
    else:
        # PEP 440: ==2.6.0 alone can also accept an already installed CUDA build.
        torch = "torch==2.6.0,!=2.6.0+cu124" if cpu else "torch==2.6.0"
    command = [uv, "pip", "install", "--python", sys.executable]
    if pinned and not audio_ok:
        # A missing/corrupt DLL can leave valid package metadata behind.
        command += ["--reinstall-package", "sounddevice", "--reinstall-package", "cffi"]
    subprocess.run(command + ["-r", str(ROOT / "requirements.txt"), torch], check=True)
    # The current interpreter can have cached failed imports before the repair.
    # The final import check uses a fresh instance of the same interpreter.
    return True


def verify_dependencies():
    subprocess.run(
        [
            sys.executable, "-E", "-s", "-c",
            "import sounddevice, numpy, scipy.signal, torch, parselmouth; "
            "from transformers import HubertModel; "
            "print('PyTorch', torch.__version__, '| CUDA available:', torch.cuda.is_available())",
        ],
        check=True,
    )


def download_hubert(jobs):
    for name, digest, size in [
        (
            "config.json",
            "0346950779dfb7f9316fa74ed846e2b8a22a08eedfdc5387b73f327cb1a4a7cf",
            1492,
        ),
        (
            "pytorch_model.bin",
            "cc8c20f4b90a520757260197a3ff2505705a7adbd20ad9eeaa4e1a9b38442ef5",
            189206711,
        ),
    ]:
        download(HUB + name, ROOT / "hubert" / name, digest, size, jobs)


def main():
    parser = argparse.ArgumentParser()
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--cpu", action="store_true", help="Install the CPU build of PyTorch")
    target.add_argument("--cuda", action="store_true", help="Install the pinned CUDA 12.4 build")
    parser.add_argument("--verify", action="store_true", help="Also import the RVC dependencies")
    parser.add_argument("--jobs", type=int, choices=range(1, 9), default=5,
                        help="Parallel range requests per file (default 5)")
    args = parser.parse_args()
    if sys.version_info[:2] != (3, 11) or sys.maxsize <= 2**32:
        raise SystemExit("Yume needs a 64-bit Python 3.11 environment in its .venv folder.")
    install = (args.cpu, args.jobs, True) if args.cuda else (args.cpu, args.jobs)
    # Overlap independent transfers with uv. Use a single transfer on slow links.
    if args.jobs == 1:
        changed = install_dependencies(*install)
        download_hubert(1)
    else:
        with concurrent.futures.ThreadPoolExecutor(1) as pool:
            hubert = pool.submit(download_hubert, min(3, args.jobs))
            changed = install_dependencies(*install)
            hubert.result()
    if changed or args.verify:
        verify_dependencies()


if __name__ == "__main__":
    main()
