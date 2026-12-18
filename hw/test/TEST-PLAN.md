# TEST PLAN · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น D2 (ปรับตามผลตรวจไขว้ D3 · ดู [`PLAN-REVIEW.md`](PLAN-REVIEW.md)) · อ้างอิง: `hw/docs/REQUIREMENTS.md` (FR-01–FR-20 · BR-G1–BR-G12 · BR-R1–BR-R4) · `hw/docs/DESIGN.md` · `hw/docs/TEST-DATA.md` · โจทย์ `problems/01_roadcount.md` หัวข้อ 5 และ 9 · ผลสำรวจ [`EXPLORATION.md`](EXPLORATION.md)

| สรุป | ค่า |
|---|---|
| รุ่นของแผน | v2.1 (2026-12-18 · ปรับรายละเอียดตอนเขียนสคริปต์ D4 ดู `TEST-REPORT.md` ข้อ "การแก้ระหว่าง D4") · v2 (2026-12-18) · v1 มี 58 Test Case → v2 มี **61** Test Case (เพิ่ม TC-R2-4 · TC-G5-3 · TC-CONTRACT-1) |
| จำนวน Test Case | **61** (Test Case ขั้นต่ำของโจทย์หัวข้อ 9 ครบ **17** ข้อ · R2/R4 เพิ่ม **2** ข้อ · กติกากลาง G1–G12 **35** ข้อ · ล็อกอิน/ระบบ/สัญญา API/กระจายงาน/Failover **7** ข้อ) |
| Priority | P1 = 55 · P2 = 6 |
| Traceability | FR 20/20 · BR 16/16 มี Test Case ≥ 1 ข้อ (ไม่มีข้อที่ไม่ครอบคลุม) |
| เครื่องมือ | Playwright Test (TypeScript) ใน `hw/test/e2e/` · Chromium · ภาพทดสอบสร้างด้วย Pillow · ตรวจฐานข้อมูลด้วย `psql` ใน container `db` |

---

## 1. ขอบเขตและแนวทาง

**อยู่ในขอบเขต** (โหมดจำลอง `AI_MODE=mock` · `BUG_MODE=0` ใน D4 และ `BUG_MODE=1` ใน D5)
- กติกาเฉพาะข้อ R1–R4 และ G7 ที่ค่าขอบทุกจุดของตารางโจทย์ · รูปแบบจำลอง (ชื่อไฟล์ `c<car>_b<bus>_t<truck>`)
- กติกากลาง G1–G12 ที่ค่าขอบ (ต่ำกว่า · เท่ากับ · สูงกว่าเส้น) ผ่านหน้าเว็บจริงและ `data-testid` / `data-*` ตามข้อกำหนดเว็บ
- การล็อกอิน · สิทธิ์ · `/api/health` · `build-stamp` · สัญญา API ของบริการโมเดล (`POST /v1/detect` ผ่าน NGINX) · การกระจายงานไป 2 upstream · Failover เมื่อหยุด `mock-ai-1` · การตรวจ API key ที่ NGINX

**นอกขอบเขต** (ตรวจในระยะอื่น)
- ความแม่นของโมเดลจริง (NFR-02 · NFR-03) และ SLO ของ Serving บน GPU (NFR-01 · NFR-07 ส่วน GPU) → ระยะ M และ C
- FR-20 ส่วนที่รันบน GPU จริง (FastAPI + Micro-batching · กรอบที่ `conf` หลากหลายค่า) → หลักฐานระยะ C: ไฟล์ predictions ใน `hw/results/` ตาม schema กลางของแทร็ก A (มี `raw.boxes` ที่ `conf` ต่างกันและ `answer` ที่คำนวณซ้ำได้) · `hw/results/serving/` (ล็อก NGINX · `loadgen_raw.jsonl`) · ระยะ D ตรวจสัญญาเดียวกันผ่าน mock ใน TC-CONTRACT-1

**แนวทาง**
1. **Boundary Value Analysis** ทุกกติกาที่มีตัวเลข: ทดสอบค่าเท่ากับเส้น ต่ำกว่า 1 และสูงกว่า 1 (บั๊กที่ฝังไว้เป็นบั๊กค่าขอบใน R1–R4 / G3–G6 ที่ผู้เขียนแผนไม่รู้ตำแหน่ง จึงครอบทุกจุดที่โจทย์กำหนด) · ไม่ใช้ค่าที่ต้องจับเวลาระดับมิลลิวินาที (กรณีที่เกี่ยวกับเวลาใช้ระยะห่างจากเส้นหลายวินาที)
2. **ทดสอบผ่านหน้าเว็บ** (ผู้ใช้จริงกด `submit-send` · `override-submit` · `report-export-csv`) และตรวจผลจาก `data-*` · ตรวจรหัส HTTP / header จาก response ที่หน้าเว็บเรียก (`page.waitForResponse`) หรือ `context.request` ที่ใช้ cookie ของบทบาทนั้น
3. **ทุก Test Case เป็นอิสระ**: ขั้นแรกเสมอคือ `POST /api/test/reset` (header `X-Test-Key: hw-test-key`) → ต้องได้ 200 `{"ok":true}` · ก่อน reset ตรวจว่า `mock-ai-0` `mock-ai-1` ทำงานและไม่ถูก pause (`docker compose -p roadcount34 ps`) ถ้าไม่ ให้ `start` / `unpause` แล้วรอ readiness ตาม RK-4
4. **บทบาทและ session (ข้อ D3 RV-10)**: helper `asRole(role)` สร้าง `browser.newContext()` ใหม่ต่อบทบาท (`staff1` `staff2` `reviewer1` `admin1`) แล้วล็อกอินผ่าน `/login` ทุก TC (session ไม่ข้าม TC) · ทุกขั้นในตารางระบุบทบาทที่ทำขั้นนั้น · context ที่บันทึก GIF คือ context ของบทบาทที่ทำขั้นหลักของ TC · context เตรียมข้อมูลเป็น context แยกที่ไม่บันทึกวิดีโอ · คำขอควบคุม (`/api/test/reset` · `/api/test/dispatcher`) ส่งผ่าน `APIRequestContext` ที่ตั้ง `extraHTTPHeaders: {"X-Test-Key": "hw-test-key"}` เสมอ
5. **รอผลแบบ poll** ไม่ใช้ sleep ตายตัว: อ่าน `result-row` ทุก 500 ms จนทุกแถวที่สนใจมีสถานะสุดท้าย (`OK` `WARN` `ALERT` `INVALID` `ERROR`) ไม่เกิน 60 วินาที (ยกเว้น TC-G5-3 ที่ใช้ 240 วินาที)
6. **จับคู่ upstream ด้วยพอร์ต** (`:8101` = `mock-ai-0` · `:8201` = `mock-ai-1`) เพราะ `data-upstream` เป็น IP ภายใน docker ที่เปลี่ยนได้ (EXPLORATION OBS-2)
7. **ตรวจฐานข้อมูลแบบอ่านอย่างเดียว** เมื่อหน้าเว็บไม่แสดงข้อมูล (ประวัติการแก้ผล · ขนาดภาพที่เก็บ · `raw`/`answer`): `docker compose -p roadcount34 exec -T db psql -U roadcount -d roadcount -At -c "<SQL>"` ตาม ER ใน DESIGN ข้อ 2 · มีข้อยกเว้นเดียวที่แก้ข้อมูล: TC-G9-1 ตั้ง `received_at` ของ 2 แถวเพื่อทดสอบเส้นแบ่งวัน (ระบุในขั้นตอน)
8. ไม่เปิด `hw/docs/BUGS-SECRET.md` และไม่อ่านโค้ด `BUG_MODE` ของเว็บจนจบ D5

## 2. สภาพแวดล้อม

