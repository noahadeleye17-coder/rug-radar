// Pure Survival Watch scoring: is a held token's pool Healthy, Weakening or Dying?

export type WatchStatus = "healthy" | "weakening" | "dying";

export interface WatchSignals {
  priceUsd: number | null;
  reserveUsd: number | null;
  previousReserveUsd: number | null; // from our last weekly check, if any
  volume24hUsd: number | null;
  /** average daily volume over the 7 days before today, from day candles */
  avgDailyVolume7dUsd: number | null;
  priceChange7d: number | null; // fraction, e.g. -0.4 = down 40%
  buys24h: number | null;
  sells24h: number | null;
  buyers24h: number | null;
  sellers24h: number | null;
}

export interface WatchResult {
  status: WatchStatus;
  reasons: string[];
}

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
const RANK: Record<WatchStatus, number> = { healthy: 0, weakening: 1, dying: 2 };

export function scoreHolding(s: WatchSignals): WatchResult {
  const dying: string[] = [];
  const weak: string[] = [];

  const noTrades = s.priceUsd === null || (s.volume24hUsd ?? 0) < 1;
  if (noTrades) dying.push("Nobody has traded it in the last 24 hours");

  if (s.reserveUsd !== null && s.previousReserveUsd && s.previousReserveUsd > 0) {
    const change = (s.reserveUsd - s.previousReserveUsd) / s.previousReserveUsd;
    if (change <= -0.6) dying.push(`Liquidity fell ${pct(change)} since last week`);
    else if (change <= -0.25) weak.push(`Liquidity fell ${pct(change)} since last week`);
  }

  if (!noTrades && s.volume24hUsd !== null && s.avgDailyVolume7dUsd && s.avgDailyVolume7dUsd > 0) {
    const ratio = s.volume24hUsd / s.avgDailyVolume7dUsd;
    if (ratio < 0.1 && s.priceChange7d !== null && s.priceChange7d <= -0.7)
      dying.push(`Trading dried up (${pct(1 - ratio)} below its weekly average) and the price is down ${pct(s.priceChange7d)} this week`);
    else if (ratio < 0.4) weak.push(`Trading is ${pct(1 - ratio)} below its weekly average`);
  }

  if (s.priceChange7d !== null && s.priceChange7d <= -0.4 && !dying.some((r) => r.includes("price"))) {
    weak.push(`Price is down ${pct(s.priceChange7d)} this week`);
  }

  const sellers = s.sellers24h ?? s.sells24h;
  const buyers = s.buyers24h ?? s.buys24h;
  if (sellers !== null && buyers !== null && sellers >= 10 && sellers > 1.5 * Math.max(buyers, 1)) {
    weak.push(`Sellers outnumber buyers ${(sellers / Math.max(buyers, 1)).toFixed(1)} to 1 today`);
  }

  if (dying.length) return { status: "dying", reasons: [...dying, ...weak] };
  if (weak.length >= 1) return { status: "weakening", reasons: weak };
  return { status: "healthy", reasons: ["Trading and liquidity look normal"] };
}

/** True when the new status is worse than the old one: that's when we send an alert. */
export function gotWorse(previous: WatchStatus | null, next: WatchStatus): boolean {
  return RANK[next] > RANK[previous ?? "healthy"];
}
