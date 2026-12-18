#!/usr/bin/env python3
"""C3/C4 · loadgen_raw.jsonl (+ failover_timeline.json) -> summary.json, with the hw_checker definitions.

    python3 ai/loadgen/summarize.py                    # ~/hw/results/serving/{loadgen_raw.jsonl,failover_timeline.json}
    python3 ai/loadgen/summarize.py --raw x.jsonl --timeline t.json --out summary.json

Definitions (README "การวัด Serving", computed from loadgen_raw.jsonl only):
  counted requests of a level = t_start in [level_start + 10 s, level_start + 70 s) (finishing later still counts)
  success                     = status 200 and error null · anything else is an error
  error_rate_pct              = errors / counted * 100 · SLO: p95 <= 500 ms and error rate < 1 %
  latency_ms                  = t_end - t_start, from the UTC millisecond timestamps in the file
  p(q), nearest-rank          = xs[ceil(q * len(xs)) - 1] over the successful counted requests (ascending)
  throughput_rps              = successful counted requests / 60
  capacity                    = largest N whose run 1 passed (0 when none) · every run is listed in `levels`
  failover                    = errors by t_start in [0,30) [30,40) [40,90) s after t0; a request that started
                                before 30 s and had not ended when the upstream stopped belongs to [30,40)
Integer arithmetic only (milliseconds, counts), so the numbers equal hw_checker's exactly.
"""
import argparse
import gzip
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

TAG = "hw-34a-5rrb19"
SLO = {"p95_ms": 500, "error_rate_pct_lt": 1}
WARMUP_MS, MEASURE_MS = 10_000, 60_000
CONFIGS = ("c1", "c2", "c3")
HW_HOME = Path(os.environ.get("HW_HOME", str(Path.home() / "hw"))).expanduser()
SERVING = HW_HOME / "results" / "serving"
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
MS = timedelta(milliseconds=1)


def iso_ms(t):
    """epoch seconds -> '2026-12-20T08:15:30.123Z' (README: UTC ISO 8601, milliseconds)."""
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def to_ms(s):
    """'2026-12-20T08:15:30.123Z' -> integer epoch milliseconds (None stays None)."""
    if s is None:
        return None
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (dt - EPOCH) // MS


