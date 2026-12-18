"""M3 · validation (458 images): pick conf_threshold, write val_predictions.jsonl, score with PROBLEM.md §6.

1) select   choose the one conf_threshold (0.10-0.90, step 0.01) that maximises status_agreement of the
            trained model on validation; ties -> lower mean WAPE -> closer to 0.25. Writes the value into
            train-config.json and the whole sweep into conf-sweep.json. train.py calls this at the end.
        python3 ai/train/eval_val.py select [--weights ~/hw/results/train/weights/best.pt]

2) run      one line per validation id per model into val_predictions.jsonl (schema of predictions.jsonl
            + `truth`). Default goes through NGINX of config 3 (http://127.0.0.1:8080, phase `eval`) with
            4 requests in flight, 1 request per image, no retry; `request_id` / `x_upstream` are taken from
            the response headers as received. --local runs Ultralytics in-process instead (request_id and
            x_upstream are null). Baseline = yolo11s.pt, COCO 2/5/7 -> car/bus/truck, same conf_threshold
            and imgsz as the trained model.
        echo eval > ~/hw/PHASE
        AI_API_KEY=... python3 ai/train/eval_val.py run --model baseline   # NGINX serves MODEL=baseline
        AI_API_KEY=... python3 ai/train/eval_val.py run --model trained    # NGINX serves MODEL=trained

3) score    status_agreement · wape_car · wape_bus · wape_truck (1 decimal, half-up) for both models,
            recomputed from val_predictions.jsonl alone -> val-metrics.json + a table for COMPARE.md.
        python3 ai/train/eval_val.py score
"""
import argparse
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from rc_common import (BASE_WEIGHTS, CLASSES, COCO_TO_CLASS, DATA_DIR, RAW_MIN_CONF, RESULTS_TRAIN, TAG,
                       answer_from_raw, conf_int, quality, read_json, status, use_weights_dir, utc_now, write_json)

IMG_EXT = {".jpg", ".jpeg", ".png"}
SWEEP = [t / 100 for t in range(10, 91)]


def val_images(data_yaml):
    import yaml
    cfg = yaml.safe_load(Path(data_yaml).read_text())
    root = Path(cfg["path"])
    val_dir = root / cfg["val"]
    return sorted(p for p in val_dir.iterdir() if p.suffix.lower() in IMG_EXT), root


def load_truth(data_root, ids):
    truth = read_json(Path(data_root) / "truth.json")
    if truth is None:
        sys.exit(f"missing {Path(data_root) / 'truth.json'} (run prepare_data.py)")
    val = truth["val"]
    return {i: val[i] for i in ids}


def predict_local(weights, images, imgsz, device, kind, conf_threshold, batch=16):
    """raw per image id = what /v1/detect returns: every box with conf >= 0.10 in original pixels."""
    from ultralytics import YOLO
    model = YOLO(str(weights))
    names = dict(model.names)
    out = {}
    for k in range(0, len(images), batch):
        chunk = [str(p) for p in images[k:k + batch]]
        t_send = utc_now()
        res = model.predict(chunk, imgsz=imgsz, conf=RAW_MIN_CONF, iou=0.7, max_det=300, device=device,
                            verbose=False)
        t_recv = utc_now()
        for p, r in zip(chunk, res):
            boxes = []
            b = r.boxes
            for xyxy, c, k_cls in zip(b.xyxy.tolist(), b.conf.tolist(), b.cls.tolist()):
                cls = COCO_TO_CLASS.get(int(k_cls)) if kind == "baseline" else names[int(k_cls)]
                if cls not in CLASSES or conf_int(c) < conf_int(RAW_MIN_CONF):
                    continue
                boxes.append({"cls": cls, "conf": round(float(c), 4), "xyxy": [int(round(v)) for v in xyxy]})
            boxes.sort(key=lambda x: -x["conf"])
            out[Path(p).stem] = ({"boxes": boxes, "conf_threshold": conf_threshold, "imgsz": imgsz}, t_send, t_recv)
    return out


def sweep_table(raws, truth):
    rows = []
    for thr in SWEEP:
        q = quality({i: answer_from_raw(r, thr) for i, r in raws.items()}, truth)
        rows.append({"conf_threshold": thr, **q})
    return rows


def pick(rows):
    def mean_wape(r):
        v = [r[f"wape_{c}"] for c in CLASSES if r[f"wape_{c}"] is not None]
        return sum(v) / len(v) if v else 0.0
    return max(rows, key=lambda r: (r["status_agreement"], -mean_wape(r), -abs(r["conf_threshold"] - 0.25)))


