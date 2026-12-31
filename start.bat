@echo off
setlocal
cd /d "%~dp0"
title Low Flying - Alpine Flight Trials
where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found on PATH. Install Python 3 and try again.
  pause
  exit /b 1
)
echo Starting the current Low Flying build...
python "%~dp0server.py" --launch
if errorlevel 1 (
  echo.
  echo The game server could not start. See the error above.
  pause
)
