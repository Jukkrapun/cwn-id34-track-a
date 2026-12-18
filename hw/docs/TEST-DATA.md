# TEST-DATA · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น A4 · ข้อมูลทดสอบของทุกค่าขอบ ใช้กับเว็บโหมดจำลอง (`AI_MODE=mock`) · ผลในโหมดจำลองมาจากชื่อไฟล์ `c<car>_b<bus>_t<truck>` ส่วน R4 มาจากขนาดภาพจริง

ไฟล์ทั้งหมดสร้างด้วยสคริปต์ในข้อ 1 ไว้ที่ `hw/test/fixtures/` (สร้างใหม่ได้เสมอ ไม่ต้อง commit ไฟล์ใหญ่)

## 1. วิธีสร้างไฟล์

ภาพ 1 ภาพด้วย Pillow (one-liner):

```bash
python3 -c "from PIL import Image; Image.new('RGB',(640,640),(90,90,90)).save('c15_b0_t0.jpg', quality=85)"
python3 -c "from PIL import Image; Image.new('RGB',(640,319),(90,90,90)).save('c5_b0_t0_h319.jpg', quality=85)"
```

สคริปต์สร้างชุดทั้งหมด `hw/test/fixtures/make_fixtures.py`:

```python
import struct, zlib, io
from pathlib import Path
from PIL import Image

OUT = Path(__file__).parent / "files"
OUT.mkdir(exist_ok=True)

def jpg(name, w=640, h=640):
    Image.new("RGB", (w, h), (90, 90, 90)).save(OUT / name, "JPEG", quality=85)

def png_exact(name, size_bytes, w=640, h=640):
    """PNG ที่ขนาดไฟล์เท่ากับ size_bytes พอดี โดยแทรก chunk tEXt ก่อน IEND"""
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (90, 90, 90)).save(buf, "PNG")
    base = buf.getvalue()
    iend = base.rindex(b"IEND") - 4                  # ตำแหน่งเริ่ม chunk IEND (รวม length 4 ไบต์)
    pad = size_bytes - len(base) - 12                # 12 = length + type + crc ของ chunk ใหม่
    data = b"pad\x00" + b"x" * (pad - 4)
    chunk = struct.pack(">I", len(data)) + b"tEXt" + data
    chunk += struct.pack(">I", zlib.crc32(b"tEXt" + data) & 0xFFFFFFFF)
    out = base[:iend] + chunk + base[iend:]
    assert len(out) == size_bytes
    (OUT / name).write_bytes(out)

# R1–R3 (640 × 640)
for n in ["c15_b0_t0", "c16_b0_t0", "c17_b0_t0", "c30_b0_t0", "c31_b0_t0", "c32_b0_t0",
          "c7_b3_t0", "c6_b4_t0", "c5_b5_t0", "c9_b0_t7", "c8_b0_t8", "c7_b0_t9", "c0_b0_t0"]:
    jpg(f"{n}.jpg")
# R4 (ขนาดจริง)
jpg("c5_b0_t0_h319.jpg", 640, 319)
jpg("c5_b0_t0_h320.jpg", 640, 320)
jpg("c5_b0_t0_h321.jpg", 640, 321)
jpg("c5_b0_t0_w319.jpg", 319, 640)                   # ด้านสั้นเป็นความกว้าง
# G7 / mock
jpg("c2_b0_t8_h319.jpg", 640, 319)
jpg("photo.jpg")
# G1
for i in range(1, 32):
    jpg(f"c5_b0_t0_{i:02d}.jpg")
# G2
png_exact("c5_b0_t0_s5242879.png", 5 * 1024 * 1024 - 1)
png_exact("c5_b0_t0_s5242880.png", 5 * 1024 * 1024)
png_exact("c5_b0_t0_s5242881.png", 5 * 1024 * 1024 + 1)
(OUT / "c5_b0_t0_fake.jpg").write_text("this is not an image")
Image.new("RGB", (640, 640)).save(OUT / "c5_b0_t0.gif", "GIF")
# G4 / G5 / G9–G10
for i in range(1, 11):
    jpg(f"c5_b0_t0_n{i:02d}.jpg")
    jpg(f"c5_b0_t0_u{i:02d}.jpg")
jpg("c5_b0_t0_fail2.jpg")
jpg("c5_b0_t0_poison.jpg")
jpg("c16_b0_t0_w.jpg")
```

---

## 2. กติกาเฉพาะข้อ R1–R4

