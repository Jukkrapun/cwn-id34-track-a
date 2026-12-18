// Outbox Dispatcher of RoadCount (hw-34a-5rrb19) · DESIGN §5 · §6.2 G4 · §6.3 G5 · §6.4 telemetry.
// Runs as a background loop inside the `web` process (started from instrumentation.ts) and behaves
// the same for AI_MODE=mock and AI_MODE=gpu: it always calls NGINX at ${AI_BASE_URL}/v1/detect.
// AI_API_KEY is read here on the server only and never logged or sent to the browser.
import { performance } from "node:perf_hooks";
import { Pool, type PoolClient } from "pg";
import {
  ATTEMPT_TIMEOUT_MS,
  MAX_ATTEMPTS,
  countAnswer,
  detectImageKind,
  evaluate as evaluateStatus,
  pickNext,
  shouldRetry,
  type Answer,
  type RawResult,
  type RuleStatus,
} from "../lib/rules";

export const DISPATCH_WORKERS = envInt("DISPATCH_WORKERS", 8);
const IDLE_POLL_MS = 200; // queue empty or paused → poll again (§6.2 "รอ 200 ms")
const PARKED_MAX_MS = 5_000; // extra idle workers wait to be woken, re-check at least this often
const ERROR_BACKOFF_MS = 1_000;
const RETRY_BASE_MS = 250; // sleep(250 ms × attempt) between sends (§6.3)
const STALE_PROCESSING = "5 minutes"; // PROCESSING older than this was left by a dead worker
export const UPSTREAM_DOWN_AFTER_MS = 30_000;

function envInt(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function aiConfig() {
  return {
    baseUrl: (process.env.AI_BASE_URL || "http://nginx:8080").replace(/\/+$/, ""),
    apiKey: process.env.AI_API_KEY ?? "",
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const throttled = new Map<string, number>();
function logThrottled(key: string, message: string, level: "warn" | "error" = "error"): void {
  const now = Date.now();
  if ((throttled.get(key) ?? 0) > now) return;
  throttled.set(key, now + 30_000);
  console[level](`[dispatcher] ${message}`);
}

function errText(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
    return cause?.code ?? cause?.message ?? e.message;
  }
  return String(e);
}

// ---------------------------------------------------------------------------
// Database pool · one per process, shared with route handlers through globalThis

type Global = typeof globalThis & { __roadcountDispatcher?: Dispatcher; __roadcountDispatcherPool?: Pool };
const G = globalThis as Global;

export function dispatcherPool(): Pool {
  if (!G.__roadcountDispatcherPool) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: DISPATCH_WORKERS + 2 });
    pool.on("error", (e) => logThrottled("pool", `idle client error: ${errText(e)}`));
    G.__roadcountDispatcherPool = pool;
  }
  return G.__roadcountDispatcherPool;
}

/** BEGIN … COMMIT on one client · ROLLBACK on error (a client that cannot roll back is discarded). */
async function inTransaction<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  let broken: Error | undefined;
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch((re: unknown) => {
      broken = re instanceof Error ? re : new Error(String(re));
    });
    throw e;
  } finally {
    c.release(broken);
  }
}

// ---------------------------------------------------------------------------
// R4 · real image size. Intake stores width/height read from the file header; when a row has none
// the dispatcher reads them from the stored bytes itself (PNG IHDR / JPEG SOFn), never from the model.

export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = detectImageKind(b);
  if (kind === "png") {
    if (b.length < 24 || b.toString("latin1", 12, 16) !== "IHDR") return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (kind === "jpeg") {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i += 1; continue; } // fill byte
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; } // no length
      if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS before any frame header
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        if (i + 9 > b.length) return null;
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// G4 · pick one item per transaction. dispatcher_state FOR UPDATE makes pickers take turns, so
// seq follows the 4 : 1 order even with 8 workers sending in parallel.

export interface PickedItem {
  id: string;
  item_name: string;
  urgent: boolean;
  seq: number;
  attempts: number;
  recovered: boolean;
}

export type Claim = { kind: "item"; item: PickedItem } | { kind: "paused" } | { kind: "empty" };

const PICKED_COLUMNS = "id, item_name, urgent, seq::int AS seq, attempts";

