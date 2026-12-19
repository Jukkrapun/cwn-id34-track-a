# RUNBOOK-GPU · RoadCount · แทร็ก A · `hw-34a-5rrb19`

ลำดับคำสั่งสำหรับเครื่องที่เช่า (1 โหนด × 2 GPU) ตั้งแต่เช่าจนลบเครื่อง · ซ้อมแล้วบนเครื่อง Windows (CPU) วันที่ 19 ธ.ค. 2569
ค่าคงที่ของข้อนี้: เลขผู้สอบ `34` · แทร็ก `a` · nonce `5rrb19hwzoe8` · `SEED = 808996918` · ป้ายเครื่อง `hw-34a-5rrb19`

> ค่าลับทุกตัวเขียนเป็น `<PLACEHOLDER>` · ห้ามวางค่าจริงลงไฟล์ใน repository · `AI_API_KEY` สร้างใหม่บนเครื่องที่เช่าและเก็บใน `~/hw/api_key.env` (นอก `~/hw/results/`)

## 0 · งบเวลา (ประมาณ)

| ช่วง (`phase`) | งาน | เวลา |
|---|---|---|
| (ก่อน recorder) | เช่าเครื่อง · image ขึ้น · ตรวจ GPU | 10 นาที |
| `setup` | ติดตั้ง · ดาวน์โหลด Dataset (ซ้อมจริง 3 นาที) · `split.json` | 10–15 นาที |
| `train` | `train.py --budget-min 50` · ตัวเลือก conf · `model-card.json` | ≤ 55 นาที (เพดาน 60) |
| `eval` | M3 validation 2 รอบ + C2 ชุดลับ 2 รอบ ผ่าน NGINX c3 | 10–15 นาที |
| `serve` | เปิด c3 · tunnel · เว็บ `AI_MODE=gpu` · C1 10 รายการ | 15–20 นาที |
| `load` | c1 · c2 · c3 (สูงสุด 12 ขั้น × 73 วินาทีต่อแบบ) | 35–45 นาที |
| `failover` | 90 วินาที + เปิดกลับ | 5 นาที |
| `teardown` | timelapse · คัดลอกผล · push สุดท้าย | 10–15 นาที |
| **รวม** | | **≈ 2.6–3.2 ชั่วโมง → ประมาณ 3.0 machine-hours** (2× RTX 3090 ≈ $0.36–0.50/ชม. → ≈ $1.1–1.5 + disk) |

## 1 · ก่อนเช่า (เครื่องเรา)

```bash
# 1.1 branch evidence-live (ทำครั้งเดียว)
cd cwn-id34-track-a
git switch --orphan evidence-live
mkdir -p evidence/live && echo "hw-34a-5rrb19" > evidence/live/TAG
git add evidence/live/TAG && git commit -m "evidence-live: init" && git push -u origin evidence-live
git switch main
# 1.2 fine-grained token hw-evidence-34a (Contents: Read and write · repo cwn-id34-track-a เท่านั้น) -> ค่าอยู่แล้วใน final-homework/.env ชื่อ GH_EVIDENCE_TOKEN_A=<PLACEHOLDER> (ไม่ commit · ไม่พิมพ์ออกจอ)
# 1.3 ตรวจ recorder และชุดลับ
sha256sum t0_kit/recorder.py                       # 954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a
sha256sum t0_kit/hidden_eval/hidden_eval_p01_roadcount.zip   # 1904c4ee0cff1a464a3b640a87bb73a853f6646b315e35ba7f38cb66c48e444c
# 1.4 storage state ของ Vast.ai สำหรับ capture.py: D:\Project\track-4-ai-vibe-codeing\final-homework\secrets\vast-state.json (นอก repo · ล็อกอินแล้ว · ห้าม commit · ห้ามคัดลอกขึ้นเครื่องที่เช่า)
# 1.5 venv บนเครื่องเรามี playwright + chromium (capture.py) และ ffmpeg
```

## 2 · เช่าเครื่อง (สกิล `vastai`)

