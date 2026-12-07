// Grading a call 24 hours and 7 days later. Pure: the agent fetches the pool again and passes the numbers in.

import type { Verdict } from "./score.ts";

export type Horizon = "24h" | "7d";
export type Outcome = "rugged" | "survived" | "mixed";

export const HORIZON_MS: Record<Horizon, number> = { "24h": 86_400_000, "7d": 7 * 86_400_000 };

export interface Snapshot {
  reserveUsd: number | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
}

export interface GradeResult {
  outcome: Outcome;
  reserveChange: number | null;
  priceChange: number | null;
  correct: boolean | null;
}

const change = (now: number | null, then: number | null) => (now !== null && then !== null && then > 0 ? now / then - 1 : null);

/**
 * Rugged: liquidity down 80%+, or price down 90%+, or it no longer trades (no price or under $1 in 24h).
 * Survived: liquidity at least half of what it was and price down less than 50%.
 * Mixed: anything else.
 */
export function outcomeOf(then: Snapshot, now: Snapshot | null): Omit<GradeResult, "correct"> {
  if (!now) return { outcome: "rugged", reserveChange: null, priceChange: null }; // pool gone
  const reserveChange = change(now.reserveUsd, then.reserveUsd);
  const priceChange = change(now.priceUsd, then.priceUsd);
  const dead = now.priceUsd === null || (now.volume24hUsd ?? 0) < 1;
  if (dead || (reserveChange !== null && reserveChange <= -0.8) || (priceChange !== null && priceChange <= -0.9))
    return { outcome: "rugged", reserveChange, priceChange };
  if ((reserveChange === null || reserveChange >= -0.5) && (priceChange === null || priceChange > -0.5))
    return { outcome: "survived", reserveChange, priceChange };
  return { outcome: "mixed", reserveChange, priceChange };
}

/** Danger is right when it rugged, Safe is right when it survived. Caution and mixed outcomes aren't graded. */
export function isCorrect(verdict: Verdict, outcome: Outcome): boolean | null {
  if (verdict === "caution" || outcome === "mixed") return null;
  return verdict === "danger" ? outcome === "rugged" : outcome === "survived";
}

export function grade(verdict: Verdict, then: Snapshot, now: Snapshot | null): GradeResult {
  const o = outcomeOf(then, now);
  return { ...o, correct: isCorrect(verdict, o.outcome) };
}
