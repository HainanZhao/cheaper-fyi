import { Pool } from "pg";

/**
 * Postgres (Neon) access. Only used when DATABASE_URL is set.
 * Without it the site reads the bundled seed data in data/seed.json,
 * so the site works before the database is provisioned.
 *
 * Provisioning (one-off, in the Vercel dashboard — no MCP tool can do it):
 *  Vercel project → Storage → Marketplace → Neon → Create database
 *  (Free plan, region sin1 / Singapore), connect it to this project,
 *  then set DATABASE_URL (Neon gives it as an env var automatically)
 *  and POST /api/seed once to load the 50 items + 107 observations.
 */
export function hasDb(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

let pool: Pool | undefined;

export async function query<T>(text: string, params: unknown[] = []): Promise<T[]> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 4,
      idleTimeoutMillis: 5000,
      allowExitOnIdle: true,
    });
    pool.on("error", (error) => console.error("Idle Postgres connection failed:", error.message));
  }
  const res = await pool.query(text, params);
  return res.rows as T[];
}
