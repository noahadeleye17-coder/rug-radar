// Token helpers shared by the scorer, the grader and wallet watch.

/** Big, established tokens we never score as "new pools". */
export const MAJORS = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // JupSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
]);

/** Daily or hourly candle: [unix seconds, open, high, low, close, volume usd]. */
export type Candle = [number, number, number, number, number, number];

/**
 * A token counts as dead when it no longer has a price or traded less than $1 in the last 24h.
 * Reserve alone is not used: dead pump.fun bonding-curve pools still show ~$1.6k reserve.
 */
export function isDead(t: { priceUsd: number | null; volume24hUsd: number | null } | undefined): boolean {
  if (!t) return false; // unknown is not dead
  return t.priceUsd === null || (t.volume24hUsd ?? 0) < 1;
}

/** Hide slurs and similar in token names shown on public pages and Blinks. */
const BLOCKED = /(retard|nigg|fag|kike|rape|hitler|nazi)/i;
export function safeName(s: string): string {
  return BLOCKED.test(s) ? s[0] + "•".repeat(Math.max(2, s.length - 1)) : s;
}
