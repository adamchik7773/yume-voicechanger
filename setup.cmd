@echo off
setlocal
cd /d "%~dp0"
where uv >nul 2>nul
if errorlevel 1 (
  echo Install uv first: https://docs.astral.sh/uv/getting-started/installation/
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  uv venv --python 3.11 .venv
  if errorlevel 1 goto failed
)
echo Preparing audio dependencies and verifying cached files...
echo For a single transfer at a time, run setup.cmd --jobs 1.
.venv\Scripts\python.exe setup_engine.py %*
if errorlevel 1 goto failed
echo Yume is ready.
exit /b 0
:failed
echo Setup failed. Check the message above and run setup.cmd again.
pause
exit /b 1
