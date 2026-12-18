// Business rules of RoadCount (hw-34a-5rrb19) · the single source of R1–R4 and G1–G11.
// Every percentage / decimal comparison is done with integers.

export type RuleStatus = "OK" | "WARN" | "ALERT" | "INVALID";
export type ItemStatus = "QUEUED" | "PROCESSING" | RuleStatus | "ERROR";
export type VehicleClass = "car" | "bus" | "truck";

export interface Answer {
  car: number;
  bus: number;
  truck: number;
}

export interface RawBox {
  cls: string;
  conf: number;
  xyxy?: number[];
}

export interface RawResult {
  boxes: RawBox[];
  conf_threshold: number;
  imgsz?: number;
}

export const RULE_STATUSES: readonly RuleStatus[] = ["OK", "WARN", "ALERT", "INVALID"];
export const OVERRIDE_STATUSES: readonly RuleStatus[] = RULE_STATUSES;
export const UNITS = ["U1", "U2"] as const;
export type Unit = (typeof UNITS)[number];

function bugMode(): boolean {
  return process.env.BUG_MODE === "1";
}

// ---------------------------------------------------------------------------
// answer = boxes per class with conf >= conf_threshold (compared at 4 decimals)

const CONF_SCALE = 10_000;

export function toScaled(x: number): number {
  return Math.round(x * CONF_SCALE);
}

export function countAnswer(raw: RawResult): Answer {
  const answer: Answer = { car: 0, bus: 0, truck: 0 };
  const threshold = toScaled(raw.conf_threshold);
  for (const box of raw.boxes ?? []) {
    if (box.cls !== "car" && box.cls !== "bus" && box.cls !== "truck") continue;
    if (toScaled(box.conf) >= threshold) answer[box.cls] += 1;
  }
  return answer;
}

// ---------------------------------------------------------------------------
// R1–R4 + G7

export const MIN_SHORT_SIDE = 320;
export const R1_WARN_T = 16;
export const R1_ALERT_T = 31;
export const R2_HEAVY_PCT = 40;
export const R3_ALERT_TRUCK = 8;

const RANK: Record<RuleStatus, number> = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 };

export function worst(a: RuleStatus, b: RuleStatus): RuleStatus {
  return RANK[a] >= RANK[b] ? a : b;
}

export function evaluate(answer: Answer, width: number, height: number): RuleStatus {
  const bug = bugMode();
  const warnAt = bug ? R1_WARN_T + 1 : R1_WARN_T;
  const truckAt = bug ? R3_ALERT_TRUCK + 1 : R3_ALERT_TRUCK;

  if (Math.min(width, height) < MIN_SHORT_SIDE) return "INVALID";

  const { car, bus, truck } = answer;
  const T = car + bus + truck;
  const H = bus + truck;

  let s: RuleStatus = "OK";
  if (T >= warnAt) s = worst(s, "WARN");
  if (T >= R1_ALERT_T) s = worst(s, "ALERT");
  if (T >= 1 && H * 100 > R2_HEAVY_PCT * T) s = worst(s, "WARN");
  if (truck >= truckAt) s = worst(s, "ALERT");
  return s;
}

// ---------------------------------------------------------------------------
// G1 · G2 · G3 · G6 (batch intake)

export const BATCH_MIN = 1;
export const BATCH_MAX = 30;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const URGENT_MAX = 5;
export const NORMAL_PENDING_CAP = 200;

export type ImageKind = "jpeg" | "png";

const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  if (bytes.length < magic.length) return false;
  return magic.every((b, i) => bytes[i] === b);
}

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (startsWith(bytes, JPEG_MAGIC)) return "jpeg";
  if (startsWith(bytes, PNG_MAGIC)) return "png";
  return null;
}

export interface BatchFile {
  name: string;
  size: number;
  bytes: Uint8Array;
}

export type Rejection = { ok: false; httpStatus: number; error: string; retryAfter?: number };
export type Check = { ok: true } | Rejection;

const OK_CHECK: Check = { ok: true };

export function checkBatchSize(n: number): Check {
  if (n < BATCH_MIN) return { ok: false, httpStatus: 400, error: "ต้องเลือกภาพอย่างน้อย 1 ภาพ" };
  if (n > BATCH_MAX) return { ok: false, httpStatus: 400, error: `ชุดหนึ่งมีได้ไม่เกิน ${BATCH_MAX} ภาพ` };
  return OK_CHECK;
}

export function checkFile(file: BatchFile): Check {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, httpStatus: 400, error: `ไฟล์ ${file.name} ใหญ่เกิน 5 MB (${MAX_FILE_BYTES} ไบต์)` };
  }
  if (detectImageKind(file.bytes) === null) {
    return { ok: false, httpStatus: 400, error: `ไฟล์ ${file.name} ไม่ใช่ภาพ JPG หรือ PNG` };
  }
  return OK_CHECK;
}

export function urgentLimit(): number {
  return bugMode() ? URGENT_MAX + 1 : URGENT_MAX;
}

export function checkUrgent(n: number, urgent: boolean): Check {
  if (urgent && n > urgentLimit()) {
    return { ok: false, httpStatus: 400, error: `ชุดด่วนมีได้ไม่เกิน ${URGENT_MAX} ภาพ` };
  }
  return OK_CHECK;
}

