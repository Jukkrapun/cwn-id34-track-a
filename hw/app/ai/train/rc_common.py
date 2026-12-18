"""Shared constants and helpers for ai/train (RoadCount · track A · hw-34a-5rrb19).

Used by prepare_data.py (phase setup), train.py (phase train) and eval_val.py (phase eval).
Every path defaults to ~/hw (HW_HOME overrides it) so that result files are written into
~/hw/results/train/ while the job runs, where recorder.py hashes them.
"""
import hashlib
import json
import os
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

NONCE = "5rrb19hwzoe8"
TAG = "hw-34a-5rrb19"
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)  # README "ค่าที่ได้จาก nonce"
assert SEED == 808996918, SEED

HF_REPO = "Francesco/vehicles-q0x2v"
HF_REVISION = "c8685b5cdb5d505fe9e79286a8c532729bcac470"  # pinned commit of the dataset repo

CLASSES = ["car", "bus", "truck"]  # training class id = index
# raw `objects.category` -> training class id (PROBLEM.md §2) · category 0 "vehicles" is the
# Roboflow super-category and is not part of the map
CATEGORY_TO_CLASS = {5: 0, 1: 1, 3: 1, 4: 1, 7: 1, 2: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 2}
CATEGORY_NAMES = {0: "vehicles", 1: "big bus", 2: "big truck", 3: "bus-l-", 4: "bus-s-", 5: "car",
                  6: "mid truck", 7: "small bus", 8: "small truck", 9: "truck-l-", 10: "truck-m-",
                  11: "truck-s-", 12: "truck-xl-"}
COCO_TO_CLASS = {2: "car", 5: "bus", 7: "truck"}  # Baseline = yolo11s.pt without training
BASE_MODEL = "yolo11s.pt"
RAW_MIN_CONF = 0.10  # raw.boxes keeps every box with conf >= 0.10

HW_HOME = Path(os.environ.get("HW_HOME", str(Path.home() / "hw"))).expanduser()
RESULTS_TRAIN = HW_HOME / "results" / "train"
DATA_DIR = HW_HOME / "data" / "vehicles"
RUNS_DIR = HW_HOME / "runs"
WEIGHTS_DIR = HW_HOME / "weights"  # yolo11s.pt (and yolo11n.pt of the AMP check) are downloaded here
BASE_WEIGHTS = WEIGHTS_DIR / BASE_MODEL
DRY_DIR = HW_HOME / "dryrun"  # --dry-run rehearsal: 32 train + 32 val images on CPU, never ~/hw/results


def use_weights_dir() -> None:
    """Ultralytics downloads missing *.pt into the working directory: keep them out of the repository."""
    WEIGHTS_DIR.mkdir(parents=True, exist_ok=True)
    os.chdir(WEIGHTS_DIR)


def utc_now() -> str:
    """UTC ISO 8601 with milliseconds, e.g. 2026-12-20T08:15:30.123Z."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_json(path, obj) -> None:
    """Write atomically so recorder.py never hashes a half-written file."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def read_json(path, default=None):
    path = Path(path)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def status(counts) -> str:
    """R1-R3 + G7 (R4 is not used for the quality metrics, PROBLEM.md §6)."""
    car, bus, truck = int(counts["car"]), int(counts["bus"]), int(counts["truck"])
    t, h = car + bus + truck, bus + truck
    if truck >= 8 or t >= 31:
        return "ALERT"
    if t >= 16 or (t >= 1 and h * 100 > 40 * t):
        return "WARN"
    return "OK"


def round1(num, den):
    """num / den * 100 rounded half-up to 1 decimal (exact, no float error) · None when den == 0."""
    if den == 0:
        return None
    q = (Decimal(int(num)) * 100 / Decimal(int(den))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return float(q)


def conf_int(x) -> int:
    """Confidence as an integer in 1/10000 so thresholds compare without float error."""
    return int(round(float(x) * 10000))


def answer_from_raw(raw, conf_threshold=None):
    """answer = boxes with conf >= conf_threshold per class (default raw.conf_threshold)."""
    thr = conf_int(raw["conf_threshold"] if conf_threshold is None else conf_threshold)
    out = {c: 0 for c in CLASSES}
    for b in raw["boxes"]:
        if b["cls"] in out and conf_int(b["conf"]) >= thr:
            out[b["cls"]] += 1
    return {c: min(v, 999) for c, v in out.items()}


def quality(answers: dict, truth: dict) -> dict:
    """PROBLEM.md §6 over every id of `truth` · missing or null answer = wrong status and 0 counts."""
    n = len(truth)
    agree = 0
    abs_err = {c: 0 for c in CLASSES}
    tot = {c: 0 for c in CLASSES}
    for i, t in truth.items():
        a = answers.get(i)
        if a is not None and status(a) == status(t):
            agree += 1
        a = a or {c: 0 for c in CLASSES}
        for c in CLASSES:
            abs_err[c] += abs(int(a[c]) - int(t[c]))
            tot[c] += int(t[c])
    out = {"n": n, "status_match": agree, "status_agreement": round1(agree, n)}
    for c in CLASSES:
        out[f"wape_{c}"] = round1(abs_err[c], tot[c])
    return out
