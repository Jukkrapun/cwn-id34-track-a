import { authorize } from "../../../lib/http";
import { dailyReport } from "../../../lib/queries";

export async function GET(req: Request) {
  const user = authorize(req, "report");
  if (user instanceof Response) return user;
  return Response.json(await dailyReport(new URL(req.url).searchParams.get("date")));
}
