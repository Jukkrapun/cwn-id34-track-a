# PROMPTS · hw-34a-5rrb19

พรอมต์ทุกขั้นที่ใช้จริง เรียงตามรหัสขั้น (A1 … E3) · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

## ระยะ A · A1–A4 (18 ธ.ค. 2569)

- เครื่องมือ: Claude Code (desktop) · โมเดล Claude Opus 5.5
- วิธีทำ: session หลักแตกงานเป็น 2 sub-agent (fork) ทำขนานกัน ข้อละ 1 ตัว · ตัวนี้คือของแทร็ก A
- คำตอบ: [`results/answers/A1-A4.md`](results/answers/A1-A4.md) · ไฟล์ผลอยู่ใน [`docs/`](docs/)

### พรอมต์ของผู้ใช้

```text
เริ่มระยะ A
```

### พรอมต์ที่ session หลักส่งให้ sub-agent ของแทร็ก A

```text
You are the fork writing PHASE A docs for TRACK A only (problem 1 RoadCount, tag hw-34a-5rrb19, SEED 808996918). Write files ONLY under D:\Project\track-4-ai-vibe-codeing\final-homework\cwn-id34-track-a\hw\docs\ — do NOT commit, push, or touch track B. Re-read D:\Project\track-4-ai-vibe-codeing\Teaching_CWN2026\05_Final_Homework\problems\01_roadcount.md and the relevant parts of ..\README.md (กติกากลาง, ข้อกำหนดของเว็บเพื่อการตรวจ, ระยะ A, เกณฑ์คะแนน A) before writing. Language: Thai (keep identifiers/values in English). Delete hw/docs/.gitkeep when done.

Files and grading targets (must fully satisfy rows A1, A2a, A2b, A2c, A3a, A3b, A3c, A4):
1. USER-STORIES.md — ≥18 stories, IDs US-01…; each: role (ONLY เจ้าหน้าที่เขต/ผู้ส่งงาน, หัวหน้าเวร/ผู้ตรวจทาน, เจ้าหน้าที่ไอที/ผู้ดูแลระบบ), "ในฐานะ… ฉันต้องการ… เพื่อ…", priority Must/Should/Could, a verbatim quote from interview §1.1 with speaker name, acceptance criteria (Given/When/Then, numbers exact).
2. REQUIREMENTS.md — FR-xx list; BR section with exactly G1–G12 and R1–R4 (16 rules) each with rule text and, for every numeric rule, a 3-point boundary table (below/at/above) whose values match the spec and problem file exactly (G1 also 0; G2 bytes 5242879/5242880/5242881 and wrong type; G3 4/5/6; G4 consecutive urgent 3/4 + no-normal case; G5 fail 2 then OK/fail 3; G6 P+n 199/200/201 with Retry-After 60; G8 9/10/11; G9 rounding half-up examples incl NA; G10 69.9/70.0/70.1; R1 T 15/16/17 and 30/31/32; R2 30%/40%/50%; R3 truck 7/8/9; R4 short side 319/320/321); NFR ≥7 with numbers identical to the problem file (p95 latency ≤500 ms, error <1%, status_agreement ≥75.0, trained−baseline ≥5.0, 30-item batch final within 60 s, /api/health within 600 s, API key never in code/browser, failover errors in [40,90)=0, train ≤60 min); traceability table US → FR/BR/NFR where every Must story maps to ≥1 requirement.
3. DESIGN.md — 4 Mermaid diagrams that render on GitHub (flowchart Architecture, erDiagram ER, sequenceDiagram, stateDiagram-v2 for item status QUEUED→PROCESSING→OK/WARN/ALERT/INVALID/ERROR incl retries & override). Quote any node label containing Thai, spaces, parentheses or slashes. Then: API contract Dispatcher↔NGINX (POST /v1/detect multipart field `image`, header Authorization: Bearer <AI_API_KEY>, 200 response {boxes:[{cls,conf,xyxy}], conf_threshold, imgsz}, error codes 401/413/500, headers X-Upstream/X-Request-Id, timeout 60 s, NGINX least_conn, proxy_next_upstream error timeout non_idempotent, client_max_body_size 32m, upstream ports 8101–8104/8201–8204, log_format hw with tag hw-34a-5rrb19). Outbox/Dispatcher design covering G3, G4 (selection algorithm with consecutive-urgent counter persisted in DB, FOR UPDATE SKIP LOCKED, global data-seq assigned on first pick), G5 (attempts ≤3, retry on non-200 or 60 s timeout, then ERROR), G6 (P count under transaction/advisory lock, Retry-After = max(60, ceil((P+n−200)/8)×60)). Decisions: Next.js (TypeScript) web on port 3430 with the Dispatcher running inside the web container (compose services exactly web, db, nginx, mock-ai-0, mock-ai-1), PostgreSQL, rule engine in web shared by mock and gpu modes, R4 measured from real image bytes in web. Status computed in web from answer counts (answer = boxes with conf ≥ conf_threshold). Mock: filename c<car>_b<bus>_t<truck>, default c5_b0_t0, `poison`→500 always, `fail2`→500 twice then OK, MOCK_DELAY_MS. Then a section "ข้อกำหนดของเว็บเพื่อการตรวจ" reproducing all 5 parts from the main README (startup 3 commands + .env.example values with STUDENT_TAG=hw-34a-5rrb19; test accounts; mock & test API; pages + every data-testid + every data-* attribute; V1–V17 table) adapted to RoadCount. Include /telemetry upstream-row state rules and build-stamp contents.
4. TEST-DATA.md — concrete test inputs for every boundary point of R1–R4 (filenames + image sizes 640×640 / 640×319 / 640×320 / 640×321 and how to generate them, e.g. Pillow one-liner), TC-PRI-1, TC-MOCK-1, plus data for G1–G6, G8–G10 boundaries (e.g., file of exactly 5242880 bytes PNG padding method).
5. BUGS-SECRET.md — BUG_MODE=1 introduces exactly 3 boundary bugs: R1 (T=16 stays OK, i.e. uses >16), R3 (truck ≥9 instead of ≥8), G3 (urgent batch of 6 accepted). For each: rule, correct vs buggy condition, which boundary input exposes it, expected vs buggy status, which TC should catch it. Mark file as "ห้ามเปิดก่อนขั้น D5".

Be precise; no placeholder text. When done, report the file list with line counts and any spec ambiguities you resolved.
```