| เรื่อง | ค่า |
|---|---|
| เครื่อง | Windows 11 · Docker Desktop · 8 CPU · RAM 14 GB |
| เปิดระบบ D4 | `cd hw/app` → `Copy-Item .env.example .env` (ไม่แก้ไฟล์) → `docker compose -p roadcount34 up -d --build` → poll `GET http://127.0.0.1:3430/api/health` จนได้ 200 → `docker compose -p roadcount34 exec -T web printenv BUG_MODE` ต้องได้ `0` |
| เปิดระบบ D5 (ข้อ D3 RV-13) | `docker compose -p roadcount34 down` (คง volume) → `Copy-Item .env.example .env` → แก้ใน `.env` บรรทัดเดียว `BUG_MODE=1` → `docker compose -p roadcount34 up -d --build --force-recreate` (สร้าง container ใหม่ เพราะเว็บอ่าน `BUG_MODE` ตอนเริ่ม process) → health 200 → `docker compose -p roadcount34 exec -T web printenv BUG_MODE` ต้องได้ `1` · จบ D5 แล้ว `down` และลบ `.env` |
| ค่าใน `.env` | `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` (D5 = `1`) · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-34a-5rrb19` |
| service | `web` (127.0.0.1:3430) · `db` · `nginx` (8080 ภายใน network) · `mock-ai-0` (:8101) · `mock-ai-1` (:8201) |
| บัญชี | `staff1` (U1) · `staff2` (U2) · `reviewer1` · `admin1` · รหัส `Hw-test-pass` |
| ล็อก NGINX | `hw/app/logs/nginx_access.log` (ไฟล์ต่อเนื่อง ไม่หมุน → สคริปต์จำจำนวนบรรทัดก่อนเริ่ม TC แล้วอ่านเฉพาะบรรทัดใหม่) · 9 ช่องคั่นด้วยขีดตั้ง (ASCII 124): `request_id` `msec` `upstream_addr` `upstream_response_time` `request_time` `status` `method` `uri` `tag` |
| เบราว์เซอร์ | Playwright Chromium · viewport 960 × 540 (ตรงกับความกว้าง GIF · ตาม brief D4) · `workers: 1` (ทุก TC ใช้ระบบเดียวกันและ reset ทั้งระบบ จึงรันขนานไม่ได้) |
| พอร์ตร่วม | พอร์ต 3430 ใช้ร่วมกับแทร็ก B → ต้องถือ lock `D:\Project\track-4-ai-vibe-codeing\final-homework\.stack-lock` ก่อน `up` และปล่อยหลัง `down` |
| เวลา | ห้ามรันชุด report (G9–G11) ช่วง 23:55–00:05 Asia/Bangkok (วันของรายการอาจข้ามวัน) |

## 3. ข้อมูลทดสอบ

สร้างด้วย `hw/test/e2e/tools/make_fixtures.py` (Pillow · ตามสคริปต์ใน `TEST-DATA.md` ข้อ 1 + ไฟล์เพิ่มด้านล่าง) ลงที่ `hw/test/.work/fixtures/` (git-ignored · ไม่ commit ไฟล์ใหญ่ · สร้างใหม่ใน `globalSetup` ของ Playwright)

**การตรวจไฟล์หลังสร้าง (ข้อ D3 RV-15)** แยก 2 กลุ่ม
- ภาพจริง (`.jpg` `.png`): เปิดด้วย Pillow ได้ · ขนาดพิกเซลตรงตามตาราง · ไฟล์ G2 มีขนาดไบต์พอดี
- ไฟล์เสียโดยตั้งใจ: `c5_b0_t0_fake.jpg` ขนาด 20 ไบต์ · 3 ไบต์แรกไม่ใช่ `FF D8 FF` และ 4 ไบต์แรกไม่ใช่ `89 50 4E 47` · Pillow เปิดไม่ได้ (`UnidentifiedImageError`) · `c5_b0_t0.gif` ขึ้นต้นด้วย `GIF8`

| กลุ่ม | ไฟล์ | ขนาดภาพ | ใช้ใน |
|---|---|---|---|
| R1–R3 | `c15_b0_t0` `c16_b0_t0` `c17_b0_t0` `c30_b0_t0` `c31_b0_t0` `c32_b0_t0` `c7_b3_t0` `c6_b4_t0` `c5_b5_t0` `c9_b0_t7` `c8_b0_t8` `c7_b0_t9` (`.jpg`) | 640 × 640 | TC-R1-* · TC-R2-* · TC-R3-* |
| R2 T ต่ำ (ไฟล์เพิ่ม) | `c0_b0_t0.jpg` · `c0_b1_t0.jpg` | 640 × 640 | TC-R2-4 |
| R4 | `c5_b0_t0_h319.jpg` · `c5_b0_t0_h320.jpg` · `c5_b0_t0_h321.jpg` · `c5_b0_t0_w319.jpg` | 640 × 319 · 640 × 320 · 640 × 321 · 319 × 640 | TC-R4-* |
| R4 ชื่อหลอก (ไฟล์เพิ่ม · ข้อ D3 RV-2) | `c5_b0_t0_h320_decoy.jpg` (ภาพจริง **640 × 319**) · `c5_b0_t0_h319_decoy.jpg` (ภาพจริง **640 × 320**) | ตามวงเล็บ | TC-R4-1 · TC-R4-2 |
| G7 / mock / สัญญา | `c2_b0_t8_h319.jpg` (640 × 319) · `c0_b0_t8.jpg` (640 × 640) · `photo.jpg` (640 × 640) · `c12_b1_t3.jpg` (640 × 640) | | TC-PRI-1 · TC-G7-2 · TC-MOCK-1 · TC-CONTRACT-1 |
| G1 | `c5_b0_t0_01.jpg` … `c5_b0_t0_31.jpg` · `c5_b0_t0_p001.jpg` … `c5_b0_t0_p329.jpg` (ชื่อไม่ซ้ำ) | 640 × 640 | TC-G1-* · TC-G6-* · TC-LB-1 · TC-FO-1 |
| G2 | `c5_b0_t0_s5242879.png` (5,242,879 B) · `c5_b0_t0_s5242880.png` (5,242,880 B) · `c5_b0_t0_s5242881.png` (5,242,881 B) · `c5_b0_t0_fake.jpg` (ข้อความ 20 B) · `c5_b0_t0.gif` | 640 × 640 | TC-G2-* |
| G3 / G4 | `c5_b0_t0_n01.jpg` … `_n10.jpg` · `c5_b0_t0_u01.jpg` … `_u10.jpg` | 640 × 640 | TC-G3-* · TC-G4-* · TC-G6-* |
| G5 | `c5_b0_t0_fail2.jpg` · `c5_b0_t0_poison.jpg` · `c5_b0_t0_t1.jpg` · `c5_b0_t0_t2.jpg` | 640 × 640 | TC-G5-* |
| G8 | `c16_b0_t0_w.jpg` (`WARN`) | 640 × 640 | TC-G8-* · TC-G12-* |
| G9–G11 (ชื่อไม่ซ้ำ) | `OK` = `c5_b0_t0_k001.jpg` … `_k142.jpg` · `WARN` = `c16_b0_t0_k01.jpg` … `_k61.jpg` · `ALERT` = `c31_b0_t0_k01.jpg` · `INVALID` = `c5_b0_t0_h319_k01.jpg` … `_k05.jpg` (640 × 319) · `ERROR` = `c5_b0_t0_poison_k01.jpg` · เส้นแบ่งวัน = `c5_b0_t0_d1.jpg` · `c5_b0_t0_d2.jpg` | 640 × 640 เว้นแต่ระบุ | TC-G9-* · TC-G10-* · TC-G11-1 |

ข้อความเหตุผลของ G8 (นับ Unicode code point หลังตัดช่องว่างหัวท้าย): `wrong cnt` = 9 · `   wrong cnt   ` = 9 · `wrong cnt!` = 10 · `wrong count` = 11 · `นับรถผิดคน` = 10 (น ั บ ร ถ ผ ิ ด ค น)

ค่าที่คำนวณไว้ล่วงหน้า (`r10 = ⌊(2000 × OK + D) ÷ 2D⌋`): 51/73 → 699 (69.9) · 7/10 → 700 (70.0) · 142/203 → 700 (69.95… ปัดเป็น 70.0) · 47/67 → 701 (70.1) · 1/16 → 63 (6.3) · 6/10 → 600 · 8/11 → 727 (72.7) · `Retry-After`: P + n = 201 → 60 · 208 → 60 · 209 → 120

### 3.1 รหัส Test Case ของแผนนี้เทียบกับ `TEST-DATA.md` (ข้อ D3 RV-17)

รหัสขั้นต่ำ 17 ข้อ (TC-R1-* · TC-R2-1…3 · TC-R3-* · TC-R4-1…3 · TC-PRI-1 · TC-MOCK-1) และ TC-R2-4 · TC-R4-4 · TC-G10-1…3 · TC-G11-1 มีความหมายตรงกันทั้งสองเอกสาร · รหัสที่ต่างกัน:

| `TEST-DATA.md` | แผนนี้ | `TEST-DATA.md` | แผนนี้ |
|---|---|---|---|
| TC-G1-2 (29) · TC-G1-3 (30) | TC-G1-2 | TC-G1-4 (31) | TC-G1-3 |
| TC-G2-1 · TC-G2-2 | TC-G2-1 | TC-G2-3 | TC-G2-2 |
| TC-G2-4 · TC-G2-5 | TC-G2-3 | TC-G3-1 · TC-G3-2 | TC-G3-1 |
| TC-G3-3 | TC-G3-2 | TC-G3-4 (6 ไม่ด่วน) | TC-G1-2 (30 ไม่ด่วนรับ) |
| TC-G4-2 · TC-G4-3 | TC-G4-2 | TC-G4-4 | TC-G4-3 |
| TC-G5-1 · TC-G5-3 | TC-G5-1 | TC-G5-2 | TC-G5-2 |
| TC-G6-1 · TC-G6-2 · TC-G6-6 | TC-G6-1 | TC-G6-3 · TC-G6-4 | TC-G6-2 |
| TC-G6-5 | TC-G6-3 | TC-G7-2 (`c9_b0_t7`) | TC-R3-1 (TC-G7-2 ของแผน = `c0_b0_t8`) |
| TC-G8-1 · TC-G8-4 | TC-G8-1 | TC-G8-5 (ไทย 16) | TC-G8-4 (ไทย 10 code point) |
| TC-G8-6 | TC-G12-3 | TC-G9-3 (66.7) | ไม่ใช้ · TC-G9-3 ของแผน = 6.25 → 6.3 |
| TC-G12-2 · TC-G12-3 | TC-G12-2 | TC-G12-4 | TC-G12-3 |
| TC-G12-5 | TC-G12-4 | TC-SYS-1 · TC-SYS-2 · TC-SYS-3 | TC-LB-1 · TC-FO-1 · TC-SYS-2 |

---

## 4. Test Case

สัญลักษณ์ในช่อง Preconditions: **R** = `POST /api/test/reset` → 200 (ทุก TC) · **L:x** = context ใหม่ของ x ล็อกอินผ่าน `/login` · **PZ** = `POST /api/test/dispatcher {"paused":true}` (มี `X-Test-Key`) · **DB** = ตรวจด้วย `psql` ตามแนวทางข้อ 7 · "รอผล" = poll `result-row` จนสถานะสุดท้ายครบ (≤ 60 s)
ทุกการส่งชุดทำที่ `/submit` ใน context ของบทบาทที่ระบุ: `submit-files.setInputFiles(...)` → (ติ๊ก `submit-urgent` ถ้าระบุ "ด่วน") → คลิก `submit-send` แล้วเก็บ response ของ `POST /api/batches`

### 4.1 Test Case ขั้นต่ำของโจทย์ (หัวข้อ 9) · R1–R4 · G7 · mock — `e2e/rules.spec.ts`

ทุกข้อ: Preconditions = **R** · **L:staff1** · staff1 ส่งชุดปกติตามไฟล์ที่ระบุ → รอผล → อ่านแถว `result-row[data-item="<ไฟล์>"]`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน (ไฟล์ที่ส่ง) | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-R1-1 | R1 ใต้เส้น T = 16 | BR-R1 · FR-07 · FR-08 · FR-16 | R · L:staff1 | ส่ง `c15_b0_t0.jpg` (640 × 640) | `data-status="OK"` · `data-original-status="OK"` · `data-car="15"` `data-bus="0"` `data-truck="0"` · `data-unit="U1"` `data-urgent="false"` `data-attempts="1"` · `data-seq="1"` · `data-request-id` ตรง `^[0-9a-f]{32}$` · `data-upstream` ลงท้าย `:8101` หรือ `:8201` | P1 |
| TC-R1-2 | R1 เท่าเส้น T = 16 | BR-R1 · FR-07 | R · L:staff1 | ส่ง `c16_b0_t0.jpg` | `data-status="WARN"` | P1 |
| TC-R1-3 | R1 เหนือเส้น T = 16 | BR-R1 · FR-07 | R · L:staff1 | ส่ง `c17_b0_t0.jpg` | `data-status="WARN"` | P1 |
| TC-R1-4 | R1 ใต้เส้น T = 31 | BR-R1 · FR-07 | R · L:staff1 | ส่ง `c30_b0_t0.jpg` | `data-status="WARN"` | P1 |
| TC-R1-5 | R1 เท่าเส้น T = 31 | BR-R1 · FR-07 | R · L:staff1 | ส่ง `c31_b0_t0.jpg` | `data-status="ALERT"` | P1 |
| TC-R1-6 | R1 เหนือเส้น T = 31 | BR-R1 · FR-07 | R · L:staff1 | ส่ง `c32_b0_t0.jpg` | `data-status="ALERT"` | P1 |
| TC-R2-1 | R2 ใต้เส้น H/T = 40% (30%) | BR-R2 · FR-07 | R · L:staff1 | ส่ง `c7_b3_t0.jpg` (T 10 · H 3) | `data-status="OK"` | P1 |
| TC-R2-2 | R2 เท่าเส้น 40% | BR-R2 · FR-07 | R · L:staff1 | ส่ง `c6_b4_t0.jpg` (T 10 · H 4) | `data-status="OK"` (40% พอดีไม่เลื่อนระดับ) | P1 |
| TC-R2-3 | R2 เหนือเส้น (50%) | BR-R2 · FR-07 | R · L:staff1 | ส่ง `c5_b5_t0.jpg` (T 10 · H 5) | `data-status="WARN"` | P1 |
| TC-R2-4 | R2 เงื่อนไข T ≥ 1 (T = 0 และ T = 1) | BR-R2 · FR-07 | R · L:staff1 | 1) ส่ง `c0_b0_t0.jpg` (T 0) 2) ส่ง `c0_b1_t0.jpg` (T 1 · H 100%) | ขั้น 1: `data-status="OK"` (ไม่ ERROR จากการหารด้วยศูนย์) · ขั้น 2: `data-status="WARN"` | P1 |
| TC-R3-1 | R3 ใต้เส้น truck = 8 | BR-R3 · BR-R1 · BR-R2 · FR-07 | R · L:staff1 | ส่ง `c9_b0_t7.jpg` (T 16 · 43.8%) | `data-status="WARN"` (ไม่ใช่ `ALERT`) | P1 |
| TC-R3-2 | R3 เท่าเส้น truck = 8 | BR-R3 · FR-07 | R · L:staff1 | ส่ง `c8_b0_t8.jpg` | `data-status="ALERT"` | P1 |
| TC-R3-3 | R3 เหนือเส้น truck = 9 | BR-R3 · FR-07 | R · L:staff1 | ส่ง `c7_b0_t9.jpg` | `data-status="ALERT"` | P1 |
| TC-R4-1 | R4 ด้านสั้น 319 | BR-R4 · FR-04 · FR-07 | R · L:staff1 | 1) ส่ง `c5_b0_t0_h319.jpg` (ภาพจริง 640 × 319) 2) ส่ง `c5_b0_t0_h320_decoy.jpg` (ชื่อบอก 320 แต่ภาพจริง 640 × 319) 3) **DB** `SELECT item_name, width, height FROM items` | ขั้น 1–2: `data-status="INVALID"` ทั้งคู่ · `data-car="5"` · `data-seq` ไม่ว่าง (ยังถูกส่งไปโมเดล) · ขั้น 3: ทั้ง 2 แถว `width=640` `height=319` | P1 |
| TC-R4-2 | R4 ด้านสั้น 320 | BR-R4 · FR-04 | R · L:staff1 | 1) ส่ง `c5_b0_t0_h320.jpg` (640 × 320) 2) ส่ง `c5_b0_t0_h319_decoy.jpg` (ชื่อบอก 319 แต่ภาพจริง 640 × 320) 3) **DB** อ่าน `width` `height` | ขั้น 1–2: `data-status="OK"` ทั้งคู่ · ขั้น 3: `width=640` `height=320` ทั้งคู่ | P1 |
| TC-R4-3 | R4 ด้านสั้น 321 | BR-R4 · FR-04 | R · L:staff1 | ส่ง `c5_b0_t0_h321.jpg` (640 × 321) | `data-status="OK"` | P1 |
| TC-R4-4 | R4 ด้านสั้นเป็นความกว้าง 319 | BR-R4 · FR-04 | R · L:staff1 | ส่ง `c5_b0_t0_w319.jpg` (319 × 640) · **DB** อ่าน `width` `height` | `data-status="INVALID"` · `width=319` `height=640` | P1 |
| TC-PRI-1 | G7 INVALID ชนะ ALERT | BR-G7 · BR-R3 · BR-R4 | R · L:staff1 | ส่ง `c2_b0_t8_h319.jpg` (640 × 319 · truck 8) | `data-status="INVALID"` · `data-truck="8"` | P1 |
| TC-G7-2 | G7 ALERT ชนะ WARN ที่ T ต่ำ | BR-G7 · BR-R2 · BR-R3 | R · L:staff1 | ส่ง `c0_b0_t8.jpg` (T 8 · H 100% → R2 `WARN` · truck 8 → R3 `ALERT`) | `data-status="ALERT"` | P1 |
| TC-MOCK-1 | ชื่อไฟล์ไม่ตรงรูปแบบ | FR-16 · BR-R1 | R · L:staff1 | ส่ง `photo.jpg` (640 × 640) | `data-status="OK"` · `data-car="5"` `data-bus="0"` `data-truck="0"` (ค่าตั้งต้น `c5_b0_t0`) | P1 |

### 4.2 G1 · G2 · G3 การตรวจชุด — `e2e/batch-validation.spec.ts`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-G1-1 | ชุด 0 ภาพ (หน้าเว็บและ API) | BR-G1 · FR-03 | R · L:staff1 | 1) staff1 คลิก `submit-send` โดยไม่เลือกไฟล์ 2) staff1 `POST /api/batches` ด้วย `multipart/form-data` ที่ไม่มีไฟล์ (มีเฉพาะช่อง urgent=`false`) 3) **DB** `SELECT count(*) FROM batches` และ `FROM items` | ขั้น 1: หน้าเว็บส่ง `POST /api/batches` แล้วได้ **400** · `submit-error` มองเห็นและไม่ว่าง · ขั้น 2: **400** · ขั้น 3: `0` และ `0` · `/results` มี `result-row` = 0 | P1 |
| TC-G1-2 | ชุด 29 และ 30 ภาพ · `/results` ≥ 300 แถวหน้าเดียว ใหม่อยู่บน | BR-G1 · FR-02 · FR-03 · FR-08 · NFR-10 | R · L:staff1 | 1) staff1 ส่ง `p001`…`p029` (29) 2) staff1 ส่ง `p030`…`p059` (30) 3) context เตรียมข้อมูลของ staff1 ส่งต่ออีก 9 ชุด ชุดละ 30 (`p060`…`p329`) โดยรอให้ชุดก่อนได้สถานะสุดท้ายครบก่อนส่งชุดถัดไป (P ไม่เกิน 30 จึงไม่ชน G6) 4) staff1 เปิด `/results` ใหม่ | ขั้น 1–2: 2xx ทั้งคู่ · ขั้น 4: `result-row` = **329** ในหน้าเดียว · ไม่มีปุ่ม/ลิงก์แบ่งหน้า (ไม่มีลิงก์ที่มี query `page=` และไม่มีข้อความ "ถัดไป"/"Next") · `data-item` ไม่ซ้ำกันครบ 329 · ทุกแถว `data-status="OK"` `data-urgent="false"` (30 ภาพไม่ด่วนถูกรับ = เพดาน 5 ใช้เฉพาะชุดด่วน) · ลำดับจากบนลงล่าง = `p329`, `p328`, …, `p001` (ใหม่อยู่บนตามเวลารับ) | P1 |
| TC-G1-3 | ชุด 31 ภาพ (เหนือเส้น) | BR-G1 · FR-03 | R · L:staff1 | staff1 ส่ง `c5_b0_t0_01` … `_31` | HTTP 400 · `submit-error` ไม่ว่าง · `result-row` = 0 (ไม่บันทึกรายการใดของชุด) | P1 |
| TC-G2-1 | ไฟล์ 5,242,879 และ 5,242,880 ไบต์ | BR-G2 · FR-03 | R · L:staff1 | staff1 ส่งชุดเดียว `c5_b0_t0_s5242879.png` + `c5_b0_t0_s5242880.png` | 2xx · 2 แถว `data-status="OK"` | P1 |
| TC-G2-2 | ไฟล์ 5,242,881 ไบต์ ทั้งชุดถูกปฏิเสธ | BR-G2 · FR-03 | R · L:staff1 | staff1 ส่งชุด `c5_b0_t0_s5242881.png` + `c5_b0_t0_01.jpg` | HTTP 400 · `submit-error` ไม่ว่าง · `result-row` = 0 (ไม่มีแถว `c5_b0_t0_01.jpg`) | P1 |
| TC-G2-3 | ชนิดไฟล์ผิด | BR-G2 · FR-03 | R · L:staff1 | 1) staff1 ส่ง `c5_b0_t0_fake.jpg` + `c5_b0_t0_02.jpg` 2) staff1 ส่ง `c5_b0_t0.gif` | ทั้ง 2 ครั้ง HTTP 400 · `submit-error` ไม่ว่าง · `result-row` = 0 | P2 |
| TC-G3-1 | ชุดด่วน 4 และ 5 ภาพ (ใต้เส้น · เท่าเส้น) | BR-G3 · FR-02 · FR-03 | R · L:staff1 | 1) staff1 ส่งด่วน `u01` … `u04` 2) ส่งด่วน `u05` … `u09` 3) รอผล | ทั้ง 2 ชุด 2xx · 9 แถว `data-urgent="true"` `data-status="OK"` | P1 |
| TC-G3-2 | ชุดด่วน 6 ภาพ (เหนือเส้น) | BR-G3 · FR-03 | R · L:staff1 | staff1 ส่งด่วน `u01` … `u06` | HTTP 400 · `submit-error` ไม่ว่าง · `result-row` = 0 | P1 |

### 4.3 G4 · G5 Dispatcher — `e2e/dispatcher.spec.ts`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-G4-1 | ลำดับ 4 : 1 ปกติ 10 + ด่วน 5 + 5 (V9) · ลำดับแสดงตามเวลารับ | BR-G4 · FR-05 · FR-08 · FR-17 | R · L:staff1 · PZ | 1) staff1 ส่งปกติ `n01` … `n10` 2) ด่วน `u01` … `u05` 3) ด่วน `u06` … `u10` 4) ตรวจขณะหยุด 5) `{"paused":false}` 6) รอผล 7) เรียงแถวตาม `data-seq` 8) อ่านลำดับแถวบนหน้า | ขั้น 4: 20 แถว `data-status="QUEUED"` · `data-seq=""` · `data-attempts="0"` · ขั้น 7: seq 1–20 = `u01 u02 u03 u04 n01 u05 u06 u07 u08 n02 u09 u10 n03 n04 n05 n06 n07 n08 n09 n10` · ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทุกรายการ seq < seq ของ `n03` · ปกติเรียงตามเวลารับ · ขั้น 8: ลำดับบนลงล่างตามเวลารับใหม่สุดก่อน = `u10 … u06 u05 … u01 n10 … n01` (ไม่ใช่ตาม `data-seq`) | P1 |
| TC-G4-2 | ด่วนติดกัน 3 → ด่วนได้ · 4 → ต้องปกติ · ปกติหมด → ด่วนต่อได้ | BR-G4 · FR-05 | R · L:staff1 · PZ | 1) staff1 ส่งปกติ `n01` (1 ภาพ) 2) ด่วน `u01` … `u05` 3) ด่วน `u06` … `u10` 4) เปิด 5) รอผล เรียงตาม `data-seq` | seq 1–11 = `u01 u02 u03 u04 n01 u05 u06 u07 u08 u09 u10` (seq 4 เป็นด่วนหลังด่วน 3 · seq 5 เป็นปกติหลังด่วน 4 · seq 6–11 ด่วน 6 ติดกันได้เพราะไม่มีปกติรอ) | P1 |
| TC-G4-3 | ไม่มีปกติรอ ด่วนติดกันไม่จำกัด | BR-G4 · FR-05 | R · L:staff1 · PZ | 1) staff1 ส่งด่วน `u01` … `u05` 2) ด่วน `u06` … `u10` 3) เปิด 4) รอผล | seq 1–10 = `u01` … `u10` ทั้งหมด `data-urgent="true"` ตามลำดับรับ | P1 |
| TC-G5-1 | `fail2` สำเร็จครั้งที่ 3 | BR-G5 · FR-06 · FR-16 | R · L:staff1 | staff1 ส่งชุด `c5_b0_t0_fail2.jpg` + `c5_b0_t0_01.jpg` → รอผล | `fail2`: `data-status="OK"` `data-attempts="3"` `data-original-status="OK"` · `_01`: `OK` `data-attempts="1"` · บรรทัดใหม่ใน `nginx_access.log` = 4 (500 × 2 · 200 × 2) | P1 |
| TC-G5-2 | `poison` ล้มเหลว 3 ครั้ง → ERROR ไม่มีครั้งที่ 4 · ส่งใหม่ได้ | BR-G5 · FR-06 · FR-16 | R · L:staff1 | 1) staff1 ส่งชุด `c5_b0_t0_poison.jpg` + `c5_b0_t0_02.jpg` → รอผล 2) รออีก 5 วินาที 3) staff1 ส่ง `c5_b0_t0_poison.jpg` ใหม่ → รอผล | ขั้น 1: `poison` `data-status="ERROR"` `data-attempts="3"` · `_02` `OK` `data-attempts="1"` · บรรทัดใหม่ในล็อก: status 500 = 3 พอดี · ขั้น 2: ไม่มีบรรทัด 500 เพิ่ม · ขั้น 3: ชุดถูกรับ (2xx) เป็นแถวใหม่อีก 1 แถว `ERROR` `data-attempts="3"` (`result-row` รวม 3) | P1 |
| TC-G5-3 | ไม่ได้คำตอบภายใน 60 วินาที (ใต้เส้น · เกินเส้น) | BR-G5 · FR-06 | R · L:staff1 · ปลดทุกอย่างใน `finally`: `docker compose -p roadcount34 unpause mock-ai-0 mock-ai-1` | 1) รอ 8 วินาทีให้ keep-alive ระหว่าง NGINX กับ mock หมดอายุ แล้ว `docker compose -p roadcount34 pause mock-ai-0 mock-ai-1` 2) staff1 ส่ง `c5_b0_t0_t1.jpg` 3) รอ 10 วินาที (แถว `PROCESSING` `data-attempts="1"`) แล้ว `unpause` ทั้งคู่ 4) รอผล 5) รอ 8 วินาที แล้ว `pause` ทั้งคู่อีกครั้ง 6) staff1 ส่ง `c5_b0_t0_t2.jpg` 7) poll ≤ 240 วินาที 8) `unpause` แล้วรออีก 20 วินาที | ขั้น 4: `t1` `data-status="OK"` `data-attempts="1"` (คำตอบมาที่ราว 10 s · ต่ำกว่า 60 s ไม่นับเป็นล้มเหลว) · ขั้น 7: `t2` ผ่าน `data-attempts` 1 → 2 → 3 และจบที่ `data-status="ERROR"` `data-attempts="3"` ภายใน 240 s (หมดเวลา 60 s × 3) · ขั้น 7 (ที่ 30 s): `t2` ยัง `PROCESSING` `data-attempts="1"` · ขั้น 8: ยัง `ERROR` `data-attempts="3"` (ไม่มีครั้งที่ 4) · (ระยะห่างจากเส้น 60 s เป็นสิบวินาที ไม่ขึ้นกับเวลาระดับมิลลิวินาที) | P2 |

### 4.4 G6 เพดาน 429 — `e2e/capacity.spec.ts`

การเตรียม P (ส่งชุดปกติหลายชุด) ทำใน context เตรียมข้อมูลของบทบาทนั้นที่ไม่บันทึกวิดีโอ แล้วจึงทำขั้นสุดท้ายใน context ที่บันทึก GIF · ทุกขั้นระบุบทบาท

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-G6-1 | P นับ `QUEUED` + `PROCESSING` ทุกหน่วยงาน · 199 รับ · 201 ปฏิเสธทั้งชุด · 200 รับ | BR-G6 · FR-03 · FR-13 | R · L:staff1 · L:staff2 · L:reviewer1 · L:admin1 · Dispatcher ทำงาน · `finally`: `unpause` mock ทั้งคู่ | 1) **PZ** แล้ว staff1 ส่งปกติ 30 ภาพ 6 ชุด + 19 ภาพ (P = 199 · U1) 2) `docker compose -p roadcount34 pause mock-ai-0 mock-ai-1` แล้วเปิด Dispatcher (หยิบได้แต่ไม่มีคำตอบ → รายการค้าง `PROCESSING`) 3) reviewer1 เปิด `/results` 4) admin1 เปิด `/telemetry` 5) staff2 ส่งปกติ `n01` + `n02` (P + n = 201) 6) staff2 ส่งปกติ `n03` (P + n = 200) 7) admin1 รีโหลด `/telemetry` · ขั้น 3–7 ต้องจบภายใน 55 s หลังเปิด Dispatcher (ก่อนครบเวลา 60 s ของคำขอแรก) | ขั้น 1: ทุกชุด 2xx · ขั้น 3: 199 แถว · `data-status="PROCESSING"` ≥ 1 แถว ที่เหลือ `QUEUED` · ขั้น 4: `telemetry-pending` = `199` (นับ `PROCESSING` ด้วย) · ขั้น 5: **429** · `Retry-After: 60` · `submit-error` ไม่ว่าง · ไม่มีแถว `n01` `n02` ของ U2 (ปฏิเสธทั้งชุดแม้เหลือที่ 1) · ขั้น 6: 2xx · ขั้น 7: `telemetry-pending` = `200` | P1 |
| TC-G6-2 | P + n = 201 · 208 · 209 → 429 + `Retry-After` | BR-G6 · FR-03 · NFR-08 | R · L:staff1 · L:admin1 · PZ · context เตรียมของ staff1 ส่ง 30 × 6 + 19 + 1 (P = 200) | 1) staff1 ส่ง `n02` (201) 2) staff1 ส่ง `n01`…`n08` (208) 3) staff1 ส่ง `n01`…`n09` (209) 4) admin1 เปิด `/telemetry` | ขั้น 1: HTTP **429** · `Retry-After: 60` · `submit-error` ไม่ว่างและมี `60` · ขั้น 2: 429 · `Retry-After: 60` · ขั้น 3: 429 · `Retry-After: 120` · ขั้น 4: `telemetry-pending` = `200` (ไม่มีรายการใดของ 3 ชุดถูกบันทึก) | P1 |
| TC-G6-3 | ชุดด่วนยังรับเมื่อ P = 200 | BR-G6 · BR-G3 | R · L:staff1 · L:admin1 · PZ · context เตรียมของ staff1 ทำ P = 200 | 1) staff1 ส่งด่วน `u01`…`u05` 2) admin1 เปิด `/telemetry` 3) เปิด Dispatcher → staff1 รอผล | ขั้น 1: 2xx · 5 แถว `data-urgent="true"` · ขั้น 2: `telemetry-pending` = `200` · ขั้น 3: ทุกแถว (205) ได้สถานะสุดท้าย ไม่มี `ERROR` | P1 |
| TC-G6-4 | งานด่วนที่ค้างไม่ถูกนับใน P | BR-G6 | R · L:staff1 · L:admin1 · PZ | 1) staff1 ส่งชุดด่วน 5 ภาพ 4 ครั้ง (ด่วนค้าง 20) 2) context เตรียมของ staff1 ส่งปกติ 30 × 6 ชุด 3) staff1 ส่งปกติ 20 ภาพ (P + n = 200) 4) admin1 เปิด `/telemetry` 5) staff1 ส่งปกติ 1 ภาพ | ขั้น 3: 2xx (ถ้านับด่วน ชุดนี้จะเป็น 429) · ขั้น 4: `telemetry-pending` = `200` · ขั้น 5: 429 `Retry-After: 60` | P1 |

### 4.5 G8 การแก้ผล — `e2e/override.spec.ts`

ทุกข้อ: **R** · staff1 ส่ง `c16_b0_t0_w.jpg` → รอผล (`WARN`) · reviewer1 เปิด `/results` → คลิก `override-open` ในแถว `c16_b0_t0_w.jpg` → `override-status` = ค่าที่ระบุ → กรอก `override-reason` → คลิก `override-submit`
SQL ประวัติ (**DB** · ขั้นบังคับ): `SELECT u.username, o.old_status, o.new_status, o.reason, o.created_at FROM overrides o JOIN users u ON u.id = o.reviewer_id JOIN items i ON i.id = o.item_id WHERE i.item_name = 'c16_b0_t0_w.jpg' ORDER BY o.created_at, o.id`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-G8-1 | เหตุผล 9 ตัวอักษร (รวมกรณีมีช่องว่างหัวท้าย) | BR-G8 · FR-09 | R · แถว `WARN` · L:reviewer1 | 1) reviewer1 สถานะ `OK` เหตุผล `wrong cnt` 2) reviewer1 สถานะ `OK` เหตุผล `   wrong cnt   ` 3) **DB** SQL ประวัติ | ขั้น 1–2: `override-error` มองเห็นและไม่ว่าง · แถวยัง `data-status="WARN"` `data-original-status="WARN"` · ขั้น 3: 0 แถว | P1 |
| TC-G8-2 | เหตุผล 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ เวลา | BR-G8 · FR-09 · NFR-12 | R · แถว `WARN` · L:reviewer1 | 1) reviewer1 สถานะ `OK` เหตุผล `wrong cnt!` → เปิด `/results` ใหม่ 2) **DB** SQL ประวัติ | ขั้น 1: ไม่มี `override-error` · `data-status="OK"` · `data-original-status="WARN"` · ขั้น 2: 1 แถว = `reviewer1` · `WARN` · `OK` · `wrong cnt!` · `created_at` ห่างจากเวลาทดสอบ ≤ 120 s | P1 |
| TC-G8-3 | เหตุผล 11 ตัวอักษร · แก้ซ้ำได้ · ประวัติครบ | BR-G8 · FR-09 · NFR-12 | R · แถว `WARN` · L:reviewer1 | 1) reviewer1 สถานะ `ALERT` เหตุผล `wrong count` 2) reviewer1 แก้อีกครั้ง สถานะ `OK` เหตุผล `wrong count` 3) **DB** SQL ประวัติ | ขั้น 1: `data-status="ALERT"` · ขั้น 2: `data-status="OK"` · `data-original-status` ยังเป็น `WARN` ทั้ง 2 ครั้ง · ขั้น 3: 2 แถวตามลำดับ `WARN → ALERT` และ `ALERT → OK` ผู้แก้ `reviewer1` ทั้งคู่ | P1 |
| TC-G8-4 | เหตุผลภาษาไทย 10 code point | BR-G8 · FR-09 | R · แถว `WARN` · L:reviewer1 | reviewer1 สถานะ `ALERT` เหตุผล `นับรถผิดคน` (10 code point · 8 อักขระที่มองเห็น) | รับ · `data-status="ALERT"` · `data-original-status="WARN"` (นับสระ/วรรณยุกต์ตัวละ 1) | P2 |

### 4.6 G9 · G10 · G11 รายงานรายวัน — `e2e/report.spec.ts`

ทุกข้อ: **R** · staff1 (และ context เตรียมของ staff1 สำหรับชุดจำนวนมาก) ส่งชุดตามจำนวนที่ระบุ (ชุดละ ≤ 30 ภาพ · รอให้ชุดก่อนได้สถานะสุดท้ายก่อนส่งชุดถัดไป จึงไม่ชน G6) → รอผล → reviewer1 เปิด `/report` (ค่าเริ่มต้น = วันนี้) → อ่าน `report-row[data-unit="U1"]`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน (OK · WARN · ALERT · INVALID · ERROR) | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-G10-1 | อัตรา 69.9 → แดง (ใต้เส้น 0.1) | BR-G10 · BR-G9 · FR-10 | R · L:staff1 · L:reviewer1 | 51 · 22 · 0 · 0 · 0 (3 ชุด: 30 + 30 + 13) | `data-ok-rate="69.9"` · `data-alert="red"` · `data-total="73"` · `data-n-ok="51"` `data-n-warn="22"` | P1 |
| TC-G10-2 | อัตรา 70.0 → ไม่แดง (เท่าเส้น · ทั้งค่าลงตัวและค่าที่ปัดขึ้นเป็น 70.0) | BR-G10 · BR-G9 · FR-10 | R · L:staff1 · L:reviewer1 | 1) 7 · 3 · 0 · 0 · 0 → reviewer1 อ่าน `/report` 2) context เตรียมของ staff1 ส่งเพิ่ม OK 135 (`k008`…`k142`) และ WARN 58 (`k04`…`k61`) → รวม OK 142 · WARN 61 → reviewer1 รีโหลด `/report` | ขั้น 1: `data-ok-rate="70.0"` · `data-alert="none"` · `data-total="10"` · ขั้น 2: อัตราดิบ 69.95…% ปัดเป็น `data-ok-rate="70.0"` · `data-alert="none"` (สีต้องตัดสินจากค่าหลังปัด) · `data-total="203"` | P1 |
| TC-G10-3 | อัตรา 70.1 → ไม่แดง (เหนือเส้น 0.1) | BR-G10 · BR-G9 · FR-10 | R · L:staff1 · L:reviewer1 | 47 · 20 · 0 · 0 · 0 (3 ชุด: 30 + 30 + 7) | `data-ok-rate="70.1"` · `data-alert="none"` · `data-total="67"` | P1 |
| TC-G9-1 | ไม่นับ INVALID และ ERROR · วันตามเวลาส่ง Asia/Bangkok | BR-G9 · FR-10 | R · L:staff1 · L:reviewer1 · ให้ D = วันนี้ (Asia/Bangkok) | 1) staff1 ส่ง 7 · 2 · 1 · 5 · 1 และ `c5_b0_t0_d1.jpg` `c5_b0_t0_d2.jpg` (OK) → รอผล 2) **DB** (ข้อมูลควบคุมเส้นแบ่งวัน · ไม่แก้ `finished_at`): `UPDATE items SET received_at = '<D−1> 17:00:00+00' WHERE item_name='c5_b0_t0_d1.jpg'` (= D 00:00:00 เวลาไทย) และ `UPDATE items SET received_at = '<D−1> 16:59:59+00' WHERE item_name='c5_b0_t0_d2.jpg'` (= D−1 23:59:59 เวลาไทย) 3) reviewer1 เปิด `/report` 4) เปลี่ยน `report-date` เป็น D−1 | ขั้น 3: `report-date` = D · `U1`: `data-ok-rate="72.7"` (8/11) `data-alert="none"` `data-total="17"` `data-n-ok="8"` `data-n-alert="1"` `data-n-invalid="5"` `data-n-error="1"` · `U2`: `data-total="0"` `data-ok-rate="NA"` · ขั้น 4: `U1` `data-total="1"` `data-n-ok="1"` `data-ok-rate="100.0"` (ถ้าจัดกลุ่มตาม UTC หรือวันประมวลผลเสร็จ ค่าจะต่างจากนี้) | P1 |
| TC-G9-2 | ตัวหาร 0 → NA | BR-G9 · BR-G10 · FR-10 | R · L:staff1 · L:reviewer1 | 0 · 0 · 0 · 3 · 1 | `data-ok-rate="NA"` · `data-alert="none"` · `data-total="4"` · `data-n-invalid="3"` `data-n-error="1"` | P1 |
| TC-G9-3 | ปัดครึ่งขึ้น 6.25 → 6.3 | BR-G9 · FR-10 | R · L:staff1 · L:reviewer1 | 1 · 15 · 0 · 0 · 0 | `data-ok-rate="6.3"` (ไม่ใช่ `6.2`) · `data-alert="red"` | P2 |
| TC-G9-4 | อัตราเปลี่ยนตามการแก้ผล | BR-G9 · BR-G10 · BR-G8 · FR-10 | R · L:staff1 · L:reviewer1 | 7 · 3 · 0 · 0 · 0 → reviewer1 แก้แถว `c5_b0_t0_k001.jpg` `OK` → `WARN` เหตุผล `recount shows 16` → reviewer1 เปิด `/report` | ก่อนแก้ `70.0` `none` · หลังแก้ `data-ok-rate="60.0"` `data-alert="red"` `data-n-ok="6"` `data-n-warn="4"` `data-total="10"` | P1 |
| TC-G11-1 | CSV คอลัมน์และตัวเลขตรงกับ `report-row` | BR-G11 · FR-11 | R · L:staff1 · L:reviewer1 | ข้อมูลและขั้น 1–2 เดียวกับ TC-G9-1 → reviewer1 คลิก `report-export-csv` → บันทึกไฟล์ดาวน์โหลด | ชื่อไฟล์ `report-<D>.csv` · บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · มีแถว `U1` และ `U2` · แถว `U1` = `<D>,U1,17,8,2,1,5,1,72.7` · ทุกค่าเท่ากับ `data-total` `data-n-*` `data-ok-rate` ของ `report-row` หน่วยเดียวกัน | P1 |

### 4.7 G12 สิทธิ์ และการล็อกอิน — `e2e/access.spec.ts`

ทุกข้อที่ต้องใช้รายการ: รอให้แถวที่ระบุได้สถานะสุดท้ายก่อนตรวจสิทธิ์ · `<id>` ของรายการหาจาก `GET /api/results` ใน context ของ reviewer1 (ช่อง `id` ของรายการที่ `item_name` ตรงชื่อไฟล์) · body แก้ผลที่ถูกต้อง = `{"status":"OK","reason":"valid reason here"}`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-LOGIN-1 | ล็อกอินครบ 4 บัญชี | FR-01 · BR-G12 | R | ล็อกอิน `staff1` `staff2` `reviewer1` `admin1` (รหัส `Hw-test-pass`) คนละ context | ทุกบัญชีออกจาก `/login` ได้ · หน้าแรก: staff → `/submit` · reviewer1 → `/results` · admin1 → `/telemetry` · มี cookie session | P1 |
| TC-LOGIN-2 | รหัสผิด · ผู้ใช้ไม่มีอยู่ · ยังไม่ล็อกอิน | FR-01 · FR-12 | R | 1) `staff1` + `wrongpass` 2) `nobody` + `Hw-test-pass` 3) context ไม่มี cookie เปิด `/submit` `/results` `/report` `/telemetry` 4) `GET /api/results` · `GET /api/report/csv` · `POST /api/batches` โดยไม่มี cookie | ขั้น 1–2: อยู่ที่ `/login` · `login-error` มองเห็นและไม่ว่าง · ไม่มี cookie session · ขั้น 3: ทุกหน้าไป `/login` · ขั้น 4: 401 | P1 |
| TC-G12-1 | `staff2` ไม่เห็นงานของ `U1` | BR-G12 · FR-12 · FR-08 | R · staff1 ส่ง `c5_b0_t0_01` … `_03` · staff2 ส่ง `c5_b0_t0_04` · รอผลครบ 4 แถว (ตรวจด้วย reviewer1) | staff2 เปิด `/results` · staff2 `GET /api/results` | `result-row` = 1 แถว `data-unit="U2"` · ไม่มีแถว `data-unit="U1"` · JSON ไม่มีรายการของ `U1` · ไม่มี `override-open` | P1 |
| TC-G12-2 | `admin1` ส่งงาน · ดูผล · แก้ผล · ดูรายงานไม่ได้ | BR-G12 · FR-12 | R · staff1 ส่ง `c16_b0_t0_w.jpg` → รอ `WARN` · reviewer1 หา `<id>` · L:admin1 | 1) admin1 เปิด `/submit` `/results` `/report` 2) admin1 `POST /api/batches` (multipart 1 ภาพ `c5_b0_t0_01.jpg`) 3) admin1 `POST /api/results/<id>/override` body ที่ถูกต้อง 4) admin1 `GET /api/report/csv?date=<D>` 5) reviewer1 อ่านแถวและ **DB** `SELECT count(*) FROM overrides` | ขั้น 1: ทุกหน้าไป `/login` · ขั้น 2: 403 และไม่มีแถวใหม่ · ขั้น 3: 403 · ขั้น 4: 403 · ขั้น 5: แถวยัง `data-status="WARN"` · overrides = 0 | P1 |
| TC-G12-3 | `staff1` เปิด `/telemetry` `/report` และแก้ผลไม่ได้ | BR-G12 · FR-12 | R · staff1 ส่ง `c16_b0_t0_w.jpg` → รอ `WARN` · reviewer1 หา `<id>` | 1) staff1 เปิด `/telemetry` 2) staff1 เปิด `/report` 3) staff1 เปิด `/results` นับ `override-open` 4) staff1 `POST /api/results/<id>/override` body ที่ถูกต้อง 5) staff1 `GET /api/report` · `GET /api/report/csv?date=<D>` · `GET /api/telemetry` 6) reviewer1 อ่านแถว | ขั้น 1–2: ไป `/login` (หรือ 403) · ขั้น 3: `override-open` = 0 · ขั้น 4–5: 403 ทุกคำขอ · ขั้น 6: แถวยัง `WARN` `data-original-status="WARN"` | P1 |
| TC-G12-4 | `reviewer1` เห็นทุกหน่วยงาน · ส่งงานไม่ได้ | BR-G12 · FR-12 · FR-09 | R · staff1 ส่ง `_01` · staff2 ส่ง `_02` · รอผลทั้ง 2 แถวเป็น `OK` · L:reviewer1 | 1) reviewer1 เปิด `/results` 2) reviewer1 เปิด `/submit` และ `/telemetry` 3) reviewer1 `POST /api/batches` (multipart 1 ภาพ) | ขั้น 1: มีแถว `U1` และ `U2` · `override-open` = 2 (แถวสถานะสุดท้ายแก้ได้) · ขั้น 2: ไป `/login` · ขั้น 3: 403 และไม่มีแถวใหม่ | P1 |

### 4.8 ระบบ · สัญญา API · กระจายงาน · Failover — `e2e/system.spec.ts` · `e2e/contract.spec.ts` · `e2e/failover.spec.ts`

| รหัส | ชื่อ | Req | Preconditions | ขั้นตอน | ผลที่คาด | P |
|---|---|---|---|---|---|---|
| TC-SYS-1 | `/api/health` และ `build-stamp` | FR-15 · FR-14 · NFR-05 | R | 1) `GET /api/health` 2) เปิด `/login` และ (ด้วยบัญชีที่มีสิทธิ์) `/submit` `/results` `/report` `/telemetry` อ่าน `build-stamp` | ขั้น 1: 200 · body `{"status":"ok"}` · ขั้น 2: ทุกหน้ามี `build-stamp` ตรง regex `^hw-34a-5rrb19 · AI_MODE=mock · [0-9a-f]{7} · \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$` และเวลาห่างจากเวลาเครื่องทดสอบ (UTC) ≤ 120 วินาที (หมายเหตุ: สำรวจพบ commit = `unknown` → คาดว่าไม่ผ่าน · OBS-1) | P2 |
| TC-SYS-2 | NGINX ตรวจ API key · API ทดสอบต้องมี key | FR-19 · FR-05 · FR-17 · NFR-06 | R | 1) `docker compose -p roadcount34 exec -T web wget -q -S -O- --post-data='' http://nginx:8080/v1/detect` 2) ซ้ำด้วย `--header='Authorization: Bearer wrong'` 3) `POST /api/test/reset` ไม่มี `X-Test-Key` 4) `POST /api/test/dispatcher` ด้วย `X-Test-Key: wrong` | ขั้น 1–2: `HTTP/1.1 401` · ขั้น 3–4: 403 · (ไม่ใช้ `curl` เพราะไม่มีใน container · OBS-4) | P2 |
| TC-CONTRACT-1 | สัญญา API ของบริการโมเดลผ่าน NGINX และ `answer` คำนวณซ้ำจาก `raw` ได้ (ข้อ D3 RV-1) | FR-20 · FR-07 · FR-06 · FR-16 · FR-19 | R · L:staff1 · `docker compose -p roadcount34 cp hw/test/fixtures/files/c12_b1_t3.jpg web:/tmp/c12_b1_t3.jpg` | 1) เรียกผ่าน NGINX จากใน container `web` ด้วย Node (key อ่านจาก env ใน container ไม่พิมพ์ออก): `docker compose -p roadcount34 exec -T web node -e "<สคริปต์>"` — สคริปต์ `fetch(process.env.AI_BASE_URL + '/v1/detect', {method:'POST', headers:{Authorization:'Bearer ' + process.env.AI_API_KEY, 'X-Attempt':'1'}, body: FormData{image: ไบต์ของไฟล์, name:'c12_b1_t3.jpg'}})` แล้วพิมพ์เฉพาะ status · `X-Request-Id` · `X-Upstream` · body JSON 2) ตรวจ schema ตาม DESIGN ข้อ 5.2 3) staff1 ส่ง `c12_b1_t3.jpg` ผ่านหน้าเว็บ → รอผล 4) **DB** `SELECT raw, answer, request_id, upstream FROM items WHERE item_name='c12_b1_t3.jpg'` | ขั้น 1: 200 · `X-Request-Id` ตรง `^[0-9a-f]{32}$` · `X-Upstream` ลงท้าย `:8101` หรือ `:8201` · ขั้น 2: body มี `boxes` (array) · `conf_threshold` (ตัวเลข 0.10–0.90) · `imgsz` (จำนวนเต็มบวก) · ทุกกรอบมี `cls` ∈ {`car` `bus` `truck`} · `conf` ตัวเลข 0.10–1.00 ทศนิยมไม่เกิน 4 ตำแหน่ง · `xyxy` ตัวเลข 4 ค่า `x1 < x2` `y1 < y2` อยู่ในกรอบภาพ 640 × 640 · จำนวนกรอบที่ `conf` ≥ `conf_threshold` ต่อคลาส = car 12 · bus 1 · truck 3 · ขั้น 3: `data-car="12"` `data-bus="1"` `data-truck="3"` `data-status="WARN"` (T 16) · ขั้น 4: `raw` ผ่าน schema เดียวกับขั้น 2 · สำหรับแต่ละคลาส `answer.<cls>` = จำนวน `raw.boxes` ที่ `cls` ตรงและ `conf` ≥ `raw.conf_threshold` · `request_id` = `data-request-id` · หลักฐานฝั่ง GPU (กรอบที่ `conf` หลากหลาย รวมค่าต่ำกว่าและสูงกว่า threshold) อยู่ในระยะ C ตามข้อ 1 | P1 |
| TC-LB-1 | ชุด 30 ภาพ กระจาย 2 upstream ภายใน 60 วินาที (V15) | FR-19 · FR-13 · FR-06 · FR-05 · NFR-04 | R · L:staff1 · L:admin1 · จำนวนบรรทัดของ `nginx_access.log` ก่อนเริ่ม | 1) staff1 ส่ง `c5_b0_t0_01` … `_30` จับเวลาจาก response 2) staff1 รอผล 3) admin1 เปิด `/telemetry` 4) อ่านบรรทัดใหม่ของ `nginx_access.log` 5) `docker compose -p roadcount34 exec -T nginx nginx -T` แล้วเก็บเฉพาะบรรทัดที่มี `least_conn` หรือ `server ` (ไม่เก็บบรรทัดที่มี `Authorization` หรือ key) | ขั้น 2: 30 แถวสถานะสุดท้ายภายใน ≤ 60 s · ทุกแถว `OK` `data-attempts="1"` · ขั้น 3: `upstream-row` = 2 แถว · `data-count` > 0 ทั้งคู่ และรวม = 30 · `data-state="up"` ทั้งคู่ · `telemetry-pending` = 0 · ขั้น 4: บรรทัดใหม่ = **30 พอดี** ทุกบรรทัด status 200 · `request_id` ไม่ซ้ำ 30 ค่า · จับคู่ 1 ต่อ 1 กับ `data-request-id` ของ 30 แถว และ `upstream_addr` ของบรรทัดนั้น = `data-upstream` ของแถว · มีทั้ง `:8101` และ `:8201` · ทุกบรรทัดมี 9 ช่องและช่องสุดท้าย `hw-34a-5rrb19` · ขั้น 5: บล็อก upstream มี `least_conn` และ server 2 ตัวพอร์ต 8101 และ 8201 | P1 |
| TC-FO-1 | หยุด `mock-ai-1` แล้วงานยังสำเร็จ (V16) และกลับมาได้ | FR-19 · FR-13 · NFR-07 | R · L:staff1 · L:admin1 · `finally`: `start mock-ai-1` + readiness | 1) `docker compose -p roadcount34 stop mock-ai-1` · รอ 10 วินาที 2) staff1 ส่ง `c5_b0_t0_01` … `_20` 3) staff1 รอผล 4) admin1 เปิด `/telemetry` 5) `docker compose -p roadcount34 start mock-ai-1` → รอ `docker compose ps` สถานะ running → รอ 12 วินาที (พ้น `fail_timeout=10s`) 6) staff1 ส่ง `c5_b0_t0_21` … `_28` (8 ภาพ) → รอผล 7) admin1 รีโหลด `/telemetry` | ขั้น 3: 20 แถวสถานะสุดท้ายภายใน 60 s · ไม่มี `ERROR` (ทุกแถว `OK`) · ขั้น 4: แถว `:8201` `data-state="down"` · แถว `:8101` `data-state="up"` `data-count="20"` · ขั้น 6: 8 แถว `OK` และ `data-upstream` ของแถวเหล่านี้มีทั้ง `:8101` และ `:8201` · ขั้น 7: ทั้ง 2 แถว `data-state="up"` · แถว `:8201` `data-count` > 0 (ยืนยันว่าระบบพร้อมก่อน TC ถัดไป) | P1 |