```bash
vastai search offers 'num_gpus=2 gpu_ram>=24 reliability>0.98 inet_down>200 disk_space>=60 cuda_vers>=12.4' -o 'dph_total'
vastai create instance <OFFER_ID> \
  --image pytorch/pytorch:2.5.1-cuda12.4-cudnn9-runtime \
  --disk 60 --ssh --direct \
  --label hw-34a-5rrb19 \
  --env '-p 8080:8080'
vastai show instance <INSTANCE_ID> --raw | jq 'del(.extra_env, .jupyter_token, .onstart, .ssh_key)' > vast_instance_start.json
vastai ssh-url <INSTANCE_ID>          # -> ssh://root@<HOST>:<SSH_PORT>
```

- ห้ามใช้ image ตระกูล `vastai/pytorch` (CUDA Error 804 บน GeForce) · ต้อง GPU รุ่นเดียวกัน 2 ใบ ใบละ ≥ 24 GB
- ราคา `dph_total` ยังไม่รวม disk · ตั้งเพดานราคาก่อนเลือก offer

## 3 · ตรวจเครื่อง + เปิด recorder เป็นงานแรก (เครื่องที่เช่า)

```bash
ssh -p <SSH_PORT> root@<HOST>
nvidia-smi --query-gpu=index,name,memory.total --format=csv
python3 -c "import torch;print(torch.cuda.is_available(), torch.cuda.device_count())"   # ต้องได้: True 2
# ไม่ได้ True 2 -> ลบเครื่องทันทีแล้วเช่าใหม่ (บันทึกแถวนี้ใน cost.md)

export NONCE=5rrb19hwzoe8
export GH_EVIDENCE_TOKEN=<PLACEHOLDER: ค่าของ GH_EVIDENCE_TOKEN_A>   # ผู้ใช้พิมพ์ใน shell เท่านั้น ไม่เขียนลงไฟล์
git clone --branch evidence-live --single-branch \
  https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/<OWNER>/cwn-id34-track-a.git ~/evidence
mkdir -p ~/hw/app ~/hw/results/{train,quality,serving} && echo setup > ~/hw/PHASE
```

จากเครื่องเรา คัดลอก recorder · ชุดลับ · โค้ด (ห้ามคัดลอก `.env` หรือ storage state):

```bash
scp -P <SSH_PORT> t0_kit/recorder.py t0_kit/hidden_eval/hidden_eval_p01_roadcount.zip root@<HOST>:~/
scp -P <SSH_PORT> -r cwn-id34-track-a/hw/app/ai cwn-id34-track-a/hw/app/dashboard root@<HOST>:~/hw/app/
scp -P <SSH_PORT> vast_instance_start.json root@<HOST>:~/evidence/evidence/live/
```

```bash
# เครื่องที่เช่า
cd ~ && sha256sum recorder.py                       # ต้องตรง 954d3c36...4f3a ก่อนเปิด
nohup python3 recorder.py --nonce "$NONCE" --examinee 34a \
  --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &
echo $! > ~/recorder.pid
sleep 5; head -2 ~/recorder.log                     # instance_id=None -> kill แล้วเปิดใหม่พร้อม --instance-id <INSTANCE_ID>
```

## 4 · `setup` (phase ตั้งแล้ว)

```bash
apt-get update && apt-get install -y nginx curl unzip ffmpeg libgl1 libglib2.0-0 tmux
pip install -r ~/hw/app/ai/train/requirements.txt fastapi uvicorn python-multipart   # ไม่ติดตั้ง torch ใหม่
python3 -c "import torch,ultralytics,cv2;print(torch.__version__, ultralytics.__version__, torch.cuda.device_count())"
cd ~/hw && sha256sum ~/hidden_eval_p01_roadcount.zip && unzip -q ~/hidden_eval_p01_roadcount.zip -d ~/hw/   # -> ~/hw/hidden_eval/ (200 jpg + manifest.csv)
cp ~/hw/hidden_eval/manifest.csv ~/hw/results/quality/manifest.csv
cd ~/hw/app && python3 ai/train/prepare_data.py --hidden-manifest ~/hw/hidden_eval/manifest.csv
#   ผลที่ซ้อมได้: train 2634 · val 458 · ซ้ำกับชุดลับ 0 · -> results/train/{split.json,class-map.json,DATA-CARD.md}
# API key ของ NGINX (สร้างครั้งเดียว ไม่พิมพ์ออกจอ)
umask 077; echo "AI_API_KEY=$(openssl rand -hex 24)" > ~/hw/api_key.env
```

