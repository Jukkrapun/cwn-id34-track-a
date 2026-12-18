#!/usr/bin/env python3
"""C3 · closed-loop load generator for RoadCount (track A) -> results/serving/loadgen_raw.jsonl.

Runs ON the rented machine in phase `load` and always shoots at NGINX http://127.0.0.1:8080/v1/detect,
so every request has a request_id in nginx_access.log. One config per call, the cluster must already
run that config (or pass --start to call ai/serve/cluster.sh start <config> first):

    echo load > ~/hw/PHASE
    MODEL=trained bash ai/serve/cluster.sh start c1 && AI_API_KEY=... python3 ai/loadgen/loadgen.py --config c1
    MODEL=trained bash ai/serve/cluster.sh start c2 && AI_API_KEY=... python3 ai/loadgen/loadgen.py --config c2
    MODEL=trained bash ai/serve/cluster.sh start c3 && AI_API_KEY=... python3 ai/loadgen/loadgen.py --config c3
    python3 ai/loadgen/summarize.py                        # summary.json (loadgen also refreshes it)
    python3 ai/loadgen/failover.py                         # phase failover, see failover.py

Protocol (README "การวัด Serving", fixed):
  levels N      1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 in this order
  one level     10 s warm-up (not counted) + 60 s measured; users stop sending at 70 s and the requests
                still in flight are followed to their end (timeout 60 s)
  users         closed loop, think time 0: user u sends its j-th request (j from 0 in every level) with
                ORDER[(u + j) % len(ORDER)] of hidden_eval (ORDER from nonce 5rrb19hwzoe8), waits, sends again
  error         HTTP not 200 · no answer within 60 s · connection failed (nothing is ever resent)
  stop          after 2 levels in a row miss the SLO (p95 <= 500 ms and error rate < 1 %) or after N = 256
Every request (warm-up and errors included) becomes 1 line of loadgen_raw.jsonl with tag, config, n, run,
user, item_id, level_start, t_start, t_first, t_end, request_id, x_upstream, status, error. request_id and
x_upstream are the X-Request-Id / X-Upstream headers of NGINX as received (null without an answer).
A level that is run again for the same config gets run = 2, 3, ...; hw_checker uses run 1.

Standard library only (uvloop is used when installed). The API key is never printed or saved.
"""
import argparse
import asyncio
import json
import multiprocessing as mp
import os
import re
import resource
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "eval"))
import summarize  # noqa: E402
from summarize import TAG, iso_ms  # noqa: E402

LADDER = [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256]
WARMUP_S, MEASURE_S, TIMEOUT_S = 10, 60, 60
APP = HERE.parents[1]
CLUSTER = APP / "ai" / "serve" / "cluster.sh"
HW_HOME = summarize.HW_HOME
BOUNDARY = "----rcLoadgen5rrb19hwzoe8"
RE_CLEN = re.compile(rb"\r\ncontent-length:\s*(\d+)")
RE_HDR = {k: re.compile(rb"\r\n" + k.encode() + rb":[ \t]*([^\r\n]*)", re.I) for k in ("x-request-id", "x-upstream")}
REQS = []      # ready-to-send requests, index k = ORDER[k] (filled before the workers fork)


def say(*a):
    print(*a, flush=True)


# ------------------------------------------------------------------------------------------------
# input: ORDER of hidden_eval and one prepared HTTP request per item
# ------------------------------------------------------------------------------------------------
def load_order(hidden_dir, manifest=None):
    from eval_hidden import find_input, order_of, read_manifest
    hidden_dir = Path(hidden_dir).expanduser()
    ids = read_manifest(Path(manifest or hidden_dir / "manifest.csv").expanduser())
    order = order_of(ids)
    paths = []
    for i in order:
        p = find_input(hidden_dir, i)
        if p is None:
            sys.exit(f"hidden_eval: no input file for id {i}")
        paths.append(p)
    return order, paths