/** G1 → G2 → G3 · any failure rejects the whole batch. G6 needs P and runs inside the DB transaction. */
export function validateBatch(files: BatchFile[], urgent: boolean): Check {
  const size = checkBatchSize(files.length);
  if (!size.ok) return size;
  for (const f of files) {
    const c = checkFile(f);
    if (!c.ok) return c;
  }
  return checkUrgent(files.length, urgent);
}

export function retryAfterSeconds(pending: number, n: number): number {
  const over = pending + n - NORMAL_PENDING_CAP;
  const blocks = over > 0 ? Math.floor((over + 7) / 8) : 0;
  return Math.max(60, blocks * 60);
}

/** G6 · pending = normal items QUEUED + PROCESSING system-wide. Urgent batches are never limited. */
export function checkCapacity(pending: number, n: number, urgent: boolean): Check {
  if (urgent) return OK_CHECK;
  if (pending + n <= NORMAL_PENDING_CAP) return OK_CHECK;
  const retryAfter = retryAfterSeconds(pending, n);
  return {
    ok: false,
    httpStatus: 429,
    retryAfter,
    error: `งานปกติค้างในระบบเกิน ${NORMAL_PENDING_CAP} รายการ ลองใหม่ใน ${retryAfter} วินาที`,
  };
}

// ---------------------------------------------------------------------------
// G4 · pick order 4 : 1

export const MAX_CONSECUTIVE_URGENT = 4;

export interface PickState {
  hasUrgent: boolean;
  hasNormal: boolean;
  consecutiveUrgent: number;
}

export interface PickDecision {
  pick: "urgent" | "normal" | null;
  consecutiveUrgent: number;
}

export function pickNext({ hasUrgent, hasNormal, consecutiveUrgent }: PickState): PickDecision {
  if (hasUrgent && (!hasNormal || consecutiveUrgent < MAX_CONSECUTIVE_URGENT)) {
    return { pick: "urgent", consecutiveUrgent: consecutiveUrgent + 1 };
  }
  if (hasNormal) return { pick: "normal", consecutiveUrgent: 0 };
  return { pick: null, consecutiveUrgent };
}

// ---------------------------------------------------------------------------
// G5 · at most 3 sends per item

export const MAX_ATTEMPTS = 3;
export const ATTEMPT_TIMEOUT_MS = 60_000;

export function isAttemptSuccess(httpStatus: number): boolean {
  return httpStatus === 200;
}

export function shouldRetry(attempt: number, httpStatus: number): boolean {
  return !isAttemptSuccess(httpStatus) && attempt < MAX_ATTEMPTS;
}

// ---------------------------------------------------------------------------
// G8 · overrides

export const MIN_REASON_CHARS = 10;

export function reasonLength(reason: string): number {
  return Array.from(reason.trim()).length;
}

export function isOverridable(status: string): status is RuleStatus {
  return (OVERRIDE_STATUSES as readonly string[]).includes(status);
}

export type OverrideCheck = { ok: true; reason: string; newStatus: RuleStatus } | Rejection;

export function validateOverride(currentStatus: string, newStatus: string, reason: unknown): OverrideCheck {
  if (!isOverridable(currentStatus)) {
    return { ok: false, httpStatus: 409, error: `รายการสถานะ ${currentStatus} แก้ผลไม่ได้` };
  }
  if (!isOverridable(newStatus)) {
    return { ok: false, httpStatus: 400, error: "สถานะใหม่ต้องเป็น OK WARN ALERT หรือ INVALID" };
  }
  const text = typeof reason === "string" ? reason : "";
  if (reasonLength(text) < MIN_REASON_CHARS) {
    return { ok: false, httpStatus: 400, error: `เหตุผลต้องยาวอย่างน้อย ${MIN_REASON_CHARS} ตัวอักษร` };
  }
  return { ok: true, reason: text.trim(), newStatus };
}

// ---------------------------------------------------------------------------
// G9 · G10 · G11 · daily report

export const RED_BELOW_R10 = 700;

/** ok rate × 10 rounded half up · null when OK + WARN + ALERT = 0 */
export function okRate10(ok: number, warn: number, alert: number): number | null {
  const d = ok + warn + alert;
  if (d === 0) return null;
  return Math.floor((2000 * ok + d) / (2 * d));
}

export function formatOkRate(r10: number | null): string {
  if (r10 === null) return "NA";
  return `${Math.floor(r10 / 10)}.${r10 % 10}`;
}

export function alertOf(r10: number | null): "red" | "none" {
  return r10 !== null && r10 < RED_BELOW_R10 ? "red" : "none";
}

export interface UnitCounts {
  unit: string;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
}

export interface ReportRow extends UnitCounts {
  total: number;
  r10: number | null;
  okRate: string;
  alertColor: "red" | "none";
}

export function reportRow(c: UnitCounts): ReportRow {
  const r10 = okRate10(c.ok, c.warn, c.alert);
  return {
    ...c,
    total: c.ok + c.warn + c.alert + c.invalid + c.error,
    r10,
    okRate: formatOkRate(r10),
    alertColor: alertOf(r10),
  };
}

export const CSV_HEADER = "date,unit,total,ok,warn,alert,invalid,error,ok_rate";

export function csvLine(date: string, r: ReportRow): string {
  return [date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.okRate].join(",");
}

export function toCsv(date: string, rows: ReportRow[]): string {
  return [CSV_HEADER, ...rows.map((r) => csvLine(date, r))].join("\n") + "\n";
}
