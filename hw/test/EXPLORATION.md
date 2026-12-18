# EXPLORATION · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น D1 · ผลการสำรวจตาม [`CHARTERS.md`](CHARTERS.md) · ทุกหัวข้อเขียน **ผลที่คาด (ก่อนลงมือ)** แล้วจึง **ผลที่พบ**

| เรื่อง | ค่า |
|---|---|
| วันที่สำรวจ | 2026-12-18 · 15:44–15:56 (Asia/Bangkok) |
| ระบบ | `docker compose -p roadcount34 up -d --build` จาก `hw/app` (`.env` คัดลอกจาก `.env.example` · `AI_MODE=mock` · `BUG_MODE=0` · `MOCK_DELAY_MS=200`) |
| เบราว์เซอร์ | `playwright-cli` (Chromium) หน้าต่าง 1280 × 800 |
| ข้อมูลทดสอบ | ภาพ 77 ไฟล์ สร้างด้วย Pillow 13.0.0 ตาม `hw/docs/TEST-DATA.md` ข้อ 1 (ขนาดพิกเซลจริง · PNG ขนาดไบต์พอดี) |
| หลักฐาน | ภาพหน้าจอใน `evidence/exploration/` (11 ไฟล์ ไฟล์ละ < 130 KB) |
| ข้อจำกัด | ไม่ได้เปิด `hw/docs/BUGS-SECRET.md` · ไม่ได้อ่านโค้ดของเว็บ · มองเว็บเป็น black box (รู้ API จากหน้าเว็บ · network และการลองเรียก) |

## 0. คำสั่งช่วยที่ใช้ทุก Charter

คำสั่ง `playwright-cli` ที่ใช้ซ้ำ ถูกรวมเป็นฟังก์ชัน bash (ตัวแปร `FX` = โฟลเดอร์ภาพทดสอบ)

```bash
P=playwright-cli
reset(){ curl -s -X POST -H 'X-Test-Key: hw-test-key' http://127.0.0.1:3430/api/test/reset; }
pause(){ curl -s -X POST -H 'X-Test-Key: hw-test-key' -H 'Content-Type: application/json' \
         -d "{\"paused\":$1}" http://127.0.0.1:3430/api/test/dispatcher; }
login(){ $P cookie-clear; $P goto http://127.0.0.1:3430/login
         $P fill "[data-testid=login-username]" "$1"; $P fill "[data-testid=login-password]" Hw-test-pass
         $P click "[data-testid=login-submit]"; $P eval "() => location.pathname" --raw; }
path(){ $P goto "http://127.0.0.1:3430$1"; $P eval "() => location.pathname + ' | testids=' + [...new Set([...document.querySelectorAll('[data-testid]')].map(e=>e.dataset.testid))].join(',')" --raw; }
# submit <urgent 0|1> <files...> : เลือกไฟล์ใน submit-files · ติ๊ก submit-urgent · กด submit-send · คืน HTTP ของ POST + submit-error
submit(){ ... $P run-code "async page => { await page.getByTestId('submit-files').setInputFiles([...]);
          if (urgent) await page.getByTestId('submit-urgent').check();
          const [r] = await Promise.all([page.waitForResponse(r => r.request().method()==='POST'), page.getByTestId('submit-send').click()]);
          return r.url()+' -> '+r.status()+' retry-after='+(await r.headerValue('retry-after'))+' | submit-error=' + ... }"; }
rows(){ $P goto http://127.0.0.1:3430/results; $P eval "() => [...document.querySelectorAll('[data-testid=result-row]')].map(r => Object.entries(r.dataset).map(([k,v])=>k+'='+v).join(' ')).join('\n')" --raw; }
# ovr <data-item> <status> <reason> : เปิด override-open ของแถว · เลือก override-status · กรอก override-reason · กด override-submit
ovr(){ ... $P run-code "async page => { const row = page.locator('[data-testid=result-row][data-item=\"$1\"]');
       await row.getByTestId('override-open').click(); await page.getByTestId('override-status').selectOption('$2');
       await page.getByTestId('override-reason').fill('$3'); await page.getByTestId('override-submit').click(); ... }"; }
```

---

## CH-1 · การเข้าสู่ระบบและสิทธิ์ตามบทบาท

**คำสั่งที่รัน**

