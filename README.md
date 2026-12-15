# Yume Beta

A Windows 11 voice changer for local RVC models. A Rust host embeds a React interface in WebView2. Inference runs in a separate Python 3.11 process with PyTorch. FAISS runs separately to avoid conflicting Windows OpenMP runtimes.

![The Yume desktop app](assets/preview.png)

## Install on Windows x64

1. Extract the Windows ZIP to a writable folder. [Releases](https://github.com/adamchik7773/yume-voicechanger/releases) may contain older builds; build from source below for the current Beta if a matching ZIP is not listed.
2. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and the [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing. The Microsoft Visual C++ x64 runtime is required.
3. Run **setup.cmd** once. It uses uv to prepare Python 3.11 and downloads the audio dependencies and [HuBERT](https://huggingface.co/lj1995/VoiceConversionWebUI/tree/main/hubert_base). With NVIDIA drivers detected, it downloads PyTorch 2.6.0 with CUDA 12.4 support (about 2.5 GB). Allow at least 12 GB free. Run setup again to resume interrupted downloads. For CPU-only installation, run `setup.cmd --cpu`. CPU inference can be too slow for conversation.
4. Launch **Yume.exe**. Keep the executable, Python files and runtime folders together.

Setup uses the Python in the .venv folder next to Yume.exe. Rerun setup.cmd **in that folder** if Yume reports missing audio dependencies, then refresh the device list. An interrupted setup can leave the Python launcher in place before sounddevice is installed.

A repeat run checks the pinned package versions and PortAudio, verifies the HuBERT SHA-256, and skips uv and the PyTorch download when the environment is already ready. Use `setup.cmd --verify` to also check the RVC imports. Use `setup.cmd --cuda` to switch an existing CPU environment to the pinned CUDA 12.4 build. Setup downloads HuBERT while uv prepares a new or incomplete engine. Large files use 16 MiB ranges on fresh installs. Setup also resumes older 4 MiB parts. It checks SHA-256 before replacing a file or reusing it. Keep the hidden .downloads folder if you want to reuse the CUDA wheel. The installer uses the existing uv package cache.

On a slow or unreliable connection, run `setup.cmd --jobs 1` to serialize Yume downloads. You can combine that option with `--cpu`. The default limit is five range requests per file, with at most three for concurrent HuBERT downloads. The setting does not control uv's internal concurrency.

## Getting sound

Select a physical microphone. Use headphones for monitoring, or select **CABLE Input** as the output in Yume and **CABLE Output** as the microphone in Discord or a game. This requires an existing virtual audio cable such as [VB-CABLE](https://vb-audio.com/Cable/). Yume does not change Windows defaults or install drivers.

- Try **Original** first to check the route. Stop before changing devices or processing controls. Original fades in over its first 8 ms to avoid a click when a signal starts mid-wave. The status shows whether Yume is preparing audio, loading RVC or opening devices. It reports **Live** only after the output has received the first processed block. If a stage times out, you can correct the device or model and try again. The local engine.log shows the last startup stage.
- Drag a trusted RVC v1 or v2 inference checkpoint (`.pth`) into the window, or use **Import voice**. Extract ZIPs first. Use the pencil to rename a voice, set a picture or attach the matching FAISS `.index`. Keep files in place. Removing a profile leaves the originals on disk. Imported checkpoints and indexes are local binary inputs, so use trusted sources only.
- Moved a checkpoint? Open **Edit voice**, click the .pth row and locate the same model. **Save** preserves the profile and settings. **Cancel** discards your edits. If you also moved the index, reattach the matching file separately.
- **Ctrl+F** focuses voice search. **Esc** clears it. **Ctrl+Enter** starts or stops audio when no dialog or input field has focus. These shortcuts work only in the Yume window.
- Adjust pitch in semitones, volume, index blend and block size. Pitch applies only to F0 models. Speaker ID is 0. Higher blocks trade latency for more processing time. The running time display reports processing per block, not total latency.
- Switch between English, Russian, Spanish and Kazakh. The speaker icon toggles optional button sounds. The menu is quiet unless you enable button sounds with the speaker icon in this version. Starting or stopping audio never plays a button sound. Click the cat for a small animation. Drag the logo or top title area to move the window.
- Discord Rich Presence uses application ID `1582125861501403269`. Toggle it in the footer. The indicator is gray when disabled, amber while waiting and green when Discord acknowledges the update. Hover for the connection status. Yume retries failed connections after 3, 6, 12, 24 and then 30 seconds. The timer follows the current mode and survives reconnection. Only the app name, mode and timestamp appear in the activity. No model names, file paths, device names or audio are included. Discord must be running with activity sharing enabled.
- Settings, avatar thumbnails and engine logs live in `%LOCALAPPDATA%\YumeVoiceChanger`. Audio is processed locally without recording files.

## Sound controls

Stop audio before changing settings. Each voice and **Original** remember their own values. Existing profiles start with the new filters off.

The four presets change the noise gate, filtering, EQ and peak limit. They leave the microphone gain, output volume, routing and RVC settings alone. **Natural** bypasses these effects. Try **Speech** for calls, **Warm** for a fuller voice or **Bright** for clearer consonants. The reset arrow restores all sound controls for the selected voice.

- Under **Audio devices**, set the input gain before conversion. The noise gate closes below the selected RMS threshold in dBFS. Move it all the way left to turn it off.
- In **Processing**, low cut filters out microphone rumble. Bass and presence adjust the output near 180 Hz and 3 kHz. Gate release controls how quickly quiet passages fade. Peak limit clips samples at the selected dBFS ceiling. If you hear distortion, reduce the volume.
- In **RVC**, the F0 floor and ceiling limit pitch detection before transposition. Smoothing sets the radius of a median filter in 10 ms steps. Crossfade blends adjacent output blocks over 5 to 40 ms. Only crossfade applies to models without F0.

## Build from source

Use Rust stable x86_64-pc-windows-msvc, MSVC Build Tools with Windows SDK, Node.js 22+ and uv. The lockfiles pin Rust and web dependencies.

```powershell
npm ci
npm run build
cargo build --release --locked -j 4
.\setup.cmd
.\target\release\yume-voicechanger.exe
```

Rebuild the web bundle before compiling Rust after UI changes. No Node server is used at runtime. To package a build, copy the executable as Yume.exe alongside engine.py, audio_controls.py, retrieval.py, setup_engine.py, setup.cmd, requirements.txt, rvc_python, licenses and this README. Do not copy personal model files, a preexisting virtual environment or Discord credentials.

## Offline checks

Use Python 3.11 with NumPy, SciPy and praat-parselmouth from requirements.txt. Run these checks from the source directory with Node installed. The Rust tests use the same Windows toolchain as the build. Build the web bundle first.

~~~powershell
python -m unittest discover -s tests -v
node --test tests/profiles.test.mjs
cargo test --locked
~~~

The tests use synthetic downloads, audio signals, profiles and Discord messages. They do not open audio devices, load checkpoints or contact Discord. For a Windows GNU cross-build, keep the matching x64 WebView2Loader.dll beside Yume.exe.

## Credits

The inference network under rvc_python/lib/infer_pack comes from [rvc-python 0.1.5](https://pypi.org/project/rvc-python/0.1.5/) under the included MIT license. It builds on the RVC project. Frontend licenses for React, Lucide, Inter and Manrope are included in licenses/. No voice checkpoints are bundled.
