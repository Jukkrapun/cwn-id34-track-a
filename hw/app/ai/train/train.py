"""M2 · phase `train`: fine-tune yolo11s.pt (COCO) to car/bus/truck on Francesco/vehicles-q0x2v.

    echo train > ~/hw/PHASE
    python3 ai/train/train.py                  # GPU 0 · ~/hw/results/train/ is written while it runs
    python3 ai/train/train.py --dry-run        # rehearsal: 1 epoch · 32 train + 32 val images · CPU
                                               # -> ~/hw/dryrun/ (never touches ~/hw/results)
    python3 ai/train/train.py --resume         # connection lost: continue from last.pt, logs are appended

Stops on `--epochs` (no Ultralytics `time=`, which ignores epochs) or earlier when the next epoch would end
after `--budget-min` (55) minutes counted from the first start, so the whole `train` phase stays <= 60 min.

Writes into --results (default ~/hw/results/train/)
    train-log.csv     1 line per optimizer step (counted on trainer.optimizer_step, nbs = batch so 1 step = 1 batch):
                      tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb (train_loss = box + cls + dfl of that step)
    val-log.csv       1 line per epoch: tag,ts_utc,epoch,step,val_loss,val_metric (val_metric = mAP50 on validation)
    train-config.json tag · base_model · method · seed · epochs · batch_size · learning_rate · image_size (+ imgsz) · gpus ·
                      conf_threshold (eval_val.select on validation) · selected_checkpoint (best fitness on validation)
    curves.png        train loss per step · val loss · val mAP50 per epoch (redrawn every epoch)
    model-card.json   tag · base_model · train_seconds · best_epoch · files [{name, sha256, bytes}] of Release assets
    weights/best.pt   the Release asset (copied after Ultralytics strips the optimizer)
"""
import argparse
import csv
import os
import random
import shutil
import sys
import time
from datetime import datetime
from pathlib import Path

from rc_common import (BASE_MODEL, BASE_WEIGHTS, DATA_DIR, DRY_DIR, RESULTS_TRAIN, RUNS_DIR, SEED, TAG, read_json,
                       sha256_file, use_weights_dir, utc_now, write_json)

TRAIN_COLS = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_COLS = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]
CALLBACKS = ("on_train_start", "on_train_epoch_start", "on_train_batch_end", "on_fit_epoch_end")
DRY_N = 32


def seed_everything(seed):
    os.environ["PYTHONHASHSEED"] = str(seed)
    random.seed(seed)
    import numpy as np
    import torch
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


def dry_run_data(data_yaml, out_dir):
    """Subset of the prepared data (first 32 train / 32 val ids) linked into out_dir."""
    import yaml
    cfg = yaml.safe_load(Path(data_yaml).read_text())
    src = Path(cfg["path"])
    shutil.rmtree(out_dir, ignore_errors=True)
    for split in ("train", "val"):
        imgs = sorted((src / cfg[split]).iterdir())[:DRY_N]
        for sub, items in (("images", imgs), ("labels", [src / "labels" / split / (p.stem + ".txt") for p in imgs])):
            d = out_dir / sub / split
            d.mkdir(parents=True, exist_ok=True)
            for p in items:
                try:
                    (d / p.name).symlink_to(p)
                except OSError:  # Windows without symlink privilege (local rehearsal)
                    shutil.copy2(p, d / p.name)
    truth = read_json(src / "truth.json")
    if truth:
        keep = {s: {p.stem: truth[s][p.stem] for p in (out_dir / "images" / s).iterdir()} for s in ("train", "val")}
        write_json(out_dir / "truth.json", keep)
    sub_yaml = out_dir / "data.yaml"
    sub_yaml.write_text(yaml.safe_dump({"path": str(out_dir), "train": "images/train", "val": "images/val",
                                        "names": cfg["names"]}, sort_keys=False))
    return sub_yaml


class CsvLog:
    def __init__(self, path, cols):
        new = not path.exists() or path.stat().st_size == 0
        self.f = open(path, "a", newline="", buffering=1)
        self.w = csv.DictWriter(self.f, fieldnames=cols)
        if new:
            self.w.writeheader()

    def row(self, **kw):
        self.w.writerow({"tag": TAG, "ts_utc": utc_now(), **kw})
        self.f.flush()