## ระยะ B · B1–B3 (18 ธ.ค. 2569)

### พรอมต์ของผู้ใช้
- "เริ่มระยะ B"
- "ผม switch user yolo2 เป็นคนละบัญชีเสร็จแล้วครับ"
- (หลังรอบแรกจบ 8/12) "รันซ้ำ B09 B06 B11 B12 เลยครับ"

### คำสั่งที่ session หลักรัน
- `dagplan.py doctor` → `dag roadcount` → `plan roadcount` (โควตาจริงของ yolo1/yolo2/cyolo1) → `export roadcount` → `run roadcount --detach`
  - prompt ของทุกบล็อกอยู่ใน `hw/plan/graph.json` ซึ่งสร้างจาก `hw/plan/blocks.json`
- รอบแรก run_id `roadcount-20261218-100840` (`hw/plan/run.log`): B09 timeout, B06 ไม่ได้ APPROVED ใน 2 รอบ, B11/B12 ถูกบล็อก
- resume: `team.py run /workspace/plans/roadcount/graph-fix.json --resume roadcount-20261218-100840` (`hw/plan/run-resume.log`)
  - `graph-fix.json` แก้จาก `graph.json` เฉพาะ 4 บล็อกที่ล้ม:
    - B09: timeout 1500 วินาที · เขียนได้ทั้ง `ai/train/` · ห้ามเทรนจริงหรือดาวน์โหลด dataset เต็ม
    - B06: `max_rounds` 3 · timeout 900 วินาที · ส่งข้อเสนอสุดท้ายของผู้ตรวจ (`redirect: "manual"`) เข้า prompt
    - B11: timeout 1500 วินาที · เขียนได้ทั้ง `ai/eval/`, `ai/loadgen/`, `dashboard/`
    - B12: timeout 2400 วินาที · ให้รายการส่วนที่ขาดจาก `board.md` · บังคับ compose project `roadcount34` · ห้าม publish พอร์ต 8080
- `dagplan.py report roadcount` → `hw/plan/REPORT.md`, `gantt-actual.png`, `compare.png`, `calib.json`

### คำตอบ
- คำตอบของแต่ละบล็อกอยู่ที่ `hw/agent-team/roadcount-20261218-100840/out/*.md`
- กระดานกลางอยู่ที่ `board.md` และ ledger อยู่ที่ `ledger.jsonl`
