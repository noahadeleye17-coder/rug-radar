// Rug Radar scoring. Pure functions, no I/O: every number in a verdict is computed here, never by the AI.
// Each check returns pass / warn / fail / unknown with the exact value and threshold it used.

import type { LpFacts, MintFacts } from "./solana.js";
import type { TopHolder } from "./coingecko.js";
import { isOnCurve } from "./curve.js";

/**
 * v1 (Dec 8): checks 1–12.
 * v2 (Dec 10): adds check 13, whether the pool's liquidity can be pulled. v1's first 1,000 graded calls showed Safe
 * pools rugging as often as Danger ones, mostly by losing their liquidity, which no v1 check looked at.
 */
export const SCORING_VERSION = "v2";

export type CheckResult = "pass" | "warn" | "fail" | "unknown";
export type Verdict = "safe" | "caution" | "danger";

export interface Check {
  key: CheckKey;
  label: string;
  /** raw value used, for storage and the number checker */
  value: number | string | boolean | null;
  /** the value as shown to people, e.g. "$12,400" or "38%" */
  display: string;
  /** the rule, in words, e.g. "pass at $25,000 or more" */
  threshold: string;
  result: CheckResult;
  /** hard fails make a pool Danger on their own */
  hard?: boolean;
  /** an unknown result here doesn't count against the pool (we can't check it on this exchange yet) */
  optional?: boolean;
}

export type CheckKey =
  | "mintAuthority"
  | "freezeAuthority"
  | "token2022"
  | "honeypot"
  | "liquidity"
  | "age"
  | "volumeToLiquidity"
  | "sellersToBuyers"
  | "buysPerBuyer"
  | "top10"
  | "topHolder"
  | "developer"
  | "liquidityLock";

export interface PoolInputs {
  address: string;
  dex: string | null;
  createdAtMs: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  /** last hour's trades; unique wallets when CoinGecko provides them */
  h1: { buys: number; sells: number; buyers: number | null; sellers: number | null } | null;
}

export interface HolderInputs {
  /** share of supply, in percent (0–100), after removing pool and program accounts */
  top10Pct: number;
  maxPct: number;
  removed: { address: string; label: string | null; pct: number }[];
}

export interface ScoreInputs {
  pool: PoolInputs;
  mint: MintFacts | null;
  honeypot: "yes" | "no" | null;
  developerPct: number | null;
  holders: HolderInputs | null;
  /** PumpSwap LP state from Solana RPC (v2). Absent in inputs saved before v2. */
  lp?: LpFacts | null;
  nowMs: number;
}

export interface ScoreResult {
  verdict: Verdict;
  riskPoints: number;
  checks: Check[];
  scoringVersion: string;
  /** one line on why, for the feed */
  summary: string;
}

// ---------- formatting (shared with the AI number checker) ----------

