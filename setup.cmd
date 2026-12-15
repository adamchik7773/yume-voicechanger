@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist ".venv\Scripts\python.exe" goto setup
where uv >nul 2>nul
if errorlevel 1 (
  echo Install uv first: https://docs.astral.sh/uv/getting-started/installation/
  goto failed
)
uv venv --python 3.11 .venv
if errorlevel 1 goto failed
:setup
echo Checking the audio engine next to this copy of Yume Beta...
".venv\Scripts\python.exe" -E -s setup_engine.py %*
if errorlevel 1 goto failed
echo Yume Beta is ready.
exit /b 0
:failed
echo Setup failed. Keep this window open and check the error above.
if not defined YUME_SETUP_NO_PAUSE pause
exit /b 1
