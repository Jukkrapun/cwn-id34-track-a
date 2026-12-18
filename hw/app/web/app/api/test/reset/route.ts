import { transaction } from "../../../../lib/db";
import { testAccess } from "../../../../lib/http";
import { wakeDispatcher } from "../../../../dispatcher";

export async function POST(req: Request) {
  if (!testAccess(req)) return new Response(null, { status: 403 });
  await transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(4201)");
    await client.query("UPDATE dispatcher_state SET paused=false, consecutive_urgent=0, last_seq=0 WHERE id=1");
    await client.query("TRUNCATE overrides, attempts, items, batches, upstream_stats");
  });
  wakeDispatcher();
  return Response.json({ ok: true });
}