---

## 5. Traceability Matrix

### 5.1 FR → Test Case

| FR | เรื่อง | Test Case |
|---|---|---|
| FR-01 | ล็อกอิน · `login-error` | TC-LOGIN-1 · TC-LOGIN-2 |
| FR-02 | อัปโหลดหลายไฟล์ + `submit-urgent` | TC-G1-2 · TC-G3-1 |
| FR-03 | ตรวจ G1 G2 G3 G6 ก่อนบันทึก · ปฏิเสธทั้งชุด | TC-G1-1 · TC-G1-2 · TC-G1-3 · TC-G2-1 · TC-G2-2 · TC-G2-3 · TC-G3-1 · TC-G3-2 · TC-G6-1 · TC-G6-2 |
| FR-04 | อ่านขนาดจากภาพจริง | TC-R4-1 · TC-R4-2 · TC-R4-3 · TC-R4-4 · TC-PRI-1 |
| FR-05 | Dispatcher ตาม G4 + Bearer key | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-SYS-2 · TC-LB-1 |
| FR-06 | บันทึก `X-Upstream` `X-Request-Id` attempts · ลองซ้ำ | TC-G5-1 · TC-G5-2 · TC-G5-3 · TC-LB-1 · TC-CONTRACT-1 · TC-R1-1 |
| FR-07 | คิดสถานะ R1–R4 + G7 | TC-R1-1 … TC-R1-6 · TC-R2-1 … TC-R2-4 · TC-R3-1 … TC-R3-3 · TC-R4-1 … TC-R4-4 · TC-PRI-1 · TC-G7-2 · TC-CONTRACT-1 |
| FR-08 | `/results` หน้าเดียว ≥ 300 แถว ใหม่อยู่บน · `data-*` | TC-R1-1 · TC-G1-2 · TC-G4-1 · TC-G12-1 |
| FR-09 | แก้ผลตาม G8 | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-4 · TC-G12-4 |
| FR-10 | `/report` · วันนี้ Asia/Bangkok · `report-date` | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G9-4 · TC-G10-1 · TC-G10-2 · TC-G10-3 |
| FR-11 | CSV | TC-G11-1 |
| FR-12 | ควบคุมสิทธิ์ · redirect / 403 / 401 | TC-LOGIN-2 · TC-G12-1 · TC-G12-2 · TC-G12-3 · TC-G12-4 |
| FR-13 | `/telemetry` | TC-G6-1 · TC-LB-1 · TC-FO-1 |
| FR-14 | `build-stamp` | TC-SYS-1 |
| FR-15 | `/api/health` | TC-SYS-1 |
| FR-16 | mock: ชื่อไฟล์ · ค่าตั้งต้น · `poison` · `fail2` | TC-MOCK-1 · TC-R1-1 · TC-G5-1 · TC-G5-2 · TC-CONTRACT-1 |
| FR-17 | API ทดสอบ reset / dispatcher | ทุก TC (ขั้น R) · TC-G4-1 · TC-SYS-2 |
| FR-18 | `BUG_MODE=0` ถูกต้อง · `BUG_MODE=1` มีบั๊ก 3 ข้อ | D4 (`BUG_MODE=0` ยืนยันด้วย `printenv`): ทุก TC ของ R1–R4 · G3–G6 ต้องผ่าน · D5 (`BUG_MODE=1` ตามขั้นเปิดระบบ D5 ในข้อ 2): รันชุดเดียวกัน (TC-R1-* … TC-R4-* · TC-PRI-1 · TC-G7-2 · TC-G3-* · TC-G4-* · TC-G5-* · TC-G6-*) |
| FR-19 | NGINX `least_conn` · Failover · key · log `hw` | TC-LB-1 · TC-FO-1 · TC-SYS-2 · TC-CONTRACT-1 |
| FR-20 | API contract ของบริการโมเดล (`boxes` `cls` `conf` `xyxy` · `conf_threshold` · `imgsz`) | **TC-CONTRACT-1** (ตรวจ schema คำตอบจริงผ่าน NGINX และเทียบ `raw` กับ `answer` ต่อคลาส) · ส่วนที่รันบน GPU จริงมีหลักฐานในระยะ C (`hw/results/` predictions · `hw/results/serving/`) |