ทุกไฟล์ส่งเป็นชุดปกติของ `staff1` (`U1`) · ภาพ 640 × 640 ยกเว้นระบุ

| Test Case | กติกา | ไฟล์ | ขนาดภาพ | T · H · truck | ผลที่คาด |
|---|---|---|---|---|---|
| TC-R1-1 | R1 ใต้เส้น 16 | `c15_b0_t0.jpg` | 640 × 640 | 15 · 0 · 0 | `OK` |
| TC-R1-2 | R1 เท่าเส้น 16 | `c16_b0_t0.jpg` | 640 × 640 | 16 · 0 · 0 | `WARN` |
| TC-R1-3 | R1 เหนือเส้น 16 | `c17_b0_t0.jpg` | 640 × 640 | 17 · 0 · 0 | `WARN` |
| TC-R1-4 | R1 ใต้เส้น 31 | `c30_b0_t0.jpg` | 640 × 640 | 30 · 0 · 0 | `WARN` |
| TC-R1-5 | R1 เท่าเส้น 31 | `c31_b0_t0.jpg` | 640 × 640 | 31 · 0 · 0 | `ALERT` |
| TC-R1-6 | R1 เหนือเส้น 31 | `c32_b0_t0.jpg` | 640 × 640 | 32 · 0 · 0 | `ALERT` |
| TC-R2-1 | R2 ใต้เส้น 40% | `c7_b3_t0.jpg` | 640 × 640 | 10 · 3 (30%) · 0 | `OK` |
| TC-R2-2 | R2 เท่าเส้น 40% | `c6_b4_t0.jpg` | 640 × 640 | 10 · 4 (40%) · 0 | `OK` |
| TC-R2-3 | R2 เหนือเส้น 40% | `c5_b5_t0.jpg` | 640 × 640 | 10 · 5 (50%) · 0 | `WARN` |
| TC-R2-4 | R2 ไม่มีรถ (T = 0) | `c0_b0_t0.jpg` | 640 × 640 | 0 · 0 · 0 | `OK` |
| TC-R3-1 | R3 ใต้เส้น 8 | `c9_b0_t7.jpg` | 640 × 640 | 16 · 7 (43.8%) · 7 | `WARN` |
| TC-R3-2 | R3 เท่าเส้น 8 | `c8_b0_t8.jpg` | 640 × 640 | 16 · 8 · 8 | `ALERT` |
| TC-R3-3 | R3 เหนือเส้น 8 | `c7_b0_t9.jpg` | 640 × 640 | 16 · 9 · 9 | `ALERT` |
| TC-R4-1 | R4 ด้านสั้น 319 | `c5_b0_t0_h319.jpg` | 640 × 319 | 5 · 0 · 0 | `INVALID` |
| TC-R4-2 | R4 ด้านสั้น 320 | `c5_b0_t0_h320.jpg` | 640 × 320 | 5 · 0 · 0 | `OK` |
| TC-R4-3 | R4 ด้านสั้น 321 | `c5_b0_t0_h321.jpg` | 640 × 321 | 5 · 0 · 0 | `OK` |
| TC-R4-4 | R4 ด้านสั้นเป็นความกว้าง | `c5_b0_t0_w319.jpg` | 319 × 640 | 5 · 0 · 0 | `INVALID` |
| TC-PRI-1 | G7 (R3 + R4) | `c2_b0_t8_h319.jpg` | 640 × 319 | 10 · 8 · 8 | `INVALID` |
| TC-MOCK-1 | ชื่อไม่ตรงรูปแบบ | `photo.jpg` | 640 × 640 | ค่าตั้งต้น `c5_b0_t0` | `OK` |

หมายเหตุ: ชื่อไฟล์ที่มีข้อความต่อท้าย เช่น `_h319` ยังตรงรูปแบบ `c<car>_b<bus>_t<truck>` (regex `^c(\d+)_b(\d+)_t(\d+)`) จึงได้จำนวนตามชื่อ

---

## 3. กติกากลาง

### G1 · ขนาดชุด
| Test Case | ชุด | ผลที่คาด |
|---|---|---|
| TC-G1-1 | 0 ไฟล์ (กดส่งโดยไม่เลือก) | ปฏิเสธ · `submit-error` · ไม่มีแถวใหม่ |
| TC-G1-2 | `c5_b0_t0_01` … `_29` (29 ไฟล์) | รับ 29 รายการ |
| TC-G1-3 | `c5_b0_t0_01` … `_30` (30 ไฟล์) | รับ 30 รายการ |
| TC-G1-4 | `c5_b0_t0_01` … `_31` (31 ไฟล์) | ปฏิเสธทั้งชุด · ไม่มีแถวใหม่ |