## 5 · `train` (≤ 60 นาที · script บังคับเอง)

```bash
cd ~/hw/app && setsid nohup bash ai/train/run_train.sh > ~/run_train.out 2>&1 < /dev/null &
#   run_train.sh: echo train -> train.py --budget-min 50 --cache ram -> echo eval (อัตโนมัติ)
#   watchdog เปลี่ยน PHASE เป็น eval ที่นาทีที่ 58 ถ้ายังเป็น train · ผลอยู่ใน ~/run_train.status (TRAIN_OK / TRAIN_FAILED)
#   ผู้ควบคุมต้องเฝ้าทุก ≤ 10 นาที (รอบที่ 1 ช่วง train ค้าง 115 นาทีเพราะไม่มีขั้นนี้)
```

- **รอบที่ 2: เลือก checkpoint ด้วย `status_agreement`** (`select_ckpt.py`): `train.py` เก็บ checkpoint ทุก epoch (`--save-period 1` ใน `~/hw/runs/` นอก `results/`) · หลังเทรนวัดบน validation 458 ภาพ เริ่มจาก fitness `best.pt` แล้วไล่ epoch ล่าสุดลงไปถึง epoch 10 · แต่ละตัวมี conf sweep ของตัวเอง · หยุดวัดที่นาทีที่ `budget + 4` (= 54) · ผลอยู่ใน `results/train/checkpoint-sweep.json` · ล้ม → ใช้ fitness `best.pt` อัตโนมัติ
- ถ้า `TRAIN_FAILED`: แก้แล้วรัน `python3 ai/train/train.py --resume ... && echo eval > ~/hw/PHASE` (ห้าม `echo train` ใหม่ · ห้ามรัน `run_train.sh` ซ้ำ เพราะต้องการ PHASE = setup)

- `--budget-min 50`: หยุดก่อน epoch ที่คาดว่าจะเกิน 50 นาทีนับจากเริ่ม script (ซ้อมแล้ว: `stopped_by_time_guard=true`) · เหลือเวลาให้ final val + เลือก `conf_threshold` (`eval_val.select` บน validation) + `model-card.json` + เปลี่ยน phase · ค่าตั้งต้น 55 ชิดเพดานเกินไป
- เปิด dashboard ตามหัวข้อ 9 ก่อนสั่งเทรน (timelapse ทุก 20 วินาที)
- ผลที่ต้องมีก่อนออกจากช่วงนี้: `results/train/{train-log.csv,val-log.csv,train-config.json,curves.png,model-card.json,conf-sweep.json,weights/best.pt}` · `train-config.json` มี `conf_threshold` ไม่ใช่ `null`
- `~/hw/weights/yolo11s.pt` (Baseline) ถูกดาวน์โหลดโดย `train.py` · `cluster.sh` ใช้พาธนี้เป็นค่าตั้งต้นของ `MODEL=baseline`

```bash
grep -E '"(conf_threshold|epochs_completed|stopped_by_time_guard|train_seconds)"' ~/hw/results/train/train-config.json
```

## 6 · `eval` (NGINX c3 เปิดตั้งแต่ช่วงนี้ · ล็อกเป็นไฟล์เดียวต่อเนื่องถึงจบ `failover`)