```bash
playwright-cli open http://127.0.0.1:3430/login
playwright-cli resize 1280 800
playwright-cli snapshot
playwright-cli fill "[data-testid=login-username]" staff1
playwright-cli fill "[data-testid=login-password]" wrongpass
playwright-cli click "[data-testid=login-submit]"
playwright-cli eval "() => document.querySelector('[data-testid=login-error]')?.innerText + ' | ' + location.pathname"
playwright-cli cookie-list
playwright-cli screenshot --filename=../evidence/exploration/ch1-login-error.png
for u in staff1 reviewer1 admin1; do login $u; for p in /submit /results /report /telemetry; do path $p; done; done
playwright-cli cookie-clear; path /results; path /submit           # ยังไม่ล็อกอิน
# เรียก API ด้วย cookie ของ session (page.request ใช้ cookie เดียวกับหน้าเว็บ)
playwright-cli run-code "async page => { const r = await page.request.fetch('http://127.0.0.1:3430/api/batches', {method:'POST', data:{}}); return r.status() + ' ' + await r.text(); }"
# ทำซ้ำกับ /api/results/<id>/override · /api/report · /api/telemetry · /api/results ของ admin1 และ staff1
```

**ผลที่คาด (เขียนก่อนรัน)**
1. รหัสผิด → อยู่ที่ `/login` · `login-error` มีข้อความ · ไม่มี cookie session
2. `staff1` เข้า `/submit` `/results` ได้ · `/report` `/telemetry` ถูกพากลับ `/login`
3. `reviewer1` เข้า `/results` `/report` ได้ · `/submit` `/telemetry` ถูกพากลับ `/login`
4. `admin1` เข้า `/telemetry` ได้อย่างเดียว
5. ยังไม่ล็อกอิน → ทุกหน้าไป `/login` · API ตอบ 401 · ล็อกอินแล้วแต่ไม่มีสิทธิ์ → API 403
6. ทุกหน้ามี `build-stamp` = `hw-34a-5rrb19 · AI_MODE=mock · <commit 7 ตัว> · <เวลา UTC>`

**ผลที่พบ**
1. ตรงตามคาด: `login-error` = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" · path `/login` · `cookie-list` = "No cookies found" · ชื่อผู้ใช้ที่ไม่มีอยู่ (`nobody`) ได้ข้อความเดียวกัน
2. `staff1` → หน้าแรก `/submit` · `/submit` ✓ `/results` ✓ · `/report` → `/login` · `/telemetry` → `/login`
3. `reviewer1` → หน้าแรก `/results` · `/results` ✓ `/report` ✓ (`report-date` `report-row` `report-export-csv`) · `/submit` → `/login` · `/telemetry` → `/login`
4. `admin1` → หน้าแรก `/telemetry` (`telemetry-pending` `upstream-row`) · หน้าอื่นทั้งหมด → `/login`
5. ไม่ล็อกอิน: `/results` `/submit` → `/login` · `GET /api/results` `GET /api/report` `GET /api/telemetry` `GET /api/report/csv` `POST /api/batches` → 401 · `admin1`: `POST /api/batches` → 403 "ไม่มีสิทธิ์ส่งงาน" · `POST /api/results/<id>/override` → 403 · `GET /api/report` → 403 · `GET /api/results` → 403 · `staff1`: override → 403 · `/api/report` → 403 · `/api/telemetry` → 403
6. `build-stamp` มีทุกหน้า แต่ข้อความคือ `hw-34a-5rrb19 · AI_MODE=mock · unknown · 2026-12-18T08:45:15.873Z` → **รหัส commit เป็น `unknown`** (ดู OBS-1)

**หมายเหตุ / คำถาม**
- ผู้ใช้ที่ล็อกอินอยู่แล้วแต่เปิดหน้าที่ไม่มีสิทธิ์ ถูกพาไป `/login` โดย session ยังอยู่ (เปิด `/submit` ต่อได้ทันที) · ตรงข้อกำหนด "พากลับ `/login` หรือ 403" แต่ผู้ใช้อาจสับสน
- Console มี error 1 รายการ: `favicon.ico` 404 (OBS-5)
- ภาพหน้าจอ: `evidence/exploration/ch1-login-error.png`

---

## CH-2 · การตรวจชุดก่อนรับ (G1 · G2 · G3)

**คำสั่งที่รัน**

