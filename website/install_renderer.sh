#!/usr/bin/env bash
cd "$(dirname "$0")"
python3 -m pip install --user playwright
echo "Done. If no Chrome/Edge is installed, also run: python3 -m playwright install chromium"
echo "Restart ./start_website.sh - it should now say RENDER mode."
