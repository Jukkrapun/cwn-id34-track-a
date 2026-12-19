# SERVING · RoadCount (C5 · `hw-34a-5rrb19`)

- **เครื่อง:** Vast.ai instance `66724554` · 2 × RTX 3090 (24,576 MiB ต่อใบ) · 16 vCPU (`cpu_cores_effective`) · Thailand · ช่วง `load` 06:13:46–06:51:26 UTC · `failover` 06:51:26–06:54:23 UTC (2026-12-19)
- **โมเดล:** `best.pt` (YOLO11s fine-tune 3 คลาส) · `imgsz = 640` · `conf_threshold = 0.31` (ฝั่งเว็บ) · server ส่งกรอบ `conf ≥ 0.10` ทั้งหมด
- **SLO (โจทย์หัวข้อ 8):** p95 `latency_ms` ≤ **500 ms** และ error rate < **1%** · protocol ตายตัว: warm-up 10 s + วัด 60 s ต่อขั้น · closed-loop think time 0 · `loadgen` รันบนเครื่องที่เช่ายิง `http://127.0.0.1:8080`
- ทุกค่าในเอกสารนี้มาจาก `summary.json` · `failover_timeline.json` และ heartbeat · ตรวจซ้ำจาก `loadgen_raw.jsonl.gz` ด้วยนิยามของ `hw_checker` แล้วได้ `requests` · `p95_ms` · `throughput_rps` · error · `pass` · `capacity` ตรงกับ `summary.json` ทุกขั้นของ c1 · c2 · c3 (ทุกขั้นมีเฉพาะ `run = 1`)

## 1. ค่าที่ตั้งจริง

| ค่า | `c1` | `c2` | `c3` |
|---|---|---|---|
| upstream ใน NGINX | `127.0.0.1:8101` | `127.0.0.1:8101` | `8101`–`8104` (GPU 0) · `8201`–`8204` (GPU 1) |
| จำนวน process ที่รับงาน | 1 (GPU 0) | 1 (GPU 0) | 8 (4 ต่อ GPU) |
| `MAX_BATCH` | 1 (ทีละรูป) | 32 | 32 |
| รอรวม batch (`MAX_WAIT_MS`) | 5 ms (ไม่มีผลเมื่อ batch = 1) | 5 ms | 5 ms |
| `max-num-seqs` | ไม่ใช้ (แทร็ก A) | ไม่ใช้ | ไม่ใช้ |
| process สำรองบน GPU 1 | worker `8299` (ไม่อยู่ใน upstream) | worker `8299` (ไม่อยู่ใน upstream) | ไม่มี |
| NGINX | `least_conn` · `max_fails=1 fail_timeout=10s` · `proxy_next_upstream error timeout non_idempotent` · `proxy_connect_timeout 2s` · `proxy_read_timeout 60s` · `keepalive 64` · `worker_processes 4` | เหมือน c1 | เหมือน c1 |
| ไฟล์ | `nginx_c1.conf` | `nginx_c2.conf` | `nginx.conf` |

- `nginx_c1.conf` กับ `nginx_c2.conf` เหมือนกันทุกบรรทัด (upstream ตัวเดียว `8101`) · c1 ต่างจาก c2 ที่ worker เปิดด้วย `MAX_BATCH=1` (`ai/serve/cluster.sh start c1`)
- worker แต่ละตัว: uvicorn 1 process · FastAPI · thread เดียวถือโมเดล CUDA · คิว `asyncio` รวมภาพเป็น batch แล้วเรียก `model.predict(..., conf=0.1, iou=0.7, max_det=300)` · `CUDA_VISIBLE_DEVICES` = 0 สำหรับ `81xx` และ 1 สำหรับ `82xx` / `8299`
- API key ตรวจที่ NGINX ผ่าน `include api_key.conf` (ไฟล์นี้อยู่ใน `/run/roadcount/` บนเครื่องที่เช่า ไม่อยู่ใน repository)

## 2. ความจุ 3 แบบ

