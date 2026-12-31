"""Serve Low Flying locally. Use --launch to open the current build."""
import argparse
import errno
import hashlib
import http.server
import os
from pathlib import Path
import shutil
import socket
import subprocess
import webbrowser
from functools import partial
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DEFAULT_PORT = 18765


class GameServer(http.server.ThreadingHTTPServer):
    # Windows SO_REUSEADDR can allow two listeners on the same port.
    # Reserve the address so Chrome always reaches the selected build.
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def build_id():
    digest = hashlib.sha256()
    files = [ROOT / "index.html"]
    for folder in ("css", "js"):
        files.extend(p for p in (ROOT / folder).rglob("*") if p.is_file())
    for path in sorted(files):
        digest.update(path.relative_to(ROOT).as_posix().encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    build = ""

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            self.send_response(302)
            self.send_header("Location", f"/build/{self.build}/index.html")
            self.end_headers()
            return
        if path.startswith("/build/") and not path.startswith(f"/build/{self.build}/"):
            self.send_error(404, "This build has changed. Open the launcher again.")
            return
        super().do_GET()

    def translate_path(self, path):
        prefix = f"/build/{self.build}/"
        if path.startswith(prefix):
            path = "/" + path[len(prefix):]
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


def open_browser(url):
    candidates = [shutil.which("chrome"), shutil.which("chrome.exe")]
    for base in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        if os.environ.get(base):
            candidates.append(str(Path(os.environ[base]) / "Google/Chrome/Application/chrome.exe"))
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            try:
                subprocess.Popen([candidate, url])
                return
            except OSError:
                continue
    webbrowser.open(url, new=2)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("port", nargs="?", type=int, default=DEFAULT_PORT)
    parser.add_argument("--launch", action="store_true")
    args = parser.parse_args()
    NoCacheHandler.build = build_id()
    handler = partial(NoCacheHandler, directory=str(ROOT))
    ports = range(args.port, min(args.port + 30, 65536)) if args.launch else [args.port]
    for port in ports:
        try:
            server = GameServer(("127.0.0.1", port), handler)
            break
        except OSError as exc:
            if not args.launch or exc.errno not in (errno.EADDRINUSE, 10048, 10013):
                raise
    else:
        raise RuntimeError("No available local port in the requested range.")
    with server:
        url = f"http://127.0.0.1:{server.server_port}/build/{NoCacheHandler.build}/index.html"
        print(f"Low Flying build {NoCacheHandler.build}", flush=True)
        print(f"Project: {ROOT}", flush=True)
        print(f"Game URL: {url}", flush=True)
        print("Close this window or press Ctrl+C to stop.", flush=True)
        if args.launch:
            open_browser(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
