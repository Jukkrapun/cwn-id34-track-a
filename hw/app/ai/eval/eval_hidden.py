#!/usr/bin/env python3
"""C2 · hidden evaluation set (200 images) through NGINX of config 3 -> results/quality/*.jsonl.

Runs ON the rented machine in phase `eval`. Every image of hidden_eval/manifest.csv is sent to
http://127.0.0.1:8080/v1/detect (never an upstream directly) in ORDER of nonce 5rrb19hwzoe8, 4 requests
in flight, exactly 1 request per image: no retry, no resend. A request that fails (HTTP not 200, no
answer within 60 s, answer not parseable) is written with `answer` = null and `error` set.
`request_id` / `x_upstream` are copied from the X-Request-Id / X-Upstream headers as received.

    echo eval > ~/hw/PHASE
    bash ai/serve/cluster.sh start c3                      # MODEL=baseline
    AI_API_KEY=... python3 ai/eval/eval_hidden.py run --model baseline   # -> baseline_predictions.jsonl
    MODEL=trained bash ai/serve/cluster.sh start c3
    AI_API_KEY=... python3 ai/eval/eval_hidden.py run --model trained    # -> predictions.jsonl
    python3 ai/eval/eval_hidden.py check                   # 1 line per manifest id, schema, same threshold

Standard library only. The API key is read from AI_API_KEY (or --key-file) and never printed or saved.
"""
import argparse
import csv
import hashlib
import http.client
import json
import os
import shutil
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "train"))
from rc_common import CLASSES, NONCE, TAG, answer_from_raw, conf_int, read_json, sha256_file, utc_now  # noqa: E402

HW_HOME = Path(os.environ.get("HW_HOME", str(Path.home() / "hw"))).expanduser()
OUT_NAME = {"baseline": "baseline_predictions.jsonl", "trained": "predictions.jsonl"}
IMG_EXT = (".jpg", ".jpeg", ".png", "")
FIELDS = ["tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error"]


