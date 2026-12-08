import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isReady, scoringLimit, shouldWait, toCandidate } from "../server/agent.ts";
import { grade, outcomeOf } from "../server/grade.ts";
import { isOnCurve } from "../server/curve.ts";
import { combine, fmtX, holderConcentration, score, type Check, type ScoreInputs } from "../server/score.ts";
import { parseMint, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "../server/solana.ts";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const POOL = "4jMyuPXzdcK9y2h3RZVNYLvyqvE1RighzCsbwQYVt6NR";

const clean = (over: Partial<ScoreInputs> = {}): ScoreInputs => ({
  pool: { address: POOL, dex: "pumpswap", createdAtMs: NOW - 3 * 3_600_000, reserveUsd: 60_000, volume24hUsd: 120_000, h1: { buys: 120, sells: 90, buyers: 60, sellers: 45 } },
  mint: { mint: "m", program: "token", mintAuthority: null, freezeAuthority: null, transferFeeBps: null, permanentDelegate: null, transferHook: null },
  honeypot: "no",
  developerPct: 0,
  holders: { top10Pct: 18, maxPct: 3, removed: [] },
  nowMs: NOW,
  ...over,
});
const check = (r: ReturnType<typeof score>, key: string) => r.checks.find((c) => c.key === key)!;

describe("score", () => {
  it("calls a clean, established pool Safe", () => {
    const r = score(clean());
    expect(r.verdict).toBe("safe");
    expect(r.checks).toHaveLength(12);
    expect(r.checks.every((c) => c.result === "pass")).toBe(true);
  });

  it("a mint or freeze authority still set is Danger on its own", () => {
    expect(score(clean({ mint: { ...clean().mint!, mintAuthority: "abc" } })).verdict).toBe("danger");
    expect(score(clean({ mint: { ...clean().mint!, freezeAuthority: "abc" } })).verdict).toBe("danger");
  });

  it("Token-2022: a permanent delegate or a fee over 5% is a hard fail, a 2% fee only warns", () => {
    const m = { ...clean().mint!, program: "token-2022" as const };
    expect(score(clean({ mint: { ...m, permanentDelegate: "x" } })).verdict).toBe("danger");
    expect(score(clean({ mint: { ...m, transferFeeBps: 600 } })).verdict).toBe("danger");
    const r = score(clean({ mint: { ...m, transferFeeBps: 200 } }));
    expect(check(r, "token2022").result).toBe("warn");
    expect(check(r, "token2022").display).toBe("2% transfer fee");
  });

  it("a honeypot flag is Danger", () => {
    expect(score(clean({ honeypot: "yes" })).verdict).toBe("danger");
  });

  it("thresholds sit where PLAN.md says", () => {
    const liq = (x: number) => check(score(clean({ pool: { ...clean().pool, reserveUsd: x, volume24hUsd: x } })), "liquidity").result;
    expect([liq(25_000), liq(24_999), liq(10_000), liq(9_999)]).toEqual(["pass", "warn", "warn", "fail"]);
    const vol = (r: number) => check(score(clean({ pool: { ...clean().pool, volume24hUsd: 60_000 * r } })), "volumeToLiquidity").result;
    expect([vol(0.05), vol(5), vol(20), vol(50)]).toEqual(["warn", "pass", "warn", "fail"]);
    const top = (p: number) => check(score(clean({ holders: { top10Pct: p, maxPct: 1, removed: [] } })), "top10").result;
    expect([top(29), top(30), top(50), top(51)]).toEqual(["pass", "warn", "warn", "fail"]);
  });

  it("needs at least 20 sellers before calling a sell-off a fail", () => {
    const sells = (buyers: number, sellers: number) =>
      check(score(clean({ pool: { ...clean().pool, h1: { buys: buyers, sells: sellers, buyers, sellers } } })), "sellersToBuyers").result;
    expect(sells(5, 15)).toBe("warn");
    expect(sells(10, 25)).toBe("fail");
  });

  it("flags many buys from few wallets", () => {
    const r = score(clean({ pool: { ...clean().pool, h1: { buys: 160, sells: 10, buyers: 5, sellers: 5 } } }));
    expect(check(r, "buysPerBuyer").result).toBe("fail");
    expect(check(r, "buysPerBuyer").display).toBe("160 buys from 5 wallets");
  });

  it("can't call a pool Safe without holder data", () => {
    const r = score(clean({ holders: null }));
    expect(r.verdict).toBe("caution");
    expect(r.summary).toMatch(/Not enough data/);
  });

  it("a pool under an hour old gets a warning, not a fail", () => {
    const r = score(clean({ pool: { ...clean().pool, createdAtMs: NOW - 25 * 60_000 } }));
    expect(check(r, "age")).toMatchObject({ result: "warn", display: "25 min" });
    expect(r.verdict).toBe("safe");
  });
});

describe("combine", () => {
  const c = (result: Check["result"], hard = false): Check => ({ key: "liquidity", label: "", value: null, display: "", threshold: "", result, hard });
  it("follows the written rules", () => {
    expect(combine([c("fail"), c("fail")]).verdict).toBe("danger");
    expect(combine([c("fail"), c("warn"), c("warn")]).verdict).toBe("danger");
    expect(combine([c("fail"), c("warn")]).verdict).toBe("caution");
    expect(combine([c("warn"), c("warn"), c("warn")]).verdict).toBe("caution");
    expect(combine([c("warn"), c("warn")]).verdict).toBe("safe");
    expect(combine([c("fail", true)]).verdict).toBe("danger");
  });
});

// Real addresses from CoinGecko top_holders on Dec 8: three people's wallets and a PumpSwap pool (a PDA).
const W1 = "A74khZmoS528atu18bv3YJsvbFLgKWXBfxLXFohfsLgh";
const W2 = "9UnZnrFJ1CXCmCorgGU9NvYkX5np1h4v4ympx3Nrdw3v";
const W3 = "2s53435AHPb9YcoGqjvWyE1yoFTwzNsX5YmchTChbo11";
const OTHER_POOL = "8zPeAq7JbpSn6GpdTvehVZmecyb9T4KstQP2B9abKG7L";

describe("isOnCurve", () => {
  it("tells people's wallets from program-derived addresses", () => {
    for (const w of [W1, W2, W3, "5S9PWH544QoSS2unbg1gm9zXZnk7yzfeSkdx6mGai3ro"]) expect(isOnCurve(w)).toBe(true);
    for (const pda of [OTHER_POOL, "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC"])
      expect(isOnCurve(pda)).toBe(false);
  });
  it("rejects strings that aren't 32-byte addresses", () => {
    expect(isOnCurve("abc")).toBe(false);
    expect(isOnCurve("0OIl")).toBe(false);
  });
});

describe("fmtX", () => {
  it("caps silly ratios from nearly empty pools", () => {
    expect(fmtX(3.14)).toBe("3.1×");
    expect(fmtX(64.4)).toBe("64×");
    expect(fmtX(11289914018835)).toBe("over 1,000×");
  });
});

describe("holderConcentration", () => {
  const h = (rank: number, address: string, pct: number, label: string | null = null) => ({ rank, address, label, amount: "0", percentage: String(pct), value: null });
  it("removes the pool, labelled LP accounts and known pool authorities", () => {
    const r = holderConcentration(
      [h(1, POOL, 38, "LP"), h(2, "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", 10), h(3, W1, 3.4), h(4, W2, 3), h(5, W3, 2.9)],
      POOL,
    )!;
    expect(r.removed.map((x) => x.pct)).toEqual([38, 10]);
    expect(r.maxPct).toBe(3.4);
    expect(r.top10Pct).toBeCloseTo(9.3);
  });
  it("removes any unlabelled program-controlled account, such as another pool of the same token", () => {
    const r = holderConcentration([h(1, OTHER_POOL, 99), h(2, W1, 0.3), h(3, W2, 0.2)], POOL)!;
    expect(r.removed.map((x) => x.address)).toEqual([OTHER_POOL]);
    expect(r.maxPct).toBe(0.3);
  });
  it("returns null when there's nothing left to judge", () => {
    expect(holderConcentration([], POOL)).toBeNull();
    expect(holderConcentration([h(1, POOL, 80, "LP")], POOL)).toBeNull();
  });
});

describe("parseMint", () => {
  it("reads authorities and Token-2022 extensions from a jsonParsed account", () => {
    const acc = {
      owner: TOKEN_2022_PROGRAM,
      data: { parsed: { type: "mint", info: {
        mintAuthority: null, freezeAuthority: "F",
        extensions: [
          { extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 250 }, olderTransferFee: { transferFeeBasisPoints: 100 } } },
          { extension: "permanentDelegate", state: { delegate: "D" } },
        ],
      } } },
    };
    expect(parseMint("m", acc)).toMatchObject({ program: "token-2022", mintAuthority: null, freezeAuthority: "F", transferFeeBps: 250, permanentDelegate: "D", transferHook: null });
    expect(parseMint("m", { owner: TOKEN_PROGRAM, data: { parsed: { type: "mint", info: { mintAuthority: "A" } } } })).toMatchObject({ program: "token", mintAuthority: "A" });
    expect(parseMint("m", null)).toBeNull();
    expect(parseMint("m", { owner: TOKEN_PROGRAM, data: { parsed: { type: "account", info: {} } } })).toBeNull();
  });
});

