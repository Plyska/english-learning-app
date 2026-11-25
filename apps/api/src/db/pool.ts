import pg from "pg";

let pool: pg.Pool | undefined;

export function getDatabasePool() {
  if (!process.env.DATABASE_URL) return undefined;
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      enableChannelBinding: true,
      max: 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
    pool.on("error", handleIdleConnectionError);
  }
  return pool;
}

function handleIdleConnectionError() {
  console.error("An idle database connection failed");
}

export async function closeDatabasePool() {
  if (pool) {
    const currentPool = pool;
    pool = undefined;
    await currentPool.end();
  }
}
