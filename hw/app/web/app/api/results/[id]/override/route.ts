import { authorize, fields } from "../../../../../lib/http";
import { overrideItem } from "../../../../../lib/results";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = authorize(req, "override");
  if (user instanceof Response) return user;
  const body = await fields(req);
  const result = await overrideItem((await params).id, user.id, String(body.new_status ?? body.status), body.reason);
  return Response.json(result, { status: result.ok ? 200 : result.httpStatus });
}