def last_value(path, col, default=0):
    if not path.exists():
        return default
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    return int(float(rows[-1][col])) if rows else default


def keep_epochs(path, cols, max_epoch):
    """--resume restarts at the epoch after last.pt: drop the lines of the epoch that was cut off."""
    if not path.exists():
        return
    with open(path, newline="") as f:
        rows = [r for r in csv.DictReader(f) if int(r["epoch"]) <= max_epoch]
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    os.replace(tmp, path)


def loss_sum(items):
    """trainer.loss_items is a dict {box_loss, cls_loss, dfl_loss} in Ultralytics 8.4 and a tensor before."""
    if items is None:
        return None
    vals = items.values() if isinstance(items, dict) else [items.sum()]
    return sum(float(v) for v in vals)


def plot_curves(results):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    with open(results / "train-log.csv", newline="") as f:
        tr = list(csv.DictReader(f))
    with open(results / "val-log.csv", newline="") as f:
        va = list(csv.DictReader(f))
    if not tr:
        return
    step = [int(r["step"]) for r in tr]
    loss = [float(r["train_loss"]) for r in tr]
    k = max(1, len(loss) // 50)
    smooth = [sum(loss[max(0, i - k + 1):i + 1]) / len(loss[max(0, i - k + 1):i + 1]) for i in range(len(loss))]
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(13, 4.5))
    a1.plot(step, loss, color="#9db4d6", lw=0.6, label="train loss (step)")
    a1.plot(step, smooth, color="#1f5fbf", lw=1.6, label=f"train loss (mean of {k})")
    if va:
        a1.plot([int(r["step"]) for r in va], [float(r["val_loss"]) for r in va], "o-", color="#e8710a",
                lw=1.6, ms=3, label="val loss (epoch)")
        a2.plot([int(r["epoch"]) for r in va], [float(r["val_metric"]) for r in va], "o-", color="#1f5fbf",
                lw=1.6, ms=3, label="val mAP50")
    a1.set_xlabel("optimizer step")
    a1.set_ylabel("box + cls + dfl loss")
    a1.set_title("Loss")
    a1.grid(alpha=0.3)
    a1.legend()
    a2.set_xlabel("epoch")
    a2.set_ylabel("mAP50 (validation)")
    a2.set_ylim(0, 1)
    a2.set_title("Validation mAP50")
    a2.grid(alpha=0.3)
    a2.legend()
    fig.suptitle(f"RoadCount YOLO11s fine-tune · {TAG} · {utc_now()}", fontsize=10)
    fig.tight_layout()
    tmp = results / "curves.png.tmp"
    fig.savefig(tmp, dpi=120, format="png")
    plt.close(fig)
    os.replace(tmp, results / "curves.png")


