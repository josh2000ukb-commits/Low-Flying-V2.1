# Low Flying local game server.
#
# Same as `python -m http.server`, but sends "Cache-Control: no-store" on every
# response so the browser always loads the current version of the page, styles
# and scripts. Used by start.bat.

import http.server
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, fmt, *args):  # keep the console quiet
        pass


if __name__ == "__main__":
    with http.server.HTTPServer(("127.0.0.1", PORT), NoCacheHandler) as httpd:
        print(f"Low Flying server listening on http://127.0.0.1:{PORT}")
        httpd.serve_forever()