### G2 · ขนาดและชนิดไฟล์
| Test Case | ชุด | ขนาด | ผลที่คาด |
|---|---|---|---|
| TC-G2-1 | `c5_b0_t0_s5242879.png` | 5,242,879 ไบต์ | รับ |
| TC-G2-2 | `c5_b0_t0_s5242880.png` | 5,242,880 ไบต์ | รับ |
| TC-G2-3 | `c5_b0_t0_s5242881.png` + `c5_b0_t0_01.jpg` | 5,242,881 ไบต์ | ปฏิเสธทั้งชุด (ไม่มีแถวของ `_01` ด้วย) |
| TC-G2-4 | `c5_b0_t0_fake.jpg` + `c5_b0_t0_02.jpg` | ข้อความ 20 ไบต์ | ปฏิเสธทั้งชุด (ไม่ใช่ JPEG/PNG จริง) |
| TC-G2-5 | `c5_b0_t0.gif` | GIF | ปฏิเสธทั้งชุด |

### G3 · งานด่วน (ติ๊ก `submit-urgent`)
| Test Case | ชุด | ผลที่คาด |
|---|---|---|
| TC-G3-1 | `c5_b0_t0_u01` … `_u04` (4) | รับ · `data-urgent="true"` |
| TC-G3-2 | `c5_b0_t0_u01` … `_u05` (5) | รับ · `data-urgent="true"` |
| TC-G3-3 | `c5_b0_t0_u01` … `_u06` (6) | ปฏิเสธทั้งชุด |
| TC-G3-4 | 6 ไฟล์ ไม่ติ๊ก | รับ · `data-urgent="false"` |

### G4 · ลำดับ 4 : 1
ขั้นตอน: `POST /api/test/reset` → `POST /api/test/dispatcher {"paused":true}` → ส่งชุดปกติ `n01`…`n10` (10) → ชุดด่วน `u01`…`u05` → ชุดด่วน `u06`…`u10` → `{"paused":false}` → รอครบ แล้วเรียงแถวตาม `data-seq`

| Test Case | ตรวจ | ผลที่คาด |
|---|---|---|
| TC-G4-1 | ลำดับ `data-seq` 1–20 | `u01 u02 u03 u04 n01 u05 u06 u07 u08 n02 u09 u10 n03 n04 n05 n06 n07 n08 n09 n10` |
| TC-G4-2 | ด่วนติดกัน 3 (seq 1–3) | seq 4 เป็นด่วนได้ (`u04`) |
| TC-G4-3 | ด่วนติดกัน 4 (seq 1–4) | seq 5 เป็นปกติ (`n01`) |
| TC-G4-4 | ไม่มีปกติรอ: reset → หยุด → ด่วน 5 + 5 → เปิด | seq 1–10 เป็นด่วนทั้งหมด |

### G5 · ลองซ้ำ
ชุดปกติ: `c5_b0_t0_fail2.jpg` · `c5_b0_t0_poison.jpg` · `c5_b0_t0_01.jpg` · `c5_b0_t0_02.jpg`

| Test Case | ไฟล์ | ผลที่คาด |
|---|---|---|
| TC-G5-1 | `c5_b0_t0_fail2.jpg` | `OK` · `data-attempts="3"` |
| TC-G5-2 | `c5_b0_t0_poison.jpg` | `ERROR` · `data-attempts="3"` (ไม่มีครั้งที่ 4 ใน `nginx_access.log`) |
| TC-G5-3 | `c5_b0_t0_01.jpg` · `_02.jpg` | `OK` · `data-attempts="1"` |

### G6 · เพดาน 429
ขั้นตอน: reset → หยุด Dispatcher → ส่งชุดปกติ 30 ไฟล์ 6 ชุด (P = 180)

| Test Case | ส่งต่อ | P + n | ผลที่คาด |
|---|---|---|---|
| TC-G6-1 | ชุดปกติ 19 ไฟล์ | 199 | รับ (P = 199) |
| TC-G6-2 | ชุดปกติ 1 ไฟล์ | 200 | รับ (P = 200) |
| TC-G6-3 | ชุดปกติ 1 ไฟล์ | 201 | HTTP 429 · `Retry-After: 60` · `submit-error` · ไม่มีแถวใหม่ |
| TC-G6-4 | ชุดปกติ 9 ไฟล์ | 209 | HTTP 429 · `Retry-After: 120` |
| TC-G6-5 | ชุดด่วน 5 ไฟล์ | — | รับ (ไม่นับใน P) |
| TC-G6-6 | ตรวจ `telemetry-pending` (`admin1`) | — | `200` |

