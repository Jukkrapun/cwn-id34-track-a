# DESIGN · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น A3 · อ้างอิง: `REQUIREMENTS.md`

## 0. การตัดสินใจหลัก

| เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|
| เว็บ | Next.js (App Router · TypeScript) พอร์ต **3430** · API อยู่ใน route handler ของ Next.js | โจทย์กำหนด Next.js · หน้าเว็บกับ API อยู่ที่เดียว |
| Dispatcher | worker loop ที่รันใน process ของ service `web` (เริ่มจาก `instrumentation.ts`) | service ใน compose ต้องชื่อ `web` `db` `nginx` `mock-ai-0` `mock-ai-1` เท่านั้น |
| ฐานข้อมูล | PostgreSQL 16 · ตาราง `items` เป็น Outbox | ใช้ `FOR UPDATE SKIP LOCKED` และ advisory lock ได้ |
| กติกาสถานะ | โมดูล `lib/rules.ts` ในเว็บ ใช้ชุดเดียวทั้ง `AI_MODE=mock` และ `AI_MODE=gpu` | โจทย์กลาง: กติกาคิดที่เว็บ |
| R4 | เว็บอ่านขนาดภาพจาก header ของไฟล์จริงตอนรับชุด (`image-size`) เก็บ `width` `height` | ต้องตรวจจากภาพจริงแม้โหมดจำลอง |
| `answer` | เว็บนับกรอบใน `raw.boxes` ที่ `conf` ≥ `raw.conf_threshold` ต่อคลาส | ให้ `answer` คำนวณซ้ำจาก `raw` ได้เสมอ (K9) |
| AI ฝั่ง GPU | FastAPI + Micro-batching 4 process ต่อ GPU (พอร์ต 8101–8104 · 8201–8204) · `MAX_BATCH=32` · รอ 5 ms | ค่าเริ่มต้นของบทเรียน ปรับได้และรายงานใน `SERVING.md` |
| เวลา | เก็บเป็น `timestamptz` (UTC) · รายงานแปลงเป็น Asia/Bangkok ใน SQL | G9 |
| BUG_MODE | อ่าน `BUG_MODE` ตอนเริ่ม process · โค้ดบั๊กอยู่หลัง flag ในฟังก์ชันกติกาและการตรวจชุด | ขั้น A4 / D5 |

---

## 1. Architecture

```mermaid
flowchart LR
    subgraph LOCAL["เครื่องเรา · docker compose"]
        B["Browser"]
        W["web · Next.js :3430<br/>UI + API + Rule engine"]
        D["Dispatcher<br/>worker ใน web"]
        DB[("db · PostgreSQL<br/>Outbox = items")]
        NM["nginx · mock mode :8080<br/>least_conn + failover"]
        M0["mock-ai-0<br/>:8101"]
        M1["mock-ai-1<br/>:8201"]
    end
    subgraph RENT["เครื่องที่เช่า · 1 node x 2 GPU"]
        NG["NGINX :8080<br/>API key + least_conn + failover"]
        subgraph G0["GPU 0 · CUDA_VISIBLE_DEVICES=0"]
            A1["FastAPI :8101-8104<br/>YOLO11s best.pt"]
        end
        subgraph G1["GPU 1 · CUDA_VISIBLE_DEVICES=1"]
            A2["FastAPI :8201-8204<br/>YOLO11s best.pt"]
        end
        LOG["~/hw/results/serving<br/>nginx_access.log"]
    end
    B -- "HTTPS form / JSON" --> W
    W -- "SQL" --> DB
    D -- "SKIP LOCKED pick" --> DB
    D -- "AI_MODE=mock<br/>POST /v1/detect" --> NM
    NM --> M0
    NM --> M1
    D -- "AI_MODE=gpu<br/>POST /v1/detect + Bearer key" --> NG
    NG --> A1
    NG --> A2
    NG -. "log_format hw" .-> LOG
```

