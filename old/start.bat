@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
set PORT=8765

rem =====================================================================
rem  Low Flying - game launcher (game version V1.0)
rem
rem  What this does:
rem    1. Stops any previous instance of THIS game's server only (matched
rem       by port + python + this project's server script - other Python
rem       servers and browsers are never touched).
rem    2. Starts a local no-cache HTTP server (server.py, port 8765) so
rem       the browser always loads the current version of the game.
rem    3. Waits until the server responds, then opens the game in your
rem       default browser.
rem    4. The server stays attached to this console window: closing the
rem       window (or pressing Ctrl+C) shuts the server down cleanly.
rem
rem  Requirements: Python 3 on PATH. If it is missing, the launcher
rem  tells you and stops.
rem
rem  Note: the game checks its own version with the V1.0 badge shown in
rem  the bottom-left corner of the game page. If you do not see it,
rem  you are on an old cached page - press Ctrl+Shift+R to hard-refresh.
rem =====================================================================

echo Low Flying launcher
echo.

rem -- Stop any previous instance of THIS game's server.
rem    Only this game's python server processes (http.server or server.py)
rem    listening on our port are touched; unrelated Python servers and
rem    browsers are left alone.
powershell -NoProfile -Command "$conns = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { $p = Get-CimInstance Win32_Process -Filter \"ProcessId=$($c.OwningProcess)\" -ErrorAction SilentlyContinue; if ($p -and $p.Name -like 'python*' -and ($p.CommandLine -like '*http.server*' -or $p.CommandLine -like '*server.py*') -and $p.CommandLine -like '*%PORT%*') { Write-Host ('Stopping previous game server (PID ' + $p.ProcessId + ')'); Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }"

rem -- Python check
where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found on PATH. Install Python 3 and try again.
  pause
  exit /b 1
)

rem -- Start the game server (server.py sends no-cache headers, so the
rem    browser always loads the current version). It is attached to this
rem    console, so closing this window (or Ctrl+C) shuts the server down.
start /B "Low Flying Server" python server.py %PORT%

rem -- Wait until the server is ready (up to ~20 seconds).
set /a tries=0
:wait
powershell -NoProfile -Command "try { $null = Invoke-WebRequest -Uri http://127.0.0.1:%PORT%/index.html -UseBasicParsing -TimeoutSec 2; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  set /a tries+=1
  if !tries! equ 40 (
    echo The game server failed to start within 20 seconds.
    pause
    exit /b 1
  )
  ping -n 2 127.0.0.1 >nul
  goto wait
)

rem -- Version check: confirm the served game actually contains the
rem    V1.0 badge (markup in index.html + styling in css/style.css)
rem    before opening it, and report the result in this console.
powershell -NoProfile -Command "try { $html = (Invoke-WebRequest -Uri http://127.0.0.1:%PORT%/index.html -UseBasicParsing -TimeoutSec 5).Content; $css = (Invoke-WebRequest -Uri http://127.0.0.1:%PORT%/css/style.css -UseBasicParsing -TimeoutSec 5).Content; if ($html -match 'version-badge' -and $html -match 'V1.0' -and $css -match '#version-badge') { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo WARNING: V1.0 badge NOT found in the served game files.
  echo The game may be an old version - check index.html and css\style.css.
) else (
  echo V1.0 has loaded.
)

rem -- Open the game in the default browser.
start "" "http://127.0.0.1:%PORT%/index.html"

echo.
echo Low Flying is running at http://127.0.0.1:%PORT%/index.html
echo Close this window or press Ctrl+C to stop the server.
pause >nul
