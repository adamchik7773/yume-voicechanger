"""Install the local inference engine. All downloaded model files are SHA-256 pinned."""

import argparse
import concurrent.futures
import hashlib
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
CACHE = ROOT / ".downloads"
HUB = "https://huggingface.co/lj1995/VoiceConversionWebUI/resolve/main/hubert_base/"
CUDA = "https://download-r2.pytorch.org/whl/cu124/torch-2.6.0%2Bcu124-cp311-cp311-win_amd64.whl"
CHUNK = 4 << 20


def valid(path, digest):
    if not path.is_file():
        return False
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest() == digest


def download(url, out, digest, size):
    if valid(out, digest):
        return
    print("Downloading", out.name, flush=True)
    out.parent.mkdir(exist_ok=True)
    parts = CACHE / digest
    parts.mkdir(parents=True, exist_ok=True)

    def chunk(offset):
        part = parts / str(offset)
        end = min(offset + CHUNK, size)
        for retry in range(8):
            start = offset + (part.stat().st_size if part.exists() else 0)
            if start == end:
                return part
            try:
                request = urllib.request.Request(
                    url, headers={"Range": f"bytes={start}-{end - 1}"}
                )
                with urllib.request.urlopen(request, timeout=60) as response:
                    if response.status == 206:
                        if not response.headers.get("Content-Range", "").startswith(
                            f"bytes {start}-"
                        ):
                            raise OSError("Unexpected download range")
                    elif start != 0 or end != size:
                        raise OSError("Server does not support byte ranges")
                    with part.open("ab") as f:
                        while start < end:
                            data = response.read(min(65536, end - start))
                            if not data:
                                break
                            f.write(data)
                            start += len(data)
                    if start == end:
                        return part
            except OSError:
                if retry == 7:
                    raise
                time.sleep(2)
        raise OSError("Incomplete download, run setup again")

    tmp = out.with_suffix(".part")
    with concurrent.futures.ThreadPoolExecutor(5) as pool, tmp.open("wb") as dest:
        for i, part in enumerate(pool.map(chunk, range(0, size, CHUNK))):
            with part.open("rb") as source:
                shutil.copyfileobj(source, dest)
            if i % 12 == 0:
                print(f"{min(size, (i + 1) * CHUNK) * 100 / size:.1f}%", flush=True)
    if not valid(tmp, digest):
        shutil.rmtree(parts)
        tmp.unlink()
        raise OSError("SHA-256 mismatch: " + out.name)
    tmp.replace(out)
    shutil.rmtree(parts)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cpu", action="store_true")
    args = parser.parse_args()
    if sys.version_info[:2] != (3, 11):
        raise SystemExit("Use Python 3.11 x64")
    if not args.cpu and shutil.which("nvidia-smi"):
        wheel = CACHE / "torch-2.6.0+cu124-cp311-cp311-win_amd64.whl"
        download(
            CUDA,
            wheel,
            "6a1fb2714e9323f11edb6e8abf7aad5f79e45ad25c081cde87681a18d99c29eb",
            2532350702,
        )
        torch = str(wheel)
    else:
        torch = "torch==2.6.0"
    subprocess.run(
        [
            "uv",
            "pip",
            "install",
            "--python",
            sys.executable,
            "-r",
            str(ROOT / "requirements.txt"),
            torch,
        ],
        check=True,
    )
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
        download(HUB + name, ROOT / "hubert" / name, digest, size)
    subprocess.run(
        [
            sys.executable,
            "-c",
            "import torch, sounddevice, parselmouth; from transformers import HubertModel; print(torch.__version__, 'CUDA',torch.cuda.is_available())",
        ],
        check=True,
    )


if __name__ == "__main__":
    main()