describe("grade", () => {
  const then = { reserveUsd: 50_000, priceUsd: 1, volume24hUsd: null };
  it("sorts outcomes by the written rules", () => {
    expect(outcomeOf(then, { reserveUsd: 9_000, priceUsd: 0.5, volume24hUsd: 100 }).outcome).toBe("rugged");
    expect(outcomeOf(then, { reserveUsd: 40_000, priceUsd: 0.05, volume24hUsd: 100 }).outcome).toBe("rugged");
    expect(outcomeOf(then, { reserveUsd: 40_000, priceUsd: 0.8, volume24hUsd: 0 }).outcome).toBe("rugged");
    expect(outcomeOf(then, null).outcome).toBe("rugged");
    expect(outcomeOf(then, { reserveUsd: 30_000, priceUsd: 0.7, volume24hUsd: 500 }).outcome).toBe("survived");
    expect(outcomeOf(then, { reserveUsd: 20_000, priceUsd: 0.7, volume24hUsd: 500 }).outcome).toBe("mixed");
  });
  it("Danger is right when it rugged, Safe when it survived, Caution isn't graded", () => {
    const rugged = { reserveUsd: 1_000, priceUsd: 0.01, volume24hUsd: 5 };
    const fine = { reserveUsd: 50_000, priceUsd: 1.2, volume24hUsd: 5_000 };
    expect(grade("danger", then, rugged).correct).toBe(true);
    expect(grade("danger", then, fine).correct).toBe(false);
    expect(grade("safe", then, fine).correct).toBe(true);
    expect(grade("safe", then, rugged).correct).toBe(false);
    expect(grade("caution", then, rugged).correct).toBeNull();
  });
});

