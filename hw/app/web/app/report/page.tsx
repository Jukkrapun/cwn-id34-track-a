import { dailyReport } from "../../lib/queries";
import ReportDate from "./date";

export default async function Report({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date, rows } = await dailyReport((await searchParams).date);
  return <main className="wide">
    <h1>รายงานรายวัน</h1>
    <div className="toolbar">
      <ReportDate date={date} />
      <a data-testid="report-export-csv" href={`/api/report/csv?date=${date}`} download>ดาวน์โหลด CSV</a>
    </div>
    <div className="scroll">
      <table>
        <thead><tr>{["หน่วยงาน", "รวม", "OK", "WARN", "ALERT", "INVALID", "ERROR", "ปกติ (%)"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.unit} data-testid="report-row" data-unit={r.unit}
          data-ok-rate={r.okRate} data-alert={r.alertColor} data-total={r.total} data-n-ok={r.ok}
          data-n-warn={r.warn} data-n-alert={r.alert} data-n-invalid={r.invalid} data-n-error={r.error}>
          <td>{r.unit}</td><td>{r.total}</td><td>{r.ok}</td><td>{r.warn}</td><td>{r.alert}</td>
          <td>{r.invalid}</td><td>{r.error}</td><td>{r.okRate}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>อัตราปกติคำนวณจาก OK, WARN และ ALERT เท่านั้น สีแดงหมายถึงอัตราต่ำกว่า 70%</p>
  </main>;
}
