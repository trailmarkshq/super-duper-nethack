#!/bin/sh
# Serve game/web locally (ES modules + .wasm need http://, not file://).
#   game/scripts/serve.sh [port]     then open http://localhost:8080/
# Every response says "no-store", so a reload always runs the files as they are on disk
# (Python's plain server sends no cache headers, and Chrome then guesses, serving stale scripts).
# POST /cc0-picks writes game/cc0-picks.json (the picks from cc0.html).
PORT=${1:-8080}
cd "$(dirname "$0")/../web" && exec python3 -c '
import http.server, sys
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def do_POST(self):   # the recorded-sounds page (cc0.html) saves its picks to game/cc0-picks.json
        if self.path != "/cc0-picks": return self.send_error(404)
        n = min(int(self.headers.get("Content-Length", 0)), 200000)
        open("../cc0-picks.json", "wb").write(self.rfile.read(n))
        self.send_response(204); self.end_headers()
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
' "$PORT"
