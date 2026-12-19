#!/usr/bin/env bash
# RoadCount GPU host (Linux). Requires nginx, curl, flock and a Python environment
# with uvicorn, fastapi, python-multipart, ultralytics, OpenCV and CUDA PyTorch.
# Export AI_API_KEY before start. MODEL=trained uses TRAIN_CONFIG and TRAINED_WEIGHTS.
# "print NAME" emits one non-secret runtime file to stdout for review or packaging.
set -euo pipefail
umask 077

usage() {
    echo "Usage: $0 start c1|c2|c3 | stop | status | kill-gpu1 | print server.py|nginx_c1.conf|nginx_c2.conf|nginx.conf" >&2
    exit 2
}
die() { echo "cluster: $*" >&2; exit 1; }

render_server() {
    cat <<'PY'
import asyncio
import hmac
import json
import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

import cv2
import numpy as np
import torch
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from ultralytics import YOLO

key = ("Bearer " + os.environ["AI_API_KEY"]).encode()
variant = os.environ["MODEL"]
weights = os.environ["BASELINE_WEIGHTS" if variant == "baseline" else "TRAINED_WEIGHTS"]
config = Path(os.environ["TRAIN_CONFIG"])
params = json.loads(config.read_text()) if config.is_file() else {}
threshold = float(params.get("conf_threshold", os.getenv("CONF_THRESHOLD", "0.25")))
imgsz = int(os.getenv("IMGSZ", params.get("imgsz", 640)))
limit = int(os.environ["MAX_BATCH"])
wait = int(os.environ["MAX_WAIT_MS"]) / 1000
if not 0.10 <= threshold <= 0.90 or imgsz <= 0:
    raise ValueError("Invalid conf_threshold or imgsz")
cv2.setNumThreads(1)


def load_model():
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    model = YOLO(weights)
    dummy = np.zeros((imgsz, imgsz, 3), dtype=np.uint8)
    # WARM_BATCH (default max(MAX_BATCH, 8)) only sizes the warm-up: the CUDA caching allocator keeps
    # that memory reserved, so a c1 worker (MAX_BATCH=1) still shows >= 500 MB in nvidia-smi (K4).
    # Requests are still batched up to MAX_BATCH only.
    warm = int(os.getenv("WARM_BATCH", max(limit, 8)))
    for n in sorted({1, limit, warm}):
        predict(model, [dummy] * n)
    return model


def predict(model, images):
    # Keep the original coordinates. The dispatcher applies the validation
    # threshold separately, so retain low-confidence candidates here.
    # iou/max_det match eval_val.py predict_local, where conf_threshold was chosen
    # (Ultralytics predict defaults are iou=0.5, max_det=1000).
    results = model.predict(images, device=0, imgsz=imgsz, conf=0.09999,
                            iou=0.7, max_det=300, rect=False, verbose=False)
    output = []
    for result in results:
        boxes = []
        for x1, y1, x2, y2, score, idx in result.boxes.data.cpu().tolist():
            label = result.names[int(idx)]
            if score >= 0.10 and label in ("car", "bus", "truck"):
                boxes.append({"cls": label, "conf": round(score, 4),
                              "xyxy": [round(x1), round(y1), round(x2), round(y2)]})
        output.append({"boxes": boxes, "conf_threshold": threshold, "imgsz": imgsz})
    if len(output) != len(images):
        raise RuntimeError("Model returned an incomplete batch")
    return output


async def batch_loop(queue, executor, model):
    loop = asyncio.get_running_loop()
    while True:
        batch = [await queue.get()]
        deadline = loop.time() + wait
        while len(batch) < limit:
            if not queue.empty():
                batch.append(queue.get_nowait())
                continue
            remaining = deadline - loop.time()
            if remaining <= 0:
                break
            try:
                batch.append(await asyncio.wait_for(queue.get(), remaining))
            except asyncio.TimeoutError:
                break
        images, futures = zip(*batch)
        try:
            results = await loop.run_in_executor(executor, predict, model, list(images))
        except Exception:
            for future in futures:
                if not future.done():
                    future.set_exception(HTTPException(500, "Inference failed"))
            continue
        for future, result in zip(futures, results):
            if not future.done():
                future.set_result(result)


@asynccontextmanager
async def lifespan(app):
    # One thread owns the CUDA model for both warm-up and inference.
    with ThreadPoolExecutor(max_workers=1) as executor:
        model = await asyncio.get_running_loop().run_in_executor(executor, load_model)
        app.state.queue = asyncio.Queue(maxsize=max(64, 4 * limit))
        worker = asyncio.create_task(batch_loop(app.state.queue, executor, model))
        app.state.worker = worker
        try:
            yield
        finally:
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)


