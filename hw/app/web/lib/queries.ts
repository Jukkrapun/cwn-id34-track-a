import { upstreamRows } from "../dispatcher";
import { pool } from "./db";
import { buildReport, REPORT_SQL, resolveReportDate } from "./report";

export async function dailyReport(param: unknown) {
  const date = resolveReportDate(param);
  const { rows } = await pool().query(REPORT_SQL, [date]);
  return { date, rows: buildReport(rows) };
}

export async function telemetry() {
  const { rows } = await pool().query(
    "SELECT count(*)::int AS pending FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')"
  );
  return { pending: rows[0].pending, upstreams: await upstreamRows(pool()) };
}
