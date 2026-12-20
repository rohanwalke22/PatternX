@echo off
setlocal
title PatternX - Dark Pattern Detector
cd /d "%~dp0"
echo ==============================================================
echo        PatternX - Dark Pattern Detection Web Platform
echo ==============================================================
echo.
echo %~dp0 | findstr /i "\\Temp\\ .zip" >nul && (
  echo [!] It looks like you are running this from inside the ZIP file.
  echo     Close this window, RIGHT-CLICK the zip ^> "Extract All...", then open
  echo     the extracted folder and double-click START_PatternX.bat again.
  echo.
  pause
  exit /b 1
)
set PY=
where python >nul 2>nul && python -c "import sys;sys.exit(0 if sys.version_info[0]==3 else 1)" >nul 2>nul && set PY=python
if "%PY%"=="" where py >nul 2>nul && py -3 -c "pass" >nul 2>nul && set PY=py -3
if "%PY%"=="" (
  echo Python 3 was not found on this computer. Trying to install it automatically...
  where winget >nul 2>nul && winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
  echo.
  echo If the install finished, CLOSE this window and double-click START_PatternX.bat again.
  echo If it did not work, install Python from https://www.python.org/downloads/
  echo and TICK "Add python.exe to PATH" in the installer, then run this file again.
  echo.
  pause
  exit /b 1
)
%PY% -c "import playwright" >nul 2>nul
if errorlevel 1 (
  echo First-time setup: installing the page renderer so JavaScript websites can be scanned...
  %PY% -m pip install --quiet playwright
  echo Done.
  echo.
)
echo Starting the server. Your browser will open at http://localhost:5000
echo KEEP THIS WINDOW OPEN while you use the website. Close it to stop.
echo.
%PY% server.py 5000
echo.
echo The server stopped. If you saw an error above, send it to the developer.
pause
