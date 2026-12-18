#!/usr/bin/env python3
"""Live Training Dashboard · page server. Runs on OUR machine (next to the browser and capture.py).

    ssh -N -L 8765:127.0.0.1:8765 -p <port> root@<host> &     # tunnel to agent.py on the rented machine
    python3 app/dashboard/serve.py --port 8766                 # http://127.0.0.1:8766/  (1280 x 720)

  /            index.html (4 panels, no external assets)
  /state       proxied to agent.py through the tunnel (--agent), {"error": ...} when the tunnel is down
  /vast.jpg    latest Vast.ai Instances screenshot taken by capture.py (already blurred), /vast.json its time
Standard library only, binds 127.0.0.1.
"""
import argparse
import json
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, status, data, ctype):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self.send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        if path == "/state":
            try:
                with urllib.request.urlopen(self.server.agent, timeout=4) as r:
                    return self.send(200, r.read(), "application/json")
            except Exception as exc:
                return self.send(200, json.dumps({"error": f"agent unreachable: {type(exc).__name__}"}).encode(),
                                 "application/json")
        if path in ("/vast.jpg", "/vast.json"):
            f = OUT / path[1:]
            if f.is_file():
                return self.send(200, f.read_bytes(), "image/jpeg" if f.suffix == ".jpg" else "application/json")
            return self.send(404, b"{}", "application/json")
        self.send(404, b"not found", "text/plain")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--agent", default="http://127.0.0.1:8765/state", help="agent.py through the SSH tunnel")
    a = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    srv.daemon_threads = True
    srv.agent = a.agent
    print(f"dashboard on http://127.0.0.1:{a.port}/ (agent {a.agent})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
