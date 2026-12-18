// POST /api/submit (= POST /api/batches in DESIGN 6.1) · batch intake G1 → G2 → G3 → G6.
// A rejected batch writes nothing: G1–G3 are checked before the transaction opens, and G6 runs
// under pg_advisory_xact_lock(4201) inside the same transaction as the INSERTs (ROLLBACK on 429).
import { pool } from "../../../lib/db";
import { apiDenied } from "../../../lib/access";
import { userFromCookieHeader } from "../../../lib/auth";
import { checkBatchSize, checkCapacity, detectImageKind, validateBatch, type BatchFile, type Rejection } from "../../../lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUBMIT_LOCK_KEY = 4201;

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function reject(r: Rejection): Response {
  const headers: Record<string, string> = {};
  if (r.retryAfter !== undefined) headers["Retry-After"] = String(r.retryAfter);
  return json({ error: r.error, ...(r.retryAfter !== undefined ? { retryAfter: r.retryAfter } : {}) }, r.httpStatus, headers);
}

// ---------------------------------------------------------------------------
// R4 · width/height from the real file header (same result as `image-size` for JPEG/PNG)

interface ImageDims {
  width: number;
  height: number;
}

function pngDims(b: Uint8Array): ImageDims | null {
  // signature(8) · IHDR length(4) · "IHDR"(4) · width(4 BE) · height(4 BE)
  if (b.length < 24 || b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = v.getUint32(16);
  const height = v.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function isSofMarker(m: number): boolean {
  // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC)
  return m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
}

function jpegDims(b: Uint8Array): ImageDims | null {
  let i = 2; // skip SOI
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // standalone markers
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS before any SOF
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (isSofMarker(marker)) {
      if (i + 8 >= b.length) return null;
      const height = (b[i + 5] << 8) | b[i + 6];
      const width = (b[i + 7] << 8) | b[i + 8];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    i += 2 + len;
  }
  return null;
}

function imageDims(bytes: Uint8Array): ImageDims | null {
  const kind = detectImageKind(bytes);
  if (kind === "png") return pngDims(bytes);
  if (kind === "jpeg") return jpegDims(bytes);
  return null;
}

// ---------------------------------------------------------------------------

function isTruthy(v: FormDataEntryValue | null): boolean {
  return typeof v === "string" && ["1", "true", "on", "yes"].includes(v.trim().toLowerCase());
}

export async function POST(req: Request): Promise<Response> {
  // G12 · submitters only; the unit always comes from the session, never from the request.
  const user = userFromCookieHeader(req.headers.get("cookie"));
  const denied = apiDenied(user, "submit");
  if (denied === 401) return json({ error: "กรุณาเข้าสู่ระบบ" }, 401);
  if (denied === 403 || !user?.unit) return json({ error: "ไม่มีสิทธิ์ส่งงาน" }, 403);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "คำขอต้องเป็น multipart/form-data ที่มีไฟล์ภาพ" }, 400);
  }

  // Every uploaded file in the form belongs to the batch (field `files`, `file`, `images` ...).
  const uploads: File[] = [];
  for (const [, v] of form.entries()) if (typeof v !== "string") uploads.push(v as File);
  const urgent = isTruthy(form.get("urgent"));

  // G1 before reading any bytes so an oversized batch is cheap to reject.
  const size = checkBatchSize(uploads.length);
  if (!size.ok) return reject(size);

  const files: BatchFile[] = await Promise.all(
    uploads.map(async (f) => ({ name: f.name || "image", size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) })),
  );

  // G1 → G2 (magic bytes + 5,242,880 bytes) → G3 · the whole batch is rejected on the first failure.
  const valid = validateBatch(files, urgent);
  if (!valid.ok) return reject(valid);

  const dims = files.map((f) => imageDims(f.bytes));

  const client = await pool().connect();
  let committed = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SUBMIT_LOCK_KEY]);

    // G6 · P = normal items QUEUED + PROCESSING system-wide (urgent batches are never limited).
    if (!urgent) {
      const { rows } = await client.query<{ p: number }>(
        "SELECT count(*)::int AS p FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')",
      );
      const capacity = checkCapacity(rows[0].p, files.length, urgent);
      if (!capacity.ok) {
        await client.query("ROLLBACK");
        return reject(capacity);
      }
    }

    const batch = await client.query<{ id: string }>(
      "INSERT INTO batches (user_id, unit, urgent, size) VALUES ($1, $2, $3, $4) RETURNING id",
      [user.id, user.unit, urgent, files.length],
    );
    const batchId = batch.rows[0].id;

    // One row per image in file order · received_at = clock_timestamp() so order is kept within the batch.
    const items: { id: string; name: string; width: number | null; height: number | null }[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const d = dims[i];
      const r = await client.query<{ id: string }>(
        `INSERT INTO items (batch_id, unit, urgent, item_name, image, img_width, img_height,
                            status, attempts, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'QUEUED', 0, clock_timestamp())
         RETURNING id`,
        [batchId, user.unit, urgent, f.name, Buffer.from(f.bytes), d?.width ?? null, d?.height ?? null],
      );
      items.push({ id: r.rows[0].id, name: f.name, width: d?.width ?? null, height: d?.height ?? null });
    }

    await client.query("COMMIT");
    committed = true;
    return json({ batch_id: batchId, unit: user.unit, urgent, count: items.length, items }, 201);
  } catch (err) {
    if (!committed) await client.query("ROLLBACK").catch(() => undefined);
    console.error("[api/submit]", err);
    return json({ error: "บันทึกชุดไม่สำเร็จ กรุณาลองใหม่" }, 500);
  } finally {
    client.release();
  }
}
