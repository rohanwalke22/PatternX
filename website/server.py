# -*- coding: utf-8 -*-
"""
PatternX - Web Platform & Scanner Server (server.py)

Serves the PatternX website and the scanning API on your own computer.
  * Listens on 127.0.0.1 only (other computers cannot reach it).
  * Needs only Python 3.8+; `pip install playwright` is optional and enables full browser rendering.

Run:   python server.py            (opens http://localhost:5000)
       python server.py 5001 --no-browser
"""

import http.server
import json
import os
import socketserver
import sys
import threading
import time
import urllib.parse
import webbrowser

import python_scanner as scanner

DEFAULT_PORT = 5000
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
SERVABLE = {".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".webmanifest"}
VERSION = "1.1.1"


def origin_allowed(origin):
    """Only the PatternX pages themselves (localhost) and the PatternX extension may call the API."""
    if not origin:
        return True
    p = urllib.parse.urlparse(origin)
    if p.scheme == "chrome-extension":
        return True
    return p.scheme in ("http", "https") and p.hostname in ("localhost", "127.0.0.1")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            sys.stdout.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def _cors(self):
        origin = self.headers.get("Origin")
        if origin and origin_allowed(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def end_headers(self):
        self._cors()
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def _json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if not origin_allowed(self.headers.get("Origin")):
            self.send_response(403)
            self.end_headers()
            return
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/health":
            if not origin_allowed(self.headers.get("Origin")):
                return self._json(403, {"error": "origin not allowed"})
            info = scanner.renderer_info()
            return self._json(200, {"status": "ok", "app": "PatternX", "version": VERSION,
                                    "renderer": info["available"], "rendererDetail": info,
                                    "port": self.server.server_address[1]})
        if path in ("/", ""):
            self.path = "/index.html"
            path = "/index.html"
        ext = os.path.splitext(path)[1].lower()
        if ext not in SERVABLE:
            self.send_error(404, "Not found")
            return
        return super().do_GET()

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path != "/api/scan":
            return self._json(404, {"error": "unknown endpoint"})
        if not origin_allowed(self.headers.get("Origin")):
            return self._json(403, {"error": "origin not allowed"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            data = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except Exception:
            return self._json(400, {"error": "Request body must be JSON like {\"url\": \"https://...\"}"})
        url = (data.get("url") or "").strip()
        if not url:
            return self._json(400, {"error": "Missing 'url'."})

        # Bundled test page: "test_scenarios.html" -> served by this very server
        if "://" not in url and url.lower().endswith(".html") and os.path.isfile(os.path.join(DIRECTORY, os.path.basename(url))):
            url = "http://127.0.0.1:%d/%s" % (self.server.server_address[1], os.path.basename(url))

        print("[SCAN] %s" % url)
        try:
            report = scanner.scan_url(url, timeout=30)
        except scanner.ScanError as e:
            print("[SCAN] failed: %s" % e)
            return self._json(422, {"error": str(e)})
        except Exception as e:  # unexpected bug - still return JSON so the UI can show it
            print("[SCAN] internal error: %r" % (e,))
            return self._json(500, {"error": "Internal scanner error: %s" % e})
        print("[SCAN] %s -> %s, %d/13 patterns, %ss (%s)" % (url, report["riskLevel"], report["riskScore"],
                                                              report["scanDurationSec"], report["engine"]))
        return self._json(200, report)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def run_server(port=DEFAULT_PORT, open_browser=True):
    httpd = None
    for attempt in range(6):
        try:
            httpd = Server(("127.0.0.1", port + attempt), Handler)
            port = port + attempt
            break
        except OSError:
            print("Port %d is busy, trying %d ..." % (port + attempt, port + attempt + 1))
    if httpd is None:
        print("Could not find a free port. Close the other program using port 5000 and try again.")
        sys.exit(1)

    print("=" * 66)
    print("  PatternX Web Platform & Live Scanner")
    print("  URL  : http://localhost:%d" % port)
    print("  Checking scan engine in the background ...")
    print("=" * 66)

    def _probe():
        if scanner.probe_renderer():
            print("[ENGINE] RENDER mode - real headless browser (%s): best accuracy" % (scanner.renderer_info()["channel"] or "chromium"))
        else:
            print("[ENGINE] STATIC mode (%s)" % scanner.renderer_info()["reason"])
            print("         Optional upgrade: run install_renderer.bat / install_renderer.sh")
    threading.Thread(target=_probe, daemon=True).start()
    print("Press Ctrl+C to stop.\n")
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open("http://localhost:%d" % port)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    run_server(int(args[0]) if args else DEFAULT_PORT, open_browser="--no-browser" not in sys.argv)