def build_request(host, port, key, path):
    data = Path(path).read_bytes()
    ctype = "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    name = Path(path).name.replace('"', "")
    body = (f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
            f"Content-Type: {ctype}\r\n\r\n").encode() + data + \
        (f'\r\n--{BOUNDARY}\r\nContent-Disposition: form-data; name="name"\r\n\r\n{name}\r\n'
         f"--{BOUNDARY}--\r\n").encode()
    head = (f"POST /v1/detect HTTP/1.1\r\nHost: {host}:{port}\r\nAuthorization: Bearer {key}\r\n"
            f"Content-Type: multipart/form-data; boundary={BOUNDARY}\r\nContent-Length: {len(body)}\r\n\r\n").encode()
    return head + body


def read_key(key_file):
    key = os.environ.get("AI_API_KEY", "")
    p = Path(key_file).expanduser() if key_file else None
    if not key and p and p.is_file():
        for line in p.read_text().splitlines():
            if line.strip().startswith("AI_API_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        sys.exit("set AI_API_KEY (Bearer key checked by NGINX) or pass --key-file")
    return key


# ------------------------------------------------------------------------------------------------
# the simulated users (inside worker processes)
# ------------------------------------------------------------------------------------------------
async def exchange(reader, writer, req):
    """Send 1 request on an open connection and read the whole answer.
    -> (status, request_id, x_upstream, t_first, server_closes)"""
    writer.write(req)
    await writer.drain()
    first = await reader.readexactly(1)
    t_first = time.time()
    head = first + await reader.readuntil(b"\r\n\r\n")
    status = int(head[9:12])
    low = head.lower()
    rid, ups = (m.group(1).decode("latin-1").strip() if m else None
                for m in (RE_HDR["x-request-id"].search(head), RE_HDR["x-upstream"].search(head)))
    m = RE_CLEN.search(low)
    if m:
        await reader.readexactly(int(m.group(1)))
        closes = b"connection: close" in low
    elif b"transfer-encoding: chunked" in low:
        while True:
            size = int((await reader.readline()).split(b";")[0].strip() or b"0", 16)
            if size == 0:
                await reader.readuntil(b"\r\n")
                break
            await reader.readexactly(size + 2)
        closes = b"connection: close" in low
    else:                                            # body until EOF
        await reader.read()
        closes = True
    return status, rid or None, ups or None, t_first, closes


def hangup(writer):
    if writer is not None:
        try:
            writer.transport.abort()
        except Exception:
            pass


async def user(u, host, port, n_items, timeout, start_at, stop_at, recs):
    """Closed loop: request j uses ORDER[(u + j) % len]; 1 record per request, never resent."""
    await asyncio.sleep(max(0.0, start_at - time.time()))
    reader = writer = None
    j = 0
    while time.time() < stop_at:
        k = (u + j) % n_items
        j += 1
        t_start = time.time()
        status, rid, ups, t_first, t_end, err = 0, None, None, None, None, None
        try:
            if writer is None:
                reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
            left = timeout - (time.time() - t_start)
            status, rid, ups, t_first, closes = await asyncio.wait_for(exchange(reader, writer, REQS[k]), left)
            t_end = time.time()
            if closes:
                hangup(writer)
                writer = None
            if status != 200:
                err = f"http_{status}"
        except asyncio.TimeoutError:
            err, status = "timeout", 0                       # t_end stays null: the answer never ended
        except (OSError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError) as exc:
            err, status, t_end = f"conn:{type(exc).__name__}", 0, time.time()
        if err is not None and err.startswith(("timeout", "conn")):
            hangup(writer)
            writer = None
        recs.append((u, k, t_start, t_first, t_end, rid, ups, status, err))
        if err is not None and err.startswith("conn") and t_end - t_start < 0.05:
            await asyncio.sleep(0.05)                        # NGINX itself unreachable: do not spin
    hangup(writer)


def worker_main(conn, uids, host, port, n_items, timeout, start_at, stop_at, stagger):
    recs = []
    try:
        async def main():
            await asyncio.gather(*(user(u, host, port, n_items, timeout,
                                        start_at + stagger * ((u * 0.618034) % 1.0), stop_at, recs) for u in uids))
        try:
            import uvloop
            uvloop.install()
        except ImportError:
            pass
        asyncio.run(main())
        conn.send(recs)
    except BaseException as exc:                     # the parent must never wait forever
        conn.send(RuntimeError(f"worker failed: {type(exc).__name__}: {exc}"))
    finally:
        conn.close()


# ------------------------------------------------------------------------------------------------
# one level (also used by failover.py with an event in the middle)
# ------------------------------------------------------------------------------------------------
class Event(threading.Thread):
    """Runs a shell command at second `at` after level_start and notes when it ran."""

    def __init__(self, level_start, at, cmd, env=None):
        super().__init__(daemon=True)
        self.level_start, self.at, self.cmd, self.env = level_start, at, cmd, env
        self.result = {"cmd": cmd, "planned_s": at}

    def run(self):
        time.sleep(max(0.0, self.level_start + self.at - time.time()))
        t = time.time()
        self.result["t_run"] = t
        try:
            p = subprocess.run(self.cmd, shell=True, capture_output=True, text=True, timeout=60, env=self.env)
            self.result.update(rc=p.returncode, stdout=p.stdout[-2000:], stderr=p.stderr[-2000:])
        except Exception as exc:
            self.result.update(rc=None, stderr=f"{type(exc).__name__}: {exc}")
        self.result["t_done"] = time.time()


def run_level(cfg, config, n, run, duration, warmup, event=None):
    """Shoot n users for `duration` seconds. -> (level_start epoch s, [jsonl dict], event result)."""
    procs = max(1, min(cfg.procs, n))
    level_start = time.time() + 1.0                  # time for the workers to start
    stop_at = level_start + duration
    stagger = min(1.0, warmup / 4) if warmup > 0 else 0.0
    ctx = mp.get_context("fork")
    pipes, workers = [], []
    for w in range(procs):
        parent, child = ctx.Pipe(duplex=False)
        uids = list(range(w, n, procs))
        p = ctx.Process(target=worker_main, args=(child, uids, cfg.host, cfg.port, len(REQS), cfg.timeout,
                                                  level_start, stop_at, stagger), daemon=True)
        p.start()
        child.close()
        pipes.append(parent)
        workers.append(p)
    ev = None
    if event is not None:
        ev = Event(level_start, *event)
        ev.start()
    recs, failed = [], []
    deadline = stop_at + cfg.timeout + 30
    for pipe in pipes:
        if pipe.poll(max(1.0, deadline - time.time())):
            got = pipe.recv()
            if isinstance(got, Exception):
                failed.append(str(got))
            else:
                recs.extend(got)
        else:
            failed.append("worker did not answer")
    for p in workers:
        p.join(5)
        if p.is_alive():
            p.kill()
    if ev is not None:
        ev.join(70)
    if failed:
        say(f"[loadgen] WARNING {len(failed)} worker(s) failed: {failed[:3]}")
    ls = iso_ms(level_start)
    rows = []
    for u, k, t_start, t_first, t_end, rid, ups, status, err in sorted(recs, key=lambda r: (r[2], r[0])):
        rows.append({"tag": TAG, "config": config, "n": n, "run": run, "user": u, "item_id": cfg.order[k],
                     "level_start": ls, "t_start": iso_ms(t_start),
                     "t_first": iso_ms(t_first) if t_first is not None else None,
                     "t_end": iso_ms(t_end) if t_end is not None else None,
                     "request_id": rid, "x_upstream": ups, "status": status, "error": err})
    return level_start, rows, (ev.result if ev else None)


def append_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def next_run(raw_path, config, n):
    """run = 1 + the number of earlier runs of (config, n) already in the file."""
    runs = set()
    path = Path(raw_path)
    if path.is_file():
        needle = f'"config": "{config}"'
        with open(path, encoding="utf-8") as f:
            for line in f:
                if needle in line:
                    r = json.loads(line)
                    if r["n"] == n:
                        runs.add(r["run"])
    return max(runs, default=0) + 1


def setup(args):
    """Shared by loadgen and failover: input requests, key, limits. Fills REQS before any fork."""
    if (args.host, args.port) != ("127.0.0.1", 8080):
        say("[loadgen] NOTE README: loadgen always shoots at NGINX http://127.0.0.1:8080")
    try:
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        resource.setrlimit(resource.RLIMIT_NOFILE, (min(max(soft, 65536), hard), hard))
    except (ValueError, OSError):
        pass
    order, paths = load_order(args.hidden_dir, args.manifest)
    key = read_key(args.key_file)
    REQS.clear()
    REQS.extend(build_request(args.host, args.port, key, p) for p in paths)
    args.order = order
    args.procs = args.procs or max(1, min(8, (os.cpu_count() or 2) // 2))
    return key


def check_phase(want):
    p = HW_HOME / "PHASE"
    if p.is_file() and p.read_text().strip() != want:
        say(f"[loadgen] WARNING ~/hw/PHASE is '{p.read_text().strip()}', README expects '{want}'")


def check_profile(config):
    p = Path("/run/roadcount/profile")
    if p.is_file() and p.read_text().strip() != config:
        say(f"[loadgen] WARNING cluster.sh runs '{p.read_text().strip()}' but --config is '{config}'")


def common_args(ap):
    ap.add_argument("--hidden-dir", type=Path, default=HW_HOME / "hidden_eval")
    ap.add_argument("--manifest", type=Path, help="default <hidden-dir>/manifest.csv")
    ap.add_argument("--out-dir", type=Path, default=summarize.SERVING)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--key-file", default=str(HW_HOME / "api_key.env"))
    ap.add_argument("--timeout", type=float, default=TIMEOUT_S)
    ap.add_argument("--procs", type=int, default=0, help="worker processes (default min(8, cpus/2))")
    ap.add_argument("--cluster", type=Path, default=CLUSTER)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", choices=summarize.CONFIGS, required=True)
    common_args(ap)
    ap.add_argument("--ladder", default=",".join(map(str, LADDER)))
    ap.add_argument("--warmup", type=float, default=WARMUP_S)
    ap.add_argument("--measure", type=float, default=MEASURE_S)
    ap.add_argument("--gap", type=float, default=3.0, help="idle seconds between levels")
    ap.add_argument("--start", action="store_true", help="run `cluster.sh start <config>` first")
    args = ap.parse_args()
    ladder = [int(x) for x in args.ladder.split(",") if x.strip()]
    if ladder != LADDER or args.warmup != WARMUP_S or args.measure != MEASURE_S or args.timeout != TIMEOUT_S:
        say("[loadgen] NOTE not the README protocol (ladder / 10 s + 60 s / timeout 60 s): smoke test only")
    key = setup(args)
    raw = args.out_dir.expanduser() / "loadgen_raw.jsonl"
    check_phase("load")
    if args.start:
        env = {**os.environ, "AI_API_KEY": key, "MODEL": os.environ.get("MODEL", "trained")}
        subprocess.run(["bash", str(args.cluster), "start", args.config], check=True, env=env)
    check_profile(args.config)
    duration = args.warmup + args.measure
    say(f"[loadgen] config={args.config} ladder={ladder} level={args.warmup:g}+{args.measure:g}s "
        f"items={len(args.order)} procs={args.procs} -> {raw}")
    fails = 0
    for n in ladder:
        run = next_run(raw, args.config, n)
        if run > 1:
            say(f"[loadgen] NOTE {args.config} n={n} already measured: this is run {run} (hw_checker uses run 1)")
        level_start, rows, _ = run_level(args, args.config, n, run, duration, args.warmup)
        append_rows(raw, rows)
        st = summarize.level_stats(rows, summarize.to_ms(iso_ms(level_start)),
                                   int(args.warmup * 1000), int(args.measure * 1000))
        ups = {}
        for r in rows:
            ups[r["x_upstream"] or "-"] = ups.get(r["x_upstream"] or "-", 0) + 1
        say(f"[loadgen] {args.config} n={n:>3} run={run} sent={len(rows):>6} counted={st['requests']:>6} "
            f"errors={st['errors']} ({st['error_rate_pct']}%) p50={st['p50_ms']}ms p95={st['p95_ms']}ms "
            f"rps={st['throughput_rps']} upstreams={len(ups)} -> {'PASS' if st['pass'] else 'FAIL'}")
        fails = 0 if st["pass"] else fails + 1
        if fails >= 2:
            say(f"[loadgen] stop: 2 levels in a row missed the SLO (last n={n})")
            break
        time.sleep(args.gap)
    summarize.write(raw, args.out_dir.expanduser() / "failover_timeline.json",
                    args.out_dir.expanduser() / "summary.json")


if __name__ == "__main__":
    main()
