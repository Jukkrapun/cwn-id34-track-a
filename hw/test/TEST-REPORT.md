# TEST REPORT · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น D4 · รัน Playwright ทุก Test Case ของ [`TEST-PLAN.md`](TEST-PLAN.md) (v2.1 · 61 ข้อ) พร้อม GIF 1 ไฟล์ต่อ 1 Test Case · ผลการล่าบั๊ก (D5) อยู่ใน [`BUG-HUNT.md`](BUG-HUNT.md)

## 1. การรัน

| เรื่อง | ค่า |
|---|---|
| วันที่และเวลา (รอบสุดท้ายที่ใช้รายงาน · รอบที่ 2) | 2026-12-18 · 17:52:28–18:02:51 (Asia/Bangkok) = 10:52:28Z–11:02:51Z · ใช้เวลา 10.4 นาที |
| รอบก่อนหน้า (รอบที่ 1) | 2026-12-18 · 16:46:37–16:56:47 (Asia/Bangkok) · commit `39e8d07` · 60/61 ผ่าน (TC-SYS-1 ไม่ผ่าน = เว็บผิด) |
| ผู้รัน | Claude (sub-agent ของ Claude Code session หลัก) |
| commit | `94372b7` (`git rev-parse --short HEAD` · มีการแก้ `build-stamp` ของ session หลัก) · ชุดทดสอบใน `hw/test/e2e/` เหมือนรอบที่ 1 ทุกบรรทัด |
| ระบบที่ทดสอบ | `hw/app` build ใหม่ทั้งชุด (`docker compose -p roadcount34 up -d --build`) จาก `.env.example` ไม่แก้ไฟล์ · `build-stamp` = `hw-34a-5rrb19 · AI_MODE=mock · 94372b7 · <เวลา UTC>` · **`BUG_MODE=0`** (ยืนยันด้วย `docker compose -p roadcount34 exec -T web printenv BUG_MODE` → `0`) · `AI_MODE=mock` · `MOCK_DELAY_MS=200` |
| image | `roadcount34-web` · `roadcount34-mock-ai-0` · `roadcount34-mock-ai-1` (build จาก repo) · `postgres:16-alpine` · `nginx:alpine` |
| เครื่องมือ | Windows 11 · Docker 27.5.1 · Compose 2.32.4 · Node 24.22.1 · `@playwright/test` 1.66.1 (Chromium) · Python 3.13.2 + Pillow 13.0.0 · ffmpeg/ffprobe N-128532 (2026-11-06) |
| ค่า Playwright | `workers: 1` · `retries: 0` · viewport 960 × 540 · `video: on` (960 × 540) · reporter `list` + `json` → `hw/test/evidence/results-d4.json` + `junit` → `hw/test/evidence/junit-d4.xml` · log ของรอบนี้ `hw/test/evidence/run-d4.log` |
| ไฟล์ทดสอบ | สร้างและตรวจใหม่ทุกรอบใน `globalSetup` ด้วย `hw/test/e2e/tools/make_fixtures.py` → `hw/test/.work/fixtures/` (626 ไฟล์ · git-ignored) |

### คำสั่งรันซ้ำ

```powershell
# ถือ lock พอร์ต 3430 ก่อน (D:\Project\track-4-ai-vibe-codeing\final-homework\.stack-lock)
cd hw/app
Copy-Item .env.example .env
docker compose -p roadcount34 up -d --build          # รอ GET http://127.0.0.1:3430/api/health = 200
cd ../test/e2e
npm ci                                                # หรือ npm install
npx playwright install chromium
npx playwright test                                   # → hw/test/evidence/results-d4.json · junit-d4.xml
node tools/make-gifs.mjs                              # → hw/evidence/gif/TC-*.gif + ตารางตรวจ fps/กว้าง/ยาว/ขนาด
node tools/report-table.mjs                           # ตารางผลรายข้อ (Markdown)
cd ../../app; docker compose -p roadcount34 down; Remove-Item .env
```