- เครื่องที่เช่าเรียกกลับเครื่องเราไม่ได้ Dispatcher จึงเป็นฝ่ายเรียกเสมอ · `AI_BASE_URL` และ `AI_API_KEY` อ่านจาก `.env`
- โหมดจำลอง `AI_BASE_URL=http://nginx:8080` · โหมด GPU `AI_BASE_URL=http://<ip ของเครื่องเช่า>:<พอร์ตที่ map กับ 8080>`

---

## 2. ER

```mermaid
erDiagram
    USERS ||--o{ BATCHES : submits
    BATCHES ||--|{ ITEMS : contains
    ITEMS ||--o{ ATTEMPTS : "is sent"
    ITEMS ||--o{ OVERRIDES : "is corrected"
    USERS ||--o{ OVERRIDES : makes
    USERS {
        int id PK
        text username UK
        text password_hash
        text role "submitter|reviewer|admin"
        text unit "U1|U2|null"
    }
    BATCHES {
        uuid id PK
        int user_id FK
        text unit
        bool urgent
        int size
        timestamptz created_at
    }
    ITEMS {
        uuid id PK
        uuid batch_id FK
        text unit
        bool urgent
        text item_name "file name"
        bytea image
        int width
        int height
        text status "QUEUED|PROCESSING|OK|WARN|ALERT|INVALID|ERROR"
        text original_status "rule result before override"
        bigint seq "first pick order, null until picked"
        int attempts "0-3"
        text upstream "X-Upstream"
        text request_id "X-Request-Id"
        jsonb raw
        jsonb answer "car bus truck"
        text error
        timestamptz received_at
        timestamptz picked_at
        timestamptz finished_at
    }
    ATTEMPTS {
        bigint id PK
        uuid item_id FK
        int attempt_no
        int http_status "0 = timeout or connect error"
        text upstream
        text request_id
        int latency_ms
        timestamptz t_send
        timestamptz t_recv
    }
    OVERRIDES {
        bigint id PK
        uuid item_id FK
        int reviewer_id FK
        text old_status
        text new_status
        text reason
        timestamptz created_at
    }
    DISPATCHER_STATE {
        int id PK "always 1"
        bool paused
        int consecutive_urgent
        bigint last_seq
    }
    UPSTREAM_STATS {
        text upstream PK
        bigint count "responses since reset"
        bool last_ok
        timestamptz last_response_at
    }
```

ดัชนีหลัก: `items (status, urgent, received_at)` สำหรับการหยิบ · `items (unit, received_at desc)` สำหรับ `/results` · `items (received_at)` สำหรับรายงาน

---

## 3. Sequence · งาน 1 ชุด

```mermaid
sequenceDiagram
    actor S as staff1 (U1)
    participant W as web API
    participant DB as PostgreSQL
    participant D as Dispatcher
    participant N as NGINX 8080
    participant U as upstream GPU0 / GPU1
    S->>W: POST /api/batches (files, urgent)
    W->>W: ตรวจ G1 G2 G3 และอ่านขนาดภาพ
    W->>DB: BEGIN + advisory lock + นับ P (G6)
    alt ผิด G1-G3 หรือ P+n เกิน 200
        W-->>S: 400 หรือ 429 + Retry-After
    else ผ่าน
        W->>DB: INSERT items สถานะ QUEUED + COMMIT
        W-->>S: 201 batch_id
    end
    loop จนคิวว่าง (8 งานพร้อมกัน)
        D->>DB: pick ตาม G4 (SKIP LOCKED) ตั้ง seq + PROCESSING
        D->>N: POST /v1/detect + Bearer key
        N->>U: least_conn
        U-->>N: 200 boxes
        N-->>D: 200 + X-Upstream + X-Request-Id
        alt non-200 หรือ timeout 60 s และ attempts ยังไม่ถึง 3
            D->>N: ส่งซ้ำ (attempts+1)
        end
        D->>W: rules.evaluate(raw, width, height)
        D->>DB: UPDATE status, original_status, answer, raw
    end
    S->>W: GET /results
    W->>DB: SELECT items ของ U1
    W-->>S: result-row + data-*
```