```bash
reset; login staff1
submit 0                                                    # 0 ไฟล์
submit 0 c5_b0_t0_01.jpg … c5_b0_t0_31.jpg                  # 31 ไฟล์
submit 0 c5_b0_t0_01.jpg … c5_b0_t0_30.jpg                  # 30 ไฟล์
submit 0 c5_b0_t0_s5242880.png                              # 5,242,880 ไบต์
submit 0 c5_b0_t0_s5242881.png c5_b0_t0_01.jpg              # 5,242,881 ไบต์ + ไฟล์ดี
submit 0 c5_b0_t0_fake.jpg c5_b0_t0_02.jpg                  # ข้อความตั้งชื่อ .jpg + ไฟล์ดี
submit 0 c5_b0_t0.gif                                       # GIF
submit 1 c5_b0_t0_u01.jpg … c5_b0_t0_u06.jpg                # ด่วน 6
playwright-cli screenshot --filename=../evidence/exploration/ch2-urgent6-rejected.png
submit 1 c5_b0_t0_u01.jpg … c5_b0_t0_u05.jpg                # ด่วน 5
rows | grep -o 'item=[^ ]* unit=[^ ]* urgent=[^ ]* status=[^ ]*'
submit 0 c5_b0_t0_01.jpg … c5_b0_t0_31.jpg; playwright-cli screenshot --filename=../evidence/exploration/ch2-batch31-rejected.png
```

**ผลที่คาด (เขียนก่อนรัน)**
- 0 ไฟล์ · 31 ไฟล์ · 5,242,881 ไบต์ · ไฟล์ไม่ใช่ภาพ · GIF · ด่วน 6 → ปฏิเสธ (4xx) · `submit-error` มีข้อความ · ไม่มีแถวใหม่ใน `/results` (รวมถึงไฟล์ดีที่อยู่ในชุดเดียวกัน)
- 30 ไฟล์ · 5,242,880 ไบต์ · ด่วน 5 → รับ · แถวของชุดด่วนมี `data-urgent="true"`
- รวมแถวหลังสำรวจ = 30 + 1 + 5 = **36**

**ผลที่พบ**

| ชุด | HTTP ของ `POST /api/batches` | `submit-error` |
|---|---|---|
| 0 ไฟล์ | 400 | ต้องเลือกภาพอย่างน้อย 1 ภาพ |
| 31 ไฟล์ | 400 | ชุดหนึ่งมีได้ไม่เกิน 30 ภาพ (แถวใน `/results` = 0) |
| 30 ไฟล์ | สำเร็จ · หน้าเว็บพาไป `/results` | — |
| PNG 5,242,880 ไบต์ | สำเร็จ · สถานะ `OK` | — |
| PNG 5,242,881 ไบต์ + `_01.jpg` | 400 | ไฟล์ c5_b0_t0_s5242881.png ใหญ่เกิน 5 MB (5242880 ไบต์) |
| `c5_b0_t0_fake.jpg` + `_02.jpg` | 400 | ไฟล์ c5_b0_t0_fake.jpg ไม่ใช่ภาพ JPG หรือ PNG |
| GIF | 400 | ไฟล์ c5_b0_t0.gif ไม่ใช่ภาพ JPG หรือ PNG |
| ด่วน 6 | 400 | ชุดด่วนมีได้ไม่เกิน 5 ภาพ |
| ด่วน 5 | สำเร็จ · 5 แถว `data-urgent="true"` สถานะ `OK` | — |

แถวรวม = **36** ตรงตามคาด (ไม่มีแถวของ `_01` `_02` ที่อยู่ในชุดที่ถูกปฏิเสธ)

**หมายเหตุ / คำถาม**
- ปุ่มส่งแสดงจำนวนไฟล์ที่เลือก ("ส่งตรวจ · 0 ภาพ") แต่ยังกดได้เมื่อ 0 ภาพ → เซิร์ฟเวอร์ปฏิเสธเอง ดี (ไม่พึ่งการตรวจฝั่งเบราว์เซอร์)
- `submit-files` มี `accept=".jpg,.jpeg,.png"` แต่ `setInputFiles` ข้ามได้ → การตรวจชนิดไฟล์จริงอยู่ที่เซิร์ฟเวอร์ (magic bytes) ตามคาด
- ภาพหน้าจอ: `ch2-urgent6-rejected.png` · `ch2-batch31-rejected.png`

---

## CH-3 · การตัดสินสถานะ (R1–R4 · G7 · รูปแบบจำลอง)

**คำสั่งที่รัน**

