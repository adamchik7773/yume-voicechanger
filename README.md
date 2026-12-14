# Yume VoiceChanger

A Windows 11 voice changer for local RVC models. A Rust host embeds a React interface in WebView2. Inference runs in a separate Python 3.11 process with PyTorch. FAISS runs separately to avoid conflicting Windows OpenMP runtimes.

![The Yume desktop app](assets/preview.png)

## Install on Windows x64

1. Download the Windows ZIP from [Releases](https://github.com/adamchik7773/yume-voicechanger/releases) and extract it to a writable folder.
2. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and the [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing. The Microsoft Visual C++ x64 runtime is required.
3. Run **setup.cmd** once. It uses uv to prepare Python 3.11 and downloads the audio dependencies and [HuBERT](https://huggingface.co/lj1995/VoiceConversionWebUI/tree/main/hubert_base). With NVIDIA drivers detected, it downloads PyTorch 2.6.0 with CUDA 12.4 support (about 2.5 GB). Allow at least 12 GB free. Run setup again to resume interrupted downloads. For CPU-only installation, run `setup.cmd --cpu`. CPU inference can be too slow for conversation.
4. Launch **Yume.exe**. Keep the executable, Python files and runtime folders together.

## Getting sound

Select a physical microphone. Use headphones for monitoring, or select **CABLE Input** as the output in Yume and **CABLE Output** as the microphone in Discord or a game. This requires an existing virtual audio cable such as [VB-CABLE](https://vb-audio.com/Cable/). Yume does not change Windows defaults or install drivers.

- Try **Original** first to check the route. Stop before changing devices or processing controls.
- Drag a trusted RVC v1 or v2 inference checkpoint (`.pth`) into the window, or use **Import voice**. Extract ZIPs first. Use the pencil to rename a voice, set a picture or attach the matching FAISS `.index`. Keep files in place. Removing a profile leaves the originals on disk. Imported checkpoints and indexes are local binary inputs, so use trusted sources only.
- Adjust pitch in semitones, volume, index blend and block size. Pitch applies only to F0 models. Speaker ID is 0. Higher blocks trade latency for more processing time. The running time display reports processing per block, not total latency.
- Switch between English, Russian, Spanish and Kazakh. The speaker icon toggles button sounds. Click the cat for a small animation. Drag the logo or top title area to move the window.
- Discord Rich Presence uses application ID `1582125861501403269`. Toggle it in the footer. When enabled, it sends the mode and session start time to the local Discord desktop client. No model names, file paths or audio are included. Discord must be running with activity sharing enabled.
- Settings, avatar thumbnails and engine logs live in `%LOCALAPPDATA%\YumeVoiceChanger`. Audio is processed locally without recording files.

## Build from source

Use Rust stable x86_64-pc-windows-msvc, MSVC Build Tools with Windows SDK, Node.js 22+ and uv. The lockfiles pin Rust and web dependencies.

```powershell
npm ci
npm run build
cargo build --release --locked -j 4
.\setup.cmd
.\target\release\yume-voicechanger.exe
```

Rebuild the web bundle before compiling Rust after UI changes. No Node server is used at runtime. To package a build, copy the executable as Yume.exe alongside engine.py, retrieval.py, setup_engine.py, setup.cmd, requirements.txt, rvc_python, licenses and this README. Do not copy personal model files, a preexisting virtual environment or Discord credentials.

## Credits

The inference network under rvc_python/lib/infer_pack comes from [rvc-python 0.1.5](https://pypi.org/project/rvc-python/0.1.5/) under the included MIT license. It builds on the RVC project. Frontend licenses for React, Lucide, Inter and Manrope are included in licenses/. No voice checkpoints are bundled.
