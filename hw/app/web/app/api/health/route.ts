import { pool } from "../../../lib/db";

export async function GET() {
  try {
    const state = await pool().query("SELECT id FROM dispatcher_state WHERE id = 1");
    if (state.rowCount) return Response.json({ status: "ok" });
  } catch { /* unavailable until database and schema are ready */ }
  return Response.json({ status: "unavailable" }, { status: 503 });
}
