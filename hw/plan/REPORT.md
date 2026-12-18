# REPORT · roadcount

**run:** `roadcount-20261218-100840` · `/workspace/.agent-team/roadcount-20261218-100840` · โจทย์: สร้างระบบ RoadCount (แทร็ก A ข้อ 1 · ป้ายเครื่อง hw-34a-5rrb19 · nonce 5rrb19hwzoe8 · SEED 808996918) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher + โหมดจำลอง NGINX/mock-ai พอร์ต 3430 ตาม /workspace/cwn34a/hw/docs/DESIGN.md และชุด AI: เตรียมข้อมูล + เทรน YOLO11s ไม่เกิน 60 นาที, GPU Serving FastAPI Micro-batching (8101-8104 / 8201-8204) + NGINX c1/c2/c3, สคริปต์วัดชุดลับ/loadgen/failover และ Live Training Dashboard · โครงไฟล์ใน app/ = hw/app/ ของ repository ที่ส่ง

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 7.50 | 0.85 | 15,026 | 1 | ok | ✅ docker-compose.yml |
| B02 | 🖼️ image | cyolo1(ทำ) | cyolo1(ทำ) | 7.50 | 1.23 | 11,351 | 1 | ok | ✅ web/public/logo.png |
| **B03** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 2.25 | 29,500 | 1 | ok | ✅ web/db/schema.sql |
| B04 | 🔍 review | yolo1(ทำ), cyolo1(ตรวจ) | yolo1(ทำ), cyolo1(ตรวจ) | 18.12 | 9.48 | 274,991 | 4 | ok | ✅ web/lib/rules.ts |
| B05 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 7.50 | 1.30 | 28,415 | 1 | ok | ✅ nginx/nginx.conf |
| B06 | 🔍 review | yolo1(ทำ), cyolo1(ตรวจ) | yolo2(ทำ), cyolo1(ตรวจ), yolo1(ทำ) | 36.25 | 2.30 | 513,053 | 6 | ok | ✅ web/dispatcher/index.ts |
| **B07** | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 25.00 | 4.13 | 72,793 | 1 | ok | ✅ web/app/api/submit/route.ts |
| **B08** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 25.00 | 2.83 | 93,454 | 1 | ok | ✅ web/app/results/page.tsx |
| B09 | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 25.00 | 8.08 | 437,375 | 2 | ok | ✅ ai/train/train.py |
| B10 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 3.27 | 46,238 | 1 | ok | ✅ ai/serve/cluster.sh |
| B11 | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 12.50 | 13.58 | 271,684 | 1 | ok | ✅ ai/loadgen/loadgen.py |
| **B12** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 11.45 | 129,291 | 1 | ok | ✅ TEST.md |

- tokens รวมของบล็อก **1,923,171** = ผลรวมจาก ledger ของ run (21 การเรียก) **1,923,171** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 0 ครั้ง · 0 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 101.9 นาที · จริง 117.9 นาที
- บล็อกเสร็จ 12/12

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B06: แผน yolo1(ทำ), cyolo1(ตรวจ) → จริง yolo2(ทำ), cyolo1(ตรวจ), yolo1(ทำ)
- B07: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- B09: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- B11: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)
- event worker_stop:  → โควตา 90% ≥ เกณฑ์ 80%

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"cyolo": 0.2683, "image": 0.1644, "review": 0.2167, "yolo": 0.3272}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น

## บล็อกที่คลาดจากแผนมากที่สุดและเหตุผล (เขียนโดย session หลัก)

> หมายเหตุการอ่านตาราง: run นี้มี 2 รอบ (รอบแรก `run.log` และ `--resume` ใน `run-resume.log`) คอลัมน์ "นาทีจริง" ของ B06/B09 เป็นเวลาของรอบที่ผ่าน ส่วน "ครั้ง" และ tokens นับรวมทั้ง 2 รอบ

**B06 Dispatcher (แผน 36.25 นาที)**: บล็อกเดียวที่ตรงกับ "บล็อกเสี่ยงที่สุด" ใน PLAN.md ข้อ 7
- รอบแรกใช้ 1,067.9 วินาที (≈ 17.8 นาที) ผ่าน review ไป 2 รอบแต่ยังไม่ได้ `APPROVED` เพราะ `max_rounds=2`
- ผู้ตรวจ (cyolo1) จับบั๊กจริงได้ในรอบ 2: `fetch` ตาม redirect อัตโนมัติ ทำให้ 307→500 ถูกส่งจริง 6 ครั้ง แม้บันทึกไว้ 3 ครั้ง ซึ่งผิด G5
- รอบ resume เพิ่ม `max_rounds=3` และส่งข้อเสนอของผู้ตรวจเข้า prompt แล้วผ่านในรอบแรก ใช้ 2.30 นาที
- รวม 2 รอบประมาณ 20 นาที เร็วกว่าแผน แต่ใช้ tokens มากที่สุด (513k) เพราะผู้ตรวจอ่านโค้ดทั้งไฟล์ทุกรอบ

**B09 Train pipeline (แผน 25 นาที)**: ล้มในรอบแรกด้วย timeout 600 วินาที
- prompt สั่งให้เขียนไฟล์เดียว (`train.py`) แต่เกณฑ์เสร็จต้องการ 3 ไฟล์
- resume ขยาย timeout เป็น 1,500 วินาที และอนุญาตทุกไฟล์ใต้ `ai/train/` แล้วจึงผ่าน

**B11 (แผน 12.5 → จริง 13.58 นาที)**: บล็อกเดียวที่ช้ากว่าแผน
- ต้องเขียน 4 ส่วน (eval_hidden, loadgen, failover, dashboard) แต่ประเมินไว้เป็นงานเดียว

**B12**: ทำหน้าที่รวมระบบตามแผน และเติมส่วนที่บล็อกอื่นเขียนไม่ได้เพราะจำกัดไฟล์ (API ที่เหลือ, หน้าเว็บ, `mock-ai/server.py`, `package.json`)

**บทเรียน**
- กฎ "เขียนได้ไฟล์เดียว" ของ export ทำให้งานที่มีหลายไฟล์ล้มหรือต้องไปกองที่ B12
- แผนรอบถัดไป (แทร็ก B) จะระบุโฟลเดอร์ที่อนุญาตให้เขียนตั้งแต่แรก และให้ review block มี `max_rounds=3`

**ตรวจซ้ำจาก repository โดย session หลัก (18 ธ.ค. 2026)**
- `cp .env.example .env && docker compose -p roadcount34 up -d --build` แล้ว `/api/health` ได้ HTTP 200 `{"status":"ok"}`
- `nginx -t` ผ่าน และ `scripts/smoke.py` PASS ทุกข้อ: 30/30 ใน 1.167 วินาที (8101:15 / 8201:15) และ failover 20/20 ใน 2.519 วินาที