def select(weights, data_yaml, results, imgsz=None, device=None):
    """Choose conf_threshold on validation only and store it in train-config.json."""
    results = Path(results)
    cfg = read_json(results / "train-config.json", {}) or {}
    imgsz = int(imgsz or cfg.get("image_size") or 640)
    device = device if device is not None else cfg.get("device", "0")
    images, root = val_images(data_yaml)
    truth = load_truth(root, [p.stem for p in images])
    t0 = time.time()
    preds = predict_local(weights, images, imgsz, device, "trained", None)
    rows = sweep_table({i: v[0] for i, v in preds.items()}, truth)
    best = pick(rows)
    thr = best["conf_threshold"]
    write_json(results / "conf-sweep.json", {
        "tag": TAG, "model": "trained", "weights": str(weights), "split": "val", "n": len(truth), "imgsz": imgsz,
        "criterion": "max status_agreement -> min mean WAPE -> closest to 0.25", "selected": best, "sweep": rows,
        "seconds": round(time.time() - t0, 1)})
    cfg.update({"conf_threshold": thr,
                "conf_threshold_selected_on": f"validation ({len(truth)} images) · conf-sweep.json"})
    cfg.setdefault("tag", TAG)
    write_json(results / "train-config.json", cfg)
    print(f"[select] conf_threshold={thr} status_agreement={best['status_agreement']} "
          f"wape car/bus/truck={best['wape_car']}/{best['wape_bus']}/{best['wape_truck']}", flush=True)
    return thr, best


def read_preds(path):
    rows = []
    if Path(path).exists():
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            if line.strip():
                rows.append(json.loads(line))
    return rows


def http_one(session, url, key, path, timeout):
    t_send = utc_now()
    try:
        with open(path, "rb") as f:
            r = session.post(url, headers={"Authorization": f"Bearer {key}"},
                             files={"image": (path.name, f, "image/png" if path.suffix == ".png" else "image/jpeg")},
                             data={"name": path.name}, timeout=timeout)
    except Exception as e:  # connection error or timeout -> status 0, never retried
        return {"t_send": t_send, "t_recv": utc_now(), "status": 0, "request_id": None, "x_upstream": None,
                "raw": None, "error": f"{type(e).__name__}: {e}"[:300]}
    rec = {"t_send": t_send, "t_recv": utc_now(), "status": r.status_code,
           "request_id": r.headers.get("X-Request-Id"), "x_upstream": r.headers.get("X-Upstream"),
           "raw": None, "error": None}
    if r.status_code != 200:
        rec["error"] = f"HTTP {r.status_code}: {r.text[:200]}"
        return rec
    try:
        raw = r.json()
        assert isinstance(raw.get("boxes"), list) and "conf_threshold" in raw and "imgsz" in raw
        rec["raw"] = raw
    except Exception as e:
        rec["error"] = f"bad response: {type(e).__name__}: {e}"[:300]
    return rec


