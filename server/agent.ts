// The Rug Radar agent: find new pools -> gather data -> score in code -> store the call -> grade old calls.
// One run is triggered every 5 minutes. See PLAN.md section 6 for the call budget.

import { num, type CoinGecko, type JsonApiList, type PoolAttributes } from "./coingecko.js";
import { q } from "./db.js";
import { grade, HORIZON_MS, type Horizon, type Snapshot } from "./grade.js";
import { holderConcentration, score, type ScoreInputs, type ScoreResult, type Verdict } from "./score.js";
import { getLpFacts, getMintFacts, type LpFacts, type MintFacts } from "./solana.js";
import { MAJORS, safeName } from "./tokens.js";

/** CoinGecko holder data shows up at about an hour old (checked Dec 7), so calls are made from 45 minutes on. */
export const MIN_AGE_MS = 45 * 60_000;
/** A pool still missing holder data is retried on later runs until it's this old, then called without it. */
export const HOLDER_WAIT_MS = 3 * 3_600_000;
/** Rug Radar is for new pools: trending pools of long-established tokens are skipped. */
export const MAX_AGE_MS = 72 * 3_600_000;

/**
 * Pools under this much liquidity aren't scored, whichever list they came from. The new-pools list already
 * filters on it; trending pools don't, and a pool that is already drained would be a free "correct" Danger call.
 */
export const MIN_RESERVE_USD = 5000;

export const isReady = (c: { createdAtMs: number | null; reserveUsd: number | null }, nowMs: number) =>
  c.createdAtMs !== null && nowMs - c.createdAtMs >= MIN_AGE_MS && nowMs - c.createdAtMs <= MAX_AGE_MS &&
  c.reserveUsd !== null && c.reserveUsd >= MIN_RESERVE_USD;
export const MAX_SCORED_PER_RUN = 10;
/** Daily CoinGecko budget for the agent (PLAN.md section 6). */
export const SLOW_AT = 10_000;
export const STOP_AT = 12_000;

export interface Candidate {
  pool: string;
  dex: string | null;
  name: string;
  token: string;
  quoteToken: string | null;
  symbol: string;
  createdAtMs: number | null;
  reserveUsd: number | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  h1: ScoreInputs["pool"]["h1"];
  source: "new" | "trending";
}

const idAddr = (id: string | undefined) => (id ? id.replace(/^solana_/, "") : null);

/** Normalise a CoinGecko pool into a candidate. The token we judge is the non-major side. Pure, for tests. */
export function toCandidate(
  item: JsonApiList<PoolAttributes>["data"][number],
  included: JsonApiList<PoolAttributes>["included"] = [],
  source: Candidate["source"] = "new",
): Candidate | null {
  const a = item.attributes as PoolAttributes & { quote_token_price_usd?: string | null };
  const base = idAddr(item.relationships?.base_token?.data?.id);
  const quote = idAddr(item.relationships?.quote_token?.data?.id);
  if (!base) return null;
  const flip = MAJORS.has(base) && !!quote && !MAJORS.has(quote);
  const token = flip ? quote! : base;
  if (MAJORS.has(token)) return null;
  const tokenMeta = included?.find((x) => x.type === "token" && idAddr(x.id) === token)?.attributes as { symbol?: string } | undefined;
  const tx = a.transactions?.h1;
  const [left, right] = (a.name ?? "").split(" / ");
  return {
    pool: a.address,
    dex: item.relationships?.dex?.data?.id ?? null,
    name: safeName(a.name ?? ""),
    token,
    quoteToken: flip ? base : quote,
    symbol: safeName(tokenMeta?.symbol ?? (flip ? right : left) ?? "?"),
    createdAtMs: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
    reserveUsd: num(a.reserve_in_usd),
    priceUsd: num(flip ? a.quote_token_price_usd : a.base_token_price_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    h1: tx ? { buys: tx.buys ?? 0, sells: tx.sells ?? 0, buyers: tx.buyers ?? null, sellers: tx.sellers ?? null } : null,
    source,
  };
}

export async function discover(cg: CoinGecko): Promise<Candidate[]> {
  const pages = await Promise.all([
    cg.megafilter({
      networks: "solana", pool_created_hour_min: 1, pool_created_hour_max: 6, reserve_in_usd_min: MIN_RESERVE_USD, tx_count_min: 30,
      sort: "pool_created_at_desc", include: "base_token,quote_token,dex", page: 1,
    }).then((r) => ({ r, source: "new" as const })),
    // So many pools launch that the newest 20 are all about an hour old. This second list brings pools back once
    // they're past the holder-data wait, so a pool put on hold at 1 hour still gets called (checked Dec 10).
    cg.megafilter({
      networks: "solana", pool_created_hour_min: 3, pool_created_hour_max: 6, reserve_in_usd_min: MIN_RESERVE_USD, tx_count_min: 30,
      sort: "pool_created_at_desc", include: "base_token,quote_token,dex", page: 1,
    }).then((r) => ({ r, source: "new" as const })),
    cg.trendingPools("1h").then((r) => ({ r, source: "trending" as const })),
  ].map((p) => p.catch(() => null)));
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const page of pages) {
    if (!page) continue;
    for (const item of page.r.data) {
      const c = toCandidate(item, page.r.included, page.source);
      if (c && !seen.has(c.pool)) {
        seen.add(c.pool);
        out.push(c);
      }
    }
  }
  return out;
}