### 5.2 BR → Test Case

| BR | Test Case | ค่าขอบที่ครอบ |
|---|---|---|
| BR-G1 | TC-G1-1 · TC-G1-2 · TC-G1-3 | 0 (หน้าเว็บ + API) · 29 · 30 · 31 |
| BR-G2 | TC-G2-1 · TC-G2-2 · TC-G2-3 | 5,242,879 · 5,242,880 · 5,242,881 ไบต์ · ชนิดผิด 2 แบบ |
| BR-G3 | TC-G3-1 · TC-G3-2 · TC-G6-3 | ด่วน 4 · 5 · 6 |
| BR-G4 | TC-G4-1 · TC-G4-2 · TC-G4-3 | ด่วนติดกัน 3 → ด่วน · 4 → ปกติ · ไม่มีปกติรอ → ไม่จำกัด |
| BR-G5 | TC-G5-1 · TC-G5-2 · TC-G5-3 | ล้มเหลว 2 → สำเร็จ · ล้มเหลว 3 → `ERROR` · ไม่มีครั้งที่ 4 · ตอบช้ากว่า/เร็วกว่า 60 s |
| BR-G6 | TC-G6-1 · TC-G6-2 · TC-G6-3 · TC-G6-4 | P + n = 199 · 200 · 201 (เหลือที่บางส่วน) · 208 · 209 · นับ `PROCESSING` · นับทุกหน่วยงาน · ด่วนไม่ถูกปฏิเสธ · ด่วนไม่ถูกนับ |
| BR-G7 | TC-PRI-1 · TC-G7-2 · TC-R3-1 | INVALID > ALERT · ALERT > WARN · WARN จาก R1 + R2 |
| BR-G8 | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-4 · TC-G12-2 · TC-G12-3 | 9 · 10 · 11 · ตัดช่องว่าง · ภาษาไทย · ประวัติผู้แก้/เวลา · สิทธิ์ |
| BR-G9 | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G9-4 · TC-G10-* | ไม่นับ INVALID/ERROR · NA · ปัดครึ่งขึ้น · หลังแก้ผล · เส้นแบ่งวัน 23:59:59 / 00:00:00 เวลาไทย |
| BR-G10 | TC-G10-1 · TC-G10-2 · TC-G10-3 · TC-G9-4 | 69.9 · 70.0 (ลงตัว และ 69.95 ปัดขึ้น) · 70.1 |
| BR-G11 | TC-G11-1 | คอลัมน์และค่าเท่ากับ `report-row` |
| BR-G12 | TC-LOGIN-1 · TC-G12-1 · TC-G12-2 · TC-G12-3 · TC-G12-4 | 3 บทบาท × หน้าและ API (รวม CSV) |
| BR-R1 | TC-R1-1 … TC-R1-6 · TC-MOCK-1 | T = 15 · 16 · 17 · 30 · 31 · 32 |
| BR-R2 | TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-R2-4 · TC-G7-2 | 30% · 40% · 50% · T = 0 · T = 1 (100%) |
| BR-R3 | TC-R3-1 · TC-R3-2 · TC-R3-3 · TC-G7-2 | truck = 7 · 8 · 9 · 8 ที่ T < 16 |
| BR-R4 | TC-R4-1 · TC-R4-2 · TC-R4-3 · TC-R4-4 · TC-PRI-1 | ด้านสั้น 319 · 320 · 321 · ด้านสั้นเป็นความกว้าง · ชื่อไฟล์หลอก |

