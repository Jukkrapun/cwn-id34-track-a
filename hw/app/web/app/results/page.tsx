// /results · every item the user may see on one page (no paging, newest first) + reviewer override dialog (G8).
// Self-contained server component: reads PostgreSQL directly, overrides through a server action, and refreshes
// itself every second (DESIGN 7.4) by submitting a hidden server-action form, so React keeps the open dialog
// and the typed reason across refreshes.
import Link from "next/link";
import Script from "next/script";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { CSSProperties } from "react";
import { loadRows, overrideItem, UUID_RE, type ResultRow } from "../../lib/results";
import { can, canOpenPage, visibleUnits, type SessionUser } from "../../lib/access";
import { readSessionToken, SESSION_COOKIE } from "../../lib/auth";
import { OVERRIDE_STATUSES, isOverridable } from "../../lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REFRESH_MS = 1000;
async function currentUser(): Promise<SessionUser | null> {
  return readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
}

// server actions

async function refreshAction(): Promise<void> {
  "use server";
  revalidatePath("/results");
}

async function overrideAction(formData: FormData): Promise<void> {
  "use server";
  const itemId = String(formData.get("item_id") ?? "");
  const newStatus = String(formData.get("new_status") ?? "");
  const reason = formData.get("reason");
  const back = (error: string): never =>
    redirect(`/results?override=${encodeURIComponent(itemId)}&err=${encodeURIComponent(error)}`);

  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "override")) back("ไม่มีสิทธิ์แก้ผล");
  if (!UUID_RE.test(itemId)) back("ไม่พบรายการ");

  const result = await overrideItem(itemId, user.id, newStatus, reason);
  if (!result.ok) back(result.error);
  revalidatePath("/results");
  redirect("/results");
}

// ---------------------------------------------------------------------------
// view

const STATUS_COLOR: Record<string, string> = {
  QUEUED: "#64748b",
  PROCESSING: "#2563eb",
  OK: "#15803d",
  WARN: "#b45309",
  ALERT: "#b91c1c",
  INVALID: "#7c3aed",
  ERROR: "#111827",
};