export interface Gathered {
  candidate: Candidate;
  inputs: ScoreInputs;
  result: ScoreResult;
  /** CoinGecko's own authority flags, kept as a cross-check against RPC */
  cgMint: string | null;
  cgFreeze: string | null;
}

/** Token info + top holders from CoinGecko, mint facts from Solana RPC, then score. */
export async function gatherAndScore(cg: CoinGecko, list: Candidate[], nowMs = Date.now()): Promise<Gathered[]> {
  if (!list.length) return [];
  const [mints, lps] = await Promise.all([
    getMintFacts(list.map((c) => c.token)).catch((e) => {
      console.log("rpc failed:", (e as Error).message);
      return new Map<string, MintFacts>();
    }),
    getLpFacts(list.filter((c) => c.dex === "pumpswap").map((c) => c.pool)).catch((e) => {
      console.log("lp rpc failed:", (e as Error).message);
      return new Map<string, LpFacts>();
    }),
  ]);
  const one = async (c: Candidate): Promise<Gathered> => {
    const [info, top] = await Promise.all([cg.tokenInfo(c.token).catch(() => null), cg.topHolders(c.token, 20).catch(() => null)]);
    const a = info?.data.attributes;
    const hp = a?.is_honeypot;
    const holders = top && !Array.isArray(top.data) ? holderConcentration(top.data.attributes.holders, c.pool) : null;
    const inputs: ScoreInputs = {
      pool: { address: c.pool, dex: c.dex, createdAtMs: c.createdAtMs, reserveUsd: c.reserveUsd, volume24hUsd: c.volume24hUsd, h1: c.h1 },
      mint: mints.get(c.token) ?? null,
      honeypot: hp === "yes" || hp === true ? "yes" : hp === "no" || hp === false ? "no" : null,
      developerPct: num(a?.developer_holding_percentage),
      holders,
      lp: lps.get(c.pool) ?? null,
      nowMs,
    };
    return { candidate: c, inputs, result: score(inputs), cgMint: a?.mint_authority ?? null, cgFreeze: a?.freeze_authority ?? null };
  };
  const out: Gathered[] = [];
  for (let i = 0; i < list.length; i += 5) out.push(...(await Promise.all(list.slice(i, i + 5).map(one))));
  return out;
}

async function storeCall(g: Gathered) {
  const c = g.candidate;
  await q(
    `insert into pools (address, dex, name, base_token, quote_token, created_at) values ($1, $2, $3, $4, $5, $6)
     on conflict (address) do nothing`,
    [c.pool, c.dex, c.name, c.token, c.quoteToken, c.createdAtMs ? new Date(c.createdAtMs).toISOString() : null],
  );
  const rpc = g.inputs.mint;
  if (rpc && g.cgMint && (g.cgMint === "yes") !== !!rpc.mintAuthority)
    console.log(`authority mismatch on ${c.token}: coingecko mint=${g.cgMint}, rpc=${rpc.mintAuthority}`);
  await q(
    `insert into verdicts (pool, token, symbol, scoring_version, verdict, risk_points, checks, inputs, is_call)
     values ($1, $2, $3, $4, $5, $6, $7, $8, true) on conflict do nothing`,
    [
      c.pool, c.token, c.symbol, g.result.scoringVersion, g.result.verdict, g.result.riskPoints,
      JSON.stringify(g.result.checks),
      JSON.stringify({ ...g.inputs, priceUsd: c.priceUsd, source: c.source, summary: g.result.summary, coingecko: { mint: g.cgMint, freeze: g.cgFreeze } }),
    ],
  );
}

/** Pick new pools worth a call: old enough to judge, not a major, token not already called. */
/** A pool put on hold for holder data isn't looked at again for this long, so runs don't spend calls on it. */
export const RETRY_WAITING_MS = 30 * 60_000;
const waitKey = (pool: string) => `wait:${pool}`;

