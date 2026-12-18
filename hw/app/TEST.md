# RoadCount · ผลทดสอบ B12

**ผ่านเกณฑ์รวมระบบโหมดจำลอง** วันที่ 18 ธันวาคม 2026 เวลาไทย · โปรเจกต์ `roadcount34` · `hw-34a-5rrb19`

## วิธีรันซ้ำ

รันใน `hw/app/` ด้วย Docker Compose, curl, Node.js 22 และ Python 3.10 ขึ้นไป สคริปต์ใช้ไลบรารีมาตรฐานของ Python และล้างข้อมูลทดสอบในฐานข้อมูลของชุดจำลองหลายครั้ง โดยเก็บบัญชีผู้ใช้ไว้

```bash
cp .env.example .env
docker compose -p roadcount34 up -d --build
curl --retry 60 --retry-delay 1 --retry-all-errors -fsS -i http://127.0.0.1:3430/api/health
(cd web && npm ci --no-audit --no-fund && npm run typecheck && npm test)
./scripts/smoke.sh
docker compose -p roadcount34 down
```

ไฟล์ตัวอย่างกำหนด `COMPOSE_PROJECT_NAME=roadcount34` จึงใช้ `docker compose up -d --build` ในโฟลเดอร์เดียวกันได้ การทดสอบนี้ระบุ `-p roadcount34` ทุกครั้ง เปิดให้ host เข้าถึงเฉพาะ `127.0.0.1:3430` และใช้ `http://nginx:8080` ภายในเครือข่าย Compose

## ผลที่วัดได้

Docker Engine 29.9.1 · Compose v5.6.0 · Next.js 15.5.31 · PostgreSQL 16.16 · Vitest 4.1.12 · `AI_MODE=mock` · `MOCK_DELAY_MS=200` · `BUG_MODE=0`

| ตรวจ | ผลรอบสุดท้าย |
|---|---|
| Build และ startup | สร้าง image สำเร็จ เปิด web, db, nginx, mock-ai-0 และ mock-ai-1 ครบ เว็บรัน migration และ seed ก่อนเริ่ม Dispatcher 8 workers |
| Health | Compose จบ 12:05:02 เรียกทันทีครั้งแรก connection reset ระหว่างเว็บเริ่มทำงาน ครั้งถัดไป 12:05:03 ได้ HTTP 200 `{"status":"ok"}` จากนั้น web และ db ขึ้น healthy |
| TypeScript และ Vitest | `npm run typecheck` ผ่าน และ `npm test` ผ่าน 101/101 ข้อใน 1 ไฟล์ รวมกรณี BUG_MODE |
| บัญชีและสิทธิ์ | staff1, staff2, reviewer1, admin1 เข้าได้ รหัสผิดถูกปฏิเสธ หน้าต้องห้ามกลับ /login และ API ตอบ 401/403 แยกข้อมูล U1/U2 ถูกต้อง ทดสอบออกจากระบบผ่าน |
| R1 | จำนวนรวม 15, 16, 17, 30, 31, 32 ได้ OK, WARN, WARN, WARN, ALERT, ALERT |
| R2 | รถหนัก 30%, 40%, 50% ได้ OK, OK, WARN และไม่มีรถได้ OK |
| R3 | รถบรรทุก 7, 8, 9 จากทั้งหมด 16 ได้ WARN, ALERT, ALERT |
| R4 และ G7 | PNG จริงด้านสั้น 319, 320, 321 พิกเซลได้ INVALID, OK, OK ทดสอบด้านกว้าง 319 และกรณี truck=8 ด้านสั้น 319 ได้ INVALID |
| G1–G3 | ปฏิเสธ 0/31 ภาพ ไฟล์ปลอม และไฟล์ 5,242,881 ไบต์ รับ 5,242,880 ไบต์ ชุดด่วน 5 ผ่านและ 6 ถูกปฏิเสธ |
| G4–G6 | หยุดคิวแล้วใส่ปกติ 10 และด่วน 5+5 เปิดคิวแล้วได้ seq 1–20 ตาม 4:1 ทั้ง fail2 และ poison ส่ง 3 ครั้ง จบ OK และ ERROR ตามลำดับ ค้างปกติ 200 ภาพแล้วภาพที่ 201 ตอบ 429 พร้อม Retry-After 60 ยังรับด่วนได้ |
| แก้ผลและรายงาน | ตรวจสิทธิ์ เหตุผล 9 ตัวถูกปฏิเสธ 10 ตัวผ่าน original_status คงเดิม ยอดรายวันและอัตราใน CSV ตรงกับรายงาน U1/U2 |
| กระจายโหลด | **30/30 OK ใน 0.986 วินาที** นับตั้งแต่ก่อนส่งถึงอ่านผลครบ ใช้ request_id จับคู่กับ logs/nginx_access.log ครบ 30 รายการ พอร์ต 8101 และ 8201 รับอย่างละ 15 ตรงกับ telemetry |
| Failover | หยุด mock-ai-1 รอ 10 วินาที ตรวจว่าหยุดจริง ส่งอีก **20/20 OK ใน 2.580 วินาที** ปลายทางสุดท้ายเป็น 8101 ทั้งหมด มี 4 คำตอบที่ X-Upstream ระบุ 8201 ต่อด้วย 8101 แล้วเปิด mock-ai-1 คืน |
| ตรวจฐานข้อมูล | สองชุดสุดท้ายมี seq 1–50, request_id ไม่ซ้ำ 50 ค่า, raw และ answer ครบ 50 แถว สถานะ OK ทั้งหมด |
| ปิดระบบ | `docker compose -p roadcount34 down` สำเร็จ ตรวจ `ps -aq` ว่าง เก็บ volume `roadcount34_db-data` |

