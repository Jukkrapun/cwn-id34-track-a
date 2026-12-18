import { authorize } from "../../../lib/http";
import { visibleUnits } from "../../../lib/access";
import { loadRows } from "../../../lib/results";

export async function GET(req: Request) {
  const user = authorize(req, "results");
  if (user instanceof Response) return user;
  const items = await loadRows(visibleUnits(user));
  const batch = new URL(req.url).searchParams.get("batch_id");
  return Response.json({ items: batch ? items.filter(item => item.batch_id === batch) : items });
}