export function claimNext(pool: Pool, inflight: string[] = []): Promise<Claim> {
  return inTransaction<Claim>(pool, async (c) => {
    const st = await c.query<{ paused: boolean; consecutive_urgent: number; last_seq: string }>(
      "SELECT paused, consecutive_urgent, last_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE",
    );
    if (st.rowCount === 0) {
      await c.query("INSERT INTO dispatcher_state(id) VALUES (1) ON CONFLICT DO NOTHING");
      return { kind: "empty" };
    }
    const state = st.rows[0];
    if (state.paused) return { kind: "paused" };

    // seq is UNIQUE: never hand out a number an existing row already holds, even if last_seq was reset early
    const top = await c.query<{ next: string }>(
      "SELECT GREATEST($1::bigint, COALESCE(max(seq), 0)) + 1 AS next FROM items",
      [state.last_seq],
    );
    const nextSeq = top.rows[0].next;

    // Resume an item a dead worker left in PROCESSING; it keeps its seq and does not count for G4.
    const stale = await c.query<{ id: string }>(
      `SELECT id FROM items
        WHERE status = 'PROCESSING' AND (picked_at IS NULL OR picked_at < now() - $1::interval)
          AND NOT (id = ANY($2::uuid[]))
        ORDER BY seq NULLS LAST LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [STALE_PROCESSING, inflight],
    );
    let pickedId: string;
    let consecutiveUrgent = state.consecutive_urgent;
    let recovered = false;
    if (stale.rowCount) {
      pickedId = stale.rows[0].id;
      recovered = true;
    } else {
      const u = await c.query<{ id: string }>(
        `SELECT id FROM items WHERE status = 'QUEUED' AND urgent
          ORDER BY received_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      const n = await c.query<{ id: string }>(
        `SELECT id FROM items WHERE status = 'QUEUED' AND NOT urgent
          ORDER BY received_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      const decision = pickNext({
        hasUrgent: (u.rowCount ?? 0) > 0,
        hasNormal: (n.rowCount ?? 0) > 0,
        consecutiveUrgent: state.consecutive_urgent,
      });
      if (decision.pick === null) return { kind: "empty" };
      pickedId = decision.pick === "urgent" ? u.rows[0].id : n.rows[0].id;
      consecutiveUrgent = decision.consecutiveUrgent;
    }

    // data-seq is set on the first pick only (COALESCE; the schema trigger also forbids changing it)
    const upd = await c.query<PickedItem>(
      `UPDATE items SET status = 'PROCESSING', seq = COALESCE(seq, $2::bigint), picked_at = now()
        WHERE id = $1 RETURNING ${PICKED_COLUMNS}`,
      [pickedId, nextSeq],
    );
    const item = upd.rows[0];
    const usedSeq = String(item.seq) === String(nextSeq);
    if (usedSeq || consecutiveUrgent !== state.consecutive_urgent) {
      await c.query(
        `UPDATE dispatcher_state
            SET last_seq = CASE WHEN $1 THEN $2::bigint ELSE last_seq END, consecutive_urgent = $3
          WHERE id = 1`,
        [usedSeq, nextSeq, consecutiveUrgent],
      );
    }
    return { kind: "item", item: { ...item, seq: Number(item.seq), recovered } };
  });
}

// ---------------------------------------------------------------------------
// §5 · one POST /v1/detect through NGINX (timeout 60 s · X-Attempt for the mock's fail2)

export interface SendOutcome {
  httpStatus: number; // 0 = timeout or connection error
  raw: RawResult | null; // set only for a 200 with a valid body
  upstream: string | null; // X-Upstream as received
  requestId: string | null; // X-Request-Id as received
  error: string | null;
  latencyMs: number;
  tSend: Date;
  tRecv: Date;
}

function parseRaw(text: string): RawResult | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  const r = body as { boxes?: unknown; conf_threshold?: unknown };
  if (!Array.isArray(r.boxes) || typeof r.conf_threshold !== "number") return null;
  const boxesOk = r.boxes.every(
    (x) => x && typeof x === "object" && typeof (x as { cls?: unknown }).cls === "string"
      && typeof (x as { conf?: unknown }).conf === "number",
  );
  return boxesOk ? (body as RawResult) : null;
}

export async function sendDetect(itemName: string, image: Uint8Array, attempt: number): Promise<SendOutcome> {
  const { baseUrl, apiKey } = aiConfig();
  const type = detectImageKind(image) === "png" ? "image/png" : "image/jpeg";
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(image)], { type }), itemName);
  form.append("name", itemName);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ATTEMPT_TIMEOUT_MS);
  const tSend = new Date();
  const t0 = performance.now();
  let upstream: string | null = null;
  let requestId: string | null = null;
  let httpStatus = 0;
  let raw: RawResult | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(`${baseUrl}/v1/detect`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "X-Attempt": String(attempt) },
      body: form,
      signal: ctrl.signal,
      redirect: "manual", // a 3xx is one failed send (G5), never a hidden extra POST that skips X-Attempt
    });
    upstream = res.headers.get("x-upstream")?.trim() || null;
    requestId = res.headers.get("x-request-id")?.trim() || null;
    const text = await res.text();
    httpStatus = res.status;
    if (res.status === 200) {
      raw = parseRaw(text);
      if (!raw) error = "AI ตอบ 200 แต่ JSON ไม่ถูกต้อง";
    } else {
      error = `AI ตอบ HTTP ${res.status}`;
      if (res.status === 401) logThrottled("401", "NGINX ตอบ 401 · ตรวจ AI_API_KEY ให้ตรงกับ nginx.conf", "warn");
    }
  } catch (e) {
    httpStatus = 0;
    error = ctrl.signal.aborted
      ? `หมดเวลา ${ATTEMPT_TIMEOUT_MS / 1000} วินาที`
      : `เชื่อมต่อ AI ไม่ได้ (${errText(e)})`;
  } finally {
    clearTimeout(timer);
  }
  return {
    httpStatus,
    raw,
    upstream,
    requestId,
    error,
    latencyMs: Math.max(0, Math.round(performance.now() - t0)),
    tSend,
    tRecv: new Date(),
  };
}

/** Last address of X-Upstream ("a:1, b:2" when NGINX retried · " : " between upstream groups). */
export function lastUpstream(header: string | null): string | null {
  if (!header) return null;
  const parts = header.split(/\s*,\s*|\s+:\s+/).map((s) => s.trim()).filter((s) => s && s !== "-");
  return parts.length ? parts[parts.length - 1] : null;
}

// ---------------------------------------------------------------------------
// §6.3 · send with G5 retries inside the same worker, then judge with lib/rules.
// items.attempts is raised *before* each send, so it counts every send that may have reached NGINX,
// including one whose answer was lost when the worker died. Each answer is saved in one transaction
// (attempts row + item headers/result + upstream_stats), so a resumed item never sees a recorded
// 200 without its result and never sends more than MAX_ATTEMPTS times in total.

interface ItemImage {
  image: Buffer;
  width: number | null;
  height: number | null;
}

/** What one answer does to the item besides recording the attempt. */
type Finish =
  | { kind: "retry" } // failed, another attempt follows: keep PROCESSING
  | { kind: "error"; message: string } // failed for the last time
  | { kind: "result"; status: RuleStatus; answer: Answer; raw: RawResult; fill: { width: number; height: number } | null };

/** §6.4 · count += 1 and last_ok = true when HTTP 200 · last_ok = false otherwise · no X-Upstream → no row. */
async function recordUpstream(c: PoolClient, out: SendOutcome): Promise<void> {
  const addr = lastUpstream(out.upstream);
  if (!addr) return;
  const ok = out.httpStatus === 200;
  await c.query(
    `INSERT INTO upstream_stats(upstream, count, last_ok, last_response_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (upstream) DO UPDATE SET
       count = upstream_stats.count + EXCLUDED.count,
       last_ok = CASE WHEN EXCLUDED.last_response_at >= upstream_stats.last_response_at
                      THEN EXCLUDED.last_ok ELSE upstream_stats.last_ok END,
       last_response_at = GREATEST(upstream_stats.last_response_at, EXCLUDED.last_response_at)`,
    [addr, ok ? 1 : 0, ok, out.tRecv],
  );
}

class NotMine extends Error {}

/**
 * One transaction per answer: attempts row → item → upstream_stats. Returns false (nothing saved)
 * when the item is no longer this worker's PROCESSING attempt, e.g. removed by /api/test/reset.
 */
async function saveAnswer(pool: Pool, itemId: string, attempt: number, out: SendOutcome, finish: Finish): Promise<boolean> {
  try {
    return await inTransaction(pool, async (c) => {
      await c.query(
        `INSERT INTO attempts(item_id, attempt_no, http_status, upstream, request_id, latency_ms, t_send, t_recv)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8 WHERE EXISTS (SELECT 1 FROM items WHERE id = $1)
         ON CONFLICT (item_id, attempt_no) DO NOTHING`,
        [itemId, attempt, out.httpStatus, out.upstream, out.requestId, out.latencyMs, out.tSend, out.tRecv],
      );

      // the row always shows the headers of the latest answer that had them
      const params: unknown[] = [itemId, attempt, out.upstream, out.requestId];
      let set = "upstream = COALESCE($3, upstream), request_id = COALESCE($4, request_id)";
      if (finish.kind === "result") {
        set += `, status = $5, original_status = COALESCE(original_status, $5), answer = $6::jsonb, raw = $7::jsonb,
                width = COALESCE(width, $8), height = COALESCE(height, $9), error = NULL, finished_at = now()`;
        params.push(finish.status, JSON.stringify(finish.answer), JSON.stringify(finish.raw),
          finish.fill?.width ?? null, finish.fill?.height ?? null);
      } else if (finish.kind === "error") {
        set += ", status = 'ERROR', error = $5, finished_at = now()";
        params.push(finish.message);
      }
      const upd = await c.query(
        `UPDATE items SET ${set} WHERE id = $1 AND attempts = $2 AND status = 'PROCESSING'`,
        params,
      );
      if (upd.rowCount === 0) throw new NotMine();

      // telemetry must never cost the result: a failure here only undoes the stats row
      await c.query("SAVEPOINT stats");
      try {
        await recordUpstream(c, out);
        await c.query("RELEASE SAVEPOINT stats");
      } catch (e) {
        await c.query("ROLLBACK TO SAVEPOINT stats");
        logThrottled("stats", `upstream_stats: ${errText(e)}`);
      }
      return true;
    });
  } catch (e) {
    if (e instanceof NotMine) return false;
    throw e;
  }
}

/** R4 size: stored header size, else read from the stored bytes (saved with the result). */
function sizeFor(img: ItemImage): { size: { width: number; height: number }; fill: { width: number; height: number } | null } {
  if (img.width && img.height) return { size: { width: img.width, height: img.height }, fill: null };
  const read = imageSize(img.image);
  if (!read || read.width <= 0 || read.height <= 0) return { size: { width: 0, height: 0 }, fill: null }; // → INVALID
  return { size: read, fill: read };
}

/** G5 sees a 200 with a broken body as a failed send too. */
function g5Status(out: SendOutcome): number {
  return out.raw ? 200 : out.httpStatus === 200 ? 0 : out.httpStatus;
}

function failMessage(attempt: number, cause: string): string {
  return `ส่งตรวจไม่สำเร็จครบ ${attempt} ครั้ง: ${cause}`;
}

/** A resumed item whose attempts are all used: ERROR without another send (G5 ≤ 3). */
async function finishExhausted(pool: Pool, item: PickedItem): Promise<"ERROR" | null> {
  const last = await pool.query<{ attempt_no: number; http_status: number }>(
    "SELECT attempt_no, http_status FROM attempts WHERE item_id = $1 ORDER BY attempt_no DESC LIMIT 1",
    [item.id],
  );
  const row = last.rows[0];
  const cause = row && row.attempt_no === item.attempts
    ? row.http_status === 0 ? "หมดเวลาหรือเชื่อมต่อ AI ไม่ได้" : `AI ตอบ HTTP ${row.http_status}`
    : `ไม่ได้รับคำตอบของครั้งที่ ${item.attempts} (worker หยุดระหว่างส่ง)`;
  const r = await pool.query(
    `UPDATE items SET status = 'ERROR', error = $3, finished_at = now()
      WHERE id = $1 AND attempts = $2 AND status = 'PROCESSING'`,
    [item.id, item.attempts, failMessage(item.attempts, cause)],
  );
  return r.rowCount ? "ERROR" : null;
}

export async function processItem(pool: Pool, item: PickedItem): Promise<RuleStatus | "ERROR" | null> {
  const r = await pool.query<ItemImage>("SELECT image, width, height FROM items WHERE id = $1", [item.id]);
  if (r.rowCount === 0) return null; // removed by /api/test/reset meanwhile
  const img = r.rows[0];

  // §6.3 "ส่งต่อจาก attempts เดิม": continue after every attempt already started
  for (let attempt = item.attempts + 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const claimed = await pool.query(
      "UPDATE items SET attempts = $2 WHERE id = $1 AND attempts = $2 - 1 AND status = 'PROCESSING'",
      [item.id, attempt],
    );
    if (claimed.rowCount === 0) return null;

    const out = await sendDetect(item.item_name, img.image, attempt);

    if (out.raw) {
      const { size, fill } = sizeFor(img);
      const answer = countAnswer(out.raw);
      const status = evaluateStatus(answer, size.width, size.height);
      const saved = await saveAnswer(pool, item.id, attempt, out, { kind: "result", status, answer, raw: out.raw, fill });
      return saved ? status : null;
    }

    const last = !shouldRetry(attempt, g5Status(out));
    const finish: Finish = last
      ? { kind: "error", message: failMessage(attempt, out.error ?? "ส่งตรวจไม่สำเร็จ") }
      : { kind: "retry" };
    if (!(await saveAnswer(pool, item.id, attempt, out, finish))) return null;
    if (last) return "ERROR";
    await sleep(RETRY_BASE_MS * attempt);
  }
  return finishExhausted(pool, item);
}

// ---------------------------------------------------------------------------
// Worker pool · DISPATCH_WORKERS loops send in parallel (30 images × 200 ms ÷ 8 ≈ 1 s)

export class Dispatcher {
  private stopped = false;
  private loops: Promise<void>[] = [];
  private readonly inflight = new Set<string>();
  private readonly waiters = new Set<() => void>();
  private pollerParked = false;

  constructor(readonly pool: Pool, readonly workers: number = DISPATCH_WORKERS) {}

  start(): this {
    if (this.loops.length) return this;
    const { baseUrl } = aiConfig();
    console.log(
      `[dispatcher] start · workers=${this.workers} · AI_BASE_URL=${baseUrl} · AI_MODE=${process.env.AI_MODE ?? "mock"}`,
    );
    for (let i = 0; i < this.workers; i++) this.loops.push(this.loop());
    return this;
  }

  /** Wake idle workers now (e.g. right after a batch is inserted or the dispatcher is resumed). */
  wake(): void {
    for (const done of [...this.waiters]) done();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.wake();
    await Promise.all(this.loops);
    this.loops = [];
  }

  /** One idle worker polls every 200 ms; the rest park until woken (or PARKED_MAX_MS). */
  private idle(ms: number): Promise<void> {
    const poller = !this.pollerParked;
    if (poller) this.pollerParked = true;
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (!this.waiters.delete(done)) return;
        if (poller) this.pollerParked = false;
        resolve();
      };
      const timer = setTimeout(done, poller ? ms : PARKED_MAX_MS);
      this.waiters.add(done);
    });
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      let claim: Claim;
      try {
        claim = await claimNext(this.pool, [...this.inflight]);
      } catch (e) {
        logThrottled("claim", `pick failed: ${errText(e)}`);
        await this.idle(ERROR_BACKOFF_MS);
        continue;
      }
      if (claim.kind !== "item") {
        await this.idle(IDLE_POLL_MS);
        continue;
      }
      this.wake(); // more work is likely queued: let parked workers pick too
      const { item } = claim;
      this.inflight.add(item.id);
      try {
        await processItem(this.pool, item);
      } catch (e) {
        // the row stays PROCESSING and is resumed after STALE_PROCESSING from its recorded attempts
        logThrottled("process", `item ${item.id} failed: ${errText(e)}`);
        await sleep(ERROR_BACKOFF_MS);
      } finally {
        this.inflight.delete(item.id);
      }
    }
  }
}

/** Start once per process (instrumentation.ts: `if (process.env.NEXT_RUNTIME === "nodejs")`). */
export function startDispatcher(opts: { pool?: Pool; workers?: number } = {}): Dispatcher {
  if (!G.__roadcountDispatcher) {
    G.__roadcountDispatcher = new Dispatcher(opts.pool ?? dispatcherPool(), opts.workers ?? DISPATCH_WORKERS).start();
  }
  return G.__roadcountDispatcher;
}

export async function stopDispatcher(): Promise<void> {
  const d = G.__roadcountDispatcher;
  G.__roadcountDispatcher = undefined;
  await d?.stop();
}

export function wakeDispatcher(): void {
  G.__roadcountDispatcher?.wake();
}

// ---------------------------------------------------------------------------
// pause / resume · dispatcher_state survives restarts (POST /api/test/dispatcher)

export async function setDispatcherPaused(paused: boolean, pool: Pool = dispatcherPool()): Promise<void> {
  await pool.query("UPDATE dispatcher_state SET paused = $1 WHERE id = 1", [paused]);
  if (!paused) wakeDispatcher();
}

export async function getDispatcherState(pool: Pool = dispatcherPool()) {
  const r = await pool.query<{ paused: boolean; consecutive_urgent: number; last_seq: string }>(
    "SELECT paused, consecutive_urgent, last_seq FROM dispatcher_state WHERE id = 1",
  );
  const s = r.rows[0];
  return s
    ? { paused: s.paused, consecutiveUrgent: s.consecutive_urgent, lastSeq: Number(s.last_seq) }
    : { paused: false, consecutiveUrgent: 0, lastSeq: 0 };
}

// ---------------------------------------------------------------------------
// §6.4 · rows for /telemetry (upstream-row: data-upstream · data-state · data-count)

export interface UpstreamStat {
  upstream: string;
  count: number | string;
  last_ok: boolean;
  last_response_at: Date | string;
}

export interface UpstreamRow {
  upstream: string;
  state: "up" | "down";
  count: number;
}

/** Configured upstreams: AI_UPSTREAMS (comma list) or the defaults of each AI_MODE. */
export function configuredUpstreams(): string[] {
  const env = (process.env.AI_UPSTREAMS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (env.length) return env;
  if (process.env.AI_MODE === "gpu") {
    return [8101, 8102, 8103, 8104, 8201, 8202, 8203, 8204].map((p) => `127.0.0.1:${p}`);
  }
  return ["mock-ai-0:8101", "mock-ai-1:8201"];
}

const portOf = (addr: string) => addr.slice(addr.lastIndexOf(":") + 1);

/**
 * Every configured upstream is listed. A stat row matches a configured one by exact address, else by
 * port (NGINX reports the container IP in mock mode). data-upstream shows the X-Upstream value once seen.
 * down = last_ok false, or no response in the last 30 s while another upstream has one.
 */
export function upstreamState(
  stats: UpstreamStat[],
  configured: string[] = configuredUpstreams(),
  now: number = Date.now(),
): UpstreamRow[] {
  const left = [...stats];
  const take = (pred: (s: UpstreamStat) => boolean) => {
    const i = left.findIndex(pred);
    return i < 0 ? undefined : left.splice(i, 1)[0];
  };
  const pairs = configured.map((name) => ({ name, stat: take((s) => s.upstream === name) }));
  for (const p of pairs) {
    if (p.stat) continue;
    const samePort = left.filter((s) => portOf(s.upstream) === portOf(p.name));
    if (samePort.length === 1) p.stat = take((s) => s === samePort[0]);
  }
  const all = [...pairs, ...left.map((stat) => ({ name: stat.upstream, stat }))];
  const recent = (s?: UpstreamStat) => !!s && now - new Date(s.last_response_at).getTime() <= UPSTREAM_DOWN_AFTER_MS;
  return all.map(({ name, stat }) => {
    const othersRecent = all.some((o) => o.stat !== stat && recent(o.stat));
    const down = (stat ? !stat.last_ok : false) || (!recent(stat) && othersRecent);
    return { upstream: stat?.upstream ?? name, state: down ? "down" : "up", count: Number(stat?.count ?? 0) };
  });
}

export async function upstreamRows(pool: Pool = dispatcherPool()): Promise<UpstreamRow[]> {
  const r = await pool.query<UpstreamStat>(
    "SELECT upstream, count, last_ok, last_response_at FROM upstream_stats ORDER BY upstream",
  );
  return upstreamState(r.rows);
}
