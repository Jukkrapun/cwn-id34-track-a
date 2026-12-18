# B06 progress (r2) · เสร็จ
- แก้ 3 ข้อตาม review r1 ใน web/dispatcher/index.ts
  1. กู้คืนเริ่มที่ attempts+1 เสมอ (attempts ถูกตั้งก่อนส่งทุกครั้ง) · ครบ 3 แล้ว → ERROR โดยไม่ส่งเพิ่ม
  2. saveAnswer: INSERT attempts + UPDATE items (ผล/ERROR/headers) + upstream_stats (SAVEPOINT) ใน transaction เดียว
  3. upstream_stats count/last_ok ตาม HTTP 200 (§6.4) แม้ JSON ผิด
- ทดสอบกับ PostgreSQL 16 จริง + schema.sql ของ B03 + mock AI: 26/26 ผ่าน (G4 seq, 30 ภาพ 2.2 s, fail2/poison, กู้คืน 5 กรณี, badjson, R4, stats ล้ม, reset กลางทาง, 401)
- tsc --strict ผ่าน
