"""M1 · phase `setup`: download Francesco/vehicles-q0x2v (train + validation only) and convert to YOLO.

    echo setup > ~/hw/PHASE
    python3 ai/train/prepare_data.py [--hidden-manifest ~/hidden_eval/manifest.csv]
    python3 ai/train/prepare_data.py --dry-run   # rehearsal: first 32 rows of each split, streamed
                                                 # -> ~/hw/dryrun/{source,train} (never ~/hw/results)

Only the parquet files of split `train` (2,634 images) and `validation` (458 images) are listed for
download · split `test` (966 images) is never downloaded, opened or read.
The 12 raw categories become 3 classes (car 0 · bus 1 · truck 2) by CATEGORY_TO_CLASS (PROBLEM.md §2).

Writes
    ~/hw/data/vehicles/images/{train,val}/<id>.jpg     original image bytes (sha256 = split.json)
    ~/hw/data/vehicles/labels/{train,val}/<id>.txt     YOLO labels: cls cx cy w h (normalised)
    ~/hw/data/vehicles/data.yaml                       absolute path · train/val only · names car/bus/truck
    ~/hw/data/vehicles/truth.json                      per-image counts {car,bus,truck} (eval_val.py)
    ~/hw/results/train/class-map.json · split.json · DATA-CARD.md
"""
import argparse
import csv
import io
import sys
from collections import Counter
from pathlib import Path

import pyarrow.parquet as pq
import yaml
from huggingface_hub import HfApi, hf_hub_download
from PIL import Image

from rc_common import (CATEGORY_NAMES, CATEGORY_TO_CLASS, CLASSES, DATA_DIR, DRY_DIR, HF_REPO, HF_REVISION,
                       RESULTS_TRAIN, TAG, sha256_bytes, status, utc_now, write_json)

# our split name -> (Hugging Face split, required number of images)
SPLITS = {"train": ("train", 2634), "val": ("validation", 458)}
FORBIDDEN_SPLIT = "test"


def parquet_files(revision):
    files = HfApi().list_repo_files(HF_REPO, repo_type="dataset", revision=revision)
    out = {}
    for ours, (hf_split, _) in SPLITS.items():
        assert hf_split != FORBIDDEN_SPLIT
        out[ours] = sorted(f for f in files if f.startswith(f"data/{hf_split}-") and f.endswith(".parquet"))
        if not out[ours]:
            sys.exit(f"no parquet for split {hf_split} in {HF_REPO}@{revision}")
    return out


def iter_rows(source):
    for batch in pq.ParquetFile(source).iter_batches(batch_size=32,
                                                     columns=["image_id", "image", "width", "height", "objects"]):
        yield from batch.to_pylist()


def open_parquet(fname, revision, cache_dir, limit):
    """Whole file into the HF cache · with --dry-run (limit) only the first row group is read over HTTP."""
    if limit:
        from huggingface_hub import HfFileSystem
        return HfFileSystem().open(f"datasets/{HF_REPO}@{revision}/{fname}", "rb")
    return hf_hub_download(HF_REPO, fname, repo_type="dataset", revision=revision, cache_dir=str(cache_dir))


def objects_of(row):
    """`objects` is stored as a struct of lists (datasets Sequence of dict) · accept a list of structs too."""
    obj = row["objects"] or {}
    if isinstance(obj, list):
        return [(o["bbox"], o["category"]) for o in obj]
    return list(zip(obj.get("bbox") or [], obj.get("category") or []))


def image_ext(data: bytes) -> str:
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    sys.exit("image is neither JPG nor PNG")