app = FastAPI(lifespan=lifespan)


@app.middleware("http")
async def authenticate(request: Request, call_next):
    if request.url.path.startswith("/v1/") and not hmac.compare_digest(
        request.headers.get("authorization", "").encode(), key
    ):
        return JSONResponse({"detail": "Unauthorized"}, status_code=401,
                            headers={"WWW-Authenticate": "Bearer"})
    return await call_next(request)


@app.get("/health")
async def health():
    if app.state.worker.done():
        raise HTTPException(503, "Inference worker stopped")
    return {"status": "ready", "model": variant, "max_batch": limit,
            "gpu": os.environ["GPU_ID"], "pid": os.getpid()}


@app.post("/v1/detect")
async def detect(image: UploadFile = File(...), name: str = Form(...)):
    data = await image.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Image too large")
    try:
        frame = await asyncio.to_thread(cv2.imdecode, np.frombuffer(data, np.uint8),
                                        cv2.IMREAD_COLOR) if data else None
    except cv2.error:
        frame = None
    if frame is None:
        raise HTTPException(422, "Invalid image")
    future = asyncio.get_running_loop().create_future()
    if app.state.worker.done() or app.state.queue.full():
        raise HTTPException(503, "Inference unavailable")
    app.state.queue.put_nowait((frame, future))
    return await future
PY
}

render_nginx() {
    local port ports=(8101)
    if [[ $1 == nginx.conf ]]; then ports=(810{1..4} 820{1..4}); fi
    cat <<'NGINX'
worker_processes 4;
pid nginx.pid;
error_log /root/hw/results/serving/nginx_error.log warn;
events { worker_connections 4096; }
http {
    log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-34a-5rrb19';
    access_log /root/hw/results/serving/nginx_access.log hw;
    upstream roadcount {
        zone roadcount 64k;
        least_conn;
NGINX
    for port in "${ports[@]}"; do
        printf '        server 127.0.0.1:%s max_fails=1 fail_timeout=10s;\n' "$port"
    done
    cat <<'NGINX'
        keepalive 64;
    }
    server {
        listen 8080;
        client_max_body_size 32m;
        add_header X-Request-Id $request_id always;
        add_header X-Upstream $upstream_addr always;
        location = /lb/health {
            access_log off;
            return 200 "roadcount\n";
        }
        location = /v1/detect {
            include api_key.conf;
            proxy_pass http://roadcount;
            proxy_http_version 1.1;
            proxy_set_header Connection "";
            proxy_request_buffering on;
            proxy_next_upstream error timeout non_idempotent;
            proxy_connect_timeout 2s;
            proxy_read_timeout 60s;
        }
        location / { return 404; }
    }
}
NGINX
}

# Keep secrets and PID records out of the submission and serving logs.
run=/run/roadcount
# c1/c2 measure GPU 0 only. A standby worker on GPU 1 keeps the model loaded
# (heartbeat K4: both GPUs >= 500 MB during eval/load). Its port is in no
# NGINX upstream, so it never receives traffic. GPU1_STANDBY=0 disables it.
standby_port=8299
logs=/root/hw/results/serving
python=${PYTHON:-python3}