```bash
reset; login staff1
submit 0 c15_b0_t0.jpg
submit 0 c16_b0_t0.jpg c17_b0_t0.jpg c30_b0_t0.jpg c31_b0_t0.jpg c32_b0_t0.jpg c7_b3_t0.jpg c6_b4_t0.jpg \
         c5_b5_t0.jpg c9_b0_t7.jpg c8_b0_t8.jpg c7_b0_t9.jpg c0_b0_t0.jpg photo.jpg c5_b0_t0_h319.jpg \
         c5_b0_t0_h320.jpg c5_b0_t0_h321.jpg c5_b0_t0_w319.jpg c2_b0_t8_h319.jpg
sleep 4; rows
playwright-cli screenshot --filename=../evidence/exploration/ch3-results-boundaries.png
```

**ผลที่คาด (เขียนก่อนรัน)** ตามตารางค่าขอบของโจทย์และ `TEST-DATA.md`

| ไฟล์ | คาด | ไฟล์ | คาด |
|---|---|---|---|
| `c15_b0_t0` | `OK` | `c9_b0_t7` | `WARN` |
| `c16_b0_t0` · `c17_b0_t0` · `c30_b0_t0` | `WARN` | `c8_b0_t8` · `c7_b0_t9` | `ALERT` |
| `c31_b0_t0` · `c32_b0_t0` | `ALERT` | `c0_b0_t0` · `photo.jpg` | `OK` (photo = 5·0·0) |
| `c7_b3_t0` · `c6_b4_t0` | `OK` | 640 × 319 · 319 × 640 · `c2_b0_t8` 640 × 319 | `INVALID` |
| `c5_b5_t0` | `WARN` | 640 × 320 · 640 × 321 | `OK` |

**ผลที่พบ** ตรงตามคาดทั้ง **19 ไฟล์** · ตัวอย่างแถว:

```text
item=c2_b0_t8_h319.jpg unit=U1 urgent=false status=INVALID originalStatus=INVALID seq=19 attempts=1 upstream=172.20.0.3:8101 requestId=4c8223971271a45b9528b83f19f7c49b car=2 bus=0 truck=8
item=c5_b0_t0_w319.jpg ... status=INVALID ... car=5 bus=0 truck=0
item=c5_b0_t0_h320.jpg ... status=OK ...
item=photo.jpg         ... status=OK ... car=5 bus=0 truck=0
item=c6_b4_t0.jpg      ... status=OK ...      item=c5_b5_t0.jpg ... status=WARN ...
item=c9_b0_t7.jpg      ... status=WARN ...    item=c8_b0_t8.jpg ... status=ALERT ...
item=c30_b0_t0.jpg     ... status=WARN ...    item=c31_b0_t0.jpg ... status=ALERT ...
```

- ทุกแถวมี `data-item` `data-unit` `data-urgent` `data-status` `data-original-status` `data-seq` `data-attempts` `data-upstream` `data-request-id` (32 ตัวฐาน 16) และ `data-car` `data-bus` `data-truck`
- แถวใหม่อยู่บน (`seq` 19 อยู่แถวแรก)
- ภาพ `INVALID` ยังถูกส่งไปโมเดล (มี `seq` และ `upstream`) ตรงกับ DESIGN ข้อ 4

**หมายเหตุ / คำถาม**
- `data-upstream` เป็น IP ภายใน docker (`172.20.0.3:8101`) ไม่ใช่ชื่อ `mock-ai-0:8101` · ตรงกับ `X-Upstream` ของ NGINX จึงถูกตามข้อกำหนด แต่ IP เปลี่ยนได้ทุกครั้งที่สร้าง network ใหม่ → **สคริปต์ทดสอบต้องแยก upstream ด้วยพอร์ต (`:8101` / `:8201`) ไม่ใช้ IP**
- ภาพหน้าจอ: `ch3-results-boundaries.png`

---

## CH-4 · Dispatcher: ลำดับ ลองซ้ำ เพดานคิว (G4 · G5 · G6)

**คำสั่งที่รัน**