---

## 4. State ของรายการ

```mermaid
stateDiagram-v2
    [*] --> QUEUED: รับชุดผ่าน G1-G3 G6
    QUEUED --> PROCESSING: Dispatcher หยิบ (กำหนด seq)
    PROCESSING --> PROCESSING: ล้มเหลว และ attempts ยังไม่ถึง 3 (ส่งซ้ำ)
    PROCESSING --> ERROR: ล้มเหลวครบ 3 ครั้ง
    PROCESSING --> INVALID: ด้านสั้นน้อยกว่า 320 (R4)
    PROCESSING --> ALERT: T ตั้งแต่ 31 หรือ truck ตั้งแต่ 8
    PROCESSING --> WARN: T 16-30 หรือ H เกิน 40 เปอร์เซ็นต์
    PROCESSING --> OK: ไม่เข้าเกณฑ์ใด
    OK --> WARN: reviewer override
    OK --> ALERT: reviewer override
    OK --> INVALID: reviewer override
    WARN --> OK: reviewer override
    WARN --> ALERT: reviewer override
    WARN --> INVALID: reviewer override
    ALERT --> OK: reviewer override
    ALERT --> WARN: reviewer override
    ALERT --> INVALID: reviewer override
    INVALID --> OK: reviewer override
    INVALID --> WARN: reviewer override
    INVALID --> ALERT: reviewer override
    ERROR --> [*]: ผู้ส่งงานส่งภาพใหม่เป็นรายการใหม่
```

- `original_status` ถูกตั้งครั้งเดียวเมื่อได้สถานะจากกติกา และไม่เปลี่ยนเมื่อแก้ผล · `data-original-status` แสดงค่านี้
- `ERROR` แก้ผลไม่ได้ (ไม่มีผลของโมเดลให้ตัดสิน) · ผู้ส่งงานส่งภาพนั้นใหม่ได้
- ภาพที่เข้า R4 ยังถูกส่งไปโมเดลตามปกติ (ได้ `data-seq` `data-upstream` ครบ) แล้วกติกาให้ `INVALID` · ถ้าส่งไม่สำเร็จครบ 3 ครั้งเป็น `ERROR`

### 4.1 ฟังก์ชันกติกา (`lib/rules.ts`)

```text
evaluate(answer{car,bus,truck}, width, height):
  if min(width, height) < 320           -> INVALID        (R4)
  T = car + bus + truck ; H = bus + truck
  s = OK
  if T >= 16: s = WARN                                     (R1)
  if T >= 31: s = ALERT                                    (R1)
  if T >= 1 and H*100 > 40*T: s = max(s, WARN)             (R2)
  if truck >= 8: s = ALERT                                 (R3)
  return s            # ลำดับ INVALID > ALERT > WARN > OK  (G7)
```

---

## 5. API contract · Dispatcher ↔ NGINX ↔ upstream

### 5.1 คำขอ

| เรื่อง | ค่า |
|---|---|
| Method / path | `POST /v1/detect` |
| ปลายทาง | `${AI_BASE_URL}/v1/detect` (NGINX พอร์ต 8080 เสมอ ห้ามเรียก upstream ตรง) |
| Header | `Authorization: Bearer <AI_API_KEY>` · `Content-Type: multipart/form-data` · `X-Attempt: <1-3>` (ครั้งที่ส่งของรายการนี้ · ใช้เฉพาะ mock ทดสอบ G5) |
| Body | ช่อง `image` = ไบต์ของภาพ (JPG/PNG ≤ 5 MB) · ช่อง `name` = ชื่อไฟล์เดิม (โหมดจำลองใช้ชื่อนี้คิดผล) |
| Timeout ฝั่ง Dispatcher | 60 วินาทีต่อครั้ง |

### 5.2 คำตอบ

200 · `application/json`

