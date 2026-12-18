# CHARTERS · RoadCount (แทร็ก A ข้อ 1) · `hw-34a-5rrb19`

ขั้น D1 · Exploratory Test Charter สำหรับเว็บโหมดจำลอง (`AI_MODE=mock` · พอร์ต 3430)
ผลการสำรวจของทุก Charter อยู่ใน [`EXPLORATION.md`](EXPLORATION.md) (เขียนผลที่คาดก่อนผลที่พบ)

ข้อตกลง
- เครื่องมือ: `playwright-cli` (เบราว์เซอร์ Chromium) · `curl` สำหรับ API ทดสอบ (`X-Test-Key: hw-test-key`) · `docker compose -p roadcount34`
- ข้อมูลทดสอบ: ภาพที่สร้างด้วย Pillow ตาม `hw/docs/TEST-DATA.md` ข้อ 1 (ขนาดพิกเซลจริง · ขนาดไบต์พอดี)
- ทุก Charter เริ่มด้วย `POST /api/test/reset`
- ผู้สำรวจไม่ได้เปิด `hw/docs/BUGS-SECRET.md` และไม่ได้อ่านโค้ดของเว็บ (มองเว็บเป็น black box)

---

## CH-1 · การเข้าสู่ระบบและสิทธิ์ตามบทบาท

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | หน้า `/login` และการเข้าหน้า `/submit` `/results` `/report` `/telemetry` ของแต่ละบทบาท |
| With | บัญชี `staff1` `staff2` `reviewer1` `admin1` (รหัส `Hw-test-pass`) · รหัสผ่านผิด · การเปิด URL ตรงโดยไม่ล็อกอิน |
| To discover | รหัสผิดแสดง `login-error` และไม่ได้ session หรือไม่ · บทบาทที่ไม่มีสิทธิ์ถูกพากลับ `/login` หรือได้ 403 ตาม G12 หรือไม่ · `build-stamp` แสดงครบทุกหน้าหรือไม่ |
| Timebox | 20 นาที |
| Risk addressed | ผู้ส่งงานเห็นข้อมูลเขตอื่น · ผู้ดูแลระบบส่งงานหรือแก้ผลได้ (G12 · FR-01 · FR-12 · FR-14) |

## CH-2 · การตรวจชุดก่อนรับ (G1 · G2 · G3)

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | หน้า `/submit` (`submit-files` · `submit-urgent` · `submit-send` · `submit-error`) และ `POST /api/batches` ที่หน้าเว็บเรียก |
| With | ชุด 0 · 30 · 31 ภาพ · PNG ขนาด 5,242,880 และ 5,242,881 ไบต์ · ไฟล์ข้อความชื่อ `.jpg` · GIF · ชุดด่วน 5 และ 6 ภาพ |
| To discover | ค่าขอบของ G1–G3 ถูกตรวจฝั่งเซิร์ฟเวอร์หรือไม่ · ชุดที่ถูกปฏิเสธไม่ทิ้งแถวใดไว้ใน `/results` · ข้อความผิดพลาดเข้าใจได้ · รหัส HTTP ที่ API ตอบ |
| Timebox | 25 นาที |
| Risk addressed | รับชุดที่ผิดกติกาบางส่วน (บันทึกครึ่งชุด) · ค่าขอบคลาดเคลื่อน 1 (`<` กับ `≤`) |

## CH-3 · การตัดสินสถานะจากผลของโมเดล (R1–R4 · G7 · รูปแบบจำลอง)

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | หน้า `/results` แถว `result-row` และแอตทริบิวต์ `data-status` `data-original-status` `data-car` `data-bus` `data-truck` |
| With | ภาพ 640 × 640 ชื่อ `c15_b0_t0` `c16_b0_t0` `c31_b0_t0` `c6_b4_t0` `c5_b5_t0` `c8_b0_t8` · ภาพ 640 × 319 / 640 × 320 / 319 × 640 · `c2_b0_t8` ขนาด 640 × 319 · `photo.jpg` |
| To discover | สถานะที่ได้ตรงกับตารางค่าขอบของ R1–R4 หรือไม่ · R4 ใช้ขนาดจริงของภาพทั้งด้านกว้างและด้านสูง · ลำดับ G7 · ชื่อไฟล์ไม่ตรงรูปแบบได้ค่า `c5_b0_t0` · `data-*` ครบตาม DESIGN |
| Timebox | 25 นาที |
| Risk addressed | สถานะผิดที่ค่าขอบ (สาเหตุหลักของคะแนน V2–V6) · R4 อ่านขนาดจากชื่อไฟล์แทนภาพจริง |