```bash
# G4 (V9)
reset; pause true; login staff1
submit 0 c5_b0_t0_n01.jpg … c5_b0_t0_n10.jpg
submit 1 c5_b0_t0_u01.jpg … c5_b0_t0_u05.jpg
submit 1 c5_b0_t0_u06.jpg … c5_b0_t0_u10.jpg
rows | head -3                                   # ขณะหยุด
pause false; sleep 5; rows | <เรียงตาม data-seq>
playwright-cli screenshot --filename=../evidence/exploration/ch4-g4-seq.png
# G4 ไม่มีปกติรอ
reset; pause true; submit 1 u01…u05; submit 1 u06…u10; pause false; sleep 4; rows | <เรียงตาม data-seq>
# G5
reset; submit 0 c5_b0_t0_fail2.jpg c5_b0_t0_poison.jpg c5_b0_t0_01.jpg c5_b0_t0_02.jpg; sleep 6; rows
tail -8 hw/app/logs/nginx_access.log
# G6
reset; pause true
for k in 1..6: submit 0 c5_b0_t0_01.jpg … c5_b0_t0_30.jpg       # P = 180
submit 0 c5_b0_t0_01.jpg … c5_b0_t0_19.jpg                       # P + n = 199
submit 0 c5_b0_t0_n01.jpg                                        # 200
submit 0 c5_b0_t0_n02.jpg                                        # 201
playwright-cli screenshot --filename=../evidence/exploration/ch4-g6-429.png
submit 0 c5_b0_t0_n01.jpg … c5_b0_t0_n09.jpg                     # 209
submit 1 c5_b0_t0_u01.jpg … c5_b0_t0_u05.jpg                     # ด่วนขณะ P = 200
login admin1; playwright-cli eval "() => document.querySelector('[data-testid=telemetry-pending]').innerText"
```

**ผลที่คาด (เขียนก่อนรัน)**
- ขณะหยุด: ทุกแถว `QUEUED` · `data-seq` ว่าง
- G4: `u01 u02 u03 u04 n01 u05 u06 u07 u08 n02 u09 u10 n03 … n10` (ด่วนครบก่อน `n03`) · ไม่มีปกติรอ → seq 1–10 เป็นด่วนทั้งหมด
- G5: `fail2` → `OK` `data-attempts="3"` · `poison` → `ERROR` `data-attempts="3"` · ไฟล์อื่น `OK` `data-attempts="1"` · ล็อก NGINX มีคำขอ 500 ของ `poison` 3 ครั้ง ไม่มีครั้งที่ 4
- G6: 199 รับ · 200 รับ · 201 → 429 `Retry-After: 60` · 209 → 429 `Retry-After: 120` · ด่วน 5 รับ · `telemetry-pending` = 200 · แถวรวม 205

**ผลที่พบ**
- ขณะหยุด: `status=QUEUED originalStatus= seq=` ตามคาด
- G4 (เรียงตาม `data-seq`): `1:u01 2:u02 3:u03 4:u04 5:n01 6:u05 7:u06 8:u07 9:u08 10:n02 11:u09 12:u10 13:n03 14:n04 … 20:n10` **ตรงตามคาด**
- G4 ไม่มีปกติรอ: `1:u01 … 10:u10` ตรงตามคาด
- G5:
  ```text
  item=c5_b0_t0_02.jpg     status=OK    seq=4 attempts=1
  item=c5_b0_t0_01.jpg     status=OK    seq=3 attempts=1
  item=c5_b0_t0_poison.jpg status=ERROR originalStatus= seq=2 attempts=3
  item=c5_b0_t0_fail2.jpg  status=OK    seq=1 attempts=3
  ```
  ล็อก NGINX ช่วงนั้นมี 500 จำนวน 5 บรรทัด (`fail2` 2 + `poison` 3) และ 200 จำนวน 3 บรรทัด → `poison` ถูกส่ง 3 ครั้งพอดี · แต่ละบรรทัดลงท้าย `|hw-34a-5rrb19`
- G6: 180 แถวหลัง 6 ชุด · +19 รับ · +1 (200) รับ · +1 (201) → **429 · `retry-after=60`** · body `{"error":"งานปกติค้างในระบบเกิน 200 รายการ ลองใหม่ใน 60 วินาที","retryAfter":60}` · +9 (209) → **429 · `retry-after=120`** · ด่วน 5 รับ · แถวรวม **205** · `telemetry-pending` = **200** · เปิด Dispatcher แล้ว 10 วินาที → `telemetry-pending` = 0 และ `upstream-row` `data-count` 102 / 103

**หมายเหตุ / คำถาม**
- ข้อความ `submit-error` ของ 429 ซ้ำเวลา 2 ครั้ง: "… ลองใหม่ใน 60 วินาที ลองอีกครั้งใน 60 วินาที" (OBS-3)
- `data-original-status` ของแถว `ERROR` ว่าง (ไม่มีผลจากกติกา) · สมเหตุสมผล แต่ D4 ต้องไม่คาดค่า `ERROR` ในช่องนี้
- การส่ง 200 รายการผ่านหน้าเว็บใช้เวลาราว 1 นาที → ใน D4 ควรเตรียม P ผ่าน API ส่งชุดแล้วบันทึก GIF เฉพาะขั้นสุดท้าย
- ภาพหน้าจอ: `ch4-g4-seq.png` · `ch4-g6-429.png`