**FR/BR ที่ไม่มี Test Case: ไม่มี (0 ข้อ)** · ข้อจำกัด: FR-20 ส่วน GPU และ NFR-01 · NFR-02 · NFR-03 · NFR-09 วัดในระยะ M/C ไม่อยู่ในแผนนี้

### 5.3 หมวด V ของผู้สอน → Test Case

| V | Test Case |
|---|---|
| V1 | TC-SYS-1 · TC-LOGIN-1 · TC-LOGIN-2 · TC-R1-1 |
| V2 · V3 · V4 · V5 | TC-R1-* · TC-R2-* · TC-R3-* · TC-R4-* |
| V6 | TC-PRI-1 · TC-G7-2 |
| V7 | TC-G1-2 · TC-G1-3 · TC-G2-1 · TC-G2-2 |
| V8 | TC-G3-1 · TC-G3-2 |
| V9 | TC-G4-1 |
| V10 | TC-G5-1 · TC-G5-2 |
| V11 | TC-G6-1 · TC-G6-2 · TC-G6-3 |
| V12 | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G12-2 |
| V13 | TC-G10-1 · TC-G10-2 · TC-G10-3 · TC-G9-1 · TC-G9-4 · TC-G11-1 |
| V14 | TC-G12-1 · TC-G12-2 · TC-G12-3 |
| V15 | TC-LB-1 |
| V16 | TC-FO-1 |
| V17 | ขั้น D5 (รันทุก TC เมื่อ `BUG_MODE=1`) |