```json
{"boxes": [{"cls": "car", "conf": 0.9134, "xyxy": [12, 40, 118, 96]},
           {"cls": "truck", "conf": 0.2210, "xyxy": [300, 210, 420, 330]}],
 "conf_threshold": 0.25, "imgsz": 640}
```

| ช่อง | ความหมาย |
|---|---|
| `boxes` | ทุกกรอบที่ `conf` ≥ 0.10 · `cls` ∈ `car` `bus` `truck` · `conf` ทศนิยม 4 ตำแหน่ง · `xyxy` พิกเซลของภาพต้นฉบับ |
| `conf_threshold` | ค่าเดียวที่เลือกจาก validation และใช้ตลอด (0.10–0.90) บันทึกใน `train-config.json` |
| `imgsz` | ขนาดภาพที่ใช้ inference |

Header ที่ NGINX แนบทุกคำตอบ: `X-Request-Id` (32 ตัวฐาน 16) · `X-Upstream` (เช่น `127.0.0.1:8201` หรือหลายที่อยู่คั่นด้วยจุลภาคเมื่อ NGINX ลองซ้ำ) · Dispatcher บันทึกค่าตามที่ได้รับ ไม่สร้างเอง

| รหัส | เมื่อ | Dispatcher ทำอะไร |
|---|---|---|
| 200 | สำเร็จ | คิด `answer` และสถานะ |
| 401 | ไม่มีหรือผิด API key (NGINX ตอบเอง) | นับเป็นล้มเหลว · ลองซ้ำตาม G5 · ขึ้นเตือนใน log ของเว็บ |
| 413 | ภาพเกิน `client_max_body_size` | นับเป็นล้มเหลว (ไม่ควรเกิดเพราะ G2 กันไว้) |
| 422 | อ่านภาพไม่ได้ | นับเป็นล้มเหลว |
| 500 / 502 / 503 / 504 | upstream ล้มหรือไม่มี upstream ที่ใช้ได้ | นับเป็นล้มเหลว · ลองซ้ำตาม G5 |
| timeout 60 s | ไม่มีคำตอบ | `http_status = 0` · ลองซ้ำตาม G5 |

### 5.3 NGINX (โหมด GPU · `nginx.conf` ที่ commit ใช้ `<AI_API_KEY>` แทนค่าจริง)

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-34a-5rrb19';
access_log /root/hw/results/serving/nginx_access.log hw;
error_log  /root/hw/results/serving/nginx_error.log warn;

upstream roadcount {
    least_conn;
    server 127.0.0.1:8101 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8102 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8103 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8104 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8201 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8202 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8203 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8204 max_fails=1 fail_timeout=10s;
}

