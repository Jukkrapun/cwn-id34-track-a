#!/usr/bin/env bash
# Runs the whole `train` phase on the rented machine and leaves it on time (K5: train phase <= 60 min).
#   echo train  ->  train.py (budget guard)  ->  echo eval   (automatic, no operator step)
# A watchdog switches PHASE to `eval` at WATCHDOG_MIN (default 58) minutes if train.py is still running
# or hung, so the phase can never stay open the way it did in run 1 (115 min).
#   usage: bash ai/train/run_train.sh [extra train.py args, e.g. --imgsz 960]
#   log:   ~/train.log · result line TRAIN_OK / TRAIN_FAILED in ~/run_train.status
set -uo pipefail

HW=${HW_HOME:-$HOME/hw}
APP=$(cd "$(dirname "$0")/../.." && pwd)
PHASE_FILE=$HW/PHASE
STATUS=$HOME/run_train.status
WATCHDOG_MIN=${WATCHDOG_MIN:-58}

[[ $(cat "$PHASE_FILE" 2>/dev/null) == setup ]] || { echo "PHASE must be setup before training" >&2; exit 1; }

echo train > "$PHASE_FILE"
date -u +%FT%TZ > "$HOME/train.start"
: > "$STATUS"

(   # watchdog: only acts if the phase is still `train`
    sleep $((WATCHDOG_MIN * 60))
    if [[ $(cat "$PHASE_FILE") == train ]]; then
        echo eval > "$PHASE_FILE"
        echo "WATCHDOG switched PHASE to eval at $(date -u +%FT%TZ)" >> "$STATUS"
    fi
) </dev/null >/dev/null 2>&1 &
watchdog=$!

cd "$APP"
if python3 ai/train/train.py --budget-min "${BUDGET_MIN:-50}" --cache ram "$@" 2>&1 | tee "$HOME/train.log"; then
    [[ $(cat "$PHASE_FILE") == train ]] && echo eval > "$PHASE_FILE"
    echo "TRAIN_OK $(date -u +%FT%TZ)" >> "$STATUS"
else
    # leave PHASE as `train` so a fix + rerun (budget continues from the first start) stays inside the
    # same phase; the watchdog still closes it at WATCHDOG_MIN
    echo "TRAIN_FAILED $(date -u +%FT%TZ)" >> "$STATUS"
fi
date -u +%FT%TZ > "$HOME/train.end"
grep -q TRAIN_OK "$STATUS" && kill "$watchdog" 2>/dev/null
exit 0