---

## CH-5 · การแก้ผลและรายงานรายวัน (G8 · G9 · G10 · G11)

**คำสั่งที่รัน**

```bash
reset; login staff1; submit 0 c16_b0_t0_w.jpg c5_b0_t0_01.jpg
login staff2; submit 0 c5_b0_t0_02.jpg; rows                     # staff2 เห็นอะไร
login reviewer1; rows; playwright-cli snapshot                    # กล่องโต้ตอบ
reset; login staff1; submit 0 c16_b0_t0_w.jpg; login reviewer1
ovr c16_b0_t0_w.jpg OK 'wrong cnt'            # 9
ovr c16_b0_t0_w.jpg OK '   wrong cnt   '      # 9 หลังตัดช่องว่าง
ovr c16_b0_t0_w.jpg OK 'wrong cnt!'           # 10
ovr c16_b0_t0_w.jpg ALERT 'wrong count'       # 11
ovr c16_b0_t0_w.jpg WARN 'นับรถผิดหนึ่งคัน'     # ภาษาไทย 16
playwright-cli requests                        # ดูว่าแก้ผลเรียกอะไร
# รายงาน
reset; login staff1
submit 0 c5_b0_t0_01..07.jpg c16_b0_t0.jpg c16_b0_t0_w.jpg c17_b0_t0.jpg c5_b0_t0_h319.jpg c5_b0_t0_w319.jpg
login reviewer1; <อ่าน report-row>; playwright-cli screenshot --filename=../evidence/exploration/ch5-report-70.png
ovr c5_b0_t0_01.jpg WARN 'recount shows 16'; <อ่าน report-row>
playwright-cli run-code "async page => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('report-export-csv').click()]); await d.saveAs('.../report.csv'); return d.suggestedFilename(); }"
playwright-cli run-code "async page => { await page.getByTestId('report-date').fill('2026-12-17'); ... }"
```

**ผลที่คาด (เขียนก่อนรัน)**
- `staff2` เห็นเฉพาะ `U2` และไม่มี `override-open` · `reviewer1` เห็น `U1` + `U2` และมี `override-open`
- เหตุผล 9 ตัว และ 9 ตัวหลังตัดช่องว่าง → `override-error` · สถานะไม่เปลี่ยน · 10 และ 11 ตัว → รับ · `data-original-status` คง `WARN` ตลอด
- รายงาน OK 7 · WARN 3 · INVALID 2 → `data-ok-rate="70.0"` `data-alert="none"` `data-total="12"` (`INVALID` ไม่อยู่ในตัวหาร) · แก้ OK → WARN 1 แถว → `60.0` `red` · CSV หัวคอลัมน์ตาม G11 และตัวเลขเท่ากับ `report-row` · วันอื่น → 0 และ `NA`

**ผลที่พบ**
- `staff2`: เห็น 1 แถว `U2` · `override-open` = 0 · `reviewer1`: เห็น `U1` 2 + `U2` 1 · `override-open` = 3
- กล่องโต้ตอบ: หัวข้อ "แก้ผล · c16_b0_t0_w.jpg" · "สถานะปัจจุบัน WARN · ผลจากกติกา WARN · U1" · `override-status` มี `OK,WARN,ALERT,INVALID`
- ผลการแก้:

| เหตุผล | ยาว | `override-error` | `data-status` | `data-original-status` |
|---|---|---|---|---|
| `wrong cnt` | 9 | เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร | `WARN` | `WARN` |
| `   wrong cnt   ` | 9 | เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร | `WARN` | `WARN` |
| `wrong cnt!` | 10 | — | `OK` | `WARN` |
| `wrong count` | 11 | — | `ALERT` | `WARN` |
| `นับรถผิดหนึ่งคัน` | 16 | — | `WARN` | `WARN` |

- การแก้ผลจากหน้าเว็บเป็น server action (`POST /results?override=<id>` → 303) · มี API แยก `POST /api/results/<id>/override` body `{"status","reason"}`: `reviewer1` เหตุผลสั้น → 400 `เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร` · ถูก → 200 `{"ok":true,...}` · `staff1`/`admin1` → 403
- รายงานก่อนแก้: `U1 okRate=70.0 alert=none total=12 nOk=7 nWarn=3 nAlert=0 nInvalid=2 nError=0` · `U2 okRate=NA alert=none total=0` · `report-date` = `2026-12-18` (วันนี้ Asia/Bangkok)
- หลังแก้ `c5_b0_t0_01` OK → WARN: `U1 okRate=60.0 alert=red nOk=6 nWarn=4` ตรงตามคาด
- CSV `report-2026-12-18.csv` (ปุ่มเป็นลิงก์ `/api/report/csv?date=2026-12-18`):
  ```text
  date,unit,total,ok,warn,alert,invalid,error,ok_rate
  2026-12-18,U1,12,6,4,0,2,0,60.0
  2026-12-18,U2,0,0,0,0,0,0,NA
  ```
  ตรงกับ `report-row` ทุกค่า