## CH-4 · Dispatcher: ลำดับ ลองซ้ำ และเพดานคิว (G4 · G5 · G6)

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | `POST /api/test/dispatcher` (หยุด/เปิด) · ค่า `data-seq` `data-attempts` `data-upstream` `data-request-id` · คำตอบ 429 และ `Retry-After` · `telemetry-pending` |
| With | ปกติ 10 + ด่วน 5 + 5 ขณะหยุด · `c5_b0_t0_fail2.jpg` · `c5_b0_t0_poison.jpg` · ชุดปกติ 30 × 6 + 19 + 1 + 1 ขณะหยุด · ชุดด่วน 5 ภาพเมื่อ P = 200 |
| To discover | ลำดับ `data-seq` เป็น 4 : 1 จริงหรือไม่ · `fail2` ได้ผลปกติที่ครั้งที่ 3 · `poison` เป็น `ERROR` และไม่มีครั้งที่ 4 · เพดาน 200 ที่ P + n = 200/201 · ค่า `Retry-After` |
| Timebox | 30 นาที |
| Risk addressed | งานด่วนแซงงานปกติจนงานปกติค้าง · ส่งซ้ำเกิน 3 ครั้ง · เพดานคิวคลาดเคลื่อน 1 หรือไปนับงานด่วน |

## CH-5 · การแก้ผลและรายงานรายวัน (G8 · G9 · G10 · G11)

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | กล่องโต้ตอบ `override-*` ของ `reviewer1` · หน้า `/report` (`report-date` `report-row` `report-export-csv`) |
| With | แถว `WARN` (`c16_b0_t0_w.jpg`) · เหตุผล `wrong cnt` (9) `wrong cnt!` (10) `   wrong cnt   ` (9 หลังตัด) · ชุด OK 7 + WARN 3 (70.0) · ภาพ `INVALID` |
| To discover | เหตุผลสั้นกว่า 10 ถูกปฏิเสธ · `data-original-status` คงค่าเดิมหลังแก้ · อัตราปกติและ `data-alert` ตรงกับสูตร · `INVALID` ไม่ถูกนับในตัวหาร · CSV คอลัมน์และตัวเลขตรงกับ `report-row` |
| Timebox | 25 นาที |
| Risk addressed | รายงานคำนวณผิดที่ค่าขอบ 70.0 · การแก้ผลลบสถานะเดิมทิ้ง · CSV ไม่ตรงกับหน้าเว็บ |

## CH-6 · การกระจายงาน สถานะระบบ และ Failover

| หัวข้อ | รายละเอียด |
|---|---|
| Explore | หน้า `/telemetry` (`telemetry-pending` `upstream-row`) · `GET /api/health` · ไฟล์ `hw/app/logs/nginx_access.log` · `docker compose -p roadcount34 stop mock-ai-1` |
| With | ชุดปกติ 30 ภาพ (`c5_b0_t0_01`…`_30`) · `admin1` · ชุด 20 ภาพหลังหยุด `mock-ai-1` |
| To discover | งานกระจายไปทั้ง 2 upstream (`data-count` > 0 ทั้งคู่) · ล็อก NGINX มีรูปแบบ `hw` และป้าย `hw-34a-5rrb19` · เมื่อหยุด `mock-ai-1` งานยังสำเร็จและแถวของ upstream นั้นเป็น `down` · เวลาที่ 30 ภาพได้สถานะสุดท้าย |
| Timebox | 20 นาที |
| Risk addressed | NGINX ไม่ failover ทำให้รายการเป็น `ERROR` · `/telemetry` แสดงสถานะ upstream ไม่ตรงความจริง (FR-13 · FR-19 · V15 · V16) |