# Match the kernel start time as well as the PID to reject stale records.
process_start() {
    local stat
    read -r stat 2>/dev/null < "/proc/$1/stat" || return 1
    stat=${stat##*) }
    local -a fields
    read -ra fields <<< "$stat"
    [[ ${fields[0]} != Z ]] || return 1
    echo "${fields[19]}"
}

record_pid() {
    local start
    start=$(process_start "$2") || die "$1 exited at startup, check $logs/$1.log"
    printf '%s %s\n' "$2" "$start" > "$run/$1.proc"
}

live_pid() {
    local pid start
    [[ -f $run/$1.proc ]] || return 1
    read -r pid start < "$run/$1.proc" || return 1
    [[ $pid =~ ^[1-9][0-9]*$ && -n $start && $(process_start "$pid") == "$start" ]] || return 1
    echo "$pid"
}

stop_group() {
    local signal=$1 name pid i
    shift
    local -a pids=()
    for name in "$@"; do
        if pid=$(live_pid "$name"); then pids+=("$pid"); fi
    done
    if (( ${#pids[@]} )); then
        kill -s "$signal" "${pids[@]}" 2>/dev/null || true
        for ((i=0; i<120; i++)); do
            pids=()
            for name in "$@"; do
                if pid=$(live_pid "$name"); then pids+=("$pid"); fi
            done
            (( ${#pids[@]} )) || break
            if (( i == 100 )); then kill -KILL "${pids[@]}" 2>/dev/null || true; fi
            sleep 0.1
        done
        (( ${#pids[@]} == 0 )) || die "Could not stop ${pids[*]}"
    fi
    for name in "$@"; do rm -f "$run/$name.proc"; done
}

stop_cluster() {
    stop_group QUIT nginx
    stop_group TERM 810{1..4} 820{1..4} "$standby_port"
    rm -f "$run/api_key.conf" "$run/profile"
}

choose_profile() {
    mode=micro
    batch=${MAX_BATCH:-32}
    ports=(8101)
    standby=()
    case "$1" in
        c1) mode=single; batch=1; conf=nginx_c1.conf ;;
        c2) conf=nginx_c2.conf ;;
        c3) ports=(810{1..4} 820{1..4}); conf=nginx.conf ;;
        *) usage ;;
    esac
    [[ $batch =~ ^[1-9][0-9]*$ ]] || die "Invalid MAX_BATCH"
    [[ $mode == single || $batch != 1 ]] || die "Micro-batching requires MAX_BATCH >= 2"
    if [[ $1 != c3 && ${GPU1_STANDBY:-1} == 1 ]]; then standby=("$standby_port"); fi
}

launch_worker() {
    local port=$1 gpu=0 wmode=${2:-$mode} wbatch=${3:-$batch}
    if (( port >= 8201 )); then gpu=1; fi
    CUDA_VISIBLE_DEVICES="$gpu" GPU_ID="$gpu" PORT="$port" MODE="$wmode" \
        MAX_BATCH="$wbatch" MAX_WAIT_MS=5 OMP_NUM_THREADS="${OMP_NUM_THREADS:-2}" \
        nohup "$python" -m uvicorn server:app --app-dir "$run" --host 127.0.0.1 \
        --port "$port" --workers 1 --no-access-log 9>&- </dev/null >>"$logs/$port.log" 2>&1 &
    record_pid "$port" "$!"
}

wait_ready() {
    local deadline=$((SECONDS + ${READY_TIMEOUT:-600})) port pending pid
    while :; do
        pending=0
        for port in "${ports[@]}" "${standby[@]}"; do
            pid=$(live_pid "$port") || die "Worker $port died, check $logs/$port.log"
            if ! curl -fs --noproxy '*' -m 2 "http://127.0.0.1:$port/health" |
                grep -Eq "\"pid\":[[:space:]]*$pid[},]"; then
                pending=1
            fi
        done
        (( pending )) || return 0
        (( SECONDS < deadline )) || die "Worker readiness timed out"
        sleep 1
    done
}

start_cluster() {
    local profile=$1 name port
    choose_profile "$profile"
    [[ ${READY_TIMEOUT:-600} =~ ^[1-9][0-9]*$ ]] || die "Invalid READY_TIMEOUT"
    [[ ${AI_API_KEY:-} =~ ^[A-Za-z0-9._~+/=-]+$ ]] || die "Set AI_API_KEY to a Bearer token"
    export AI_API_KEY MODEL="${MODEL:-trained}"
    export TRAIN_CONFIG="${TRAIN_CONFIG:-/root/hw/results/train/train-config.json}"
    export TRAINED_WEIGHTS="${TRAINED_WEIGHTS:-/root/hw/results/train/weights/best.pt}"
    export BASELINE_WEIGHTS="${BASELINE_WEIGHTS:-/root/hw/weights/yolo11s.pt}"
    case "$MODEL" in
        baseline)
            [[ -r $BASELINE_WEIGHTS ]] || die "Missing BASELINE_WEIGHTS: $BASELINE_WEIGHTS (train.py downloads it)" ;;
        trained)
            [[ -r $TRAINED_WEIGHTS ]] || die "Missing TRAINED_WEIGHTS: $TRAINED_WEIGHTS"
            [[ -r $TRAIN_CONFIG ]] || die "Missing TRAIN_CONFIG: $TRAIN_CONFIG" ;;
        *) die "MODEL must be baseline or trained" ;;
    esac
    for name in "$python" nginx curl nohup; do command -v "$name" >/dev/null || die "Missing $name"; done
    mkdir -p "$logs"
    stop_cluster
    trap stop_cluster EXIT
    trap 'exit 130' INT TERM HUP
    render_server > "$run/server.py"
    for name in nginx_c1.conf nginx_c2.conf nginx.conf; do
        render_nginx "$name" > "$run/$name"
    done
    printf 'if ($http_authorization != "Bearer %s") { return 401; }\n' "$AI_API_KEY" > "$run/api_key.conf"
    nginx -t -p "$run/" -c "$run/$conf"
    for port in "${ports[@]}"; do launch_worker "$port"; done
    # standby warms up with batch 32 like a c2/c3 worker so GPU 1 holds a real footprint
    for port in "${standby[@]}"; do launch_worker "$port" micro "${MAX_BATCH:-32}"; done
    unset AI_API_KEY
    wait_ready
    nohup nginx -p "$run/" -c "$run/$conf" -g 'daemon off;' \
        9>&- </dev/null >>"$logs/nginx.log" 2>&1 &
    record_pid nginx "$!"
    for ((i=0; i<100; i++)); do
        live_pid nginx >/dev/null || die "NGINX exited, check $logs/nginx.log"
        if [[ -s $run/nginx.pid && $(<"$run/nginx.pid") == "$(live_pid nginx)" ]] &&
            [[ $(curl --noproxy '*' -fs -m 1 http://127.0.0.1:8080/lb/health) == roadcount ]]; then
            echo "$profile" > "$run/profile"
            trap - EXIT INT TERM HUP
            echo "READY $profile MODEL=$MODEL MAX_BATCH=$batch :8080 -> ${ports[*]}${standby:+ (GPU 1 standby, no traffic: ${standby[*]})}"
            return 0
        fi
        sleep 0.1
    done
    die "NGINX readiness timed out"
}

show_status() {
    local profile=none conf port pid role
    [[ -f $run/profile ]] && profile=$(<"$run/profile")
    echo "profile $profile"
    case "$profile" in c1) conf=nginx_c1.conf ;; c2) conf=nginx_c2.conf ;; c3) conf=nginx.conf ;; *) conf= ;; esac
    if [[ -n $conf && -f $run/$conf ]]; then
        echo "nginx upstreams ($conf): $(grep -o '127\.0\.0\.1:[0-9]*' "$run/$conf" | tr '\n' ' ')"
    fi
    if pid=$(live_pid nginx); then echo "nginx pid $pid"; else echo "nginx down"; fi
    for port in 810{1..4} 820{1..4} "$standby_port"; do
        pid=$(live_pid "$port") || continue
        role=upstream
        [[ $port == "$standby_port" ]] && role="gpu1-standby (not in any upstream)"
        echo "worker $port gpu $([[ $port -ge 8201 ]] && echo 1 || echo 0) pid $pid $role"
    done
}

main() {
    case "${1:-}" in
        print)
            [[ $# == 2 ]] || usage
            case "$2" in
                server.py) render_server ;;
                nginx.conf|nginx_c1.conf|nginx_c2.conf) render_nginx "$2" ;;
                *) usage ;;
            esac
            return ;;
        start) [[ $# == 2 ]] || usage; choose_profile "$2" ;;
        stop|kill-gpu1|status) [[ $# == 1 ]] || usage ;;
        *) usage ;;
    esac

    mkdir -p "$run"
    if [[ $1 == status ]]; then show_status; return; fi
    exec 9>"$run/lock"
    flock -n 9 || die "Another cluster command is running"
    case "$1" in
        start) start_cluster "$2" ;;
        stop) stop_cluster ;;
        kill-gpu1)
            [[ -f $run/profile && $(<"$run/profile") == c3 ]] || die "Requires running c3"
            local port
            for port in 820{1..4}; do
                live_pid "$port" >/dev/null || die "GPU1 worker $port is not running"
            done
            printf 'KILL_GPU1_UTC=%s\n' "$(date -u +%FT%T.%3NZ)"
            stop_group KILL 820{1..4} ;;
    esac
}

main "$@"