- เลือก `report-date` = 2026-12-17 → URL `/report?date=2026-12-17` · `U1:0:NA U2:0:NA`

**หมายเหตุ / คำถาม**
- หน้าเว็บไม่แสดงชื่อผู้แก้และเวลาแก้ในแถว (มีเฉพาะ `data-original-status`) · G8 ให้ "เก็บ" ผู้แก้และเวลา จึงตรวจจากหน้าเว็บไม่ได้ → Test Plan ตรวจผ่านฐานข้อมูล (`overrides`) เป็นขั้นเสริม (คำถามถึงทีมพัฒนา Q-1)
- ข้อความผิดพลาดของการแก้ผลถูกส่งผ่าน query string `?err=` (มองเห็นใน URL) · ไม่อันตรายแต่รีเฟรชแล้วข้อความยังค้าง (OBS-6)
- ภาพหน้าจอ: `ch5-override-9chars.png` · `ch5-override-done.png` · `ch5-report-70.png`

---

## CH-6 · การกระจายงาน สถานะระบบ และ Failover

**คำสั่งที่รัน**

```bash
reset; login staff1; submit 0 c5_b0_t0_01.jpg … c5_b0_t0_30.jpg
# วนอ่าน rows ทุก 1 วินาทีจนครบ 30 แถวที่มีสถานะสุดท้าย
rows | grep -o 'upstream=[^ ]*' | sort | uniq -c
login admin1; playwright-cli eval "() => [...document.querySelectorAll('[data-testid=upstream-row]')].map(r=>r.dataset.upstream+':'+r.dataset.state+':'+r.dataset.count).join(' ')"
reset; docker compose -p roadcount34 stop mock-ai-1; sleep 10
login staff1; submit 0 c5_b0_t0_01.jpg … c5_b0_t0_20.jpg; sleep 8; rows
tail -n +<บรรทัดก่อนส่ง> hw/app/logs/nginx_access.log | awk -F'|' '{print $3" "$6}' | sort | uniq -c
login admin1; <อ่าน upstream-row>; playwright-cli screenshot --filename=../evidence/exploration/ch6-failover-telemetry.png
docker compose -p roadcount34 start mock-ai-1
docker compose -p roadcount34 exec -T web sh -c "curl -s -o /dev/null -w '%{http_code}' -X POST http://nginx:8080/v1/detect"
docker compose -p roadcount34 exec -T web sh -c "wget -q -S -O- --post-data='' http://nginx:8080/v1/detect"
docker compose -p roadcount34 exec -T web sh -c "wget -q -S -O- --header='Authorization: Bearer wrong' --post-data='' http://nginx:8080/v1/detect"
curl -s -i http://127.0.0.1:3430/api/health
```