def run(args):
    results = args.results.expanduser()
    out = args.out or results / "val_predictions.jsonl"
    cfg = read_json(results / "train-config.json", {}) or {}
    thr = args.conf if args.conf is not None else cfg.get("conf_threshold")
    imgsz = int(args.imgsz or cfg.get("image_size") or 640)
    if thr is None:
        sys.exit("conf_threshold unknown: run `eval_val.py select` first or pass --conf")
    images, root = val_images(args.data)
    split_ids = [e["id"] for e in (read_json(results / "split.json") or {}).get("val", [])]
    if split_ids and sorted(split_ids) != sorted(p.stem for p in images):
        sys.exit("validation images on disk differ from split.json")
    truth = load_truth(root, [p.stem for p in images])

    old = read_preds(out)
    if any(r.get("model") == args.model for r in old):
        if not args.overwrite:
            sys.exit(f"{out} already has model={args.model} lines (use --overwrite to redo)")
        keep = [r for r in old if r.get("model") != args.model]
        tmp = Path(str(out) + ".tmp")
        tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in keep), encoding="utf-8")
        tmp.replace(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    fh = open(out, "a", encoding="utf-8", buffering=1)
    done = {"n": 0, "err": 0}

    def emit(path, rec):
        raw = rec.get("raw")
        if raw is not None and (conf_int(raw["conf_threshold"]) != conf_int(thr) or int(raw["imgsz"]) != imgsz):
            print(f"[run] WARNING server conf_threshold/imgsz {raw['conf_threshold']}/{raw['imgsz']} "
                  f"!= train-config {thr}/{imgsz}", flush=True)
        answer = answer_from_raw(raw) if raw is not None else None
        line = {"tag": TAG, "id": path.stem, "model": args.model, "request_id": rec["request_id"],
                "x_upstream": rec["x_upstream"], "t_send": rec["t_send"], "t_recv": rec["t_recv"],
                "status": rec["status"], "raw": raw, "answer": answer, "truth": truth[path.stem],
                "error": rec["error"]}
        fh.write(json.dumps(line, ensure_ascii=False) + "\n")
        done["n"] += 1
        done["err"] += answer is None
        if done["n"] % 50 == 0 or done["n"] == len(images):
            print(f"[run] {args.model}: {done['n']}/{len(images)} errors={done['err']}", flush=True)

    if args.local:
        weights = args.weights or (BASE_WEIGHTS if args.model == "baseline" else results / "weights" / "best.pt")
        weights = Path(weights).expanduser().resolve()
        use_weights_dir()
        preds = predict_local(weights, images, imgsz, args.device, args.model, thr)
        for p in images:
            raw, t_send, t_recv = preds[p.stem]
            emit(p, {"t_send": t_send, "t_recv": t_recv, "status": 200, "request_id": None, "x_upstream": None,
                     "raw": raw, "error": None})
    else:
        import requests
        if not args.key:
            sys.exit("set AI_API_KEY (Bearer key of NGINX) or pass --key")
        url = args.url.rstrip("/") + "/v1/detect"
        session = requests.Session()
        session.mount("http://", requests.adapters.HTTPAdapter(pool_maxsize=args.concurrency, max_retries=0))
        with ThreadPoolExecutor(args.concurrency) as pool:
            futs = [(p, pool.submit(http_one, session, url, args.key, p, args.timeout)) for p in images]
            for p, f in futs:
                emit(p, f.result())
    fh.close()
    print(f"[run] wrote {done['n']} lines model={args.model} -> {out}", flush=True)


def score(args):
    results = args.results.expanduser()
    path = args.out or results / "val_predictions.jsonl"
    rows = read_preds(path)
    split_ids = [e["id"] for e in (read_json(results / "split.json") or {}).get("val", [])]
    truth_all = {r["id"]: r["truth"] for r in rows}  # N = every validation id, missing lines count as wrong
    report = {"tag": TAG, "file": str(path), "conf_threshold": None, "models": {}}
    for model in ("baseline", "trained"):
        mine = [r for r in rows if r.get("model") == model]
        if not mine:
            continue
        ids = [r["id"] for r in mine]
        problems = []
        if len(ids) != len(set(ids)):
            problems.append(f"{len(ids) - len(set(ids))} duplicate ids")
        if split_ids and set(ids) != set(split_ids):
            problems.append(f"ids differ from split.json val ({len(set(split_ids) - set(ids))} missing)")
        bad = [r["id"] for r in mine if r["raw"] is not None and r["answer"] != answer_from_raw(r["raw"])]
        if bad:
            problems.append(f"{len(bad)} answers not recomputable from raw")
        truth = {i: truth_all[i] for i in (split_ids or sorted(truth_all)) if i in truth_all}
        answers = {r["id"]: r["answer"] for r in mine}
        q = quality(answers, truth)
        conf_ = {s: {t: 0 for t in ("OK", "WARN", "ALERT")} for s in ("OK", "WARN", "ALERT")}
        for i, t in truth.items():
            a = answers.get(i)
            if a is not None:
                conf_[status(t)][status(a)] += 1
        thr = {r["raw"]["conf_threshold"] for r in mine if r["raw"] is not None}
        report["models"][model] = {**q, "errors": sum(r["answer"] is None for r in mine),
                                   "conf_threshold": sorted(thr), "status_confusion_truth_x_pred": conf_,
                                   "problems": problems}
        report["conf_threshold"] = report["conf_threshold"] or (sorted(thr)[0] if thr else None)
    write_json(results / "val-metrics.json", report)
    print(f"| model | N | status_agreement | wape_car | wape_bus | wape_truck | errors |")
    print("|---|---:|---:|---:|---:|---:|---:|")
    for model, m in report["models"].items():
        print(f"| {model} | {m['n']} | {m['status_agreement']} | {m['wape_car']} | {m['wape_bus']} | "
              f"{m['wape_truck']} | {m['errors']} |")
        for p in m["problems"]:
            print(f"[score] WARNING {model}: {p}")
    if {"baseline", "trained"} <= set(report["models"]):
        d = report["models"]["trained"]["status_agreement"] - report["models"]["baseline"]["status_agreement"]
        print(f"\ntrained - baseline = {d:+.1f} percentage points (target >= +5.0)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--results", type=Path, default=RESULTS_TRAIN)
    ap.add_argument("--data", type=Path, default=DATA_DIR / "data.yaml")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("select")
    s.add_argument("--weights", type=Path)
    s.add_argument("--imgsz", type=int)
    s.add_argument("--device")
    r = sub.add_parser("run")
    r.add_argument("--model", choices=["baseline", "trained"], required=True)
    r.add_argument("--url", default="http://127.0.0.1:8080")
    r.add_argument("--key", default=os.environ.get("AI_API_KEY", ""))
    r.add_argument("--concurrency", type=int, default=4)
    r.add_argument("--timeout", type=float, default=60.0)
    r.add_argument("--local", action="store_true", help="Ultralytics in-process instead of NGINX")
    r.add_argument("--weights", type=Path)
    r.add_argument("--device", default="0")
    r.add_argument("--conf", type=float)
    r.add_argument("--imgsz", type=int)
    r.add_argument("--out", type=Path)
    r.add_argument("--overwrite", action="store_true")
    c = sub.add_parser("score")
    c.add_argument("--out", type=Path)
    args = ap.parse_args()
    if args.cmd == "select":
        select(args.weights or args.results.expanduser() / "weights" / "best.pt", args.data, args.results.expanduser(),
               args.imgsz, args.device)
    elif args.cmd == "run":
        run(args)
    else:
        score(args)


if __name__ == "__main__":
    main()