def convert_split(ours, files, revision, data_dir, cache_dir, limit=0):
    img_dir, lbl_dir = data_dir / "images" / ours, data_dir / "labels" / ours
    img_dir.mkdir(parents=True, exist_ok=True)
    lbl_dir.mkdir(parents=True, exist_ok=True)
    entries, truth = [], {}
    st = {"raw_categories": Counter(), "boxes": Counter(), "dropped_categories": Counter(), "degenerate": 0,
          "clipped": 0, "sizes": Counter(), "size_mismatch": 0, "status": Counter(), "per_image": []}
    for fname in files:
        if limit and len(entries) >= limit:
            break
        for row in iter_rows(open_parquet(fname, revision, cache_dir, limit)):
            if limit and len(entries) >= limit:
                break
            data = row["image"]["bytes"]
            iid = f"{ours}-{int(row['image_id']):05d}"
            if iid in truth:
                sys.exit(f"duplicate image_id {row['image_id']} in split {ours}")
            with Image.open(io.BytesIO(data)) as im:
                w, h = im.size
            if (w, h) != (row["width"], row["height"]):
                st["size_mismatch"] += 1
            st["sizes"][f"{w}x{h}"] += 1
            (img_dir / f"{iid}{image_ext(data)}").write_bytes(data)
            counts = {c: 0 for c in CLASSES}
            lines = []
            for bbox, cat in objects_of(row):
                st["raw_categories"][int(cat)] += 1
                cls = CATEGORY_TO_CLASS.get(int(cat))
                if cls is None:
                    st["dropped_categories"][int(cat)] += 1
                    continue
                counts[CLASSES[cls]] += 1
                st["boxes"][CLASSES[cls]] += 1
                x, y, bw, bh = (float(v) for v in bbox)  # COCO format: x_min, y_min, width, height (px)
                x1, y1, x2, y2 = max(0.0, x), max(0.0, y), min(float(w), x + bw), min(float(h), y + bh)
                if (x1, y1, x2, y2) != (x, y, x + bw, y + bh):
                    st["clipped"] += 1
                if x2 - x1 < 1 or y2 - y1 < 1:
                    st["degenerate"] += 1  # still counted in truth, no YOLO label
                    continue
                lines.append(f"{cls} {(x1 + x2) / 2 / w:.6f} {(y1 + y2) / 2 / h:.6f} "
                             f"{(x2 - x1) / w:.6f} {(y2 - y1) / h:.6f}")
            (lbl_dir / f"{iid}.txt").write_text("\n".join(lines) + ("\n" if lines else ""))
            truth[iid] = counts
            st["status"][status(counts)] += 1
            st["per_image"].append(sum(counts.values()))
            entries.append({"id": iid, "sha256": sha256_bytes(data)})
    return entries, truth, st


def class_map_json():
    out = {"tag": TAG, "source": HF_REPO, "field": "objects.category", "classes": {}, "category_to_class": {},
           "not_mapped": {"0": CATEGORY_NAMES[0]}}
    for i, name in enumerate(CLASSES):
        cats = sorted(c for c, k in CATEGORY_TO_CLASS.items() if k == i)
        out["classes"][name] = {"train_id": i, "categories": cats,
                                "category_names": [CATEGORY_NAMES[c] for c in cats]}
    out["category_to_class"] = {str(c): CLASSES[k] for c, k in sorted(CATEGORY_TO_CLASS.items())}
    return out