describe("agent helpers", () => {
  const WSOL = "So11111111111111111111111111111111111111112";
  const item = (base: string, quote: string) => ({
    id: "solana_p", type: "pool",
    attributes: {
      address: "p", name: "SOL / XYZ", pool_created_at: "2026-12-07T11:00:00Z", reserve_in_usd: "1000",
      base_token_price_usd: "150", quote_token_price_usd: "0.01", volume_usd: { h24: "5" },
      transactions: { h1: { buys: 3, sells: 1, buyers: 2, sellers: 1 } },
    },
    relationships: { base_token: { data: { id: `solana_${base}`, type: "token" } }, quote_token: { data: { id: `solana_${quote}`, type: "token" } }, dex: { data: { id: "raydium", type: "dex" } } },
  });
  it("judges the non-major side of a pair, with its own price", () => {
    const c = toCandidate(item(WSOL, "XYZmint"))!;
    expect(c).toMatchObject({ token: "XYZmint", quoteToken: WSOL, priceUsd: 0.01, symbol: "XYZ", dex: "raydium" });
    expect(toCandidate(item("XYZmint", WSOL))!.token).toBe("XYZmint");
    expect(toCandidate(item(WSOL, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"))).toBeNull();
  });
  it("only scores pools between 45 minutes and 72 hours old", () => {
    const r = 20_000;
    expect(isReady({ createdAtMs: NOW - 30 * 60_000, reserveUsd: r }, NOW)).toBe(false);
    expect(isReady({ createdAtMs: NOW - 50 * 60_000, reserveUsd: r }, NOW)).toBe(true);
    expect(isReady({ createdAtMs: NOW - 80 * 3_600_000, reserveUsd: r }, NOW)).toBe(false);
  });
  it("skips pools under $5,000 of liquidity, such as drained trending pools", () => {
    const age = NOW - 2 * 3_600_000;
    expect(isReady({ createdAtMs: age, reserveUsd: 0.0000005 }, NOW)).toBe(false);
    expect(isReady({ createdAtMs: age, reserveUsd: null }, NOW)).toBe(false);
    expect(isReady({ createdAtMs: age, reserveUsd: 5000 }, NOW)).toBe(true);
  });
  it("waits for holder data on pools under 3 hours old", () => {
    const g = (ageMin: number, holders: ScoreInputs["holders"]) => ({ inputs: clean({ holders, pool: { ...clean().pool, createdAtMs: NOW - ageMin * 60_000 } }) });
    expect(shouldWait(g(60, null), NOW)).toBe(true);
    expect(shouldWait(g(200, null), NOW)).toBe(false);
    expect(shouldWait(g(60, { top10Pct: 10, maxPct: 2, removed: [] }), NOW)).toBe(false);
  });
  it("slows down and then stops as the daily budget runs out", () => {
    expect([scoringLimit(0), scoringLimit(10_000), scoringLimit(12_000)]).toEqual([10, 3, 0]);
  });
});

describe("real pools (saved by scripts/probe.ts on Dec 7)", () => {
  const fixtures = JSON.parse(readFileSync(new URL("./fixtures/pools.json", import.meta.url), "utf8")) as { symbol: string; inputs: ScoreInputs; verdict: string }[];
  it("scores every saved pool the same way it was scored live", () => {
    expect(fixtures.length).toBeGreaterThan(10);
    for (const f of fixtures) {
      const r = score(f.inputs);
      expect(r.checks).toHaveLength(12);
      expect(r.verdict, f.symbol).toBe(f.verdict);
    }
  });
});