## 2. สรุปผล

| กลุ่ม | ทั้งหมด | ผ่าน | ไม่ผ่าน | ข้าม |
|---|---|---|---|---|
| **ทั้งหมด** | **61** | **61** | **0** | 0 |
| P1 | 55 | 55 | 0 | 0 |
| P2 | 6 | 6 | 0 | 0 |
| Test Case ขั้นต่ำของโจทย์ (หัวข้อ 9) | 17 | 17 | 0 | 0 |

**ผ่านทุกข้อ** ในรอบที่ 2 · รอบที่ 1 มีข้อไม่ผ่าน 1 ข้อ (TC-SYS-1 จัดเป็นเว็บผิด) ซึ่งแก้แล้ว ดูข้อ 4 · ไม่มีข้อที่ไม่ผ่านจากแผนผิดหรือสคริปต์ผิดค้างอยู่

## 3. ผลรายข้อ (รอบที่ 2)

เวลา = ระยะเวลาของ Test Case ในรอบที่ 2 · GIF ทุกไฟล์สร้างจากวิดีโอของรอบที่ 2 · 10 fps กว้าง 960 px ยาว ≤ 20 s (ตรวจด้วย `ffprobe` ใน `make-gifs.mjs`)

| รหัส | ชื่อ | P | ผล | เวลา (s) | GIF | ขนาด GIF (MB) |
|---|---|---|---|---|---|---|
| TC-LOGIN-1 | ล็อกอินครบ 4 บัญชี | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-LOGIN-1.gif` | 1.30 |
| TC-LOGIN-2 | รหัสผิด · ผู้ใช้ไม่มีอยู่ · ยังไม่ล็อกอิน | P1 | ผ่าน | 2.8 | `hw/evidence/gif/TC-LOGIN-2.gif` | 0.25 |
| TC-G12-1 | staff2 ไม่เห็นงานของ U1 | P1 | ผ่าน | 5.8 | `hw/evidence/gif/TC-G12-1.gif` | 0.47 |
| TC-G12-2 | admin1 ส่งงาน ดูผล แก้ผล ดูรายงานไม่ได้ | P1 | ผ่าน | 5.5 | `hw/evidence/gif/TC-G12-2.gif` | 0.47 |
| TC-G12-3 | staff1 เปิด /telemetry /report และแก้ผลไม่ได้ | P1 | ผ่าน | 5.6 | `hw/evidence/gif/TC-G12-3.gif` | 0.67 |
| TC-G12-4 | reviewer1 เห็นทุกหน่วยงาน · ส่งงานไม่ได้ | P1 | ผ่าน | 8.8 | `hw/evidence/gif/TC-G12-4.gif` | 0.64 |
| TC-G1-1 | ชุด 0 ภาพ (หน้าเว็บและ API) → 400 | P1 | ผ่าน | 4.1 | `hw/evidence/gif/TC-G1-1.gif` | 0.49 |
| TC-G1-2 | ชุด 29 และ 30 ภาพ · /results ≥ 300 แถวหน้าเดียว ใหม่อยู่บน | P1 | ผ่าน | 20.9 | `hw/evidence/gif/TC-G1-2.gif` | 2.74 |
| TC-G1-3 | ชุด 31 ภาพ → ปฏิเสธทั้งชุด | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-G1-3.gif` | 0.43 |
| TC-G2-1 | ไฟล์ 5,242,879 และ 5,242,880 ไบต์ → รับ | P1 | ผ่าน | 3.6 | `hw/evidence/gif/TC-G2-1.gif` | 0.48 |
| TC-G2-2 | ไฟล์ 5,242,881 ไบต์ → ปฏิเสธทั้งชุด | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-G2-2.gif` | 0.43 |
| TC-G2-3 | ชนิดไฟล์ผิด (ข้อความ .jpg และ GIF) → ปฏิเสธ | P2 | ผ่าน | 3.3 | `hw/evidence/gif/TC-G2-3.gif` | 0.34 |
| TC-G3-1 | ชุดด่วน 4 และ 5 ภาพ → รับ data-urgent=true | P1 | ผ่าน | 4.1 | `hw/evidence/gif/TC-G3-1.gif` | 1.18 |
| TC-G3-2 | ชุดด่วน 6 ภาพ → ปฏิเสธทั้งชุด | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-G3-2.gif` | 0.42 |
| TC-G6-1 | P นับ QUEUED+PROCESSING ทุกหน่วยงาน · 199 รับ · 201 ปฏิเสธทั้งชุด · 200 รับ | P1 | ผ่าน | 28.2 | `hw/evidence/gif/TC-G6-1.gif` | 1.81 |
| TC-G6-2 | P+n = 201 · 208 · 209 → 429 + Retry-After | P1 | ผ่าน | 9.3 | `hw/evidence/gif/TC-G6-2.gif` | 0.72 |
| TC-G6-3 | ชุดด่วนยังรับเมื่อ P = 200 | P1 | ผ่าน | 18.0 | `hw/evidence/gif/TC-G6-3.gif` | 0.99 |
| TC-G6-4 | งานด่วนที่ค้างไม่ถูกนับใน P | P1 | ผ่าน | 12.3 | `hw/evidence/gif/TC-G6-4.gif` | 1.01 |
| TC-CONTRACT-1 | สัญญา API ของบริการโมเดลผ่าน NGINX และ answer คำนวณซ้ำจาก raw ได้ | P1 | ผ่าน | 7.6 | `hw/evidence/gif/TC-CONTRACT-1.gif` | 0.54 |
| TC-G4-1 | ลำดับ 4:1 ปกติ 10 + ด่วน 5+5 (V9) · ลำดับแสดงตามเวลารับ | P1 | ผ่าน | 7.7 | `hw/evidence/gif/TC-G4-1.gif` | 1.09 |
| TC-G4-2 | ด่วนติดกัน 3→ด่วน · 4→ปกติ · ปกติหมด→ด่วนต่อได้ | P1 | ผ่าน | 5.9 | `hw/evidence/gif/TC-G4-2.gif` | 0.97 |
| TC-G4-3 | ไม่มีปกติรอ ด่วนติดกันไม่จำกัด | P1 | ผ่าน | 5.4 | `hw/evidence/gif/TC-G4-3.gif` | 0.96 |
| TC-G5-1 | fail2 สำเร็จครั้งที่ 3 | P1 | ผ่าน | 4.9 | `hw/evidence/gif/TC-G5-1.gif` | 0.68 |
| TC-G5-2 | poison ล้มเหลว 3 ครั้ง → ERROR ไม่มีครั้งที่ 4 · ส่งใหม่ได้ | P1 | ผ่าน | 12.8 | `hw/evidence/gif/TC-G5-2.gif` | 1.30 |
| TC-G5-3 | ไม่ได้คำตอบภายใน 60 วินาที (ใต้เส้น · เกินเส้น) | P2 | ผ่าน | 235.1 | `hw/evidence/gif/TC-G5-3.gif` | 0.94 |
| TC-FO-1 | หยุด mock-ai-1 แล้วงานยังสำเร็จ (V16) และกลับมาได้ | P1 | ผ่าน | 32.4 | `hw/evidence/gif/TC-FO-1.gif` | 1.84 |
| TC-G8-1 | เหตุผล 9 ตัวอักษร (รวมช่องว่างหัวท้าย) → ปฏิเสธ | P1 | ผ่าน | 6.8 | `hw/evidence/gif/TC-G8-1.gif` | 0.99 |
| TC-G8-2 | เหตุผล 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ เวลา | P1 | ผ่าน | 5.4 | `hw/evidence/gif/TC-G8-2.gif` | 0.55 |
| TC-G8-3 | เหตุผล 11 ตัวอักษร · แก้ซ้ำได้ · ประวัติครบ | P1 | ผ่าน | 6.7 | `hw/evidence/gif/TC-G8-3.gif` | 0.86 |
| TC-G8-4 | เหตุผลภาษาไทย 10 code point → รับ | P2 | ผ่าน | 4.9 | `hw/evidence/gif/TC-G8-4.gif` | 0.52 |
| TC-G10-1 | อัตรา 69.9 → แดง | P1 | ผ่าน | 6.8 | `hw/evidence/gif/TC-G10-1.gif` | 0.57 |
| TC-G10-2 | อัตรา 70.0 → ไม่แดง (ลงตัว และ 69.95 ปัดขึ้น) | P1 | ผ่าน | 14.1 | `hw/evidence/gif/TC-G10-2.gif` | 1.18 |
| TC-G10-3 | อัตรา 70.1 → ไม่แดง | P1 | ผ่าน | 6.2 | `hw/evidence/gif/TC-G10-3.gif` | 0.66 |
| TC-G9-1 | ไม่นับ INVALID และ ERROR · วันตามเวลาส่ง Asia/Bangkok | P1 | ผ่าน | 7.8 | `hw/evidence/gif/TC-G9-1.gif` | 0.97 |
| TC-G9-2 | ตัวหาร 0 → NA | P1 | ผ่าน | 4.7 | `hw/evidence/gif/TC-G9-2.gif` | 0.60 |
| TC-G9-3 | ปัดครึ่งขึ้น 6.25 → 6.3 | P2 | ผ่าน | 3.7 | `hw/evidence/gif/TC-G9-3.gif` | 0.68 |
| TC-G9-4 | อัตราเปลี่ยนตามการแก้ผล | P1 | ผ่าน | 6.5 | `hw/evidence/gif/TC-G9-4.gif` | 1.27 |
| TC-G11-1 | CSV คอลัมน์และตัวเลขตรงกับ report-row | P1 | ผ่าน | 6.3 | `hw/evidence/gif/TC-G11-1.gif` | 0.66 |
| TC-R1-1 | R1 ใต้เส้น T=16 (c15) → OK | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-R1-1.gif` | 0.44 |
| TC-R1-2 | R1 เท่าเส้น T=16 → WARN | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-R1-2.gif` | 0.42 |
| TC-R1-3 | R1 เหนือเส้น T=17 → WARN | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R1-3.gif` | 0.41 |
| TC-R1-4 | R1 ใต้เส้น T=30 → WARN | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R1-4.gif` | 0.42 |
| TC-R1-5 | R1 เท่าเส้น T=31 → ALERT | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R1-5.gif` | 0.40 |
| TC-R1-6 | R1 เหนือเส้น T=32 → ALERT | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R1-6.gif` | 0.41 |
| TC-R2-1 | R2 ใต้เส้น 30% → OK | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-R2-1.gif` | 0.39 |
| TC-R2-2 | R2 เท่าเส้น 40% → OK | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R2-2.gif` | 0.40 |
| TC-R2-3 | R2 เหนือเส้น 50% → WARN | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R2-3.gif` | 0.41 |
| TC-R2-4 | R2 เงื่อนไข T≥1 (T=0 → OK · T=1 → WARN) | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-R2-4.gif` | 0.59 |
| TC-R3-1 | R3 ใต้เส้น truck=7 → WARN | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R3-1.gif` | 0.38 |
| TC-R3-2 | R3 เท่าเส้น truck=8 → ALERT | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R3-2.gif` | 0.38 |
| TC-R3-3 | R3 เหนือเส้น truck=9 → ALERT | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R3-3.gif` | 0.40 |
| TC-R4-1 | R4 ด้านสั้น 319 → INVALID (รวมชื่อไฟล์หลอก) | P1 | ผ่าน | 4.5 | `hw/evidence/gif/TC-R4-1.gif` | 0.57 |
| TC-R4-2 | R4 ด้านสั้น 320 → OK (รวมชื่อไฟล์หลอก) | P1 | ผ่าน | 4.4 | `hw/evidence/gif/TC-R4-2.gif` | 0.59 |
| TC-R4-3 | R4 ด้านสั้น 321 → OK | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-R4-3.gif` | 0.41 |
| TC-R4-4 | R4 ด้านสั้นเป็นความกว้าง 319 → INVALID | P1 | ผ่าน | 3.7 | `hw/evidence/gif/TC-R4-4.gif` | 0.40 |
| TC-PRI-1 | G7 INVALID ชนะ ALERT (640×319 c2_b0_t8) | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-PRI-1.gif` | 0.42 |
| TC-G7-2 | G7 ALERT ชนะ WARN ที่ T ต่ำ (c0_b0_t8) | P1 | ผ่าน | 3.2 | `hw/evidence/gif/TC-G7-2.gif` | 0.39 |
| TC-MOCK-1 | ชื่อไฟล์ไม่ตรงรูปแบบ photo.jpg → OK (c5_b0_t0) | P1 | ผ่าน | 3.3 | `hw/evidence/gif/TC-MOCK-1.gif` | 0.42 |
| TC-SYS-1 | /api/health และ build-stamp | P2 | ผ่าน | 4.3 | `hw/evidence/gif/TC-SYS-1.gif` | 0.63 |
| TC-SYS-2 | NGINX ตรวจ API key · API ทดสอบต้องมี key | P2 | ผ่าน | 4.0 | `hw/evidence/gif/TC-SYS-2.gif` | 0.17 |
| TC-LB-1 | ชุด 30 ภาพ กระจาย 2 upstream ภายใน 60 วินาที (V15) | P1 | ผ่าน | 6.2 | `hw/evidence/gif/TC-LB-1.gif` | 1.20 |

## 4. ข้อที่ไม่ผ่านและการจัดสาเหตุ

รอบที่ 2: **ไม่มีข้อที่ไม่ผ่าน**

ประวัติ (รอบที่ 1 · 2026-12-18 16:46–16:56):

| รหัส | สาเหตุ (รอบที่ 1) | เหตุผล | การแก้ | ผลรอบที่ 2 |
|---|---|---|---|---|
| TC-SYS-1 | **เว็บผิด** | FR-14 ให้ `build-stamp` แสดงรหัส commit แบบสั้น แต่ทุกหน้าแสดง `hw-34a-5rrb19 · AI_MODE=mock · unknown · 2026-12-18T09:56:33.410Z` (ตรงกับ EXPLORATION OBS-1) | session หลักแก้ `build-stamp` เมื่อ 2026-12-18 (`hw/app/web/lib/git-commit.ts` อ่าน HEAD/refs จาก `.git` ที่ mount แบบอ่านอย่างเดียวผ่าน `docker-compose.yml` · `layout.tsx` ใช้ค่านี้) · สคริปต์ทดสอบไม่ได้ถูกแก้หรือลด assertion | **ผ่าน** · `build-stamp` = `hw-34a-5rrb19 · AI_MODE=mock · 94372b7 · <เวลา UTC>` ทุกหน้า · GIF `hw/evidence/gif/TC-SYS-1.gif` |

## 5. การแก้ระหว่าง D4

### 5.1 สคริปต์ผิด (แก้สคริปต์แล้วรันซ้ำ)

| # | Test Case | อาการ | สาเหตุ | การแก้ |
|---|---|---|---|---|
| S-1 | TC-G4-1 | ลำดับแถวบนหน้าไม่ตรงค่าที่คาด | สคริปต์สร้างลำดับที่คาดผิด (`[...U, ...N].reverse()` ทั้งที่ส่งปกติก่อนด่วน) · เว็บแสดง `u10…u01 n10…n01` ซึ่งตรงกับแผน | แก้เป็น `[...N, ...U].reverse()` |
| S-2 | TC-G5-3 | รอบเต็มรอบแรก (16:32) `t1` จบเป็น `ERROR` `attempts=3` แทน `OK` `attempts=1` | เมื่อ TC-G5-2 เพิ่งส่งคำขอ NGINX ยังถือ keep-alive ไป mock · `docker compose pause` แช่ mock ไว้จนตัวจับเวลา keep-alive ของ mock หมด · พอ `unpause` mock ปิดการเชื่อมต่อนั้นทันที NGINX จึงตอบ 502 ทั้ง 2 upstream (ตาราง `attempts`: `502 · 172.20.0.2:8101, 172.20.0.4:8201, roadcount · 10717 ms` แล้ว 502 อีก 2 ครั้ง) · เว็บทำถูกตามกติกา G5 (ล้มเหลว 3 ครั้ง → `ERROR`) · รันเดี่ยวผ่าน | รอ 8 วินาทีก่อน `pause` ทุกครั้ง (ให้ keep-alive หมดอายุก่อน) · รัน G5-2 + G5-3 ติดกันซ้ำแล้วผ่าน · รอบสุดท้ายผ่าน |

### 5.2 แผนผิด/ปรับรายละเอียดแผน (แก้ `TEST-PLAN.md` เป็น v2.1)

| # | ส่วนของแผน | เดิม | ใหม่ | เหตุผล |
|---|---|---|---|---|
| P-1 | §2 · §9 viewport/วิดีโอ | 960 × 600 | 960 × 540 | ตาม brief D4 |
| P-2 | §3 ที่เก็บไฟล์ทดสอบ | `hw/test/fixtures/files/` | `hw/test/.work/fixtures/` (สคริปต์ `hw/test/e2e/tools/make_fixtures.py`) | ไฟล์ใหญ่ (PNG 5 MB × 3) ไม่ commit · git-ignored |
| P-3 | §9 วิธีย่อ GIF | ตัดช่วงด้วย `select` ตาม `segments.json` | ต่อวิดีโอทุกไฟล์ของ TC แล้ว **เร่งด้วย `setpts`** ให้ ≤ 19.5 s · สีลดจาก 64 ลงถึง 16 ถ้าเกิน 1.4 MB | brief D4 ให้เร่งแทนการตัดช่วงสำคัญ |
| P-4 | TC-G6-1 ลำดับขั้น | pause mock ก่อน แล้ว staff1 ส่ง 199 ภาพขณะ Dispatcher ทำงาน · กรอบเวลา 120 s | **PZ** → staff1 ส่ง 199 → pause mock → เปิด Dispatcher · กรอบเวลา 55 s | Dispatcher หมดเวลา 60 s ต่อคำขอแล้ว NGINX ทำเครื่องหมาย upstream ล้ม รายการจะกลายเป็น `ERROR` เร็ว ทำให้ P ลดลงก่อนตรวจ |
| P-5 | TC-G5-3 | ไม่มีช่วงรอ · รอหลัง unpause 70 s | รอ 8 s ก่อน pause ทั้ง 2 ช่วง · ตรวจที่ 30 s ว่ายัง `PROCESSING` `attempts=1` · รอหลัง unpause 20 s | ตามสาเหตุ S-2 · 20 s เพียงพอเพราะการลองซ้ำของ Dispatcher เว้นช่วงไม่เกิน 750 ms |

## 6. ตรวจ Exit Criteria (TEST-PLAN §7)

| # | เงื่อนไข | เป้าหมาย | ผลจริง | สถานะ |
|---|---|---|---|---|
| EX-1 | P1 ผ่าน (`BUG_MODE=0`) | 100% (55/55) | รอบที่ 2: 55/55 = 100% (รอบที่ 1: 55/55) | **ผ่าน** |
| EX-2 | ทั้งหมดผ่าน (`BUG_MODE=0`) | ≥ 95% (≥ 58/61) | รอบที่ 2: 61/61 = 100% (รอบที่ 1: 60/61 = 98.4%) | **ผ่าน** |
| EX-3 | ข้อบกพร่องสูง/วิกฤตที่เปิดอยู่ | 0 | 0 (ข้อบกพร่องกลาง `build-stamp` ปิดแล้ว · รอบที่ 2 ผ่าน) | **ผ่าน** |
| EX-4 | ข้อไม่ผ่านที่ยังไม่จัดสาเหตุ | 0 | 0 (รอบที่ 2 ไม่มีข้อไม่ผ่าน · รอบที่ 1 TC-SYS-1 = เว็บผิด) | **ผ่าน** |
| EX-5 | TC ที่มีผลและ GIF ตามเพดาน | 100% (61/61) · ≤ 3 MB · ≤ 20 s · 10 fps · 960 px · รวม ≤ 80 MB | 61/61 (GIF จากรอบที่ 2) · ใหญ่สุด 2.74 MiB · ยาวสุด 19.5 s · ทุกไฟล์ 10 fps กว้าง 960 · รวม 43.3 MiB (45.5 MB) | **ผ่าน** |
| EX-6 | FR/BR ที่มี TC | 100% (36/36) | 36/36 (ดู TEST-PLAN §5) | **ผ่าน** |
| EX-7 | รันชุดเต็ม 2 รอบติดกันผลเหมือนกัน (flaky = 0) | flaky 0 | รอบที่ 1 (16:46 · commit `39e8d07`): 60/61 · รอบที่ 2 (17:52 · commit `94372b7`): 61/61 · ชุดทดสอบเหมือนกันทุกบรรทัด · ข้อเดียวที่ผลต่างคือ TC-SYS-1 ซึ่งเปลี่ยนเพราะเว็บถูกแก้ (`build-stamp`) ไม่ใช่ความไม่เสถียร · อีก 60 ข้อผลเหมือนกันทั้ง 2 รอบ (ผ่าน) → flaky = 0 | **ผ่าน** |
| EX-8 | D5: กติกาไม่ซ้ำที่ผ่าน D4 แล้วไม่ผ่าน D5 | ≥ 3 | 3 กติกา (R1 · R3 · G3) จาก 18 TC ที่ผ่านใน D4 แต่ไม่ผ่านใน D5 · ดู `BUG-HUNT.md` | **ผ่าน** |

## 7. สรุป GIF

| เรื่อง | ค่า |
|---|---|
| จำนวน | 61 ไฟล์ (1 ไฟล์ต่อ 1 TC) ใน `hw/evidence/gif/` |
| ขนาดรวม | 45,453,762 ไบต์ = 43.3 MiB (เพดาน 80 MB) · เฉลี่ย 0.71 MiB · สร้างจากวิดีโอของรอบที่ 2 |
| ใหญ่สุด | `TC-G1-2.gif` 2.74 MiB (329 แถว · เร่ง ×1.07 · 16 สี) |
| ยาวสุด | 19.5 s (TC-G1-2 · TC-G6-1 · TC-G6-3 · TC-G5-3 · TC-FO-1 ที่ถูกเร่ง · TC-G5-3 เร่งจาก 235 s) |
| รูปแบบ | 10 fps · กว้าง 960 px · palette 64 → 16 สี (`stats_mode=diff` · `diff_mode=rectangle`) · ท้ายคลิปมีกล่อง overlay สรุปค่าที่ตรวจ |
| เครื่องมือ | `hw/test/e2e/tools/make-gifs.mjs` (ต่อวิดีโอ `rec-00…` ตามลำดับ · `ffprobe` ตรวจทุกไฟล์) |

## 8. ข้อสังเกตอื่น

- รอบที่ 2 เว็บตรงข้อกำหนดทุกข้อที่ทดสอบในโหมด `BUG_MODE=0` · ค่าขอบทุกจุดของ R1–R4 · G1–G12 ผ่าน · `build-stamp` ผ่านหลัง session หลักแก้
- `data-upstream` เป็น IP ภายใน docker ซึ่งเปลี่ยนเมื่อสร้าง network ใหม่ (EXPLORATION OBS-2) · สคริปต์จับคู่ด้วยพอร์ตจึงไม่กระทบผล
- ไม่ได้เปิด `hw/docs/BUGS-SECRET.md` และไม่ได้อ่านโค้ด `BUG_MODE` ของเว็บ