---

## 6. Entry Criteria (เกณฑ์เริ่มรัน)

| # | เงื่อนไข | ค่า |
|---|---|---|
| EN-1 | D4: เปิดระบบด้วย `.env.example` โดยไม่แก้ไฟล์ แล้ว `GET /api/health` ได้ 200 · D5: เปิดตามขั้น "เปิดระบบ D5" ในข้อ 2 (แก้เฉพาะ `BUG_MODE`) | ≤ 600 วินาที |
| EN-2 | `POST /api/test/reset` (มี key) ได้ 200 | 1 ครั้งก่อนเริ่มชุด |
| EN-3 | ไฟล์ทดสอบสร้างครบและผ่านการตรวจแยกภาพจริง/ไฟล์เสีย (ข้อ 3) | 100% ของไฟล์ · PNG 5,242,879 / 5,242,880 / 5,242,881 ไบต์พอดี · `fake.jpg` 20 ไบต์ไม่มี magic bytes |
| EN-4 | ค่า `BUG_MODE` ที่ process `web` ใช้จริง (`docker compose exec -T web printenv BUG_MODE`) | `0` สำหรับ D4 · `1` สำหรับ D5 |
| EN-5 | Test Plan ผ่านการตรวจไขว้ (D3) | ข้อรุนแรงสูงที่ค้าง = 0 |
| EN-6 | ถือ lock พอร์ต 3430 แล้ว | 1 เจ้าของ |

