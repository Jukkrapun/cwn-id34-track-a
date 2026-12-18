import type { PoolClient } from "pg";

export async function seed(client: PoolClient) {
  await client.query("SELECT seed_roadcount($1)", [process.env.AI_MODE ?? "mock"]);
}