server {
    listen 8080;
    client_max_body_size 32m;
    add_header X-Request-Id $request_id always;
    add_header X-Upstream   $upstream_addr always;

    location /v1/ {
        if ($http_authorization != "Bearer <AI_API_KEY>") { return 401; }
        proxy_pass http://roadcount;
        proxy_next_upstream error timeout non_idempotent;
        proxy_connect_timeout 2s;
        proxy_read_timeout 60s;
    }
}
```

- ค่า key จริงอยู่ในไฟล์ `include` ที่ไม่ commit · ไฟล์ที่ commit มี `<AI_API_KEY>`
- จำนวน process ต่อ GPU เท่ากันทั้ง 2 ใบ (1–4) · แบบ `c1` และ `c2` ใช้ `nginx_c1.conf` · `nginx_c2.conf` ที่มี upstream เฉพาะ `127.0.0.1:8101`
- โหมดจำลองใช้ไฟล์เดียวกันแต่ upstream เป็น `mock-ai-0:8101` และ `mock-ai-1:8201` และเขียนล็อกที่ `/var/log/hw/nginx_access.log` ซึ่ง mount ออกมาเป็น `hw/app/logs/nginx_access.log`

---

## 6. Outbox และ Dispatcher (G3 · G4 · G5 · G6)

### 6.1 การรับชุด · G1 G2 G3 G6 (`POST /api/batches`)

1. ตรวจสิทธิ์ (ผู้ส่งงานเท่านั้น) · หน่วยงาน = `unit` ของผู้ใช้
2. G1: 1 ≤ n ≤ 30 · G2: ทุกไฟล์ขึ้นต้นด้วย magic bytes ของ JPEG (`FF D8 FF`) หรือ PNG (`89 50 4E 47`) และขนาด ≤ 5,242,880 ไบต์ · อ่าน `width` `height` ด้วย `image-size`
3. **G3**: ถ้า `urgent = true` และ n > 5 → 400 `{"error":"ชุดด่วนมีได้ไม่เกิน 5 ภาพ"}`
4. เปิดธุรกรรม → `SELECT pg_advisory_xact_lock(4201)` (กันชุดปกติ 2 ชุดเข้าพร้อมกันแล้วเกินเพดาน)
5. **G6** (เฉพาะชุดปกติ): `P = SELECT count(*) FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')` · ถ้า P + n > 200 → ROLLBACK แล้วตอบ **429** พร้อม `Retry-After: max(60, ceil((P+n-200)/8)*60)`
6. INSERT `batches` 1 แถว และ `items` n แถว (`status='QUEUED'`, `attempts=0`, `received_at=now()` ไล่ตามลำดับไฟล์ด้วย `clock_timestamp()`) แล้ว COMMIT · ปฏิเสธเมื่อใดก็ไม่มีแถวใดถูกบันทึก

### 6.2 การหยิบ · G4

สถานะ Dispatcher อยู่ในตาราง `dispatcher_state` แถวเดียว (`paused` · `consecutive_urgent` · `last_seq`) จึงคงค่าเมื่อเว็บรีสตาร์ต · การหยิบทำทีละรายการภายใต้ธุรกรรมเดียว:

```sql
BEGIN;
SELECT paused, consecutive_urgent, last_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE;  -- คิวหยิบเดินทีละคน
-- ถ้า paused -> ROLLBACK แล้วรอ 200 ms
SELECT id FROM items WHERE status='QUEUED' AND urgent     ORDER BY received_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;  -- u
SELECT id FROM items WHERE status='QUEUED' AND NOT urgent ORDER BY received_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;  -- n
```

| เงื่อนไข | เลือก | `consecutive_urgent` ใหม่ |
|---|---|---|
| มี u และ (ไม่มี n หรือ `consecutive_urgent` < 4) | u | +1 |
| มี n (และ u ไม่มี หรือ `consecutive_urgent` = 4) | n | 0 |
| ไม่มีทั้งคู่ | — | คงเดิม |

```sql
UPDATE items SET status='PROCESSING', seq = last_seq + 1, picked_at = now() WHERE id = :picked;
UPDATE dispatcher_state SET last_seq = last_seq + 1, consecutive_urgent = :new WHERE id = 1;
COMMIT;
```

- `seq` (= `data-seq`) กำหนดครั้งเดียวตอนหยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · `POST /api/test/reset` ตั้ง `last_seq = 0` และ `consecutive_urgent = 0`
- เมื่อหยิบปกติ ตัวนับกลับเป็น 0 · เมื่อไม่มีปกติรอ ตัวนับยังเพิ่ม แต่ไม่จำกัด (ตามกติกา "ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้")
- worker 8 ตัวทำงานพร้อมกัน แต่ละตัวหยิบผ่านธุรกรรมข้างบน จึงได้ลำดับ `seq` ตาม G4 แม้ประมวลผลขนานกัน · 30 ภาพ × 200 ms ÷ 8 ≈ 0.8 วินาทีของเวลาประมวลผล ผ่าน NFR-04

### 6.3 การส่งและลองซ้ำ · G5

```text
for attempt in 1..3:
    UPDATE items SET attempts = attempt
    resp = POST /v1/detect (timeout 60 s)
    INSERT attempts(...)                      # เก็บ upstream, request_id, http_status, latency
    if resp.status == 200: บันทึกผล → คิดสถานะ → break
    sleep(250 ms * attempt)                   # ระหว่างนี้สถานะยังเป็น PROCESSING
else:
    UPDATE items SET status='ERROR', error=<สาเหตุล่าสุด>
```