def nearest_rank(sorted_xs, q_pct):
    """xs[ceil(q * len) - 1] with q in whole percent, so no float rounding."""
    if not sorted_xs:
        return None
    k = -(-q_pct * len(sorted_xs) // 100)
    return sorted_xs[max(k, 1) - 1]


def ok(r):
    return r.get("status") == 200 and r.get("error") is None and r.get("t_end") is not None


def read_raw(path):
    path = Path(path)
    if not path.is_file() and Path(str(path) + ".gz").is_file():
        path = Path(str(path) + ".gz")
    if not path.is_file():
        return []
    opener = gzip.open if path.suffix == ".gz" else open
    rows = []
    with opener(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def level_stats(rows, level_start_ms, warmup_ms=WARMUP_MS, measure_ms=MEASURE_MS):
    """rows of one (config, n, run). Returns the numbers of one level as hw_checker defines them."""
    lo, hi = level_start_ms + warmup_ms, level_start_ms + warmup_ms + measure_ms
    counted = [r for r in rows if lo <= to_ms(r["t_start"]) < hi]
    good = [r for r in counted if ok(r)]
    lat = sorted(to_ms(r["t_end"]) - to_ms(r["t_start"]) for r in good)
    errors = len(counted) - len(good)
    p95 = nearest_rank(lat, 95)
    passed = bool(good) and p95 <= SLO["p95_ms"] and errors * 100 < SLO["error_rate_pct_lt"] * len(counted)
    return {
        "requests": len(counted),
        "errors": errors,
        "error_rate_pct": round(errors * 100 / len(counted), 4) if counted else None,
        "throughput_rps": round(len(good) * 1000 / measure_ms, 3),
        "p95_ms": p95,
        "p50_ms": nearest_rank(lat, 50),
        "pass": passed,
    }


def config_summary(rows, config):
    """{capacity, levels[]} of one config from all its rows (every run listed, capacity from run 1)."""
    groups = {}
    for r in rows:
        if r.get("config") == config:
            groups.setdefault((int(r["n"]), int(r["run"])), []).append(r)
    levels = []
    for (n, run), rs in sorted(groups.items(), key=lambda kv: (to_ms(kv[1][0]["level_start"]), kv[0])):
        starts = {r["level_start"] for r in rs}
        st = level_stats(rs, to_ms(min(starts)))
        levels.append({"n": n, "run": run, "level_start": min(starts), **st})
    first = [lv for lv in levels if lv["run"] == 1]
    capacity = max([lv["n"] for lv in first if lv["pass"]], default=0)
    return {"capacity": capacity, "levels": levels}


def failover_stats(rows, timeline):
    """Errors per window of the failover run whose level_start == timeline t0_utc."""
    t0 = to_ms(timeline["t0_utc"])
    stop = to_ms(timeline["stop_utc"]) if timeline.get("stop_utc") else t0 + 30_000
    mine = [r for r in rows if r.get("config") == "failover" and to_ms(r["level_start"]) == t0]
    buckets = {"0_30": [0, 0], "30_40": [0, 0], "40_90": [0, 0]}   # [requests, errors]
    for r in mine:
        rel = to_ms(r["t_start"]) - t0
        end = to_ms(r.get("t_end"))
        if rel < 0 or rel >= 90_000:
            continue
        if rel < 30_000:
            key = "30_40" if (end is None or end > stop) and to_ms(r["t_start"]) <= stop else "0_30"
        elif rel < 40_000:
            key = "30_40"
        else:
            key = "40_90"
        buckets[key][0] += 1
        buckets[key][1] += not ok(r)
    out = {"n_users": timeline.get("n_users")}
    for k, (n, e) in buckets.items():
        out[f"errors_{k}"] = e
    for k, (n, e) in buckets.items():
        out[f"requests_{k}"] = n
    out["pass"] = bool(mine) and buckets["40_90"][1] == 0
    return out


def build(raw_path, timeline_path):
    rows = read_raw(raw_path)
    doc = {"tag": TAG, "slo": SLO,
           "definition": "nearest-rank p95 of t_end - t_start (ms) over successful requests with t_start in "
                         "[level_start+10 s, level_start+70 s); capacity = max N with run 1 passing"}
    for c in CONFIGS:
        if any(r.get("config") == c for r in rows):
            doc[c] = config_summary(rows, c)
    tl_path = Path(timeline_path)
    if tl_path.is_file():
        doc["failover"] = failover_stats(rows, json.loads(tl_path.read_text(encoding="utf-8")))
    return doc


def write(raw_path=SERVING / "loadgen_raw.jsonl", timeline_path=SERVING / "failover_timeline.json",
          out_path=SERVING / "summary.json", quiet=False):
    doc = build(raw_path, timeline_path)
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_name(out_path.name + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, out_path)
    if not quiet:
        for c in CONFIGS:
            if c in doc:
                print(f"[summary] {c}: capacity={doc[c]['capacity']}")
                for lv in doc[c]["levels"]:
                    print(f"[summary]   n={lv['n']:>3} run={lv['run']} requests={lv['requests']:>6} "
                          f"errors={lv['errors']:>5} err%={lv['error_rate_pct']} p95={lv['p95_ms']}ms "
                          f"rps={lv['throughput_rps']} {'PASS' if lv['pass'] else 'FAIL'}")
        if "failover" in doc:
            f = doc["failover"]
            print(f"[summary] failover: n_users={f['n_users']} errors 0-30/30-40/40-90 = "
                  f"{f['errors_0_30']}/{f['errors_30_40']}/{f['errors_40_90']} {'PASS' if f['pass'] else 'FAIL'}")
        print(f"[summary] wrote {out_path}")
    return doc


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", type=Path, default=SERVING / "loadgen_raw.jsonl")
    ap.add_argument("--timeline", type=Path, default=SERVING / "failover_timeline.json")
    ap.add_argument("--out", type=Path, default=SERVING / "summary.json")
    a = ap.parse_args()
    write(a.raw, a.timeline, a.out)


if __name__ == "__main__":
    main()