```bash
echo eval > ~/hw/PHASE
cd ~/hw/app && set -a && . ~/hw/api_key.env && set +a
MODEL=baseline bash ai/serve/cluster.sh start c3            # READY c3 MODEL=baseline ... -> 8101..8104 8201..8204
python3 ai/train/eval_val.py run --model baseline           # M3 -> results/train/val_predictions.jsonl (458 บรรทัด)
python3 ai/eval/eval_hidden.py run --model baseline         # C2 -> results/quality/baseline_predictions.jsonl (200)
MODEL=trained bash ai/serve/cluster.sh start c3
python3 ai/train/eval_val.py run --model trained            # +458 บรรทัด
python3 ai/eval/eval_hidden.py run --model trained          # -> results/quality/predictions.jsonl (200)
python3 ai/eval/eval_hidden.py check                        # ต้องได้ [check] PASS
python3 ai/train/eval_val.py score                          # ตาราง COMPARE.md + val-metrics.json
```

- ทั้ง 2 รอบใช้ `conf_threshold` และ `imgsz` จาก `train-config.json` ชุดเดียวกัน · server ใช้ NMS `iou=0.7 max_det=300` เท่ากับตอนเลือก threshold
- `eval_hidden.py` ส่ง 1 คำขอต่อรายการ ไม่ส่งซ้ำ · ถ้า script ตายกลางทาง ห้ามรันซ้ำแบบ `--force` โดยไม่จดเหตุผล (เป็นการส่งซ้ำ) → รันใน `tmux` เพื่อกัน SSH หลุด

## 7 · `serve` (C1 · เว็บเครื่องเรา `AI_MODE=gpu`)

```bash
# เครื่องที่เช่า
echo serve > ~/hw/PHASE
cd ~/hw/app && set -a && . ~/hw/api_key.env && set +a && MODEL=trained bash ai/serve/cluster.sh start c3
for f in nginx.conf nginx_c1.conf nginx_c2.conf; do bash ai/serve/cluster.sh print $f > ~/hw/results/serving/$f; done   # ไม่มี key (include api_key.conf)
```

```bash
# เครื่องเรา: tunnel ไป NGINX (และ dashboard agent)
ssh -N -p <SSH_PORT> -L 18080:127.0.0.1:8080 -L 8765:127.0.0.1:8765 root@<HOST> &
# hw/app/.env (ไม่ commit) เปลี่ยน 4 ค่า แล้ว restart เฉพาะ web
#   AI_MODE=gpu
#   AI_BASE_URL=http://host.docker.internal:18080     (ซ้อมแล้ว: container เรียก host.docker.internal ถึง port บน 127.0.0.1 ของ Windows ได้)
#   AI_API_KEY=<PLACEHOLDER: ค่าเดียวกับ ~/hw/api_key.env>
#   VAST_INSTANCE_ID=<INSTANCE_ID>
cd cwn-id34-track-a/hw/app && docker compose -p roadcount34 up -d web
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18080/v1/detect   # 401 = ถึง NGINX แล้ว
```

- ทางสำรองถ้า tunnel ใช้ไม่ได้: `AI_BASE_URL=http://<HOST>:<PORT ที่ map กับ 8080>` (ดูจาก `vastai show instance`)
- ส่ง 10 รายการแรกของ `ORDER` ผ่านเว็บ (ภาพจาก `~/hw/hidden_eval` ที่คัดลอกมาไว้นอก repo · ห้าม commit) พร้อมอัด `evidence/gif/gpu-e2e.gif` (เห็น `build-stamp` + `/telemetry` 2 กลุ่ม GPU `up`)

```bash
python3 -c "import sys;sys.path.insert(0,'ai/eval');from eval_hidden import order_of,read_manifest;print(order_of(read_manifest('../results/quality/manifest.csv'))[:10])"
docker compose -p roadcount34 exec -T db psql -U roadcount -d roadcount -c \
 "select item_name,status,request_id,x_upstream from items order by seq desc limit 10"   # -> results/deploy/E2E.md
grep -c -F -f <(printf '%s\n' <REQUEST_IDS>) ~/hw/results/serving/nginx_access.log   # บนเครื่องที่เช่า ต้องเจอครบ 10
```

