// Survival Watch run for one wallet: what it still holds -> pool signals -> Healthy / Weakening / Dying.
// Calls: 1 for balances, then per held token 1 for its pools and 1 for daily candles (both cached).

import { num, type CoinGecko, type PoolAttributes } from "./coingecko.js";
import { fetchCandles, type Cache } from "./cache.js";
import { MAJORS, safeName, type Candle } from "./tokens.js";
import { scoreHolding, type WatchSignals, type WatchStatus } from "./watch-score.js";

export const MAX_HOLDINGS = 25;
const HOUR_MS = 3600_000;

export interface Holding {
  address: string;
  symbol: string;
  name: string;
  valueUsd: number | null;
  pool: string | null;
  status: WatchStatus;
  reasons: string[];
  signals: WatchSignals;
}

/** Volume and price change from daily candles: today vs the 7 days before. */
export function candleSignals(candles: Candle[]) {
  const days = [...candles].sort((a, b) => b[0] - a[0]);
  if (days.length < 2) return { avgDailyVolume7dUsd: null, priceChange7d: null };
  const prev = days.slice(1, 8);
  const avg = prev.reduce((s, c) => s + (c[5] ?? 0), 0) / prev.length;
  const weekAgo = days[Math.min(7, days.length - 1)][4];
  const change = weekAgo > 0 ? days[0][4] / weekAgo - 1 : null;
  return { avgDailyVolume7dUsd: avg, priceChange7d: change };
}

export async function runWatch(
  cg: CoinGecko,
  cache: Cache,
  wallet: string,
  previousReserve: Map<string, number | null>,
): Promise<Holding[]> {
  const res = await cg.walletBalances(wallet);
  const held = res.data.attributes.balances
    .filter((b) => b.token_type !== "native" && !MAJORS.has(b.address) && (num(b.value_usd) ?? 0) >= 1)
    .sort((a, b) => (num(b.value_usd) ?? 0) - (num(a.value_usd) ?? 0))
    .slice(0, MAX_HOLDINGS);

  const one = async (b: (typeof held)[number]): Promise<Holding> => {
    const key = `pools:${b.address}`;
    let pools = await cache.get<PoolAttributes[]>(key, HOUR_MS);
    if (!pools) {
      const r = await cg.tokenPools(b.address).catch(() => null);
      pools = (r?.data ?? []).map((p) => p.attributes as PoolAttributes);
      await cache.set(key, pools);
    }
    const top = pools[0] ?? null;
    const candles = top ? await fetchCandles(cg, cache, top.address).catch(() => [] as Candle[]) : [];
    const tx = top?.transactions?.h24;
    const signals: WatchSignals = {
      priceUsd: num(b.price_usd),
      reserveUsd: top ? num(top.reserve_in_usd) : null,
      previousReserveUsd: previousReserve.get(b.address) ?? null,
      volume24hUsd: top ? num(top.volume_usd?.h24) : null,
      ...candleSignals(candles),
      buys24h: tx?.buys ?? null,
      sells24h: tx?.sells ?? null,
      buyers24h: tx?.buyers ?? null,
      sellers24h: tx?.sellers ?? null,
    };
    const { status, reasons } = scoreHolding(signals);
    return { address: b.address, symbol: safeName(b.symbol), name: safeName(b.name), valueUsd: num(b.value_usd), pool: top?.address ?? null, status, reasons, signals };
  };

  const out: Holding[] = [];
  for (let i = 0; i < held.length; i += 5) out.push(...(await Promise.all(held.slice(i, i + 5).map(one))));
  return out;
}