## 7. Exit Criteria (เกณฑ์จบ · ส่งมอบได้)

| # | เงื่อนไข | ค่าเป้าหมาย |
|---|---|---|
| EX-1 | Test Case P1 ผ่าน (`BUG_MODE=0`) | **100%** (55 / 55) |
| EX-2 | Test Case ทั้งหมดผ่าน (`BUG_MODE=0`) | **≥ 95%** (≥ 58 / 61) |
| EX-3 | ข้อบกพร่องความรุนแรงสูงหรือวิกฤตที่ยังเปิด | **0** |
| EX-4 | Test Case ที่ไม่ผ่านและยังไม่จัดสาเหตุ (เว็บผิด / แผนผิด / สคริปต์ผิด) | **0** |
| EX-5 | Test Case ที่มีผลใน `TEST-REPORT.md` และมี GIF | **100%** (61 / 61) · GIF ละ ≤ 3 MB และ ≤ 20 วินาที · 10 fps · กว้าง 960 px · รวม ≤ 80 MB |
| EX-6 | Traceability: FR และ BR ที่มี Test Case | **100%** (36 / 36) |
| EX-7 | ความเสถียร: รันชุดเต็ม 2 รอบติดกันได้ผลเหมือนกัน | flaky = **0** ข้อ |
| EX-8 | D5: จำนวน **กติกาไม่ซ้ำ** (ในกลุ่ม R1–R4 / G3–G6) ที่มี TC ผ่านใน D4 แล้วไม่ผ่านใน D5 (หลายข้อของกติกาเดียวนับ 1) | **≥ 3** (เป้าหมายจับครบ 3 / 3) |