### G7
ดู TC-PRI-1 ในข้อ 2 · เพิ่ม TC-G7-2: `c9_b0_t7.jpg` (R1 เตือน + R2 43.8%) → `WARN`

### G8 · การแก้ผล (`reviewer1` แก้แถว `c16_b0_t0_w.jpg` ที่เป็น `WARN` ไปเป็น `OK`)
| Test Case | `override-reason` | จำนวนตัวอักษรหลังตัดช่องว่าง | ผลที่คาด |
|---|---|---|---|
| TC-G8-1 | `wrong cnt` | 9 | ปฏิเสธ · `override-error` · `data-status="WARN"` |
| TC-G8-2 | `wrong cnt!` | 10 | รับ · `data-status="OK"` · `data-original-status="WARN"` |
| TC-G8-3 | `wrong count` | 11 | รับ |
| TC-G8-4 | `   wrong cnt   ` | 9 | ปฏิเสธ (ช่องว่างหัวท้ายไม่นับ) |
| TC-G8-5 | `นับรถผิดหนึ่งคัน` (ภาษาไทย นับสระและวรรณยุกต์ตัวละ 1) | 16 | รับ |
| TC-G8-6 | `staff1` เรียก API แก้ผล | — | 403 · ไม่เห็น `override-open` |

### G9 · G10 · G11 · อัตราปกติ (ทุกชุดส่งโดย `staff1` วันเดียวกัน · เกณฑ์แดง 70.0)
ไฟล์ `OK` = `c5_b0_t0_*.jpg` · `WARN` = `c16_b0_t0_*.jpg` · `INVALID` = `c5_b0_t0_h319*.jpg` (ใช้ชื่อต่อท้ายต่างกันเพื่อไม่ซ้ำ)

| Test Case | OK · WARN · ALERT · INVALID · ERROR | อัตราปกติ | `data-alert` |
|---|---|---|---|
| TC-G10-1 | 51 · 22 · 0 · 0 · 0 | 69.9 | `red` |
| TC-G10-2 | 7 · 3 · 0 · 0 · 0 | 70.0 | `none` |
| TC-G10-3 | 47 · 20 · 0 · 0 · 0 | 70.1 | `none` |
| TC-G9-1 | 7 · 2 · 1 · 5 · 0 | 70.0 (`INVALID` ไม่นับ) | `none` · `data-total="15"` |
| TC-G9-2 | 0 · 0 · 0 · 3 · 1 | `NA` | `none` |
| TC-G9-3 | 2 · 1 · 0 · 0 · 0 | 66.7 | `red` |
| TC-G9-4 | TC-G10-2 แล้วแก้ 1 แถว `OK` → `WARN` | 6 / 10 = 60.0 | `red` |
| TC-G11-1 | CSV ของ TC-G9-1 | หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · แถว `U1` = `<วันนี้>,U1,15,7,2,1,5,0,70.0` | — |

### G12 · สิทธิ์
| Test Case | ผู้ใช้ | การกระทำ | ผลที่คาด |
|---|---|---|---|
| TC-G12-1 | `staff2` | เปิด `/results` หลัง `staff1` ส่ง 3 ภาพ | ไม่มีแถว `data-unit="U1"` |
| TC-G12-2 | `admin1` | เปิด `/submit` · `POST /api/batches` | redirect `/login` · 403 |
| TC-G12-3 | `admin1` | API แก้ผล | 403 |
| TC-G12-4 | `staff1` | เปิด `/telemetry` | redirect `/login` หรือ 403 |
| TC-G12-5 | `reviewer1` | เปิด `/results` | เห็นทั้ง `U1` และ `U2` |

### ระบบ
| Test Case | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-SYS-1 | ส่ง `c5_b0_t0_01` … `_30` | ได้สถานะสุดท้ายครบภายใน 60 วินาที · `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ |
| TC-SYS-2 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง `_01` … `_20` | ไม่มี `ERROR` ครบ 20 · แถว `mock-ai-1` เป็น `down` |
| TC-SYS-3 | `docker compose exec web curl -s -o /dev/null -w '%{http_code}' -X POST http://nginx:8080/v1/detect` (ไม่มี Authorization) | `401` |