def order_of(ids, nonce=NONCE):
    """README "ค่าที่ได้จาก nonce": ORDER = sorted(IDS, key=sha256(f"{NONCE}:{id}"))."""
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def read_manifest(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = [{k.strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]
    ids = [r["id"] for r in rows]
    if not ids or len(ids) != len(set(ids)):
        sys.exit(f"{path}: empty or duplicate ids")
    return {r["id"]: r.get("sha256", "").lower() for r in rows}


def find_input(folder, item_id):
    """The input file name is the id (with or without an image extension)."""
    for ext in IMG_EXT:
        for cand in (folder / f"{item_id}{ext}", folder / f"{item_id}{ext.upper()}"):
            if cand.is_file():
                return cand
    hits = [p for p in folder.glob(f"{item_id}.*") if p.is_file() and p.name != "manifest.csv"]
    return hits[0] if len(hits) == 1 else None


def content_type(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    return "image/jpeg"


def multipart(item_id, path, data):
    """Same form as the dispatcher and eval_val.py: file field `image` + text field `name`."""
    boundary = "----rc-hidden-" + uuid.uuid4().hex
    name = path.name.replace('"', "")
    body = b"".join([
        f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
        f"Content-Type: {content_type(data)}\r\n\r\n".encode(), data, b"\r\n",
        f'--{boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n{name}\r\n'.encode(),
        f"--{boundary}--\r\n".encode()])
    return body, f"multipart/form-data; boundary={boundary}"


def valid_raw(raw):
    """raw of track A: boxes[{cls, conf, xyxy}] + conf_threshold (0.10-0.90) + imgsz."""
    if not isinstance(raw, dict) or not isinstance(raw.get("boxes"), list):
        return "raw.boxes missing"
    try:
        thr = conf_int(raw["conf_threshold"])
        int(raw["imgsz"])
    except (KeyError, TypeError, ValueError):
        return "raw.conf_threshold/imgsz missing"
    if not 1000 <= thr <= 9000:
        return "raw.conf_threshold outside 0.10-0.90"
    for b in raw["boxes"]:
        if not isinstance(b, dict) or b.get("cls") not in CLASSES or not isinstance(b.get("xyxy"), list) \
                or len(b["xyxy"]) != 4 or not isinstance(b.get("conf"), (int, float)):
            return "raw.boxes has a malformed box"
    return None


def send_one(url, key, item_id, path, timeout):
    """Exactly one HTTP request on a fresh connection; never retried."""
    data = path.read_bytes()
    body, ctype = multipart(item_id, path, data)
    u = urlsplit(url)
    rec = {"request_id": None, "x_upstream": None, "status": 0, "raw": None, "answer": None, "error": None}
    conn = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=timeout)
    deadline = time.monotonic() + timeout
    rec["t_send"] = utc_now()
    try:
        conn.request("POST", (u.path.rstrip("/") or "") + "/v1/detect", body=body,
                     headers={"Authorization": f"Bearer {key}", "Content-Type": ctype,
                              "Content-Length": str(len(body)), "Connection": "close"})
        resp = conn.getresponse()
        rec["status"] = resp.status
        rec["request_id"] = resp.getheader("X-Request-Id") or None
        rec["x_upstream"] = resp.getheader("X-Upstream") or None
        text = resp.read()
        rec["t_recv"] = utc_now()
        if time.monotonic() > deadline:
            rec["error"] = f"timeout: answer after {timeout:g} s"
        elif resp.status != 200:
            rec["error"] = f"HTTP {resp.status}: {text[:200].decode('utf-8', 'replace')}"
        else:
            try:
                raw = json.loads(text)
            except ValueError as e:
                rec["error"] = f"bad response: {e}"[:300]
            else:
                bad = valid_raw(raw)
                if bad:
                    rec["error"] = f"bad response: {bad}"
                else:
                    rec["raw"] = raw
                    rec["answer"] = answer_from_raw(raw)
    except Exception as e:  # timeout or connection error -> status 0, no header, never resent
        rec["t_recv"] = utc_now()
        rec["status"] = 0 if rec["status"] in (0, None) else rec["status"]
        rec["error"] = f"{type(e).__name__}: {e}"[:300] or type(e).__name__
    finally:
        conn.close()
    return rec


def read_key(args):
    key = os.environ.get("AI_API_KEY", "")
    if not key and args.key_file and Path(args.key_file).expanduser().is_file():
        for line in Path(args.key_file).expanduser().read_text().splitlines():
            if line.strip().startswith("AI_API_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        sys.exit("set AI_API_KEY (Bearer key checked by NGINX) or pass --key-file")
    return key


def read_lines(path):
    rows = []
    if Path(path).is_file():
        for n, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
            if line.strip():
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    rows.append({"_bad_line": n})
    return rows


def run(args):
    hidden = args.hidden_dir.expanduser()
    manifest = (args.manifest or hidden / "manifest.csv").expanduser()
    sums = read_manifest(manifest)
    order = order_of(sums)
    if args.limit:
        order = order[:args.limit]
    out = (args.out or args.out_dir.expanduser() / OUT_NAME[args.model]).expanduser()

    # every input must exist and match manifest.csv before anything is sent
    paths, bad = {}, []
    for i in order:
        p = find_input(hidden, i)
        if p is None:
            bad.append(f"{i}: missing")
        elif sums[i] and sha256_file(p) != sums[i]:
            bad.append(f"{i}: sha256 differs from manifest.csv")
        paths[i] = p
    if bad:
        sys.exit("hidden_eval inputs do not match manifest.csv:\n  " + "\n  ".join(bad[:20]))

    old = read_lines(out)
    if old:
        if not args.force:
            sys.exit(f"{out} already has {len(old)} lines; 1 request per item means no second run "
                     f"(--force moves the old file to *.bak-<utc> and sends everything again)")
        bak = out.with_name(out.name + ".bak-" + utc_now().replace(":", ""))
        shutil.move(out, bak)
        print(f"[eval] moved old file to {bak}", flush=True)

    phase = HW_HOME / "PHASE"
    if phase.is_file() and phase.read_text().strip() != "eval":
        print(f"[eval] WARNING ~/hw/PHASE is '{phase.read_text().strip()}', README expects 'eval'", flush=True)
    cfg = read_json(args.train_config.expanduser(), {}) or {}
    want_thr = cfg.get("conf_threshold")

    key = read_key(args)
    url = args.url.rstrip("/")
    out.parent.mkdir(parents=True, exist_ok=True)
    lock = threading.Lock()
    stats = {"n": 0, "err": 0, "up": {}, "thr": set()}
    t0 = time.monotonic()
    print(f"[eval] model={args.model} items={len(order)} concurrency={args.concurrency} url={url} -> {out}",
          flush=True)

    with open(out, "a", encoding="utf-8", buffering=1) as fh:
        def job(item_id):
            rec = send_one(url, key, item_id, paths[item_id], args.timeout)
            line = {"tag": TAG, "id": item_id, "model": args.model, **rec}
            line = {k: line[k] for k in FIELDS}
            with lock:
                fh.write(json.dumps(line, ensure_ascii=False) + "\n")
                stats["n"] += 1
                stats["err"] += line["answer"] is None
                up = line["x_upstream"] or "-"
                stats["up"][up] = stats["up"].get(up, 0) + 1
                if line["raw"] is not None:
                    stats["thr"].add(line["raw"]["conf_threshold"])
                if stats["n"] % 20 == 0 or stats["n"] == len(order):
                    print(f"[eval] {args.model}: {stats['n']}/{len(order)} errors={stats['err']} "
                          f"{time.monotonic() - t0:.1f}s", flush=True)

        # ORDER decides the send order: the pool takes items from the front of the list
        with ThreadPoolExecutor(args.concurrency) as pool:
            for f in [pool.submit(job, i) for i in order]:
                f.result()

    print(f"[eval] wrote {stats['n']} lines ({stats['err']} errors) in {time.monotonic() - t0:.1f}s", flush=True)
    print("[eval] answers per upstream: " + json.dumps(dict(sorted(stats["up"].items()))), flush=True)
    if len(stats["thr"]) > 1:
        print(f"[eval] WARNING more than one conf_threshold in answers: {sorted(stats['thr'])}", flush=True)
    if want_thr is not None and stats["thr"] and {conf_int(t) for t in stats["thr"]} != {conf_int(want_thr)}:
        print(f"[eval] WARNING server conf_threshold {sorted(stats['thr'])} != train-config {want_thr}", flush=True)


def check(args):
    """Both files: 1 line per manifest id, no duplicate, schema fields, answer = count of raw, same threshold."""
    hidden = args.hidden_dir.expanduser()
    manifest = (args.manifest or hidden / "manifest.csv").expanduser()
    if not manifest.is_file():
        manifest = args.out_dir.expanduser() / "manifest.csv"
    ids = set(read_manifest(manifest))
    ok, thresholds = True, {}
    for model, name in OUT_NAME.items():
        path = args.out_dir.expanduser() / name
        rows = read_lines(path)
        probs = []
        if not rows:
            print(f"[check] {name}: missing or empty")
            ok = False
            continue
        seen = [r.get("id") for r in rows]
        if any("_bad_line" in r for r in rows):
            probs.append("lines that are not JSON")
        if len(seen) != len(set(seen)):
            probs.append(f"{len(seen) - len(set(seen))} duplicate ids")
        if set(seen) != ids:
            probs.append(f"{len(ids - set(seen))} manifest ids missing, {len(set(seen) - ids)} unknown ids")
        for r in rows:
            if "_bad_line" in r:
                continue
            if set(FIELDS) - set(r):
                probs.append(f"{r.get('id')}: missing fields {sorted(set(FIELDS) - set(r))}")
            elif r["tag"] != TAG or r["model"] != model:
                probs.append(f"{r['id']}: tag/model wrong")
            elif r["answer"] is None and not r["error"]:
                probs.append(f"{r['id']}: answer null without error")
            elif r["raw"] is not None and r["answer"] != answer_from_raw(r["raw"]):
                probs.append(f"{r['id']}: answer is not the count of raw boxes >= conf_threshold")
            elif r["status"] == 200 and r["error"] is None and not r["request_id"]:
                probs.append(f"{r['id']}: no request_id")
        thresholds[model] = sorted({r["raw"]["conf_threshold"] for r in rows if r.get("raw")})
        errs = sum(1 for r in rows if r.get("answer") is None)
        ups = {}
        for r in rows:
            ups[r.get("x_upstream") or "-"] = ups.get(r.get("x_upstream") or "-", 0) + 1
        print(f"[check] {name}: lines={len(rows)} errors={errs} conf_threshold={thresholds[model]} "
              f"upstreams={len(ups)}")
        for p in probs[:20]:
            print(f"[check]   PROBLEM {p}")
        ok = ok and not probs
    if len(thresholds) == 2 and (len(thresholds["baseline"]) != 1 or thresholds["baseline"] != thresholds["trained"]):
        print(f"[check] PROBLEM conf_threshold differs between runs: {thresholds}")
        ok = False
    print("[check] PASS" if ok else "[check] FAIL")
    sys.exit(0 if ok else 1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--hidden-dir", type=Path, default=HW_HOME / "hidden_eval")
    ap.add_argument("--manifest", type=Path, help="default <hidden-dir>/manifest.csv")
    ap.add_argument("--out-dir", type=Path, default=HW_HOME / "results" / "quality")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--model", choices=sorted(OUT_NAME), required=True)
    r.add_argument("--url", default="http://127.0.0.1:8080", help="NGINX of config 3 (README: never an upstream)")
    r.add_argument("--key-file", default=str(HW_HOME / "api_key.env"))
    r.add_argument("--concurrency", type=int, default=4)
    r.add_argument("--timeout", type=float, default=60.0)
    r.add_argument("--train-config", type=Path, default=HW_HOME / "results" / "train" / "train-config.json")
    r.add_argument("--out", type=Path, help="default <out-dir>/baseline_predictions.jsonl | predictions.jsonl")
    r.add_argument("--limit", type=int, help="smoke test only: first N of ORDER (use with --out)")
    r.add_argument("--force", action="store_true")
    sub.add_parser("check")
    args = ap.parse_args()
    if args.cmd == "run":
        if args.concurrency != 4 or args.timeout != 60.0:
            print("[eval] NOTE README fixes concurrency 4 and timeout 60 s", flush=True)
        run(args)
    else:
        check(args)


if __name__ == "__main__":
    main()