## 8. ความเสี่ยง

| # | ความเสี่ยง | ผลกระทบ | การรับมือ |
|---|---|---|---|
| RK-1 | พอร์ต 3430 ใช้ร่วมกับแทร็ก B | รันชนกัน ผลผิด | lock directory · ถือ lock สั้นที่สุด · `down` ทุกครั้ง |
| RK-2 | เวลาประมวลผลไม่คงที่ (`MOCK_DELAY_MS=200` · worker ขนาน) | flaky | poll ไม่ใช้ sleep · ตรวจ G4 จาก `data-seq` ไม่ใช่เวลาเสร็จ · หยุด Dispatcher ก่อนส่งชุดที่ต้องการลำดับ |
| RK-3 | `data-upstream` เป็น IP ที่เปลี่ยนได้ และเปลี่ยนชื่อหลังคำตอบแรก (OBS-2) | assert ผิด | จับคู่ด้วยพอร์ต `:8101` / `:8201` |
| RK-4 | TC ที่หยุดหรือ pause mock ล้มกลางทาง (TC-FO-1 · TC-G5-3 · TC-G6-1) | TC ถัดไปเหลือ upstream เดียวหรือค้าง | teardown ใน `finally`: `start`/`unpause` → รอ container running → รอ 12 s (พ้น `fail_timeout=10s`) → ยืนยัน readiness ด้วยการส่ง 8 ภาพแล้วพบทั้ง `:8101` และ `:8201` ใน `data-upstream` → จำจำนวนบรรทัดล็อก NGINX ใหม่ก่อน reset รอบถัดไป |
| RK-5 | `nginx_access.log` เป็นไฟล์ต่อเนื่อง | นับบรรทัดผิด | จำจำนวนบรรทัดก่อน TC แล้วอ่านเฉพาะส่วนใหม่ |
| RK-6 | รายงานข้ามวันตอนเที่ยงคืน Asia/Bangkok | G9–G11 ผิด | ห้ามรันช่วง 23:55–00:05 · คิดวันที่คาดด้วย `Asia/Bangkok` ในสคริปต์ · เส้นแบ่งวันทดสอบด้วยข้อมูลควบคุมใน TC-G9-1 |
| RK-7 | ชุดที่ต้องส่งหลายร้อยรายการ (TC-G1-2 · TC-G6-* · TC-G10-*) | GIF เกิน 20 วินาที | เตรียมข้อมูลใน context ที่ไม่บันทึก แล้วบันทึกเฉพาะขั้นส่ง/ตรวจสุดท้าย |
| RK-8 | GIF รวมเกิน 80 MB | ส่งงานไม่ได้ | งบเฉลี่ย ≤ 1.25 MB/GIF (61 × 1.25 ≈ 76 MB) · ตรวจขนาดอัตโนมัติหลังแปลง |
| RK-9 | บั๊กที่ฝังอยู่ในค่าขอบที่ไม่ได้ทดสอบ | D5 จับไม่ครบ | ครอบค่าขอบ 3 จุดของทุกกติกา R1–R4 · G3–G6 และกรณีผสม (TC-R2-4 · TC-G7-2 · TC-G4-2 · TC-G6-1 · TC-G6-4) |
| RK-10 | `build-stamp` ไม่มี commit (OBS-1) | TC-SYS-1 ไม่ผ่าน | รายงานเป็น "เว็บผิด" ใน D4 · ไม่กระทบ EX-1 เพราะเป็น P2 |
| RK-11 | TC-G5-3 / TC-G6-1 ขึ้นกับเวลาหมด 60 s ของ Dispatcher | ช้า (≤ 4 นาที) และขั้นต้องจบในกรอบเวลา | ใช้ระยะห่างจากเส้นหลายสิบวินาที · กำหนดเวลารอเฉพาะ TC · ตัดช่วงรอออกจาก GIF |

## 9. แผน GIF

| เรื่อง | ค่า |
|---|---|
| วิธีบันทึก | Playwright `recordVideo` (`size: { width: 960, height: 540 }`) ต่อ context ที่บันทึกของ 1 Test Case · context เตรียมข้อมูลไม่บันทึก · วิดีโอแนบใน report ตามลำดับ (`rec-00`, `rec-01`, …) |
| คำสั่งแปลง | `hw/test/e2e/tools/make-gifs.mjs`: ต่อวิดีโอทุกไฟล์ของ TC ตามลำดับ (`concat`) → ถ้ายาวเกิน 19.5 s **เร่งด้วย `setpts`** (ไม่ตัดช่วงสำคัญทิ้ง · ตาม brief D4) → `fps=10,scale=960:-2` → `palettegen=max_colors=64…16:stats_mode=diff` + `paletteuse=diff_mode=rectangle` → `hw/evidence/gif/TC-<id>.gif` |
| fps และความกว้าง | **10 fps และกว้าง 960 px เสมอ** (ไม่ลด fps · ไม่ลดความกว้าง) |
| ความยาว | ≤ 20 วินาที ด้วยการเร่งความเร็วทั้งคลิป · ช่วงผลสุดท้าย (กล่อง overlay ค้าง ≥ 1.5 s) อยู่ท้ายคลิปเสมอ |
| ขนาด | ≤ 3 MB ต่อไฟล์ · งบเฉลี่ย ≤ 1.2 MB × 61 ≈ 73 MB (≤ 80 MB) · ถ้าเกิน 1.4 MB: ลด `max_colors` 64 → 48 → 32 → 24 → 16 · ใช้ `diff_mode=rectangle` · ลดช่วงการกระทำที่ซ้ำ (เช่นการเลือกไฟล์หลายชุด) |
| ตรวจอัตโนมัติหลังแปลง | `ffprobe` ระยะเวลา ≤ 20.0 s และ fps = 10 · ความกว้าง = 960 · ขนาดไฟล์ ≤ 3,145,728 ไบต์ · เฟรมสุดท้ายแสดงกล่อง overlay ผลการตรวจ (ตรวจว่ามีช่วง "ผลสุดท้าย" อยู่ในคลิป) · รวมทุกไฟล์ ≤ 80 MB |
| สิ่งที่ต้องเห็นใน GIF | การกระทำของผู้ใช้ (เลือกไฟล์ · กดส่ง · แก้ผล) และหน้าผลสุดท้าย โดยสคริปต์ highlight แถวที่ตรวจ และแสดงกล่อง overlay ของค่า `data-*` / HTTP / `Retry-After` / ผล SQL ที่ assert |
| Test Case ที่ขั้นเตรียมยาว | TC-G1-2 · TC-G6-* · TC-G10-* · TC-G9-1 · TC-G5-3 · TC-FO-1: เตรียมใน context ที่ไม่บันทึก หรือตัดช่วงรอออก · TC-SYS-2 · TC-CONTRACT-1: แสดงผลคำสั่ง (ไม่มีค่า key) ในหน้า HTML ชั่วคราวที่บันทึกได้ |
| ชื่อไฟล์ | `hw/evidence/gif/TC-<id>.gif` 1 ไฟล์ต่อ 1 Test Case (61 ไฟล์) |
| ไม่มีข้อมูลลับ | ไม่บันทึกหน้าที่มี `.env` หรือ key · สคริปต์ TC-CONTRACT-1 ไม่พิมพ์ `AI_API_KEY` · บัญชีทดสอบใช้รหัสโหมดจำลองเท่านั้น |

## 10. ไฟล์สคริปต์ที่วางแผน (`hw/test/e2e/`)

| ไฟล์ | Test Case | จำนวน |
|---|---|---|
| `rules.spec.ts` | TC-R1-1…6 · TC-R2-1…4 · TC-R3-1…3 · TC-R4-1…4 · TC-PRI-1 · TC-G7-2 · TC-MOCK-1 | 20 |
| `batch-validation.spec.ts` | TC-G1-1…3 · TC-G2-1…3 · TC-G3-1…2 | 8 |
| `dispatcher.spec.ts` | TC-G4-1…3 · TC-G5-1…3 | 6 |
| `capacity.spec.ts` | TC-G6-1…4 | 4 |
| `override.spec.ts` | TC-G8-1…4 | 4 |
| `report.spec.ts` | TC-G10-1…3 · TC-G9-1…4 · TC-G11-1 | 8 |
| `access.spec.ts` | TC-LOGIN-1…2 · TC-G12-1…4 | 6 |
| `system.spec.ts` | TC-SYS-1 · TC-SYS-2 · TC-LB-1 | 3 |
| `contract.spec.ts` | TC-CONTRACT-1 | 1 |
| `failover.spec.ts` | TC-FO-1 | 1 |
| `helpers.ts` · `global-setup.ts` · `playwright.config.ts` · `gif.ts` | `asRole` · reset/dispatcher (มี `X-Test-Key`) · ส่งชุด · poll ผล · `psql` · อ่านล็อก NGINX · pause/stop/readiness ของ mock · สร้างและตรวจไฟล์ทดสอบ · บันทึกวิดีโอและแปลง GIF | — |
| **รวม** | | **61** |