## 8 · `load` แล้ว `failover`

```bash
echo load > ~/hw/PHASE
cd ~/hw/app && set -a && . ~/hw/api_key.env && set +a
MODEL=trained bash ai/serve/cluster.sh start c1 && tmux new -d -s lg 'python3 ai/loadgen/loadgen.py --config c1 | tee -a ~/load.log'
#   รอจบ (บรรทัด [summary] ... wrote summary.json) แล้วต่อ
MODEL=trained bash ai/serve/cluster.sh start c2 && python3 ai/loadgen/loadgen.py --config c2 | tee -a ~/load.log
MODEL=trained bash ai/serve/cluster.sh start c3 && python3 ai/loadgen/loadgen.py --config c3 | tee -a ~/load.log
#   ระหว่าง c3 อัด evidence/gif/gpu-load.gif จาก /telemetry บนเครื่องเรา
echo failover > ~/hw/PHASE
python3 ai/loadgen/failover.py --restart-cmd "bash ai/serve/cluster.sh start c3" | tee -a ~/load.log
#   N_f = max(1, floor(c3 capacity x 0.5)) · วินาทีที่ 30 = kill -9 ทุก process ของพอร์ต 8201-8204 · อัด gpu-failover.gif วินาที 25–45
python3 ai/loadgen/summarize.py
bash ai/serve/cluster.sh stop
```

- **K4 (GPU ทั้ง 2 ใบต้องใช้หน่วยความจำ ≥ 500 MB ในช่วง `eval` และ `load`)**: ตอน `start c1` และ `start c2` สคริปต์เปิด worker สำรองบน GPU 1 ที่พอร์ต `8299` ให้โหลดโมเดลค้างไว้ (warm-up ด้วย batch 32) · พอร์ตนี้ไม่อยู่ใน upstream ของ `nginx_c1.conf` / `nginx_c2.conf` จึงไม่ได้รับคำขอของ loadgen เลย (ซ้อมแล้ว: 0 บรรทัดใน `nginx_access.log`) · ตอน `start c3` worker สำรองถูกปิด และ `kill-gpu1` ทำงานกับ 8201–8204 ตามเดิม · ปิด worker สำรองได้ด้วย `GPU1_STANDBY=0` (ไม่แนะนำ)
- **รอบที่ 2 · GPU 0 ช่วง c1:** worker warm-up ด้วย batch `max(MAX_BATCH, 8)` (`WARM_BATCH`) ให้ GPU 0 ถือหน่วยความจำ ≥ 500 MB (รอบที่ 1 ได้ 492 MiB) · หลัง `start c1` ตรวจ `nvidia-smi --query-gpu=index,memory.used --format=csv` ทั้ง 2 ใบ ≥ 500 MiB **ก่อน** `echo load` · ถ้ายังไม่ถึง: `WARM_BATCH=32` แล้ว start ใหม่
- ตรวจทุกครั้งหลัง `start`: `bash ai/serve/cluster.sh status` ต้องเห็น `nginx upstreams` ตามแบบ (c1/c2 = `127.0.0.1:8101` เท่านั้น · c3 = 8 พอร์ต) และ c1/c2 มีบรรทัด `worker 8299 gpu 1 ... gpu1-standby (not in any upstream)` · `nvidia-smi` ต้องเห็นหน่วยความจำของ GPU 1 ≥ 500 MB
- บันทึกใน `SERVING.md` ว่า c1/c2 มี worker สำรองบน GPU 1 ที่ไม่รับงาน (ค่าที่วัดของ c1/c2 มาจาก 8101 บน GPU 0 อย่างเดียว)
- ห้ามรัน `loadgen.py` ซ้ำโดยไม่ตั้งใจ: รอบที่ 2 ได้ `run=2` และ `hw_checker` ใช้ `run=1`
- ห้ามเปลี่ยน `--ladder/--warmup/--measure/--timeout` บนเครื่องจริง (`summary.json` ใช้ 10 + 60 วินาทีตายตัว)
- `failover_timeline.json` จะมี `nginx_error_lines_within_10s` > 0 และ `stop_offset_s` อยู่ใน 30 ± 2

