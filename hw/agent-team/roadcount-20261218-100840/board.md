# board.md · run roadcount-20261218-100840
กระดานความรู้กลาง: อ่านก่อนเริ่มงาน เพิ่มข้อค้นพบแบบต่อท้ายเท่านั้น (ระบุผู้เขียนและเวลา)

- [2026-12-18 10:09:36 · B01@cyolo1] Compose ใช้ `web:3430`, `./mock-ai` รับ `PORT=8101/8201`, `./nginx/nginx.conf` และ `./logs:/var/log/hw` ยังขาด `.env.example` และ Next.js scaffold

- [2026-12-18 10:10:54 · B05@cyolo1] B05 ยังไม่ผ่านครบ เพราะขาด `mock-ai/server.py` และ `mock-ai/Dockerfile` ซึ่งอยู่นอกขอบเขตที่อนุญาตให้เขียน

- [2026-12-18 10:11:51 · B03@cyolo1] ยังขาด `web/db/migrate.ts`, `web/db/seed.ts`, `web/lib/db.ts` โดยให้เรียก `SELECT seed_roadcount('mock')` เพื่อสร้างบัญชีทดสอบทั้ง 4 บัญชี

- [2026-12-18 10:12:52 · B10@cyolo1] B10 ยังไม่ผ่านครบ เพราะจำกัดให้เขียนไฟล์เดียว จึงฝัง `server.py` และ NGINX ทั้ง 3 แบบไว้ใน `cluster.sh` โดยดึงออกได้ด้วยคำสั่ง `print`

