@echo off
title PatternX - install optional browser renderer
cd /d "%~dp0"
echo Installing the optional Playwright package (uses your installed Chrome or Edge, no big download)...
python -m pip install playwright || py -m pip install playwright
echo.
echo Done. Close and restart start_website.bat - it should now say RENDER mode.
pause