const cell: CSSProperties = { padding: "4px 8px", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap" };
const button: CSSProperties = {
  display: "inline-block",
  padding: "2px 10px",
  border: "1px solid #94a3b8",
  borderRadius: 6,
  background: "#fff",
  color: "#0f172a",
  textDecoration: "none",
  cursor: "pointer",
  font: "inherit",
};

const timeFmt = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const REFRESH_SCRIPT = `(function () {
  if (window.__rcResultsPoll) return;
  var sentStamp = null, sentAt = 0;
  window.__rcResultsPoll = setInterval(function () {
    var form = document.getElementById("rc-results-refresh");
    if (!form || document.visibilityState === "hidden") return;
    var marker = document.getElementById("rc-results-stamp");
    var stamp = marker ? marker.getAttribute("data-rendered") : null;
    if (sentStamp !== null && stamp === sentStamp && Date.now() - sentAt < 10000) return;
    sentStamp = stamp;
    sentAt = Date.now();
    form.requestSubmit();
  }, ${REFRESH_MS});
})();`;

function OverrideDialog({ row, error }: { row: ResultRow; error: string | null }) {
  const firstOther = OVERRIDE_STATUSES.find((s) => s !== row.status) ?? OVERRIDE_STATUSES[0];
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="override-title" style={{ background: "#fff", borderRadius: 10, padding: 20, width: 420, maxWidth: "90vw" }}>
        <h2 id="override-title" style={{ marginTop: 0, fontSize: 18 }}>
          แก้ผล · {row.item_name}
        </h2>
        <p style={{ margin: "4px 0 12px", color: "#475569" }}>
          สถานะปัจจุบัน {row.status} · ผลจากกติกา {row.original_status ?? "-"} · {row.unit}
        </p>
        <form action={overrideAction} key={row.id} style={{ display: "grid", gap: 10 }}>
          <input type="hidden" name="item_id" value={row.id} />
          <label style={{ display: "grid", gap: 4 }}>
            สถานะใหม่
            <select name="new_status" data-testid="override-status" defaultValue={firstOther}>
              {OVERRIDE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            เหตุผล (อย่างน้อย 10 ตัวอักษร)
            <textarea name="reason" data-testid="override-reason" rows={3} />
          </label>
          {error !== null && (
            <p data-testid="override-error" role="alert" style={{ margin: 0, color: "#b91c1c" }}>
              {error}
            </p>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Link href="/results" scroll={false} style={button}>
              ยกเลิก
            </Link>
            <button type="submit" data-testid="override-submit" style={{ ...button, background: "#0f172a", color: "#fff" }}>
              บันทึก
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default async function ResultsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!canOpenPage(user, "/results")) redirect("/login");
  const me = user!;

  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const overrideId = one(params.override);
  const overrideErr = one(params.err);

  const rows = await loadRows(visibleUnits(me));
  const reviewer = can(me, "override");
  const dialogRow =
    reviewer && overrideId !== null && UUID_RE.test(overrideId) ? (rows.find((r) => r.id === overrideId) ?? null) : null;
  const pending = rows.filter((r) => r.status === "QUEUED" || r.status === "PROCESSING").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif", color: "#0f172a" }}>
      <main style={{ flex: 1, padding: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>ผลการนับรถ</h1>
          <span style={{ color: "#475569" }}>
            ทั้งหมด {rows.length} รายการ · รอประมวลผล {pending} · รีเฟรชอัตโนมัติทุก {REFRESH_MS / 1000} วินาที
          </span>
        </div>
        <form id="rc-results-refresh" action={refreshAction} hidden />
        <span id="rc-results-stamp" data-rendered={String(Date.now())} hidden />
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", background: "#f1f5f9" }}>
                <th style={cell}>รับเมื่อ</th>
                <th style={cell}>ไฟล์</th>
                <th style={cell}>หน่วยงาน</th>
                <th style={cell}>ด่วน</th>
                <th style={cell}>สถานะ</th>
                <th style={cell}>ผลจากกติกา</th>
                <th style={cell}>car</th>
                <th style={cell}>bus</th>
                <th style={cell}>truck</th>
                <th style={cell}>ขนาดภาพ</th>
                <th style={cell}>seq</th>
                <th style={cell}>ครั้งที่ส่ง</th>
                <th style={cell}>upstream</th>
                <th style={cell}>request id</th>
                {reviewer && <th style={cell}></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  data-testid="result-row"
                  data-item={r.item_name}
                  data-unit={r.unit}
                  data-urgent={r.urgent ? "true" : "false"}
                  data-status={r.status}
                  data-original-status={r.original_status ?? ""}
                  data-seq={r.seq ?? ""}
                  data-attempts={String(r.attempts)}
                  data-upstream={r.upstream ?? ""}
                  data-request-id={r.request_id ?? ""}
                  data-car={r.car ?? ""}
                  data-bus={r.bus ?? ""}
                  data-truck={r.truck ?? ""}
                >
                  <td style={cell}>{timeFmt.format(r.received_at)}</td>
                  <td style={cell} title={r.error ?? undefined}>
                    {r.item_name}
                  </td>
                  <td style={cell}>{r.unit}</td>
                  <td style={cell}>{r.urgent ? "ด่วน" : ""}</td>
                  <td style={{ ...cell, color: STATUS_COLOR[r.status] ?? "inherit", fontWeight: 600 }}>{r.status}</td>
                  <td style={cell}>{r.original_status ?? ""}</td>
                  <td style={cell}>{r.car ?? ""}</td>
                  <td style={cell}>{r.bus ?? ""}</td>
                  <td style={cell}>{r.truck ?? ""}</td>
                  <td style={cell}>{r.width && r.height ? `${r.width}×${r.height}` : ""}</td>
                  <td style={cell}>{r.seq ?? ""}</td>
                  <td style={cell}>{r.attempts}</td>
                  <td style={cell}>{r.upstream ?? ""}</td>
                  <td style={{ ...cell, fontFamily: "monospace", fontSize: 12 }}>{r.request_id ?? ""}</td>
                  {reviewer && (
                    <td style={cell}>
                      {isOverridable(r.status) && (
                        <Link
                          href={`/results?override=${r.id}`}
                          scroll={false}
                          data-testid="override-open"
                          role="button"
                          style={button}
                        >
                          แก้ผล
                        </Link>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p style={{ color: "#64748b" }}>ยังไม่มีรายการ</p>}
        </div>
      </main>
      {dialogRow !== null && <OverrideDialog row={dialogRow} error={overrideErr} />}
      <Script id="rc-results-refresh-loop" strategy="afterInteractive">
        {REFRESH_SCRIPT}
      </Script>
    </div>
  );
}
