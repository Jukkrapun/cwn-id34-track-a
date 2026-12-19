"""Choose the checkpoint by the main metric (status_agreement) on validation, not by Ultralytics fitness.

Run 1 kept `best.pt` = best fitness (0.1*mAP50 + 0.9*mAP50-95), but the graded metric is status_agreement.
train.py saves every epoch (save_period=1); this module scores candidates on the 458 validation images only
(never the hidden set) and returns the winner. Each candidate gets its own conf_threshold sweep, so the
comparison is between the best each checkpoint can do.

    candidates  = fitness best.pt first, then epoch checkpoints from the last epoch backwards
    key         = eval_val.pick order: max status_agreement -> min mean WAPE -> conf closest to 0.25;
                  ties keep the earlier-evaluated candidate (fitness best.pt wins a tie)
    deadline    = stop scoring when time.time() > deadline (the train phase must end <= 60 min)
    writes      = checkpoint-sweep.json (every candidate scored, with its best conf row)
"""
import re
import time
from pathlib import Path

from rc_common import CLASSES, TAG, write_json


def mean_wape(row):
    v = [row[f"wape_{c}"] for c in CLASSES if row[f"wape_{c}"] is not None]
    return sum(v) / len(v) if v else 0.0


def rank_key(row):
    return (row["status_agreement"], -mean_wape(row), -abs(row["conf_threshold"] - 0.25))


def candidates(weights_dir, fitness_best, min_epoch):
    """[(label, path, epoch_1based)] · Ultralytics names epoch checkpoints epoch{0-based}.pt."""
    out = [("fitness_best", fitness_best, None)] if fitness_best.exists() else []
    eps = []
    for p in weights_dir.glob("epoch*.pt"):
        m = re.fullmatch(r"epoch(\d+)\.pt", p.name)
        if m and int(m.group(1)) + 1 >= min_epoch:
            eps.append((int(m.group(1)) + 1, p))
    out += [(f"epoch{e}", p, e) for e, p in sorted(eps, reverse=True)]
    return out


def select(weights_dir, fitness_best, data_yaml, results, imgsz, device, deadline, min_epoch=1):
    """Returns (path, label, row) of the winner, or (fitness_best, 'fitness_best', None) if nothing was scored."""
    import eval_val as E

    images, root = E.val_images(data_yaml)
    truth = E.load_truth(root, [p.stem for p in images])
    scored, best = [], None
    t0 = time.time()
    for label, path, epoch in candidates(Path(weights_dir), Path(fitness_best), min_epoch):
        if time.time() > deadline:
            print(f"[ckpt] deadline reached, {len(scored)} candidates scored", flush=True)
            break
        t = time.time()
        preds = E.predict_local(path, images, imgsz, device, "trained", None)
        row = E.pick(E.sweep_table({i: v[0] for i, v in preds.items()}, truth))
        rec = {"candidate": label, "epoch": epoch, "file": path.name, **row, "seconds": round(time.time() - t, 1)}
        scored.append(rec)
        if best is None or rank_key(row) > rank_key(best[2]):
            best = (path, label, row)
        print(f"[ckpt] {label:>13} status_agreement={row['status_agreement']} conf={row['conf_threshold']} "
              f"({rec['seconds']}s)", flush=True)
    if best is None:
        return Path(fitness_best), "fitness_best", None
    write_json(Path(results) / "checkpoint-sweep.json", {
        "tag": TAG, "split": "val", "n": len(truth), "imgsz": imgsz,
        "criterion": "max status_agreement (own conf sweep) -> min mean WAPE -> conf closest to 0.25",
        "selected": best[1], "selected_row": best[2], "candidates": scored,
        "seconds": round(time.time() - t0, 1)})
    print(f"[ckpt] selected {best[1]} status_agreement={best[2]['status_agreement']}", flush=True)
    return best
