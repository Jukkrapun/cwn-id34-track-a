import { authorize } from "../../../../lib/http";
import { dailyReport } from "../../../../lib/queries";
import { csvHeaders, reportCsv } from "../../../../lib/report";

export async function GET(req: Request) {
  const user = authorize(req, "report");
  if (user instanceof Response) return user;
  const { date, rows } = await dailyReport(new URL(req.url).searchParams.get("date"));
  return new Response(reportCsv(date, rows), { headers: csvHeaders(date) });
}