- ไม่สำเร็จ = HTTP ไม่ใช่ 200 · timeout 60 วินาที · เชื่อมต่อไม่ได้ · ตอบ 200 แต่ JSON แปลงไม่ได้
- ส่งซ้ำภายใน worker เดิม รายการจึงไม่กลับเข้าคิวและไม่ถูกนับเป็นการหยิบใหม่ใน G4 · `attempts` ไม่เกิน 3
- worker ที่ตายกลางทาง: ตอนเว็บเริ่ม รายการ `PROCESSING` ที่ `picked_at` เก่ากว่า 5 นาที ถูกส่งต่อจาก attempts เดิม

### 6.4 สถานะ upstream (`/telemetry`)

- ทุกคำตอบที่ได้รับ (สำเร็จหรือไม่) อัปเดต `upstream_stats` ของที่อยู่สุดท้ายใน `X-Upstream`: `count += 1` เมื่อ 200 · `last_ok` = ผลของคำขอล่าสุด · `last_response_at` = เวลาที่ได้คำตอบ
- คำขอที่ล้มเหลวโดยไม่มี `X-Upstream` (เช่น 502 จาก NGINX) ไม่อัปเดตแถวใด
- `data-state = down` เมื่อ `last_ok = false` **หรือ** upstream นี้ไม่มีคำตอบใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี · นอกนั้น `up`
- แถวทั้งหมดของ upstream ที่ตั้งค่าไว้แสดงเสมอ (โหมดจำลอง 2 แถว · โหมด GPU 8 แถวหรือตามจำนวน process) · `data-upstream` ใช้ค่าเดียวกับ `X-Upstream`

---

## 7. ข้อกำหนดของเว็บเพื่อการตรวจ

### 7.1 การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ตอบ 200 `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่แก้ไฟล์ใด (เว็บรัน migration และ seed บัญชีทดสอบเองตอนเริ่ม)
- `.env.example`:

```dotenv
AI_MODE=mock
ENABLE_TEST_API=1
TEST_KEY=hw-test-key
BUG_MODE=0
MOCK_DELAY_MS=200
STUDENT_TAG=hw-34a-5rrb19
AI_BASE_URL=http://nginx:8080
AI_API_KEY=mock-key-not-secret
DATABASE_URL=postgres://roadcount:roadcount@db:5432/roadcount
VAST_INSTANCE_ID=
```

- service ใน `docker-compose.yml`: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1` (ไม่มี service อื่น) · ทุก service มี `deploy.resources.limits`
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และรูปแบบล็อก `hw` (ช่องสุดท้าย `hw-34a-5rrb19`) เขียนที่ `hw/app/logs/nginx_access.log` (bind mount)
- ชุด 30 ภาพได้สถานะสุดท้ายครบภายใน 60 วินาที

### 7.2 บัญชีทดสอบ

รหัสผ่านทุกบัญชี `Hw-test-pass` (seed เฉพาะเมื่อ `AI_MODE=mock`)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน | ในเรื่องนี้ |
|---|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` | เจ้าหน้าที่เขต 1 |
| `staff2` | ผู้ส่งงาน | `U2` | เจ้าหน้าที่เขต 2 |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน | หัวหน้าเวร |
| `admin1` | ผู้ดูแลระบบ | — | เจ้าหน้าที่ไอที |

