#!/usr/bin/env python3
"""Smoke-test stand-in for NGINX of config 3 (no GPU, no model): rehearse eval_hidden / loadgen / failover.

    python3 ai/loadgen/mock_nginx.py --port 8080 --key test-key --delay-ms 30 --log-dir /tmp/serving &
    python3 ai/loadgen/mock_nginx.py --kill-gpu1 --port 8080       # what `cluster.sh kill-gpu1` does

Answers POST /v1/detect (multipart, `Authorization: Bearer <key>`) like server.py of cluster.sh behind
NGINX: track-A raw {boxes, conf_threshold, imgsz}, headers X-Request-Id (32 hex) and X-Upstream (least
busy of 127.0.0.1:8101-8104 / 8201-8204). After --kill-gpu1 the 82xx upstreams refuse: a request that
was routed there is passed on to an 81xx upstream (X-Upstream "127.0.0.1:8203, 127.0.0.1:8101") and a
line is written to nginx_error.log, as `proxy_next_upstream error` does. Logs use the `hw` format.
Not part of the GPU measurement; never use it for files that are submitted.
"""
import argparse
import hashlib
import json
import os
import random
import secrets
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TAG = "hw-34a-5rrb19"
UP = [f"127.0.0.1:{p}" for p in (8101, 8102, 8103, 8104, 8201, 8202, 8203, 8204)]


class State:
    def __init__(self, args):
        self.args = args
        self.lock = threading.Lock()
        self.busy = {u: 0 for u in UP}
        self.gpu1_down = False
        os.makedirs(args.log_dir, exist_ok=True)
        self.access = open(os.path.join(args.log_dir, "nginx_access.log"), "a", buffering=1)
        self.error = open(os.path.join(args.log_dir, "nginx_error.log"), "a", buffering=1)

    def pick(self, skip=()):
        with self.lock:
            u = min((x for x in UP if x not in skip), key=lambda x: (self.busy[x], random.random()))
            self.busy[u] += 1
            return u

    def done(self, u):
        with self.lock:
            self.busy[u] -= 1


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def reply(self, status, body, rid, ups):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Request-Id", rid)
        self.send_header("X-Upstream", ups)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/lb/health":
            return self.reply(200, b"roadcount\n", secrets.token_hex(16), "")
        self.reply(404, {"detail": "not found"}, secrets.token_hex(16), "")

    def do_POST(self):
        st = self.server.state
        t0 = time.time()
        rid = secrets.token_hex(16)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path == "/_mock/kill-gpu1":
            st.gpu1_down = True
            return self.reply(200, {"killed": UP[4:]}, rid, "")
        if self.path != "/v1/detect":
            return self.reply(404, {"detail": "not found"}, rid, "")
        if self.headers.get("Authorization") != f"Bearer {st.args.key}":
            self.log(rid, t0, "", "", 401)
            return self.reply(401, b"<html>401</html>", rid, "")
        tried, up = [], st.pick()
        if st.gpu1_down and up in UP[4:]:
            tried.append(up)
            st.error.write(f"{datetime.now():%Y/%m/%d %H:%M:%S} [error] 1#1: *1 connect() failed (111: Connection "
                           f"refused) while connecting to upstream, upstream: \"http://{up}/v1/detect\"\n")
            st.done(up)
            up = st.pick(skip=UP[4:])
        time.sleep(st.args.delay_ms / 1000 * random.uniform(0.7, 1.3))
        seed = int(hashlib.sha256(body[-4096:]).hexdigest()[:8], 16)
        rnd = random.Random(seed)
        boxes = [{"cls": rnd.choice(["car", "car", "car", "bus", "truck"]), "conf": round(rnd.uniform(0.1, 0.99), 4),
                  "xyxy": [rnd.randint(0, 300), rnd.randint(0, 300), rnd.randint(320, 639), rnd.randint(320, 639)]}
                 for _ in range(rnd.randint(0, 20))]
        st.done(up)
        ups = ", ".join(tried + [up])
        self.log(rid, t0, ups, f"{time.time() - t0:.3f}", 200)
        self.reply(200, {"boxes": boxes, "conf_threshold": st.args.conf, "imgsz": 640}, rid, ups)

    def log(self, rid, t0, ups, urt, status):
        self.server.state.access.write(f"{rid}|{time.time():.3f}|{ups or '-'}|{urt or '-'}|{time.time() - t0:.3f}|"
                                       f"{status}|POST|{self.path}|{TAG}\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--key", default=os.environ.get("AI_API_KEY", "mock-key-not-secret"))
    ap.add_argument("--delay-ms", type=float, default=30)
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--log-dir", default="mock_serving")
    ap.add_argument("--kill-gpu1", action="store_true", help="tell a running mock to drop 8201-8204")
    args = ap.parse_args()
    if args.kill_gpu1:
        req = urllib.request.Request(f"http://127.0.0.1:{args.port}/_mock/kill-gpu1", data=b"", method="POST")
        urllib.request.urlopen(req, timeout=5).read()
        print("KILL_GPU1_UTC=" + datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"))
        return
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    srv.daemon_threads = True
    srv.request_queue_size = 1024
    srv.state = State(args)
    print(f"mock nginx on 127.0.0.1:{args.port}", file=sys.stderr, flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
