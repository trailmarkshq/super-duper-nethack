#!/bin/sh
# Serve game/web locally (ES modules + .wasm need http://, not file://).
#   game/scripts/serve.sh [port]     then open http://localhost:8080/
# Every response says "no-store", so a reload always runs the files as they are on disk
# (Python's plain server sends no cache headers, and Chrome then guesses, serving stale scripts).
# POST /cc0-picks writes game/cc0-picks.json (the picks from cc0.html).
# POST /sfx-picks writes game/sfx-picks.json (the picks from sfx.html, generated sounds).
# POST /census writes game/census.json (the sound census, web/census.js: what happens in play, counted).
PORT=${1:-8080}
cd "$(dirname "$0")/../web" && exec python3 -c '
import http.server, sys
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def do_POST(self):   # cc0.html and sfx.html save their picks; census.js its counts
        out = {"/cc0-picks": "../cc0-picks.json", "/sfx-picks": "../sfx-picks.json", "/census": "../census.json"}.get(self.path)
        if not out: return self.send_error(404)
        n = min(int(self.headers.get("Content-Length", 0)), 2000000)
        body = self.rfile.read(n)
        if self.path == "/census":   # never replace the counts with fewer (a test browser with its own empty census)
            import json, os
            try:
                if os.path.exists(out) and json.loads(body).get("activeS", 0) < json.load(open(out)).get("activeS", 0):
                    self.send_response(204); self.end_headers(); return
            except Exception: pass
        open(out, "wb").write(body)
        self.send_response(204); self.end_headers()
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
' "$PORT"