class Monitor:
    """Ultralytics callbacks: CSV line every optimizer step / epoch, best epoch, 55-minute guard."""

    def __init__(self, results, state_path, t0, budget_s, device):
        self.results, self.state_path, self.t0, self.budget_s = results, state_path, t0, budget_s
        state = read_json(state_path, {}) or {}
        self.best_epoch = state.get("best_epoch")
        self.prior_s, self.t_run = float(state.get("train_seconds", 0.0)), time.time()  # seconds before --resume
        self.step = last_value(results / "train-log.csv", "step")
        self.train_log = CsvLog(results / "train-log.csv", TRAIN_COLS)
        self.val_log = CsvLog(results / "val-log.csv", VAL_COLS)
        self.epoch_secs, self.t_epoch = [], None
        self.stopped_by_budget = False
        self.cuda = str(device) != "cpu"
        self.losses, self.stepped = [], False  # batch losses since the last optimizer step
        self.in_epoch = False  # False when final_eval() re-runs on_fit_epoch_end for best.pt
        self.best_map50 = state.get("best_map50")

    def train_seconds(self, now=None):
        return self.prior_s + (now or time.time()) - self.t_run

    def save_state(self, now=None):
        write_json(self.state_path, {"best_epoch": self.best_epoch, "best_map50": self.best_map50, "step": self.step,
                                     "train_seconds": round(self.train_seconds(now), 1)})

    def on_train_start(self, trainer):
        if trainer.accumulate != 1:
            print(f"[train] WARNING accumulate={trainer.accumulate}: 1 train-log line per optimizer step", flush=True)
        step_fn = trainer.optimizer_step

        def optimizer_step():  # the trainer calls self.optimizer_step(): count the real optimizer steps
            step_fn()
            self.stepped = True

        trainer.optimizer_step = optimizer_step
        self.t_epoch = time.time()

    def on_train_epoch_start(self, trainer):
        self.losses, self.stepped = [], False

    def on_train_batch_end(self, trainer):
        import torch
        self.in_epoch = True
        loss = loss_sum(trainer.loss_items)
        if loss is not None:
            self.losses.append(loss)
        if not self.stepped:
            return
        self.stepped = False
        self.step += 1
        loss = sum(self.losses) / len(self.losses) if self.losses else float("nan")
        self.losses = []
        groups = trainer.optimizer.param_groups
        weight = [g for g in groups if g.get("param_group") == "weight"]
        lr = (weight or [max(groups, key=lambda g: g.get("weight_decay", 0))])[0]["lr"]  # the conv-weight group
        mem = torch.cuda.memory_reserved() / 2 ** 20 if self.cuda and torch.cuda.is_available() else 0.0
        self.train_log.row(step=self.step, epoch=trainer.epoch + 1, train_loss=f"{loss:.5f}", lr=f"{lr:.6g}",
                           gpu_mem_mb=f"{mem:.0f}")

    def on_fit_epoch_end(self, trainer):
        m = trainer.metrics or {}
        if not self.in_epoch:  # final_eval(): validation of best.pt logged as epoch + 1, not a training epoch
            self.best_map50 = round(float(m.get("metrics/mAP50(B)", 0.0)), 5)
            print(f"[train] best.pt on validation: mAP50={self.best_map50}", flush=True)
            return
        self.in_epoch = False
        epoch = trainer.epoch + 1
        val_loss = sum(float(v) for k, v in m.items() if k.startswith("val/"))  # box + cls + dfl
        map50 = float(m.get("metrics/mAP50(B)", 0.0))
        self.val_log.row(epoch=epoch, step=self.step, val_loss=f"{val_loss:.5f}", val_metric=f"{map50:.5f}")
        if trainer.fitness is not None and trainer.best_fitness is not None and trainer.fitness >= trainer.best_fitness:
            self.best_epoch = epoch
        now = time.time()
        self.save_state(now)
        self.epoch_secs.append(now - self.t_epoch)
        self.t_epoch = now
        elapsed = now - self.t0
        next_epoch = max(self.epoch_secs[-3:]) * 1.15
        if elapsed + next_epoch > self.budget_s and epoch < trainer.epochs:
            trainer.stop = True
            self.stopped_by_budget = True
        try:
            plot_curves(self.results)
        except Exception as e:  # a plot must never stop training
            print(f"[train] curves.png skipped: {e}", flush=True)
        print(f"[progress] epoch {epoch}/{trainer.epochs} step {self.step} val_loss={val_loss:.4f} "
              f"mAP50={map50:.4f} best_epoch={self.best_epoch} elapsed={elapsed / 60:.1f}min"
              + (" -> stop (55-minute guard)" if self.stopped_by_budget else ""), flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, help="data.yaml of prepare_data.py (default ~/hw/data/vehicles/data.yaml)")
    ap.add_argument("--results", type=Path)
    ap.add_argument("--runs", type=Path)
    ap.add_argument("--name", default="roadcount_yolo11s")
    ap.add_argument("--epochs", type=int, default=60)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--optimizer", default="AdamW")
    ap.add_argument("--lr0", type=float, default=0.001)
    ap.add_argument("--patience", type=int, default=20)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--cache", default="false", choices=["false", "ram", "disk"])
    ap.add_argument("--device", default="0")
    ap.add_argument("--budget-min", type=float, default=55.0)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-select-conf", action="store_true", help="skip eval_val.select at the end")
    ap.add_argument("--save-period", type=int, default=1, help="keep epoch checkpoints for --select-checkpoint status")
    ap.add_argument("--select-checkpoint", default="status", choices=["status", "fitness"],
                    help="status: highest status_agreement on validation (select_ckpt.py) · fitness: Ultralytics best.pt")
    ap.add_argument("--select-min-epoch", type=int, default=10, help="ignore epoch checkpoints before this epoch")
    ap.add_argument("--select-deadline-min", type=float,
                    help="stop scoring checkpoints this many minutes after the first start (default budget + 4)")
    args = ap.parse_args()

    t0 = time.time()
    data = args.data or DATA_DIR / "data.yaml"
    if args.dry_run and not args.data and not data.exists():
        data = DRY_DIR / "source" / "data.yaml"  # prepare_data.py --dry-run
    data = data.expanduser().resolve()
    if args.dry_run:
        if not data.exists():
            sys.exit(f"missing {data}: run ai/train/prepare_data.py [--dry-run] first")
        args.epochs, args.device, args.workers, args.batch = 1, "cpu", 2, min(args.batch, 8)
        results, runs = (args.results or DRY_DIR / "train").expanduser(), (args.runs or DRY_DIR / "runs").expanduser()
        data = dry_run_data(data, DRY_DIR / "data")
    else:
        results, runs = (args.results or RESULTS_TRAIN).expanduser(), (args.runs or RUNS_DIR).expanduser()
    results, runs = results.resolve(), runs.resolve()
    if not data.exists():
        sys.exit(f"missing {data}: run ai/train/prepare_data.py first (phase setup)")
    results.mkdir(parents=True, exist_ok=True)
    run_dir = runs / args.name
    state_path = run_dir / "b09_state.json"
    last = run_dir / "weights" / "last.pt"

    use_weights_dir()
    import torch
    import ultralytics
    from ultralytics import YOLO

    cfg_path = results / "train-config.json"
    if args.resume:
        if not last.exists():
            sys.exit(f"--resume: {last} not found")
        cfg = read_json(cfg_path, {}) or {}
        started = cfg.get("started_utc")
        if started:  # the 55-minute budget counts from the first start
            t0 = datetime.fromisoformat(started.replace("Z", "+00:00")).timestamp()
        done = last_value(results / "val-log.csv", "epoch")
        keep_epochs(results / "train-log.csv", TRAIN_COLS, done)
        keep_epochs(results / "val-log.csv", VAL_COLS, done)
    else:
        for f in ("train-log.csv", "val-log.csv", "curves.png", "model-card.json", "conf-sweep.json",
                  "checkpoint-sweep.json"):
            (results / f).unlink(missing_ok=True)
        shutil.rmtree(run_dir, ignore_errors=True)
        gpu = torch.cuda.get_device_name(int(args.device.split(",")[0])) if args.device != "cpu" else "cpu"
        cfg = {"tag": TAG, "base_model": BASE_MODEL, "method": "finetune", "seed": SEED, "epochs": args.epochs,
               "batch_size": args.batch, "learning_rate": args.lr0, "optimizer": args.optimizer,
               "image_size": args.imgsz, "imgsz": args.imgsz, "gpus": 1, "device": args.device, "gpu_name": gpu,
               "conf_threshold": None, "selected_checkpoint": None, "classes": ["car", "bus", "truck"],
               "data": str(data), "patience": args.patience, "nbs": args.batch,
               "time_budget_min": args.budget_min, "dry_run": args.dry_run,
               "ultralytics": ultralytics.__version__, "torch": torch.__version__, "started_utc": utc_now()}
        write_json(cfg_path, cfg)

    seed_everything(SEED)
    mon = Monitor(results, state_path, t0, args.budget_min * 60, args.device)
    if args.resume:
        print(f"[train] resuming from {last}", flush=True)
        model = YOLO(str(last))
        for ev in CALLBACKS:
            model.add_callback(ev, getattr(mon, ev))
        model.train(resume=True)
    else:
        model = YOLO(str(BASE_WEIGHTS))  # COCO-pretrained, downloaded on first use
        for ev in CALLBACKS:
            model.add_callback(ev, getattr(mon, ev))
        # nbs = batch -> accumulate = 1: every batch is exactly one optimizer step
        model.train(data=str(data), epochs=args.epochs, imgsz=args.imgsz, batch=args.batch, nbs=args.batch,
                    optimizer=args.optimizer, lr0=args.lr0, seed=SEED, deterministic=True, patience=args.patience,
                    workers=args.workers, cache=False if args.cache == "false" else args.cache, device=args.device,
                    project=str(runs), name=args.name, exist_ok=True, val=True, plots=not args.dry_run,
                    save_period=args.save_period)
    train_seconds = mon.train_seconds()
    trainer = model.trainer
    save_dir = Path(trainer.save_dir) if trainer is not None else run_dir
    best = save_dir / "weights" / "best.pt"
    if not best.exists():
        best = save_dir / "weights" / "last.pt"
    wdir = results / "weights"
    wdir.mkdir(exist_ok=True)
    chosen, chosen_label, chosen_row = best, "fitness_best", None
    if args.select_checkpoint == "status":
        try:
            import select_ckpt
            deadline_min = args.select_deadline_min if args.select_deadline_min is not None else args.budget_min + 4
            chosen, chosen_label, chosen_row = select_ckpt.select(
                save_dir / "weights", best, data, results, args.imgsz, args.device, t0 + deadline_min * 60,
                min_epoch=1 if args.dry_run else args.select_min_epoch)
        except Exception as e:  # never lose the run: fall back to the fitness best.pt
            print(f"[train] checkpoint selection failed ({e}); using fitness best.pt", flush=True)
            chosen, chosen_label, chosen_row = best, "fitness_best", None
    if chosen_label == "fitness_best":
        shutil.copy2(best, wdir / "best.pt")
    else:  # epoch checkpoints still carry the optimizer: strip it like Ultralytics does for best.pt
        from ultralytics.utils.torch_utils import strip_optimizer
        strip_optimizer(chosen, str(wdir / "best.pt"))
    epochs_done = last_value(results / "val-log.csv", "epoch")
    mon.save_state()

    cfg = read_json(cfg_path, {}) or {}
    cfg.update({"epochs_completed": epochs_done, "stopped_by_time_guard": mon.stopped_by_budget,
                "selected_checkpoint": (
                    f"weights/best.pt = {chosen_label} · highest status_agreement on validation "
                    f"({chosen_row['status_agreement']}) · checkpoint-sweep.json" if chosen_row else
                    f"weights/best.pt (epoch {mon.best_epoch}, best Ultralytics fitness 0.1*mAP50 + 0.9*mAP50-95 "
                    f"on validation)"),
                "checkpoint_selection": args.select_checkpoint,
                "best_epoch": mon.best_epoch, "finished_utc": utc_now(), "train_seconds": round(train_seconds, 1)})
    write_json(cfg_path, cfg)
    try:
        plot_curves(results)
    except Exception as e:
        print(f"[train] curves.png skipped: {e}", flush=True)

    if not args.no_select_conf:
        try:
            from eval_val import select
            select(wdir / "best.pt", data, results, args.imgsz, args.device)
        except Exception as e:
            print(f"[train] conf_threshold not selected ({e}); run: python3 ai/train/eval_val.py select", flush=True)

    files = [{"name": p.name, "sha256": sha256_file(p), "bytes": p.stat().st_size} for p in sorted(wdir.glob("*.pt"))]
    write_json(results / "model-card.json", {
        "tag": TAG, "base_model": BASE_MODEL, "train_seconds": round(train_seconds, 1), "best_epoch": mon.best_epoch,
        "selected_checkpoint": chosen_label,
        "files": files, "best_val_mAP50": mon.best_map50, "method": "finetune", "seed": SEED, "image_size": args.imgsz,
        "conf_threshold": (read_json(cfg_path, {}) or {}).get("conf_threshold"),
        "classes": ["car", "bus", "truck"], "epochs_completed": epochs_done})
    print(f"[done] {epochs_done} epochs · best_epoch {mon.best_epoch} · train {train_seconds / 60:.1f} min · "
          f"whole script {(time.time() - t0) / 60:.1f} min · best.pt sha256 {files[0]['sha256'][:12]} -> {results}",
          flush=True)


if __name__ == "__main__":
    main()