**ผลที่คาด (เขียนก่อนรัน)**
- 30 ภาพได้สถานะสุดท้ายภายใน 60 วินาที · กระจายไปทั้ง `:8101` และ `:8201` · `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ รวม 30
- หยุด `mock-ai-1` → 20 ภาพไม่มี `ERROR` · แถว `:8201` เป็น `data-state="down"`
- NGINX ไม่มี key หรือ key ผิด → 401 · `/api/health` → 200 `{"status":"ok"}`

**ผลที่พบ**
- 30 ภาพได้สถานะสุดท้ายครบใน **4 วินาที** (นับรวมการกดส่งผ่านหน้าเว็บ) · `172.20.0.2:8201` 15 · `172.20.0.3:8101` 15 · `/telemetry`: `172.20.0.3:8101:up:15 172.20.0.2:8201:up:15` · `telemetry-pending` = 0
- Failover: 20 แถว `status=OK` ทั้งหมด `attempts=1` · 16 แถว `upstream=172.20.0.3:8101` และ 4 แถว `upstream=172.20.0.2:8201, 172.20.0.3:8101` (NGINX ลองตัวที่ล่มแล้วย้ายไปอีกตัวภายในคำขอเดียว) · ล็อก NGINX: 20 บรรทัด status 200 · `/telemetry`: `172.20.0.3:8101:up:20 mock-ai-1:8201:down:0`
- `curl` **ไม่มีใน container `web`** (`sh: curl: not found`) · ใช้ `wget` แทน: ไม่มี key → `401 Unauthorized` · key ผิด → `401 Unauthorized`
- `/api/health` → `HTTP/1.1 200 OK` `content-type: application/json` body `{"status":"ok"}`
- พอร์ต 8080 ของ NGINX ไม่ถูกเปิดออกเครื่อง host (`docker ps`: `80/tcp` เท่านั้น) · มีเพียง `web` ที่ผูก `127.0.0.1:3430`

**หมายเหตุ / คำถาม**
- `data-upstream` ของ `upstream-row` ไม่คงที่: ก่อนมีคำตอบแสดงชื่อที่ตั้งค่า (`mock-ai-0:8101`, `mock-ai-1:8201`) หลังมีคำตอบเปลี่ยนเป็น IP (`172.20.0.3:8101`) และแถวของ upstream ที่ล่มยังเป็นชื่อเดิม (OBS-2) · ข้อกำหนดให้ใช้ "ค่าเดียวกับ `X-Upstream`" → สคริปต์ต้องจับคู่ด้วยพอร์ต
- `TEST-DATA.md` TC-SYS-3 ใช้ `curl` ใน container `web` ซึ่งไม่มี → แผนต้องใช้ `wget` (OBS-4 · ข้อผิดของแผน ไม่ใช่ของเว็บ)
- ภาพหน้าจอ: `ch6-telemetry.png` · `ch6-failover-telemetry.png`

---

## สรุปสิ่งที่พบ (Observations)

| รหัส | Charter | สิ่งที่พบ | ประเภท | ความรุนแรง | ผลต่อ Test Plan |
|---|---|---|---|---|---|
| OBS-1 | CH-1 | `build-stamp` แสดงรหัส commit เป็น `unknown` เมื่อเปิดระบบด้วย 3 คำสั่งมาตรฐาน (build arg `GIT_SHA` ไม่ถูกส่ง) · FR-14 กำหนดรหัส commit แบบสั้น | น่าจะเป็นข้อบกพร่องของเว็บ | กลาง | TC-SYS-1 คาด commit 7 ตัวฐาน 16 → คาดว่าจะไม่ผ่านจนกว่าจะแก้ |
| OBS-2 | CH-4 · CH-6 | `upstream-row` `data-upstream` เปลี่ยนจากชื่อ (`mock-ai-1:8201`) เป็น IP (`172.20.0.2:8201`) หลังได้คำตอบแรก · IP เปลี่ยนตาม docker network | ความไม่สม่ำเสมอ | ต่ำ | TC-LB-1 · TC-FO-1 จับคู่ด้วยพอร์ต `:8101` `:8201` |
| OBS-3 | CH-4 | ข้อความ 429 ใน `submit-error` บอกเวลารอซ้ำ 2 ครั้ง | UI | ต่ำ | ไม่ตรวจข้อความเต็ม ตรวจว่ามีข้อความและมีตัวเลข `60` |
| OBS-4 | CH-6 | ไม่มี `curl` ใน container `web` · `TEST-DATA.md` TC-SYS-3 ใช้ `curl` | ข้อผิดของแผน/ข้อมูลทดสอบ | ต่ำ | TC-SYS-2 ใช้ `wget` |
| OBS-5 | CH-1 | `GET /favicon.ico` → 404 (console error ทุกหน้า) | UI | ต่ำมาก | ไม่ตรวจ console error ใน E2E |
| OBS-6 | CH-5 | ข้อความผิดพลาดของการแก้ผลค้างใน URL (`?override=<id>&err=…`) | UI | ต่ำ | ตรวจ `override-error` หลังกดส่งทันที |

ไม่พบความผิดของกติกา R1–R4 · G1–G12 ที่ค่าขอบที่สำรวจ (เว็บเปิดด้วย `BUG_MODE=0`)

**คำถามถึงทีมพัฒนา**
- Q-1: ผู้แก้และเวลาแก้ (G8) ดูได้ที่ใดบนหน้าเว็บ หรือมีเฉพาะในตาราง `overrides`
- Q-2: `data-upstream` ของ `upstream-row` ควรเป็นชื่อบริการหรือ IP (ข้อกำหนด: ค่าเดียวกับ `X-Upstream`)
- Q-3: แถว `ERROR` ควรมี `data-original-status` เป็น `ERROR` หรือว่าง
