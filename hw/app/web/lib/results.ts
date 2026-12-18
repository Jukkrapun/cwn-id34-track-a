import { pool, transaction } from "./db";
import { validateOverride, type Answer } from "./rules";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ResultRow {
  id: string;
  batch_id: string;
  answer: Answer | null;
  item_name: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  car: number | null;
  bus: number | null;
  truck: number | null;
  width: number | null;
  height: number | null;
  error: string | null;
  received_at: Date;
}

const RESULT_COLUMNS = `
  id, batch_id, answer, item_name, unit, urgent, status, original_status, seq::int AS seq, attempts,
  upstream, request_id, (answer->>'car')::int AS car, (answer->>'bus')::int AS bus,
  (answer->>'truck')::int AS truck, width, height, error, received_at`;

export async function loadRows(units: string[] | null): Promise<ResultRow[]> {
  const sql =
    units === null
      ? `SELECT ${RESULT_COLUMNS} FROM items ORDER BY received_at DESC, id DESC`
      : `SELECT ${RESULT_COLUMNS} FROM items WHERE unit = ANY($1::text[]) ORDER BY received_at DESC, id DESC`;
  const r = await pool().query<ResultRow>(sql, units === null ? [] : [units]);
  return r.rows;
}

export async function overrideItem(id: string, reviewer: number, status: string, reason: unknown) {
  const missing = { ok: false, error: "ไม่พบรายการ", httpStatus: 404 } as const;
  if (!UUID_RE.test(id)) return missing;
  return transaction(async client => {
    const { rows } = await client.query("SELECT status FROM items WHERE id=$1 FOR UPDATE", [id]);
    if (!rows.length) return missing;
    const check = validateOverride(rows[0].status, status, reason);
    if (!check.ok) return check;
    await client.query(
      "INSERT INTO overrides (item_id, reviewer_id, old_status, new_status, reason) VALUES ($1,$2,$3,$4,$5)",
      [id, reviewer, rows[0].status, check.newStatus, check.reason],
    );
    await client.query("UPDATE items SET status=$2 WHERE id=$1", [id, check.newStatus]);
    return check;
  });
}