### 7.3 ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` (FastAPI) ใช้ API contract ข้อ 5 เหมือนฝั่ง GPU · หน่วง `MOCK_DELAY_MS` มิลลิวินาทีต่อรายการ
- ผลมาจากชื่อไฟล์ (ช่อง `name`) ตาม regex `^c(\d+)_b(\d+)_t(\d+)` (มีข้อความต่อท้ายได้ เช่น `c12_b1_t3_a.jpg`) · ไม่ตรงรูปแบบ = `c5_b0_t0` · mock สร้างกรอบ `cls` ตามจำนวน แต่ละกรอบ `conf = 0.9000` และ `conf_threshold = 0.25` `imgsz = 640`
- ชื่อไฟล์มี `poison` → ตอบ 500 ทุกครั้ง · มี `fail2` → ตอบ 500 ใน 2 ครั้งแรกของรายการนั้น แล้วตอบปกติในครั้งที่ 3
- การนับครั้งของ `fail2`: Dispatcher แนบ header `X-Attempt: <1|2|3>` ทุกคำขอ และ mock ตอบ 500 เมื่อ `X-Attempt` ≤ 2 · เหตุผล: ครั้งที่ 1–3 อาจไปคนละ container ตาม `least_conn` ตัวนับใน memory ของ mock จึงใช้ไม่ได้ ส่วน header ทำให้ผลแน่นอนและไม่ต้องเก็บสถานะ (ฝั่ง GPU ไม่สนใจ header นี้)
- API ทดสอบ (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key` ไม่งั้น 403)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ลบ `items` `batches` `attempts` `overrides` `upstream_stats` · คงบัญชีผู้ใช้ · `paused=false` · `last_seq=0` · `consecutive_urgent=0` |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher |

### 7.4 หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input type=file `multiple` `accept=".jpg,.jpeg,.png"`) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 ภาพ) · ปุ่ม `override-open` ในแถว (แสดงเฉพาะผู้ตรวจทาน และแถวที่สถานะเป็น `OK` `WARN` `ALERT` `INVALID`) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select: `OK` `WARN` `ALERT` `INVALID`) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อหน่วยงาน `U1` `U2`) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` · `upstream-row` |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า |

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` · เพิ่ม `data-car` `data-bus` `data-truck` |
| `report-row` | `data-unit` · `data-ok-rate` (`70.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` · `data-state` (`up`/`down` ตามข้อ 6.4) · `data-count` |
| `build-stamp` | ข้อความ `hw-34a-5rrb19 · AI_MODE=mock · <commit 7 ตัว> · <เวลา UTC ISO 8601 ของเซิร์ฟเวอร์>` (โหมด GPU เพิ่ม `· vast:<VAST_INSTANCE_ID>`) · commit มาจาก build arg `GIT_SHA` |

- `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์ในหน้าเดียว ไม่แบ่งหน้า (≥ 300 แถว) ใหม่อยู่บน · รีเฟรชข้อมูลทุก 1 วินาที
- `/report` เปิดมาเป็นวันนี้ตาม Asia/Bangkok · `total` = OK + WARN + ALERT + INVALID + ERROR ของวันนั้น · `telemetry-pending` = จำนวนรายการปกติที่ `QUEUED` + `PROCESSING`
- คำขอที่ถูกปฏิเสธแสดงข้อความใน `submit-error` หรือ `override-error` และไม่บันทึกรายการใด · G6 ตอบ HTTP 429 พร้อม `Retry-After` ที่ `POST /api/batches`
- ผู้ไม่มีสิทธิ์: หน้าเว็บ redirect ไป `/login` · API ตอบ 403 (ยังไม่ล็อกอิน 401)

### 7.5 สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14) และวิธีรองรับ

| รหัส | ทดสอบอะไร | กติกา | คะแนน | รองรับด้วย |
|---|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 | 7.1 · 7.2 · FR-01 |
| V2 | R1 ที่ค่าขอบ 3 จุด | R1 | 2 | 4.1 |
| V3 | R2 ที่ค่าขอบ 3 จุด | R2 | 2 | 4.1 |
| V4 | R3 ที่ค่าขอบ 3 จุด | R3 | 2 | 4.1 |
| V5 | R4 ที่ค่าขอบ 3 จุด (ขนาดภาพจริง) | R4 | 2 | 4.1 · FR-04 |
| V6 | รายการที่เข้าหลายเงื่อนไข | G7 | 1 | 4.1 |
| V7 | ชุด 30 / 31 · ไฟล์ 5,242,880 / 5,242,881 ไบต์ | G1 · G2 | 1 | 6.1 |
| V8 | ชุดด่วน 5 รับ · 6 ปฏิเสธ · `data-urgent` | G3 | 1 | 6.1 |
| V9 | หยุด → ปกติ 10 + ด่วน 5 + 5 → เปิด → `data-seq` | G4 | 1 | 6.2 |
| V10 | `fail2` → ผลปกติ `data-attempts=3` · `poison` → `ERROR` `data-attempts=3` | G5 | 1 | 6.3 · 7.3 |
| V11 | ค้าง 200 รับ · ภาพที่ 201 → 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 | 6.1 |
| V12 | สิทธิ์แก้ผล · เหตุผล 9 · 10 · 11 · สถานะเดิมยังอยู่ | G8 | 1 | 7.4 · ตาราง `overrides` |
| V13 | อัตราปกติและสีแดง 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ (1) · CSV ตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 | ข้อ 8 |
| V14 | `staff2` ไม่เห็น `U1` · `admin1` ส่งและแก้ไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 | FR-12 |
| V15 | ส่ง 30 ภาพ → `upstream-row` 2 แถว `data-count` > 0 · ล็อกมี 2 upstream | — | 1 | `least_conn` + worker 8 ตัว |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 → ไม่มี `ERROR` | — | 1 | `proxy_next_upstream` + G5 |
| V17 | `BUG_MODE=1` ทำให้ไม่ผ่าน ≥ 3 กติกา (R1–R4 · G3–G6) | — | 1 | `BUGS-SECRET.md` |

---

## 8. รายงานรายวัน (G9 · G10 · G11)

```sql
SELECT unit,
       count(*)                                   AS total,
       count(*) FILTER (WHERE status='OK')        AS ok,
       count(*) FILTER (WHERE status='WARN')      AS warn,
       count(*) FILTER (WHERE status='ALERT')     AS alert,
       count(*) FILTER (WHERE status='INVALID')   AS invalid,
       count(*) FILTER (WHERE status='ERROR')     AS error
FROM items
WHERE status IN ('OK','WARN','ALERT','INVALID','ERROR')
  AND (received_at AT TIME ZONE 'Asia/Bangkok')::date = :date
GROUP BY unit;
```

- `status` คือสถานะหลังการแก้ผล · D = ok + warn + alert · D = 0 → `NA` · ไม่งั้น `r10 = floor((2000*ok + D) / (2*D))` แสดง `r10/10` ทศนิยม 1 ตำแหน่ง
- `data-alert = red` เมื่อ `r10 < 700` · `NA` → `none`
- หน่วยงานที่ไม่มีรายการในวันนั้นยังแสดงแถว ค่า 0 และ `NA`
- CSV: `Content-Type: text/csv` · ชื่อไฟล์ `report-<date>.csv` · หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ตัวเลขมาจาก query เดียวกับ `report-row`

## 9. ความปลอดภัย

- รหัสผ่านเก็บแบบ bcrypt · session เป็น cookie `HttpOnly` `SameSite=Lax` ลงนามด้วย secret ที่สุ่มตอนเริ่ม container
- `AI_API_KEY` อ่านเฉพาะฝั่งเซิร์ฟเวอร์ ไม่ขึ้นต้นด้วย `NEXT_PUBLIC_` ไม่ถูกส่งถึงเบราว์เซอร์และไม่เขียนลงล็อก
- ทุก query ใช้ parameter · ไฟล์ภาพเก็บใน `bytea` ไม่เขียนลงดิสก์ด้วยชื่อที่ผู้ใช้ส่งมา · ชื่อไฟล์ใน `data-item` ถูก escape โดย React
- API ทดสอบปิดเมื่อ `ENABLE_TEST_API` ไม่ใช่ `1` (ใช้ใน `.env` ของโหมด GPU)