| แบบ | ความจุ (N สูงสุดที่ผ่าน SLO) | ที่ความจุ: p95 / rps | throughput สูงสุดที่วัดได้ | หยุดที่ |
|---|---:|---|---:|---|
| **`c1`** 1 process · `MAX_BATCH=1` | **32** | 402 ms / 82.717 | 82.717 rps (N = 32) | N = 48 (613 ms) และ 64 (816 ms) ไม่ผ่าน 2 ขั้นติด |
| **`c2`** 1 process · micro-batching | **64** | 476 ms / 187.733 | 188.800 rps (N = 96) | N = 96 (635 ms) และ 128 (811 ms) ไม่ผ่าน 2 ขั้นติด |
| **`c3`** 8 process · 2 GPU · NGINX | **192** | 447 ms / 459.117 | 473.100 rps (N = 48) | N = 256 (626 ms) ไม่ผ่าน และเป็นขั้นสุดท้ายของ ladder |

**อัตราส่วนความจุ**

- **c2 ÷ c1 = 64 ÷ 32 = 2.00**
- **c3 ÷ c2 = 192 ÷ 64 = 3.00**
- (เพิ่มเติม) c3 ÷ c1 = 6.00 · throughput สูงสุด c2 ÷ c1 = 188.800 ÷ 82.717 = 2.28 · c3 ÷ c2 = 473.100 ÷ 188.800 = 2.51

**ผลทุกขั้น (`summary.json` · p95 ms / throughput rps / ผ่าน SLO)** · error rate = 0.0% ทุกขั้นของทุกแบบ

| N | `c1` | `c2` | `c3` |
|---:|---|---|---|
| 1 | 67 / 15.400 / ✓ | 72 / 14.300 / ✓ | 74 / 13.867 / ✓ |
| 2 | 67 / 31.017 / ✓ | 76 / 27.967 / ✓ | 74 / 28.283 / ✓ |
| 4 | 72 / 64.117 / ✓ | 79 / 59.417 / ✓ | 74 / 56.417 / ✓ |
| 8 | 102 / 80.033 / ✓ | 64 / 132.600 / ✓ | 74 / 112.700 / ✓ |
| 16 | 208 / 79.500 / ✓ | 119 / 147.750 / ✓ | 79 / 220.600 / ✓ |
| 32 | **402 / 82.717 / ✓** | 340 / 170.667 / ✓ | 89 / 452.717 / ✓ |
| 48 | 613 / 81.517 / ✗ | 460 / 160.400 / ✓ | 121 / 473.100 / ✓ |
| 64 | 816 / 81.517 / ✗ (หยุด) | **476 / 187.733 / ✓** | 146 / 461.783 / ✓ |
| 96 | — | 635 / 188.800 / ✗ | 227 / 464.467 / ✓ |
| 128 | — | 811 / 188.267 / ✗ (หยุด) | 316 / 462.600 / ✓ |
| 192 | — | — | **447 / 459.117 / ✓** |
| 256 | — | — | 626 / 465.217 / ✗ |

การกระจายงานใน c3 (คำขอที่นับ): ทุกขั้นแต่ละกลุ่ม GPU ได้ 48.5–51.5% เช่น N = 192 → GPU 0 14,183 · GPU 1 13,364 คำขอ (51.5% / 48.5%)

## 3. คอขวด

