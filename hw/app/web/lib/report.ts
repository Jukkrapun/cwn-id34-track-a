// Daily report per unit (G9 · G10 · G11) · counts come from REPORT_SQL, numbers from lib/rules.
import { UNITS, reportRow, toCsv, type ReportRow, type UnitCounts } from "./rules";

export const REPORT_TZ = "Asia/Bangkok";

/** $1 = report date (YYYY-MM-DD, Asia/Bangkok). Status is the value after overrides. */
export const REPORT_SQL = `
SELECT unit,
       count(*) FILTER (WHERE status='OK')::int      AS ok,
       count(*) FILTER (WHERE status='WARN')::int    AS warn,
       count(*) FILTER (WHERE status='ALERT')::int   AS alert,
       count(*) FILTER (WHERE status='INVALID')::int AS invalid,
       count(*) FILTER (WHERE status='ERROR')::int   AS error
FROM items
WHERE status IN ('OK','WARN','ALERT','INVALID','ERROR')
  AND (received_at AT TIME ZONE 'Asia/Bangkok')::date = $1::date
GROUP BY unit`;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isReportDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function resolveReportDate(param: unknown, now: Date = new Date()): string {
  return isReportDate(param) ? param : bangkokToday(now);
}

type DbCountRow = { unit: string } & Partial<Record<keyof Omit<UnitCounts, "unit">, number | string | null>>;

/** One row per unit U1, U2 (units without items show zeros and NA). */
export function buildReport(dbRows: DbCountRow[]): ReportRow[] {
  const byUnit = new Map(dbRows.map((r) => [r.unit, r]));
  return UNITS.map((unit) => {
    const r = byUnit.get(unit);
    const n = (v: number | string | null | undefined) => Number(v ?? 0);
    return reportRow({
      unit,
      ok: n(r?.ok),
      warn: n(r?.warn),
      alert: n(r?.alert),
      invalid: n(r?.invalid),
      error: n(r?.error),
    });
  });
}

export function reportCsv(date: string, rows: ReportRow[]): string {
  return toCsv(date, rows);
}

export function csvFilename(date: string): string {
  return `report-${date}.csv`;
}

export function csvHeaders(date: string): Record<string, string> {
  return {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${csvFilename(date)}"`,
  };
}
