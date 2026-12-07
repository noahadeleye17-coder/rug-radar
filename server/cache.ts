// Small cache interface so the same code runs against the database in functions and in memory in tests.

import type { CoinGecko } from "./coingecko.ts";
import type { Candle } from "./tokens.ts";

const HOUR_MS = 3_600_000;

export interface Cache {
  get<T>(key: string, maxAgeMs: number): Promise<T | null>;
  set(key: string, payload: unknown): Promise<void>;
}

export function memoryCache(): Cache {
  const m = new Map<string, { at: number; v: unknown }>();
  return {
    async get<T>(key: string, maxAgeMs: number) {
      const hit = m.get(key);
      return hit && Date.now() - hit.at <= maxAgeMs ? (hit.v as T) : null;
    },
    async set(key, v) {
      m.set(key, { at: Date.now(), v });
    },
  };
}

/** Daily candles for a pool, cached 6 hours. */
export async function fetchCandles(cg: CoinGecko, cache: Cache, pool: string): Promise<Candle[]> {
  const key = `ohlcv:day:${pool}`;
  const hit = await cache.get<Candle[]>(key, 6 * HOUR_MS);
  if (hit) return hit;
  const res = await cg.poolOhlcv(pool, "day", { limit: 400 });
  const list = res.data.attributes.ohlcv_list as Candle[];
  await cache.set(key, list);
  return list;
}