## 9 · Live Training Dashboard + timelapse (ตลอด `train` และ `eval`)

```bash
# เครื่องที่เช่า
nohup python3 ~/hw/app/dashboard/agent.py --port 8765 > ~/dashboard-agent.log 2>&1 &
# เครื่องเรา (tunnel 8765 จากหัวข้อ 7 หรือเปิดแยก)
python3 cwn-id34-track-a/hw/app/dashboard/serve.py --port 8766 &
python3 cwn-id34-track-a/hw/app/dashboard/capture.py --storage-state D:/Project/track-4-ai-vibe-codeing/final-homework/secrets/vast-state.json \
  --remote root@<HOST> --ssh-port <SSH_PORT> --ssh-key <SSH_KEY_PATH>
```

- ภาพตั้งชื่อ `train_0001.jpg`, `eval_0001.jpg` ตาม `~/hw/PHASE` แล้ว `scp` ไป `~/evidence/evidence/live/timelapse/frames/` ทันที (ซ้อมแล้ว 66 KB ต่อภาพ < 150 KB)
- `capture.py` เขียน `hw/app/dashboard/out/` (อยู่ใน `.gitignore`) · ลบหรือย้ายออกหลังจบ

## 10 · `teardown`

```bash
# เครื่องที่เช่า
echo teardown > ~/hw/PHASE
bash ~/hw/app/dashboard/make_timelapse.sh          # -> ~/evidence/evidence/live/timelapse/{train,eval}.mp4 (≤ 10 MB)
# เครื่องเรา
vastai show instance <INSTANCE_ID> --raw | jq 'del(.extra_env, .jupyter_token, .onstart, .ssh_key)' > vast_instance_end.json
scp -P <SSH_PORT> vast_instance_end.json root@<HOST>:~/evidence/evidence/live/
scp -P <SSH_PORT> -r root@<HOST>:~/hw/results/ ./results-from-gpu/      # ห้ามแก้ไฟล์หลังคัดลอก
# เครื่องที่เช่า: ปิด recorder (ไม่ใช้ kill -9) แล้วรอ final_push=ok
kill $(cat ~/recorder.pid); sleep 20; tail -1 ~/recorder.log   # exit on signal 15 final_push=ok
# เครื่องเรา: ตรวจ GitHub ว่า evidence-live มี heartbeat ช่วง teardown แล้วจึงลบเครื่อง
vastai destroy instance <INSTANCE_ID>
(date -u +%FT%TZ; vastai show instances) > instances_empty.txt
```

ปลายทางของไฟล์ผล (ใน repo หลังคัดลอกจาก `results-from-gpu/` ทั้งก้อน)

| ไฟล์ | เขียนโดย | ที่อยู่ |
|---|---|---|
| `split.json` `class-map.json` `DATA-CARD.md` | `prepare_data.py` | `hw/results/train/` |
| `train-log.csv` `val-log.csv` `train-config.json` `curves.png` `model-card.json` `conf-sweep.json` | `train.py` | `hw/results/train/` |
| `weights/best.pt` | `train.py` | Release `hw-final` เท่านั้น (ไม่ commit) |
| `val_predictions.jsonl` `val-metrics.json` | `eval_val.py` | `hw/results/train/` |
| `baseline_predictions.jsonl` `predictions.jsonl` `manifest.csv` | `eval_hidden.py` | `hw/results/quality/` |
| `nginx_access.log` `nginx_error.log` `nginx*.conf` `loadgen_raw.jsonl` `summary.json` `failover_timeline.json` | NGINX · `loadgen.py` · `failover.py` | `hw/results/serving/` (`<port>.log` `nginx.log` เป็นล็อกของ process ไม่ต้อง commit) |
| `heartbeat.jsonl` timelapse `vast_instance_*.json` | recorder · capture | branch `evidence-live` |

