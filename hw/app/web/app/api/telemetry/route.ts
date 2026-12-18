import { authorize } from "../../../lib/http";
import { telemetry } from "../../../lib/queries";

export async function GET(req: Request) {
  const user = authorize(req, "telemetry");
  if (user instanceof Response) return user;
  return Response.json(await telemetry());
}
