#!/usr/bin/env python3
"""Live Training Dashboard · data agent. Runs ON the rented machine, read-only, 127.0.0.1 only.

    python3 app/dashboard/agent.py --port 8765 &           # on the rented machine
    ssh -N -L 8765:127.0.0.1:8765 -p <port> root@<host>    # on our machine (tunnel), then serve.py

GET /state -> JSON for the 4 panels (panel 1, the Vast.ai screenshot, is taken on our machine by capture.py):
  gpus     nvidia-smi of every GPU (util %, memory used/total MiB, temperature, power), sampled every 2 s
  train    train-log.csv (per optimizer step, downsampled to <= 600 points) and val-log.csv (per epoch)
  eval     answered / total, errors, answers per upstream of baseline_predictions.jsonl and predictions.jsonl
           (total = rows of manifest.csv) and of val_predictions.jsonl (M3, total = val ids of split.json)
  corner   UTC time of the agent, nonce, tag, short sha of the latest commit in ~/evidence, ~/hw/PHASE
Nothing secret is read: no API key, no environment, only the files above. Standard library only.
"""
import argparse
import csv
import json
import os
import subprocess
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

NONCE = "5rrb19hwzoe8"
TAG = "hw-34a-5rrb19"
HOME = Path.home()
HW = Path(os.environ.get("HW_HOME", str(HOME / "hw"))).expanduser()
EVIDENCE = Path(os.environ.get("EVIDENCE_DIR", str(HOME / "evidence"))).expanduser()
TRAIN = HW / "results" / "train"
QUALITY = HW / "results" / "quality"
MAX_POINTS = 600


def utc(t=None):
    return datetime.fromtimestamp(time.time() if t is None else t, timezone.utc).isoformat(
        timespec="milliseconds").replace("+00:00", "Z")


class Cache:
    """Re-read a file only when its size or mtime changed (the logs grow while training)."""

    def __init__(self):
        self.memo = {}

    def get(self, path, parse):
        try:
            st = path.stat()
        except OSError:
            return None
        key = (st.st_size, st.st_mtime_ns)
        hit = self.memo.get(path)
        if hit and hit[0] == key:
            return hit[1]
        try:
            val = parse(path)
        except Exception as exc:  # half-written line: keep the previous value
            return hit[1] if hit else {"error": f"{type(exc).__name__}: {exc}"}
        self.memo[path] = (key, val)
        return val


CACHE = Cache()


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def parse_train(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if num(r.get("train_loss")) is not None]
    stride = max(1, -(-len(rows) // MAX_POINTS))
    pts = [[int(float(r["step"])), round(num(r["train_loss"]), 5)] for r in rows[::stride]]
    if rows and pts[-1][0] != int(float(rows[-1]["step"])):
        pts.append([int(float(rows[-1]["step"])), round(num(rows[-1]["train_loss"]), 5)])
    last = rows[-1] if rows else {}
    return {"points": pts, "steps": len(rows), "first_ts": rows[0]["ts_utc"] if rows else None,
            "last": {k: last.get(k) for k in ("ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb")}}


def parse_val(path):
    out = []
    with open(path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            # Ultralytics final_eval() repeats on_fit_epoch_end without a val loss (board, B09): keep only real epochs
            if num(r.get("val_loss")) is None and num(r.get("val_metric")) is None:
                continue
            out.append({"epoch": int(float(r["epoch"])), "step": int(float(r["step"] or 0)),
                        "val_loss": num(r.get("val_loss")), "val_metric": num(r.get("val_metric")),
                        "ts_utc": r.get("ts_utc")})
    return out


def parse_preds(path):
    n = err = 0
    ups, ids = {}, set()
    with open(path, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                r = json.loads(line)
            except ValueError:
                continue                              # the line being written right now
            n += 1
            ids.add(r.get("id"))
            if r.get("answer") is None or r.get("error"):
                err += 1
            # failover answers carry "a, b": the answer came from the last address
            up = (r.get("x_upstream") or "-").split(",")[-1].strip()
            ups[up] = ups.get(up, 0) + 1
    return {"answered": n, "unique_ids": len(ids), "errors": err, "upstreams": dict(sorted(ups.items()))}


def manifest_total():
    for p in (QUALITY / "manifest.csv", HW / "hidden_eval" / "manifest.csv"):
        if p.is_file():
            with open(p, newline="", encoding="utf-8") as f:
                return sum(1 for _ in csv.DictReader(f))
    return 200                                        # PROBLEM.md: 200 hidden images


def val_total():
    try:
        return len(json.loads((TRAIN / "split.json").read_text())["val"])
    except Exception:
        return 458                                    # PROBLEM.md: 458 validation images


class Gpu(threading.Thread):
    """nvidia-smi every 2 s in the background so /state never waits for the driver."""

    def __init__(self):
        super().__init__(daemon=True)
        self.data = {"ts_utc": None, "gpus": [], "error": "not sampled yet"}

    def run(self):
        q = "index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw"
        while True:
            try:
                out = subprocess.run(["nvidia-smi", f"--query-gpu={q}", "--format=csv,noheader,nounits"],
                                     capture_output=True, text=True, timeout=10)
                gpus = []
                for line in out.stdout.strip().splitlines():
                    f = [x.strip() for x in line.split(",")]
                    gpus.append({"index": int(f[0]), "name": f[1], "util": num(f[2]), "mem_used": num(f[3]),
                                 "mem_total": num(f[4]), "temp": num(f[5]), "power": num(f[6])})
                self.data = {"ts_utc": utc(), "gpus": gpus, "error": None if gpus else out.stderr.strip()[:200]}
            except Exception as exc:
                self.data = {"ts_utc": utc(), "gpus": [], "error": f"{type(exc).__name__}: {exc}"[:200]}
            time.sleep(2)


GPU = Gpu()


def evidence_sha():
    try:
        return subprocess.run(["git", "-C", str(EVIDENCE), "log", "-1", "--all", "--format=%h"],
                              capture_output=True, text=True, timeout=5).stdout.strip() or None
    except Exception:
        return None


def state():
    phase = HW / "PHASE"
    ev = {}
    for name, total in (("baseline_predictions.jsonl", manifest_total()), ("predictions.jsonl", manifest_total())):
        ev[name] = {"total": total, **(CACHE.get(QUALITY / name, parse_preds) or {"answered": 0, "errors": 0,
                                                                              "upstreams": {}})}
    val = CACHE.get(TRAIN / "val_predictions.jsonl", parse_preds)
    ev["val_predictions.jsonl"] = {"total": 2 * val_total(), **(val or {"answered": 0, "errors": 0, "upstreams": {}})}
    return {
        "utc": utc(), "tag": TAG, "nonce": NONCE, "evidence_sha": evidence_sha(),
        "phase": phase.read_text().strip() if phase.is_file() else None,
        "gpu": GPU.data,
        "train": CACHE.get(TRAIN / "train-log.csv", parse_train),
        "val": CACHE.get(TRAIN / "val-log.csv", parse_val) or [],
        "eval": ev,
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.split("?")[0] != "/state":
            self.send_error(404)
            return
        data = json.dumps(state()).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--once", action="store_true", help="print one /state and exit")
    a = ap.parse_args()
    GPU.start()
    if a.once:
        time.sleep(2.5)
        print(json.dumps(state(), indent=1)[:4000])
        return
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    srv.daemon_threads = True
    print(f"dashboard agent on 127.0.0.1:{a.port}/state (HW={HW})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
