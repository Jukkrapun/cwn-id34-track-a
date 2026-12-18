#!/usr/bin/env python3
"""C4 · failover of config 3 -> results/serving/failover_timeline.json (+ lines in loadgen_raw.jsonl).

Runs ON the rented machine in phase `failover`, after loadgen.py --config c3, with c3 still running:

    echo failover > ~/hw/PHASE
    AI_API_KEY=... python3 ai/loadgen/failover.py           # N_f from summary.json c3.capacity

Protocol (README "Failover"):
  users     N_f = max(1, floor(capacity of c3 x 0.5)), closed loop exactly like loadgen.py (config "failover")
  duration  90 s, no warm-up · second 0 = when the users start shooting
  stop      at second 30 run `bash ai/serve/cluster.sh kill-gpu1` (SIGKILL of 127.0.0.1:8201-8204 = every
            process of GPU 1); nothing is restarted before second 90 (--restart-cmd runs only after that)
  result    errors by t_start in [0,30) [30,40) [40,90) s · pass when [40,90) has 0 errors -> summary.json
Also lists the nginx_error.log lines about the GPU 1 upstreams within 10 s after the stop (README evidence).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import loadgen  # noqa: E402
import summarize  # noqa: E402
from summarize import TAG, iso_ms, to_ms  # noqa: E402

DURATION_S, STOP_AT_S = 90, 30
GPU1 = [f"127.0.0.1:{p}" for p in range(8201, 8205)]
RE_KILL = re.compile(r"KILL_GPU1_UTC=(\S+)")
RE_ERRLOG = re.compile(r"^(\d{4}/\d{2}/\d{2} \d{2}:\d{2}:\d{2}) \[(\w+)\] (.*)$")


def capacity_c3(args):
    if args.capacity is not None:
        return args.capacity
    raw = args.out_dir.expanduser() / "loadgen_raw.jsonl"
    rows = summarize.read_raw(raw)
    if not any(r.get("config") == "c3" for r in rows):
        sys.exit(f"no c3 levels in {raw}: run loadgen.py --config c3 first or pass --capacity")
    return summarize.config_summary(rows, "c3")["capacity"]


def error_log_evidence(path, stop_ms, ports):
    """nginx_error.log lines (1 s resolution, server local time) that name a GPU 1 upstream in [stop-1, stop+11] s."""
    out = []
    path = Path(path)
    if not path.is_file():
        return out
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = RE_ERRLOG.match(line.rstrip("\n"))
            if not m or not any(p in m.group(3) for p in ports):
                continue
            t = datetime.strptime(m.group(1), "%Y/%m/%d %H:%M:%S").astimezone(timezone.utc)
            t_ms = int(t.timestamp()) * 1000
            if stop_ms - 1000 <= t_ms <= stop_ms + 11_000:
                out.append(line.rstrip("\n")[:300])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    loadgen.common_args(ap)
    ap.add_argument("--capacity", type=int, help="capacity of c3 (default: from loadgen_raw.jsonl run 1)")
    ap.add_argument("--stop-cmd", help="default: bash <cluster> kill-gpu1")
    ap.add_argument("--restart-cmd", help="optional, runs after second 90 (e.g. 'bash cluster.sh start c3')")
    ap.add_argument("--stopped", default=",".join(GPU1), help="upstreams that the stop command takes down")
    ap.add_argument("--duration", type=float, default=DURATION_S)
    ap.add_argument("--stop-at", type=float, default=STOP_AT_S)
    args = ap.parse_args()
    if args.duration != DURATION_S or args.stop_at != STOP_AT_S:
        loadgen.say("[failover] NOTE not the README protocol (90 s, stop at 30 s): smoke test only")
    out_dir = args.out_dir.expanduser()
    raw = out_dir / "loadgen_raw.jsonl"
    timeline_path = out_dir / "failover_timeline.json"
    cap = capacity_c3(args)
    n_f = max(1, cap // 2)
    key = loadgen.setup(args)
    loadgen.check_phase("failover")
    loadgen.check_profile("c3")
    stop_cmd = args.stop_cmd or f"bash {args.cluster} kill-gpu1"
    stopped = [s.strip() for s in args.stopped.split(",") if s.strip()]
    run = loadgen.next_run(raw, "failover", n_f)
    loadgen.say(f"[failover] capacity c3={cap} -> N_f={n_f} users · {args.duration:g}s · stop at "
                f"{args.stop_at:g}s: {stop_cmd}")

    env = {**os.environ, "AI_API_KEY": key}
    t0, rows, ev = loadgen.run_level(args, "failover", n_f, run, args.duration, 0, (args.stop_at, stop_cmd, env))
    loadgen.append_rows(raw, rows)

    t_run = ev.get("t_run") if ev else None
    m = RE_KILL.search((ev or {}).get("stdout") or "")
    stop_utc = m.group(1) if m else (iso_ms(t_run) if t_run else None)
    if ev is None or ev.get("rc") != 0:
        loadgen.say(f"[failover] WARNING stop command failed rc={ev and ev.get('rc')}: "
                    f"{((ev or {}).get('stderr') or '').strip()[-300:]}")
    restart_utc = None
    if args.restart_cmd:
        restart_utc = iso_ms(time.time())
        p = subprocess.run(args.restart_cmd, shell=True, env=env)
        loadgen.say(f"[failover] restart rc={p.returncode}")

    stop_ms = to_ms(stop_utc) if stop_utc else None
    t0_utc = iso_ms(t0)
    timeline = {
        "tag": TAG,
        "t0_utc": t0_utc,
        "stop_utc": stop_utc,
        "restart_utc": restart_utc,
        "stopped_upstreams": stopped,
        "n_users": n_f,
        "capacity_c3": cap,
        "run": run,
        "duration_s": args.duration,
        "stop_offset_s": round((stop_ms - to_ms(t0_utc)) / 1000, 3) if stop_ms else None,
        "stop_cmd": stop_cmd,
        "stop_cmd_rc": (ev or {}).get("rc"),
    }
    evidence = error_log_evidence(out_dir / "nginx_error.log", stop_ms, stopped) if stop_ms else []
    timeline["nginx_error_lines_within_10s"] = len(evidence)
    timeline["nginx_error_first_lines"] = evidence[:10]
    tmp = timeline_path.with_name(timeline_path.name + ".tmp")
    tmp.write_text(json.dumps(timeline, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, timeline_path)
    if timeline["stop_offset_s"] is not None and abs(timeline["stop_offset_s"] - STOP_AT_S) > 2:
        loadgen.say(f"[failover] WARNING stop at {timeline['stop_offset_s']} s, README allows 30 +/- 2 s")
    loadgen.say(f"[failover] t0={t0_utc} stop={stop_utc} (+{timeline['stop_offset_s']} s) requests={len(rows)} "
                f"nginx_error lines about GPU 1 within 10 s: {timeline['nginx_error_lines_within_10s']}")
    doc = summarize.write(raw, timeline_path, out_dir / "summary.json", quiet=True)
    f = doc["failover"]
    loadgen.say(f"[failover] errors [0,30)={f['errors_0_30']} [30,40)={f['errors_30_40']} "
                f"[40,90)={f['errors_40_90']} -> {'PASS' if f['pass'] else 'FAIL'} · wrote {timeline_path}")


if __name__ == "__main__":
    main()
