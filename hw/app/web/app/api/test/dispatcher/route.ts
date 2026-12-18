import { setDispatcherPaused } from "../../../../dispatcher";
import { fields, testAccess } from "../../../../lib/http";

export async function POST(req: Request) {
  if (!testAccess(req)) return new Response(null, { status: 403 });
  const { paused } = await fields(req);
  if (typeof paused !== "boolean") return Response.json({ error: "paused must be boolean" }, { status: 400 });
  await setDispatcherPaused(paused);
  return Response.json({ paused });
}
