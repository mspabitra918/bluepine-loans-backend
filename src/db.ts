import { Pool, types, type PoolConfig } from "pg";

// Return DATE columns (OID 1082) as plain "YYYY-MM-DD" strings. By default pg
// turns them into a JS Date at *server-local* midnight, so 2000-12-09 in IST
// (UTC+5:30) serializes as "2000-12-08T18:30:00.000Z" — a calendar date has no
// timezone and must not be converted into an instant.
types.setTypeParser(types.builtins.DATE, (value: string) => value);

const poolConfig: PoolConfig = {
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl:
    process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : undefined,
};

export const pool = new Pool(poolConfig);

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const client = await pool.connect();
  try {
    const result = await client.query(text, params);
    return result.rows as T[];
  } finally {
    client.release();
  }
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function execute(
  text: string,
  params?: unknown[],
): Promise<number> {
  const client = await pool.connect();
  try {
    const result = await client.query(text, params);
    return result.rowCount ?? 0;
  } finally {
    client.release();
  }
}

export type DbClient = {
  query: <R = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<R[]>;
};

export async function transaction<T>(
  callback: (client: DbClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback({
      query: async <R = Record<string, unknown>>(
        text: string,
        params?: unknown[],
      ) => {
        const res = await client.query(text, params);
        return res.rows as R[];
      },
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