1. **c1 — ทำทีละรูปใน process เดียว:** throughput ชนเพดานตั้งแต่ N = 8 ที่ราว 80 rps (80.033 · 79.500 · 82.717 · 81.517 rps ที่ N = 8–64) แล้ว p95 โตตาม N แทบเป็นเส้นตรง (102 → 208 → 402 → 613 ms) ซึ่งเป็นเวลารอคิว ตาม Little's law N = 32 ÷ 82.717 rps = 387 ms ≈ p50 386 ms · เวลาบริการราว 1 ÷ 82.717 = 12.1 ms ต่อภาพ · heartbeat ช่วง c1 ที่ N ≥ 8 (06:17:34–06:23:49) GPU 0 util มัธยฐาน **27%** สูงสุด **30%** → GPU ยังว่างกว่า 2 ใน 3 คอขวดอยู่ที่ขั้นตอนต่อภาพบน CPU (decode JPEG · pre/post-process · Python) ของ process เดียว
2. **c2 — micro-batching ช่วย 2.28 เท่าแต่ยังเป็น process เดียว:** throughput ขึ้นไปทรงที่ราว 188 rps (187.733 · 188.800 · 188.267 rps ที่ N = 64–128) · heartbeat ช่วง N ≥ 32 GPU 0 util มัธยฐาน **53%** สูงสุด **90%** → batch ทำให้ GPU ทำงานต่อครั้งได้มากขึ้น แต่การถอดรหัสภาพและเตรียม batch ยังผ่าน event loop และ thread เดียว จึงยังไม่ใช้ GPU เต็ม
3. **c3 — 2 GPU อิ่มตัว:** throughput ขึ้นเร็วจนถึง N = 32 (452.717 rps) แล้วทรงที่ 459–473 rps ตั้งแต่ N = 32 ถึง 256 ขณะที่ p95 เพิ่มจาก 89 เป็น 626 ms · heartbeat ช่วง N ≥ 32 (06:42:29–06:51:15) util มัธยฐาน GPU 0 **89%** · GPU 1 **90%** (สูงสุด 100% ทั้ง 2 ใบ) และกำลังไฟสูงสุด **200.48 W** ซึ่งเป็นค่าสูงสุดที่ heartbeat เห็นตลอดการเช่า (ช่วงเทรนที่ util 99% ก็ไม่เกิน 199.62 W) จึงน่าจะมีการจำกัดกำลังไฟที่ราว 200 W → คอขวดของ c3 คือกำลังคำนวณของ GPU ทั้ง 2 ใบ · ต่อ GPU ได้ราว 230 rps มากกว่า c2 (188 rps) เพราะมี 4 process ช่วยกันเตรียมภาพ
   - ปัจจัยรอง: `nginx_error.log` มีบรรทัด `a client request body is buffered to a temporary file` 412,096 บรรทัด (เกือบทุกคำขอ) เพราะภาพใหญ่กว่า `client_body_buffer_size` ค่าตั้งต้น → NGINX เขียนดิสก์ทุกคำขอ · และ `4096 worker_connections exceed open file resource limit: 1024` 12 บรรทัด · ถ้าจะเพิ่มความจุควรตั้ง `client_body_buffer_size 1m` และ `worker_rlimit_nofile`

## 4. Failover (C4)

| เรื่อง | ค่า |
|---|---|
| ผู้ใช้ | N_f = ⌊192 × 0.5⌋ = **96** |
| `t0_utc` | 2026-12-19T06:51:31.113Z |
| `stop_utc` | 2026-12-19T06:52:01.140Z (**วินาทีที่ 30.027**) · `cluster.sh kill-gpu1` (SIGKILL ทุก process ของ `8201`–`8204`) · rc 0 |
| `restart_utc` | 2026-12-19T06:53:01.844Z (หลังครบ 90 วินาที) |

| ช่วง (วินาที) | คำขอ | error | throughput เฉลี่ย |
|---|---:|---:|---:|
| [0, 30) | 13,921 | **0** | 464.0 rps |
| [30, 40) | 2,454 | **0** | — |
| [40, 90) | 11,802 | **0** | 236.0 rps (เหลือ GPU 0) |

- **ผ่าน** (`errors_40_90 = 0` · error 0 ตลอด 28,177 คำขอ) · คำขอที่เริ่มก่อนวินาทีที่ 30 แต่ยังไม่จบตอนหยุด upstream (96 คำขอ) นับเป็นช่วง [30, 40) ตามโจทย์
- NGINX ลองซ้ำไป GPU 0 ได้ทันที: 68 คำขอของ failover มี `x_upstream` 2 ที่อยู่ (`82xx, 81xx`) · ช่วง [40, 90) ทุกคำขอจบที่ `8101`–`8104` (11,782 ตรงไป GPU 0 · 20 คำขอลอง `82xx` ก่อนแล้วย้ายไป `81xx`)
- `nginx_error.log`: **124** บรรทัดที่อ้าง upstream `82xx` ใน [stop − 1, stop + 11] วินาที (`failover_timeline.json`) · บรรทัดแรก `06:52:01 [error] upstream prematurely closed connection ... upstream: "http://127.0.0.1:8201/v1/detect"` ตามด้วย `upstream server temporarily disabled`
- heartbeat: หน่วยความจำ GPU 1 9,618 MiB (06:51:57.513Z) → **1 MiB** (06:52:02.724Z) = 1.6 วินาทีหลังหยุด · util GPU 1 เป็น 0 ตั้งแต่บรรทัดนั้น · GPU 0 util 76–100% ตลอดช่วงที่เหลือ

