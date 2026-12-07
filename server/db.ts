// Netlify Database (Postgres) access. Uses the pg-compatible pool so queries are plain parameterised SQL.

import { getDatabase } from "@netlify/database";
import type { Cache } from "./cache.ts";

let db: ReturnType<typeof getDatabase> | null = null;
const conn = () => (db ??= getDatabase());

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await conn().pool.query(text, params as never[]);
  return res.rows as T[];
}

/** token_cache-backed cache. */
export const dbCache: Cache = {
  async get<T>(key: string, maxAgeMs: number) {
    const rows = await q<{ payload: T }>(
      `select payload from token_cache where key = $1 and fetched_at > now() - ($2::int * interval '1 millisecond')`,
      [key, maxAgeMs],
    );
    return rows[0]?.payload ?? null;
  },
  async set(key, payload) {
    await q(
      `insert into token_cache (key, payload, fetched_at) values ($1, $2, now())
       on conflict (key) do update set payload = excluded.payload, fetched_at = now()`,
      [key, JSON.stringify(payload)],
    );
  },
};

/** Adds CoinGecko calls to today's (UTC) counter and returns the new total for that source. */
export async function addUsage(source: string, calls: number): Promise<number> {
  if (calls <= 0) return usageToday(source);
  const rows = await q<{ calls: number }>(
    `insert into api_usage (day, source, calls) values ((now() at time zone 'utc')::date, $1, $2)
     on conflict (day, source) do update set calls = api_usage.calls + excluded.calls returning calls`,
    [source, calls],
  );
  return rows[0]?.calls ?? calls;
}

export async function usageToday(source: string): Promise<number> {
  const rows = await q<{ calls: number }>(
    `select calls from api_usage where day = (now() at time zone 'utc')::date and source = $1`,
    [source],
  );
  return rows[0]?.calls ?? 0;
}