export const fmtUsd = (x: number) => "$" + Math.round(x).toLocaleString("en-US");
export const fmtPct = (x: number) => `${x >= 10 ? Math.round(x) : Math.round(x * 10) / 10}%`;
/** Ratios over 1,000× only happen when a pool is nearly empty, so the exact figure means nothing. */
export const fmtX = (x: number) => (x > 1000 ? "over 1,000×" : `${x >= 10 ? Math.round(x) : Math.round(x * 10) / 10}×`);
export function fmtAge(ms: number) {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = ms / 3_600_000;
  return h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round(h / 24)} days`;
}

// ---------- holder concentration ----------

/**
 * Accounts that hold supply for the pool rather than for a person. Checked against real top_holders data on Dec 7:
 * pump.fun and PumpSwap pools appear as the pool address labelled "LP"; Raydium and Meteora vaults appear
 * under the program's pool authority, unlabelled.
 * Anything else a program controls (a PDA: bonding curves, launchpad escrows, other pools of the same token)
 * is caught by the off-curve test in curve.ts, since no person can hold the key to it.
 */
export const POOL_AUTHORITIES = new Set([
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", // Raydium AMM v4 authority
  "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", // Raydium CPMM vault authority
  "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh", // Raydium Launchpad authority
  "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC", // Meteora DAMM v2 pool authority
  "1nc1nerator11111111111111111111111111111111", // burn address
]);
const POOL_LABEL = /\b(lp|pool|vault|burn|bonding)/i;

export function holderConcentration(holders: TopHolder[], poolAddress: string, poolAddresses: string[] = []): HolderInputs | null {
  if (!holders.length) return null;
  const pools = new Set([poolAddress, ...poolAddresses]);
  const removed: HolderInputs["removed"] = [];
  const kept: number[] = [];
  for (const h of [...holders].sort((a, b) => a.rank - b.rank)) {
    const pct = Number(h.percentage);
    if (!Number.isFinite(pct)) continue;
    if (pools.has(h.address) || POOL_AUTHORITIES.has(h.address) || (h.label && POOL_LABEL.test(h.label)) || !isOnCurve(h.address)) {
      removed.push({ address: h.address, label: h.label, pct });
    } else kept.push(pct);
  }
  if (!kept.length) return null;
  const top10 = kept.slice(0, 10).reduce((s, x) => s + x, 0);
  return { top10Pct: top10, maxPct: Math.max(...kept), removed };
}

// ---------- the checks ----------

const unknown = (key: CheckKey, label: string, threshold: string): Check => ({
  key, label, value: null, display: "no data", threshold, result: "unknown",
});

export function runChecks(i: ScoreInputs): Check[] {
  const c: Check[] = [];
  const p = i.pool;

  // 1–3: straight from the mint account on Solana
  if (i.mint && i.mint.program !== "other") {
    const m = i.mint;
    c.push({
      key: "mintAuthority", label: "Mint authority", value: m.mintAuthority, hard: true,
      display: m.mintAuthority ? "still set" : "revoked", threshold: "must be revoked, or more tokens can be printed",
      result: m.mintAuthority ? "fail" : "pass",
    });
    c.push({
      key: "freezeAuthority", label: "Freeze authority", value: m.freezeAuthority, hard: true,
      display: m.freezeAuthority ? "still set" : "revoked", threshold: "must be revoked, or your tokens can be frozen",
      result: m.freezeAuthority ? "fail" : "pass",
    });
    const feePct = (m.transferFeeBps ?? 0) / 100;
    const hardExt = !!m.permanentDelegate || feePct > 5;
    const softExt = !!m.transferHook || feePct >= 1;
    const bits = [m.permanentDelegate && "permanent delegate", feePct > 0 && `${fmtPct(feePct)} transfer fee`, m.transferHook && "transfer hook"].filter(Boolean);
    c.push({
      key: "token2022", label: "Token extensions", value: bits.join(", ") || "none", hard: true,
      display: m.program === "token" ? "standard token" : bits.length ? bits.join(", ") : "none risky",
      threshold: "fail on a permanent delegate or a fee over 5%; warn on a fee of 1–5% or a transfer hook",
      result: hardExt ? "fail" : softExt ? "warn" : "pass",
    });
  } else {
    c.push(unknown("mintAuthority", "Mint authority", "must be revoked"));
    c.push(unknown("freezeAuthority", "Freeze authority", "must be revoked"));
    c.push(unknown("token2022", "Token extensions", "no permanent delegate or big transfer fee"));
  }

  // 4: CoinGecko honeypot flag
  c.push({
    key: "honeypot", label: "Honeypot flag", value: i.honeypot, hard: true,
    display: i.honeypot === "yes" ? "flagged" : "no flag raised",
    threshold: "fail if CoinGecko flags it as a honeypot (you can buy but not sell)",
    // unknown is treated as a pass: CoinGecko returns "unknown" for most tokens
    result: i.honeypot === "yes" ? "fail" : "pass",
  });

  // 5: liquidity depth
  if (p.reserveUsd !== null) {
    c.push({
      key: "liquidity", label: "Liquidity", value: p.reserveUsd, display: fmtUsd(p.reserveUsd),
      threshold: "pass at $25,000 or more, warn at $10,000–25,000, fail under $10,000",
      result: p.reserveUsd >= 25_000 ? "pass" : p.reserveUsd >= 10_000 ? "warn" : "fail",
    });
  } else c.push(unknown("liquidity", "Liquidity", "pass at $25,000 or more"));

  // 6: pool age. Young is a warning sign, not evidence on its own.
  if (p.createdAtMs !== null) {
    const age = i.nowMs - p.createdAtMs;
    c.push({
      key: "age", label: "Pool age", value: Math.round(age / 60_000), display: fmtAge(age),
      threshold: "warn under 1 hour old",
      result: age < 3_600_000 ? "warn" : "pass",
    });
  } else c.push(unknown("age", "Pool age", "warn under 1 hour old"));

  // 7: 24h volume vs liquidity
  if (p.reserveUsd && p.reserveUsd > 0 && p.volume24hUsd !== null) {
    const r = p.volume24hUsd / p.reserveUsd;
    c.push({
      key: "volumeToLiquidity", label: "Volume vs liquidity (24h)", value: Math.round(Math.min(r, 1000) * 100) / 100, display: fmtX(r),
      threshold: "pass at 0.1–10×, warn at 10–40× or under 0.1×, fail over 40×",
      result: r > 40 ? "fail" : r > 10 || r < 0.1 ? "warn" : "pass",
    });
  } else c.push(unknown("volumeToLiquidity", "Volume vs liquidity (24h)", "pass at 0.1–10×"));

  // 8: sellers vs buyers in the last hour (unique wallets, falling back to trade counts)
  const h1 = p.h1;
  if (h1) {
    const sellers = h1.sellers ?? h1.sells;
    const buyers = h1.buyers ?? h1.buys;
    const r = sellers / Math.max(buyers, 1);
    c.push({
      key: "sellersToBuyers", label: "Sellers vs buyers (1h)", value: Math.round(r * 100) / 100,
      display: `${sellers} sellers, ${buyers} buyers`,
      threshold: "warn when sellers are 1.3–2× buyers, fail over 2× with at least 20 sellers",
      result: r > 2 && sellers >= 20 ? "fail" : r > 1.3 && sellers >= 10 ? "warn" : "pass",
    });
    // 9: many buys from few wallets looks like bots faking demand
    if (h1.buyers !== null && h1.buyers > 0) {
      const per = h1.buys / h1.buyers;
      c.push({
        key: "buysPerBuyer", label: "Buys per buyer (1h)", value: Math.round(per * 10) / 10,
        display: `${h1.buys} buys from ${h1.buyers} wallets`,
        threshold: "warn over 5 buys per wallet, fail over 15 with at least 50 buys",
        result: per > 15 && h1.buys >= 50 ? "fail" : per > 5 && h1.buys >= 20 ? "warn" : "pass",
      });
    } else c.push(unknown("buysPerBuyer", "Buys per buyer (1h)", "warn over 5 buys per wallet"));
  } else {
    c.push(unknown("sellersToBuyers", "Sellers vs buyers (1h)", "sellers no more than 1.3× buyers"));
    c.push(unknown("buysPerBuyer", "Buys per buyer (1h)", "warn over 5 buys per wallet"));
  }

  // 10–11: holder concentration, after removing pool accounts
  if (i.holders) {
    const h = i.holders;
    c.push({
      key: "top10", label: "Top 10 holders' share", value: Math.round(h.top10Pct * 10) / 10, display: fmtPct(h.top10Pct),
      threshold: "pass under 30%, warn at 30–50%, fail over 50% (pool accounts not counted)",
      result: h.top10Pct > 50 ? "fail" : h.top10Pct >= 30 ? "warn" : "pass",
    });
    c.push({
      key: "topHolder", label: "Largest single holder", value: Math.round(h.maxPct * 10) / 10, display: fmtPct(h.maxPct),
      threshold: "pass under 8%, warn at 8–15%, fail over 15%",
      result: h.maxPct > 15 ? "fail" : h.maxPct >= 8 ? "warn" : "pass",
    });
  } else {
    c.push(unknown("top10", "Top 10 holders' share", "pass under 30%"));
    c.push(unknown("topHolder", "Largest single holder", "pass under 8%"));
  }

  // 12: developer still holding
  if (i.developerPct !== null) {
    c.push({
      key: "developer", label: "Developer still holds", value: Math.round(i.developerPct * 100) / 100, display: fmtPct(i.developerPct),
      threshold: "pass under 5%, warn at 5–10%, fail over 10%",
      result: i.developerPct > 10 ? "fail" : i.developerPct >= 5 ? "warn" : "pass",
    });
  } else c.push(unknown("developer", "Developer still holds", "pass under 5%"));

  // 13: can the liquidity be pulled? (v2)
  c.push(liquidityLock(i));

  return c;
}

/** Launchpads where trading runs on a bonding curve: there are no LP tokens, so nobody can pull the liquidity. */
export const BONDING_CURVES = new Set(["pump-fun", "meteora-dbc", "bags-fm", "raydium-launchlab", "letsbonk-fun"]);
const LOCK_RULE = "pass under 5% of LP tokens still in circulation (the rest burned), warn at 5–50%, fail over 50%";

function liquidityLock(i: ScoreInputs): Check {
  const base = { key: "liquidityLock" as const, label: "Liquidity can be pulled", threshold: LOCK_RULE };
  const dex = i.pool.dex ?? "";
  if (BONDING_CURVES.has(dex))
    return { ...base, value: "bonding curve", display: "no, bonding curve", threshold: "a bonding curve has no LP tokens to withdraw", result: "pass" };
  if (dex === "pumpswap") {
    const pct = i.lp?.withdrawablePct ?? null;
    if (pct === null) return { ...base, value: null, display: "no data", result: "unknown", hard: true };
    return {
      ...base, value: Math.round(pct * 100) / 100, hard: true,
      display: pct < 0.01 ? "no, LP burned" : `${fmtPct(pct)} of LP can be withdrawn`,
      result: pct > 50 ? "fail" : pct >= 5 ? "warn" : "pass",
    };
  }
  return { ...base, value: null, display: "not checked on this exchange", result: "unknown", optional: true };
}

// ---------- combining ----------

export function combine(checks: Check[]): { verdict: Verdict; riskPoints: number } {
  const hardFail = checks.some((c) => c.hard && c.result === "fail");
  const fails = checks.filter((c) => c.result === "fail").length;
  const warns = checks.filter((c) => c.result === "warn").length;
  const holdersUnknown = checks.some((c) => (c.key === "top10" || c.key === "topHolder") && c.result === "unknown");
  const anyUnknown = checks.some((c) => c.result === "unknown" && !c.optional);
  const riskPoints = checks.reduce(
    (s, c) => s + (c.result === "fail" ? (c.hard ? 10 : 3) : c.result === "warn" || (c.result === "unknown" && !c.optional) ? 1 : 0),
    0,
  );
  let verdict: Verdict;
  if (hardFail || fails >= 2 || (fails === 1 && warns >= 2)) verdict = "danger";
  else if (fails === 1 || warns >= 3 || holdersUnknown || anyUnknown) verdict = "caution";
  else verdict = "safe";
  return { verdict, riskPoints };
}

const RANK: Record<CheckResult, number> = { fail: 0, warn: 1, unknown: 2, pass: 3 };

export function score(i: ScoreInputs): ScoreResult {
  const checks = runChecks(i);
  const { verdict, riskPoints } = combine(checks);
  const worst = [...checks].sort((a, b) => RANK[a.result] - RANK[b.result] || Number(!!b.hard) - Number(!!a.hard));
  const bad = worst.filter((c) => c.result === "fail" || c.result === "warn").slice(0, 2);
  const summary =
    verdict === "safe"
      ? "No red flags in the numbers we check."
      : bad.length
        ? bad.map((c) => `${c.label}: ${c.display}`).join(" · ")
        : "Not enough data yet to call it safe.";
  return { verdict, riskPoints, checks, scoringVersion: SCORING_VERSION, summary };
}
