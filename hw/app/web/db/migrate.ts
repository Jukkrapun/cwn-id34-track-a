import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { transaction } from "../lib/db";
import { seed } from "./seed";

export async function migrate() {
  const schema = await readFile(join(process.cwd(), "db", "schema.sql"), "utf8");
  await transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(4200)");
    await client.query(schema);
    await seed(client);
  });
}