export async function pickNew(candidates: Candidate[], limit: number, nowMs = Date.now()): Promise<Candidate[]> {
  const ready = candidates.filter((c) => isReady(c, nowMs));
  if (!ready.length || limit <= 0) return [];
  const [calledRows, waitingRows] = await Promise.all([
    q<{ token: string }>(`select token from verdicts where is_call and token = any($1)`, [ready.map((c) => c.token)]),
    q<{ key: string }>(`select key from token_cache where key = any($1) and fetched_at > now() - ($2::int * interval '1 millisecond')`, [
      ready.map((c) => waitKey(c.pool)), RETRY_WAITING_MS,
    ]),
  ]);
  const called = new Set(calledRows.map((r) => r.token));
  const waiting = new Set(waitingRows.map((r) => r.key));
  const fresh: Candidate[] = [];
  const tokens = new Set<string>();
  for (const c of ready.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))) {
    if (called.has(c.token) || tokens.has(c.token) || waiting.has(waitKey(c.pool))) continue;
    tokens.add(c.token);
    fresh.push(c);
  }
  return fresh.slice(0, limit);
}

interface DueRow {
  id: string;
  pool: string;
  verdict: Verdict;
  scored_at: string;
  horizon: Horizon;
  reserve: number | null;
  price: number | null;
}

/** Re-check calls that are 24h or 7d old and store the grade. Returns how many were graded. */
export async function gradeDue(cg: CoinGecko, nowMs = Date.now(), max = 60): Promise<number> {
  const due = await q<DueRow>(
    `select v.id, v.pool, v.verdict, v.scored_at, h.horizon,
            (v.inputs->'pool'->>'reserveUsd')::numeric as reserve, (v.inputs->>'priceUsd')::numeric as price
     from verdicts v
     cross join (values ('24h', interval '24 hours'), ('7d', interval '7 days')) as h(horizon, age)
     where v.is_call and v.scored_at <= now() - h.age
       and not exists (select 1 from grades g where g.verdict_id = v.id and g.horizon = h.horizon)
     order by v.scored_at limit $1`,
    [max],
  );
  if (!due.length) return 0;
  const pools = [...new Set(due.map((d) => d.pool))];
  const now = new Map<string, Snapshot>();
  for (let i = 0; i < pools.length; i += 30) {
    const res = await cg.poolsMulti(pools.slice(i, i + 30));
    for (const item of res.data) {
      const c = toCandidate(item, res.included);
      if (c) now.set(c.pool, { reserveUsd: c.reserveUsd, priceUsd: c.priceUsd, volume24hUsd: c.volume24hUsd });
    }
  }
  let n = 0;
  for (const d of due) {
    const snap = now.get(d.pool) ?? null;
    // a pool missing from one response may be a hiccup; only call it gone once it's 6 hours overdue
    const overdue = nowMs - Date.parse(d.scored_at) - HORIZON_MS[d.horizon] > 6 * 3_600_000;
    if (!snap && !overdue) continue;
    const then = { reserveUsd: num(d.reserve), priceUsd: num(d.price), volume24hUsd: null };
    const g = grade(d.verdict, then, snap);
    await q(
      `insert into grades (verdict_id, horizon, reserve_usd, price_usd, volume_24h_usd, reserve_change, price_change, outcome, correct)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict do nothing`,
      [d.id, d.horizon, snap?.reserveUsd ?? null, snap?.priceUsd ?? null, snap?.volume24hUsd ?? null, g.reserveChange, g.priceChange, g.outcome, g.correct],
    );
    n++;
  }
  return n;
}

/** Don't make the call yet: no holder data, and the pool is young enough that it may still arrive. */
export const shouldWait = (g: Pick<Gathered, "inputs">, nowMs: number) =>
  g.inputs.holders === null && g.inputs.pool.createdAtMs !== null && nowMs - g.inputs.pool.createdAtMs < HOLDER_WAIT_MS;

/** How many new pools this run may score, given what the agent has spent today. */
export const scoringLimit = (usedToday: number) => (usedToday >= STOP_AT ? 0 : usedToday >= SLOW_AT ? 3 : MAX_SCORED_PER_RUN);

export async function runAgent(cg: CoinGecko, usedToday: number) {
  const candidates = await discover(cg);
  const picked = await pickNew(candidates, scoringLimit(usedToday));
  const now = Date.now();
  const gathered = await gatherAndScore(cg, picked, now);
  const scored = gathered.filter((g) => !shouldWait(g, now));
  for (const g of scored) await storeCall(g);
  const held = gathered.filter((g) => shouldWait(g, now));
  if (held.length)
    await q(
      `insert into token_cache (key, payload, fetched_at) select k, '{}'::jsonb, now() from unnest($1::text[]) as k
       on conflict (key) do update set fetched_at = now()`,
      [held.map((g) => waitKey(g.candidate.pool))],
    );
  const graded = await gradeDue(cg).catch((e) => {
    console.log("grading failed:", (e as Error).message);
    return 0;
  });
  return { discovered: candidates.length, scored: scored.length, waiting: gathered.length - scored.length, graded, verdicts: scored.map((g) => `${g.candidate.symbol}:${g.result.verdict}`) };
}