def data_card(revision, splits, stats, dup_within, dup_cross, hidden, limit=0):
    L = [f"# DATA-CARD · RoadCount · {TAG}", ""]
    if limit:
        L += [f"> **DRY-RUN** · {limit} ภาพแรกต่อ split เพื่อซ้อมเท่านั้น ไม่ใช่ไฟล์ส่งงาน", ""]
    L += [f"- แหล่งข้อมูล: [`{HF_REPO}`](https://huggingface.co/datasets/{HF_REPO}) revision `{revision}`",
          "- ใช้เฉพาะ split `train` (ชุดเทรน) และ `validation` (เลือก checkpoint และ `conf_threshold`) · "
          "**ไม่ดาวน์โหลดและไม่ใช้ split `test`**",
          f"- สร้างเมื่อ {utc_now()} ด้วย `ai/train/prepare_data.py` · id = `<split>-<image_id 5 หลัก>` · "
          "sha256 ใน `split.json` คือ sha256 ของไฟล์ภาพเดิม (ไม่ re-encode)", "",
          "## จำนวนภาพและกรอบต่อคลาส", "",
          "| split | ภาพ | car | bus | truck | กรอบรวม | เฉลี่ยคันต่อภาพ | มากสุด | ภาพไม่มีรถ |",
          "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for ours in SPLITS:
        s, n = stats[ours], len(splits[ours])
        tot = sum(s["boxes"].values())
        L.append(f"| {ours} | {n:,} | {s['boxes']['car']:,} | {s['boxes']['bus']:,} | {s['boxes']['truck']:,} | "
                 f"{tot:,} | {tot / max(n, 1):.1f} | {max(s['per_image'], default=0)} | "
                 f"{sum(1 for v in s['per_image'] if v == 0)} |")
    L += ["", "## สถานะจากเฉลย (R1–R3 + G7)", "", "| split | OK | WARN | ALERT |", "|---|---:|---:|---:|"]
    for ours in SPLITS:
        c, n = stats[ours]["status"], len(splits[ours])
        L.append(f"| {ours} | " + " | ".join(f"{c[k]} ({c[k] / max(n, 1) * 100:.1f}%)" for k in ("OK", "WARN", "ALERT"))
                 + " |")
    L += ["", "## แปลง 12 category → 3 คลาส (`class-map.json`)", "",
          "| category | ชื่อเดิม | คลาสที่ใช้ | กรอบใน train | กรอบใน val |", "|---:|---|---|---:|---:|"]
    for cat in sorted(CATEGORY_NAMES):
        cls = CLASSES[CATEGORY_TO_CLASS[cat]] if cat in CATEGORY_TO_CLASS else "ไม่นับ"
        L.append(f"| {cat} | {CATEGORY_NAMES[cat]} | {cls} | {stats['train']['raw_categories'][cat]} | "
                 f"{stats['val']['raw_categories'][cat]} |")
    L += ["", "## ตรวจคุณภาพข้อมูล", ""]
    for ours in SPLITS:
        s = stats[ours]
        L.append(f"- {ours}: ขนาดภาพ {dict(s['sizes'])} · กรอบที่ถูกตัดขอบภาพ {s['clipped']} · "
                 f"กรอบเล็กกว่า 1 px (นับในเฉลยแต่ไม่เขียน label) {s['degenerate']} · "
                 f"category ที่ไม่อยู่ใน map {dict(s['dropped_categories']) or 0} · "
                 f"width/height ไม่ตรงคอลัมน์ {s['size_mismatch']}")
    L.append(f"- ภาพ sha256 ซ้ำภายใน split เดียวกัน: train {dup_within['train']} · val {dup_within['val']} · "
             f"ซ้ำข้าม train↔val: {dup_cross}")
    if hidden is not None:
        L.append(f"- เทียบ sha256 กับชุดวัดผลลับ (`manifest.csv` {hidden['n']} รายการ): ซ้ำ {hidden['overlap']} รายการ")
    else:
        L.append("- ยังไม่ได้เทียบกับชุดวัดผลลับ (รันซ้ำด้วย `--hidden-manifest` เมื่อได้ `manifest.csv`)")
    L += ["", "## ไฟล์", "", "- `split.json` · `class-map.json` · `DATA-CARD.md` (โฟลเดอร์นี้)",
          "- `data.yaml` · `truth.json` · `images/` · `labels/` ใน data dir (ไม่ commit)", ""]
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", type=Path)
    ap.add_argument("--results", type=Path)
    ap.add_argument("--revision", default=HF_REVISION)
    ap.add_argument("--hidden-manifest", type=Path, help="hidden_eval/manifest.csv (id,sha256) for the K6 check")
    ap.add_argument("--dry-run", action="store_true", help="first 32 rows per split into ~/hw/dryrun (rehearsal)")
    args = ap.parse_args()
    limit = 32 if args.dry_run else 0
    data_dir = args.data_dir or (DRY_DIR / "source" if limit else DATA_DIR)
    results = args.results or (DRY_DIR / "train" if limit else RESULTS_TRAIN)
    data_dir, results = data_dir.expanduser().resolve(), results.expanduser()
    results.mkdir(parents=True, exist_ok=True)

    files = parquet_files(args.revision)
    print(f"[prepare] {HF_REPO}@{args.revision[:12]} files: {files}", flush=True)
    splits, truth, stats = {}, {}, {}
    for ours, (hf_split, expected) in SPLITS.items():
        splits[ours], truth[ours], stats[ours] = convert_split(ours, files[ours], args.revision, data_dir,
                                                               data_dir / "hf_cache", limit)
        print(f"[prepare] {ours}: {len(splits[ours])} images · boxes {dict(stats[ours]['boxes'])}", flush=True)
        if len(splits[ours]) != (limit or expected):
            sys.exit(f"{ours}: {len(splits[ours])} images, PROBLEM.md requires {expected}")

    sha = {k: [e["sha256"] for e in v] for k, v in splits.items()}
    dup_within = {k: len(v) - len(set(v)) for k, v in sha.items()}
    dup_cross = len(set(sha["train"]) & set(sha["val"]))
    hidden = None
    if args.hidden_manifest:
        with open(args.hidden_manifest, newline="") as f:
            hidden_sha = {r["sha256"].strip().lower() for r in csv.DictReader(f)}
        overlap = hidden_sha & (set(sha["train"]) | set(sha["val"]))
        hidden = {"n": len(hidden_sha), "overlap": len(overlap)}
        if overlap:
            print(f"[prepare] WARNING K6: {len(overlap)} hidden-set images found in train/val", flush=True)

    data_yaml = {"path": str(data_dir), "train": "images/train", "val": "images/val",
                 "names": {i: n for i, n in enumerate(CLASSES)}}
    (data_dir / "data.yaml").write_text(yaml.safe_dump(data_yaml, sort_keys=False))
    write_json(data_dir / "truth.json", truth)
    write_json(results / "class-map.json", class_map_json())
    write_json(results / "split.json", {"train": splits["train"], "val": splits["val"]})
    (results / "DATA-CARD.md").write_text(data_card(args.revision, splits, stats, dup_within, dup_cross, hidden,
                                                    limit), encoding="utf-8")
    print(f"[prepare] done · data.yaml {data_dir / 'data.yaml'} · results {results}", flush=True)


if __name__ == "__main__":
    main()