หลังลบเครื่อง: `vast_backcheck.mp4` ภายใน 60 นาที · `vast_billing.csv` หลัง 1–24 ชั่วโมง · ลบ token `hw-evidence-34a` · `cost.md` · `gh release create hw-final results-from-gpu/train/weights/best.pt`

## 11 · ถ้า X ล้ม

| อาการ | ทำอะไร |
|---|---|
| `torch.cuda` ไม่ได้ `True 2` | ลบเครื่องทันที เช่าใหม่ (คนละ host) · เก็บแถวใน `cost.md` |
| `import cv2` ล้ม | `apt-get install -y libgl1 libglib2.0-0` |
| `prepare_data.py` ดาวน์โหลดช้าหรือ 429 | `export HF_TOKEN=<PLACEHOLDER>` แล้วรันซ้ำ (ไฟล์ที่โหลดแล้วอยู่ใน cache) |
| SSH หลุดระหว่างเทรน | งานอยู่ใน `tmux` ต่อได้ · ถ้า process ตาย: `python3 ai/train/train.py --resume --budget-min 50` (นับเวลาจาก `started_utc` เดิม) |
| `train-config.json` มี `conf_threshold: null` | `python3 ai/train/eval_val.py select` (ยังอยู่ช่วง `train`) |
| `cluster.sh` ขึ้น `Worker 8xxx died` | `tail -50 ~/hw/results/serving/8xxx.log` · ส่วนใหญ่ CUDA OOM → `MAX_BATCH=16 bash ai/serve/cluster.sh start c3` แล้วบันทึกค่าใน `SERVING.md` |
| `Another cluster command is running` | รอคำสั่งก่อนหน้าจบ · ถ้าค้าง `rm /run/roadcount/lock` |
| NGINX ตอบ 401 กับ script | ลืม `set -a; . ~/hw/api_key.env; set +a` ใน shell นั้น |
| `eval_hidden.py` ตายกลางทาง | ห้ามลบไฟล์เงียบ ๆ · รัน `--force` (ย้ายไฟล์เก่าเป็น `.bak-*`) แล้วจดใน `COMPARE.md` ว่าส่งซ้ำเพราะอะไร |
| loadgen ล้มกลางแบบ | รันแบบนั้นซ้ำทั้ง ladder (ได้ `run=2` ในขั้นที่ซ้ำ) และอธิบายใน `SERVING.md` |
| failover: `stop command failed` | `bash ai/serve/cluster.sh start c3` แล้วรัน `failover.py` ใหม่ (ได้ `run=2`) |
| recorder push ล้ม | ไม่ต้องทำอะไร recorder ลองใหม่ทุก 60 วินาที · ตรวจ token ว่ายังไม่หมดอายุ |
| เวลาเหลือน้อย | ตัดได้ตามลำดับ: ดู `/telemetry` แบบไม่อัด GIF ซ้ำ → ไม่ตัดช่วง `load` หรือ `failover` |

## 12 · สิ่งที่ซ้อมบนเครื่องเราไม่ได้ (ตรวจทันทีบนเครื่องที่เช่า)

1. `server.py` บน CUDA จริง (ซ้อมด้วยสำเนาที่แก้เป็น CPU): หลัง `cluster.sh start c3` ต้องเห็น `READY` และ `nvidia-smi` มี 4 process ต่อ GPU · หลัง `start c1` ต้องเห็นหน่วยความจำ GPU 1 ≥ 500 MB จาก worker สำรอง 8299
2. ความจุจริงและ p95 ของ c1/c2/c3 (ซ้อมด้วย upstream จำลอง)
3. หน่วยความจำ GPU 1 ลดลงใน heartbeat หลัง `kill-gpu1` (recorder อ่าน `/usr/bin/nvidia-smi`)
4. เวลาเทรน 1 epoch บน GPU: ดูบรรทัด `[progress] epoch 1/60 ... elapsed=` ถ้าเกิน 2 นาทีต่อ epoch ยังปลอดภัย เพราะ guard หยุดเอง