รอบแรกที่รันครบได้ 30/30 ใน 1.101 วินาที และ 20/20 หลังหยุด upstream ใน 2.714 วินาที รอบสุดท้ายรันหลัง down และ build ใหม่โดยใช้ Docker cache สคริปต์ตรวจ `nginx -t` และยืนยัน HTTP 401 เมื่อไม่ส่ง API key ด้วย เก็บล็อกการรันล่าสุดใน `logs/compose-up.log`, `logs/smoke.log` และ `logs/nginx_access.log` บนเครื่องทดสอบ ไฟล์เหล่านี้อยู่ใน .gitignore

## ตรวจเพิ่มนอกสคริปต์และข้อจำกัด

- Playwright ทดสอบ staff1 ส่งงานเปล่าแล้วเห็นข้อความผิดพลาด ส่งภาพ c8_b0_t8_ui.png แล้วหน้า results รีเฟรชเป็น ALERT จากนั้น reviewer1 แก้เป็น WARN ด้วยเหตุผล 10 ตัวและเปลี่ยนวันในรายงานได้ ตรวจ HTML อีกชุดพบ reviewer1 เห็น 321 แถวในหน้าเดียว staff1 เห็น 231 แถวและ staff2 เห็น 90 แถว
- เครื่องนี้ใช้ Docker ซ้อนบน cgroup v2 แบบ threaded ทดลองกำหนด CPU และ RAM แยกกันแล้ว runc ปฏิเสธทั้งสองกรณี จึงตั้ง .env.example ให้จำกัดจำนวนโปรเซสทุกบริการผ่าน deploy.resources.limits.pids บนเครื่องที่รองรับ domain controllers ให้ลบตัวแปรที่ลงท้ายด้วย _CPUS และ _MEMORY ใน .env เพื่อใช้เพดาน CPU/RAM เดิมของ Compose
- โฟลเดอร์แผนไม่มีข้อมูล Git จึงแสดง `unknown` ใน build-stamp แทน commit เมื่อสร้างจาก repository ใช้ `GIT_SHA=$(git rev-parse --short=7 HEAD) docker compose -p roadcount34 up -d --build` เพื่อส่งรหัสจริงเข้า build ตรวจแล้วว่าหน้า results มี build-stamp เพียงจุดเดียว
- ตรวจไวยากรณ์ Python และ Bash รวมถึง server.py ที่ cluster.sh สร้าง ปรับค่าเริ่มต้น TRAINED_WEIGHTS เป็น /root/hw/results/train/weights/best.pt ให้ตรงกับ train.py ขอบเขต B12 ทดสอบระบบจำลองเท่านั้น ยังไม่ได้วัดผลฝึกโมเดล ชุดลับ หรือสมรรถนะ GPU จริง