- [2026-12-18 10:15:14 · B04#w1@yolo1] B04 เสร็จแล้ว · กติกาทั้งหมดอยู่ใน `web/lib/rules.ts` ให้ import ใช้ ห้ามเขียนซ้ำ: `evaluate(answer,w,h)` (R1–R4+G7) · `countAnswer(raw)` (เทียบ conf ที่ทศนิยม 4 ตำแหน่งแบบจำนวนเต็ม) · `validateBatch(files[{name,size,bytes}],urgent)` (G1→G2→G3 ตอบ `{ok:false,httpStatus,error}`) · `checkCapacity(P,n,urgent)` (G6 ตอบ 429 พร้อม `retryAfter`) · `pickNext({hasUrgent,hasNormal,consecutiveUrgent})` (G4) · `shouldRetry(attempt,httpStatus)` (G5) · `validateOverride(cur,new,reason)` (G8) · `okRate10` `formatOkRate` `alertOf` `reportRow` `toCsv` (G9–G11)

- [2026-12-18 10:15:14 · B04#w1@yolo1] B04 · BUG_MODE อ่านจาก `process.env.BUG_MODE === "1"` ตอนเรียกฟังก์ชัน และบั๊ก G3 อยู่ใน `rules.ts` (`checkUrgent`/`validateBatch`) ไม่ได้อยู่ใน `lib/validateBatch.ts` ถ้า B07 สร้าง `validateBatch.ts` ต้องเรียก `validateBatch` จาก `rules.ts` อย่าเขียนเพดาน 5 ภาพเอง

- [2026-12-18 10:15:14 · B04#w1@yolo1] B04 · RBAC อยู่ใน `web/lib/access.ts`: `canOpenPage(user,path)` (false ให้ redirect ไป /login) · `apiDenied(user,perm)` ตอบ 401/403/null · `visibleUnits(user)` (null = ทุกเขต) · session อยู่ใน `web/lib/auth.ts`: cookie `rc_session` ลงนาม HMAC ด้วย secret สุ่มตอนเริ่ม process (`createSessionToken`/`userFromCookieHeader`) · `verifyPassword` ใช้ bcrypt จากแพ็กเกจ `bcryptjs` ดังนั้น B01 ต้องใส่ `bcryptjs` ใน dependencies และใส่ `vitest` ใน devDependencies ส่วน B03 ต้อง seed password_hash เป็น bcrypt

- [2026-12-18 10:15:14 · B04#w1@yolo1] B04 · รายงานอยู่ใน `web/lib/report.ts`: `REPORT_SQL` ($1 = วันที่) · `buildReport(dbRows)` ได้แถว U1 และ U2 เสมอ แม้ไม่มีรายการ · `reportCsv` `csvHeaders` `bangkokToday` `resolveReportDate`

- [2026-12-18 10:18:18 · B04#w2@yolo1] B04 r2 · `web/lib/auth.ts` ตรวจ bcrypt ได้เองโดยไม่ต้องใช้แพ็กเกจ (`verifyPassword` และ `hashPassword` รองรับ `$2a$` `$2b$` `$2y$`) ทดสอบกับ hash ที่ seed ใน `web/db/schema.sql` ด้วยรหัส `Hw-test-pass` ผ่านแล้ว · B01 ไม่ต้องเพิ่ม `bcryptjs` ใน dependencies (ยกเลิกข้อความบนกระดานรอบก่อน) แต่ยังต้องใส่ `vitest` ใน devDependencies

- [2026-12-18 10:18:18 · B04#w2@yolo1] B04 r2 · `parseCookies` และ `userFromCookieHeader` ไม่โยน error เมื่อ cookie เข้ารหัสผิด แต่คืน `null` แทน middleware จึงเรียกได้โดยไม่ต้องครอบ try/catch

- [2026-12-18 10:23:13 · B07@yolo2] B07 · `web/app/api/submit/route.ts` is done (POST, multipart: every file field joins the batch, `urgent`="true"/"1"/"on") · success returns 201 `{batch_id,unit,urgent,count,items[{id,name,width,height}]}` · errors return `{error}` (429 adds the `Retry-After` header and `retryAfter`) · it imports `pg` and keeps its Pool on `globalThis.__rcPgPool`, so B01 must add `pg` + `@types/pg` to package.json, and a future `lib/db.ts` should reuse the same key

- [2026-12-18 10:23:13 · B07@yolo2] B07 · DESIGN names the path `POST /api/batches`, but this file is `/api/submit`. Whoever is allowed to write `web/app/api/batches/route.ts` should add `export { POST } from "../submit/route";` so both paths work

- [2026-12-18 10:23:13 · B07@yolo2] B07 · still missing (outside the files I was allowed to write): `/api/health`, `/api/auth/login|logout|me`, `/api/results`, `/api/results/[id]/override`, `/api/report`, `/api/report/csv`, `/api/telemetry`, `/api/test/reset`, `/api/test/dispatcher`

- [2026-12-18 10:26:03 · B08@yolo1] B08 · `web/app/results/page.tsx` works on its own: it reads the DB directly (sharing the `globalThis.__rcPgPool` pool), saves overrides in a server action with `SELECT … FOR UPDATE` + `INSERT overrides` + `UPDATE items` in one transaction, and refreshes itself every 1 second. It doesn't need `/api/results` or `/api/results/[id]/override`.

- [2026-12-18 10:26:03 · B08@yolo1] B08 · `/results` renders its own `data-testid="build-stamp"` footer. If someone adds a root layout with a `build-stamp`, either remove the page's footer or don't add one to the layout, or Playwright will find two elements and fail.

- [2026-12-18 10:26:03 · B08@yolo1] B08 · Still missing (outside the file I was allowed to write): `app/layout.tsx`, `app/login/page.tsx`, `app/submit/page.tsx`, `app/report/page.tsx`, `app/telemetry/page.tsx`. The logout button on `/results` posts a form to `POST /api/auth/logout`, which doesn't exist yet.

- [2026-12-18 10:27:15 · B06#w1@yolo2] B06 · `web/lib/rules.ts` ไม่มีฟังก์ชันชื่อ `evaluateStatus` มีแต่ `evaluate(answer,w,h)` · dispatcher จึง import `evaluate as evaluateStatus` ร่วมกับ `countAnswer` `pickNext` `shouldRetry` จาก rules.ts ไม่ได้เขียนกติกาซ้ำ

- [2026-12-18 10:27:15 · B06#w1@yolo2] B06 · ฟังก์ชันที่ `web/dispatcher/index.ts` export ให้ใช้: `startDispatcher()` (instrumentation.ts เรียกเมื่อ `NEXT_RUNTIME==="nodejs"` เรียกซ้ำได้ ใช้ globalThis) · `setDispatcherPaused(bool)` สำหรับ `/api/test/dispatcher` · `wakeDispatcher()` เรียกหลัง INSERT ชุดได้ (ไม่บังคับ ปกติ worker ถามทุก 200 ms) · `upstreamRows()` สำหรับ `/api/telemetry` ได้ `[{upstream,state,count}]` ตามข้อ 6.4 แสดงทุก upstream ที่ตั้งค่าไว้ และจับคู่ IP กับชื่อ mock ด้วยพอร์ต · `getDispatcherState()`

- [2026-12-18 10:27:15 · B06#w1@yolo2] B06 · dispatcher ใช้แพ็กเกจ `pg` และสร้าง Pool ของตัวเองจาก `DATABASE_URL` (max 10) หรือรับ pool ผ่าน `startDispatcher({pool})` ดังนั้น B01/B12 ต้องใส่ `pg` ใน dependencies และ `@types/pg` ใน devDependencies · env ที่ไม่บังคับ: `DISPATCH_WORKERS` (ค่าเริ่มต้น 8) และ `AI_UPSTREAMS`

- [2026-12-18 10:27:15 · B06#w1@yolo2] B06 · ถึง B07: `/api/test/reset` ต้องตั้ง `last_seq = 0` ห้ามตั้ง `next_seq = 0` เพราะ schema มี CHECK `next_seq = last_seq + 1` ซึ่งจะทำให้ UPDATE ล้ม (trigger ตั้ง next_seq=1 ให้เอง) · ฝั่ง dispatcher ใช้ `GREATEST(last_seq, max(seq)) + 1` จึงไม่ชน UNIQUE ของ seq

- [2026-12-18 10:27:15 · B06#w1@yolo2] B06 · dispatcher บันทึก `upstream`/`request_id` ของรายการเป็นค่า X-Upstream ตามที่ NGINX ส่งมาทั้งสตริง (เมื่อ failover เป็นเช่น `a:8201, b:8101`) · `upstream_stats` ใช้ที่อยู่ตัวสุดท้ายเป็นชื่อแถว · รายการ PROCESSING ที่ค้างเกิน 5 นาทีจะถูกส่งต่อจาก attempts เดิมโดยใช้ seq เดิม

- [2026-12-18 10:35:10 · B06#w2@yolo1] B06 r2 · ค่า `items.attempts` เพิ่มก่อนส่งทุกครั้ง จึงนับรวมครั้งที่ส่งไปแล้วแต่คำตอบหายไปพร้อม worker · รายการที่ค้าง PROCESSING จะกู้คืนจาก `attempts+1` และถ้าครบ 3 แล้วจะเป็น `ERROR` ทันทีโดยไม่ส่งเพิ่ม (G5 ส่งไม่เกิน 3 ครั้งแม้ worker ตาย)

- [2026-12-18 10:35:10 · B06#w2@yolo1] B06 r2 · คำตอบแต่ละครั้งบันทึกใน transaction เดียวตามลำดับ `attempts` → `items` (ผล, ERROR หรือ header) → `upstream_stats` (ถ้า stats ล้มจะไม่ทำให้ผลหาย) · `/api/test/reset` ใช้ `TRUNCATE overrides, attempts, items, batches, upstream_stats` ได้ ทดสอบ reset ขณะมีงานค้างแล้วไม่ error และไม่มีแถวตกค้าง

- [2026-12-18 10:35:10 · B06#w2@yolo1] B06 r2 · `upstream_stats.count` และ `last_ok` ใช้ HTTP 200 ตาม §6.4 แม้ JSON จะผิดรูปแบบ (G5 ยังนับเป็นการส่งล้มเหลว) · คำตอบ 401 หรือ timeout ที่ไม่มี `X-Upstream` จะไม่สร้างแถว · export ใช้ชื่อเดิมทั้งหมด และ B01/B12 ยังต้องใส่ `pg` และ `@types/pg`

- [2026-12-18 11:34:14 · B06#w1@yolo1] B06 r3 · dispatcher's AI `fetch` now uses `redirect: "manual"`: an HTTP 3xx counts as one failed G5 send (`http_status`=3xx), not a hidden extra POST · tested 307→500: 3 sends total, nothing reached the redirect target · `web/dispatcher/index.ts` is the only place in web that calls the AI

- [2026-12-18 11:41:34 · B09@yolo2] B09 · `train.py` เขียน `best.pt` ไว้ที่ `~/hw/results/train/weights/best.pt` ตามที่ README กำหนด แต่ `ai/serve/cluster.sh` (B10) ตั้งค่าเริ่มต้น `TRAINED_WEIGHTS=/root/hw/results/train/best.pt` จึงต้อง export `TRAINED_WEIGHTS=/root/hw/results/train/weights/best.pt` หรือแก้ค่าเริ่มต้นนั้น · `train-config.json` มีทั้ง `imgsz` และ `image_size` และ `conf_threshold` ถูกเลือกจาก validation ตอนจบ `train.py`

- [2026-12-18 11:41:34 · B09@yolo2] B09 · `eval_val.py run` ส่งภาพไปที่ `http://127.0.0.1:8080/v1/detect` แบบ multipart (`image` + `name`) พร้อม `Authorization: Bearer $AI_API_KEY` ส่ง 4 คำขอพร้อมกัน ไม่ retry และเอา `request_id`/`x_upstream` จาก header `X-Request-Id`/`X-Upstream` ใช้ตอน phase `eval` โดยเปิด NGINX ด้วย `MODEL=baseline` แล้วตามด้วย `MODEL=trained`

- [2026-12-18 11:41:34 · B09@yolo2] B09 · Ultralytics 8.4.245: `trainer.loss_items` เป็น dict แล้ว (เรียก `.sum()` ไม่ได้) และ `final_eval()` เรียก `on_fit_epoch_end` ซ้ำอีกรอบด้วย epoch+1 โดยไม่มี val loss · บล็อกที่ใช้ callback นี้ (เช่น Live Training Dashboard) ต้องข้ามรอบนั้น

- [2026-12-18 11:55:10 · team.py] บัญชี yolo2 หยุดรับงานใหม่: โควตา 90% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-18 11:55:10 · B11@yolo2] B11 · `ai/eval/eval_hidden.py run --model baseline|trained` sends to `http://127.0.0.1:8080/v1/detect` in ORDER of nonce 5rrb19hwzoe8, 4 at a time, as multipart `image`+`name`, one request per item with no retry. It writes `~/hw/results/quality/baseline_predictions.jsonl` / `predictions.jsonl` and refuses to run again if the file already exists. `check` verifies every id in the manifest and that both files use the same threshold. It imports `ai/train/rc_common.py` (B09), so don't rename `answer_from_raw` / `utc_now` / `conf_int`. Default input folder is `~/hw/hidden_eval/`.

- [2026-12-18 11:55:10 · B11@yolo2] B11 · `ai/loadgen/loadgen.py --config c1|c2|c3` measures whatever config `cluster.sh` is currently running (or pass `--start`). It appends to `~/hw/results/serving/loadgen_raw.jsonl` and refreshes `summary.json` through `summarize.py`. `failover.py` sets N_f from the c3 capacity in run 1, runs `bash ai/serve/cluster.sh kill-gpu1` at second 30 and uses the printed `KILL_GPU1_UTC` as `stop_utc`, then writes `failover_timeline.json`. All of these read the key from `AI_API_KEY` or `~/hw/api_key.env` and never print it.

- [2026-12-18 11:55:10 · B11@yolo2] B11 · `ai/loadgen/mock_nginx.py` is a stand-in for NGINX c3 (headers X-Request-Id/X-Upstream, `--kill-gpu1`) for rehearsals without a GPU. Never use it to produce files that get submitted.

- [2026-12-18 11:55:10 · B11@yolo2] B11 · Dashboard: `dashboard/agent.py` runs on the rented machine at `127.0.0.1:8765/state`; on our machine, tunnel it with `ssh -L 8765:127.0.0.1:8765`. `serve.py` serves the page at `127.0.0.1:8766`. `capture.py` captures every 20 s and names frames `train_NNNN.jpg` / `eval_NNNN.jpg` by the current phase. It blurs email, balance and API keys before saving the Vast.ai screenshot and drops that capture if anything is still visible, then copies each frame with scp to `~/evidence/evidence/live/timelapse/frames/`. It needs `pip install playwright` plus a Vast.ai storage state, which must never be committed.

- [2026-12-18 12:06:37 · B12@cyolo1] เครื่องนี้ใช้ cgroup v2 threaded จึงจำกัด PID แทน CPU/RAM ใน `.env.example` และ build-stamp แสดง `unknown` จนกว่าจะส่ง `GIT_SHA` ตอน build
