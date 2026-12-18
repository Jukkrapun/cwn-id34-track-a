import { Pool, type PoolClient } from "pg";

const g = globalThis as typeof globalThis & { __rcPgPool?: Pool };

export function pool(): Pool {
  if (!g.__rcPgPool) {
    g.__rcPgPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
    g.__rcPgPool.on("error", err => console.error("[db]", err.message));
  }
  return g.__rcPgPool;
}

export async function transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