## 5. หมายเหตุที่ต้องแจ้ง

**K4 · worker สำรองบน GPU 1 ระหว่าง c1 / c2**

- c1 และ c2 วัด GPU 0 อย่างเดียวตามโจทย์ แต่ K4 ต้องการให้ GPU ทั้ง 2 ใบใช้หน่วยความจำ ≥ 500 MB ในช่วง `load` · `cluster.sh` จึงเปิด worker สำรอง `127.0.0.1:8299` บน GPU 1 (โหลด `best.pt` และ warm-up ด้วย batch 32) ซึ่ง **ไม่อยู่ใน upstream ของ `nginx_c1.conf` / `nginx_c2.conf`** · `nginx_access.log` ไม่มีพอร์ต `8299` เลยแม้แต่บรรทัดเดียว (upstream ที่พบมีเฉพาะ `8101`–`8104` · `8201`–`8204`) · heartbeat ช่วง c1/c2 GPU 1 ใช้ 2,406 MiB util 0% ทุกบรรทัด → ค่าที่วัดของ c1/c2 มาจาก `8101` บน GPU 0 อย่างเดียว
- ช่วง c1 worker `8101` ที่ `MAX_BATCH=1` ใช้หน่วยความจำ GPU 0 เพียง **492 MiB** (ต่ำกว่า 500) · heartbeat ช่วง `load` มี **39 บรรทัด** (seq 158–196 · 06:13:51–06:17:04 UTC ระหว่างขั้น N = 1, 2, 4 ของ c1) ที่ GPU 0 < 500 MB (478–492 MiB) · ตั้งแต่ 06:17:09 UTC ผู้ทำงานเปิด process ถือหน่วยความจำ 256 MB บน `cuda:0` (ไม่รับคำขอ ไม่แตะ NGINX) GPU 0 จึงขึ้นเป็น 1,009 MiB และ ≥ 500 MB ทุกบรรทัดหลังจากนั้นจนจบ `load` · process นี้ไม่มีผลกับ latency ที่วัด (ไม่ใช้ compute) แต่แจ้งไว้ตรง ๆ ว่ามีช่วงต้นของ c1 ที่ GPU 0 ต่ำกว่าเกณฑ์ 500 MB
- c3 และ failover ไม่มี worker สำรองและไม่มี process ถือหน่วยความจำ (ปิดก่อน `start c3`) · GPU 0 / GPU 1 ใช้ 10,127–10,135 / 9,610–9,618 MiB

**`gpu-failover.gif`**

- หน้า `/telemetry` ตัดสินว่า upstream `down` เมื่อ Dispatcher ได้ผลล่าสุดเป็นล้มเหลว หรือ **ไม่มีคำตอบจาก upstream นั้นเกิน 30 วินาที** ขณะที่ตัวอื่นยังตอบ (`hw/app/web/dispatcher/index.ts`) · ช่วง failover ภาระมาจาก `loadgen` บนเครื่องที่เช่า ไม่ใช่จากเว็บ และ NGINX ลองซ้ำไป GPU 0 ให้เองโดยไม่คืน error · คลิปที่บันทึกช่วงวินาทีที่ 25–45 จึง **อาจยังเห็นกลุ่ม `82xx` เป็น `up`** ทั้งที่ upstream ถูกหยุดแล้ว · หลักฐานหลักของ Failover คือ `failover_timeline.json` · `nginx_error.log` และ heartbeat ตามข้อ 4 · GIF: 960 px · 19.5 s · 2.08 MB
- `gpu-load.gif` (ช่วง c3) · 960 px · 19.5 s · 1.93 MB
