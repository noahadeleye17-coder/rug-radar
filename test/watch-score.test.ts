import { describe, expect, it } from "vitest";
import { gotWorse, scoreHolding, type WatchSignals } from "../server/watch-score.ts";

const healthy: WatchSignals = {
  priceUsd: 0.01, reserveUsd: 100_000, previousReserveUsd: 100_000, volume24hUsd: 20_000, avgDailyVolume7dUsd: 20_000,
  priceChange7d: 0.05, buys24h: 300, sells24h: 280, buyers24h: 120, sellers24h: 110,
};

describe("scoreHolding", () => {
  it("calls a normal pool healthy", () => {
    expect(scoreHolding(healthy).status).toBe("healthy");
  });
  it("calls a pool with no trades dying", () => {
    const r = scoreHolding({ ...healthy, volume24hUsd: 0 });
    expect(r.status).toBe("dying");
    expect(r.reasons[0]).toMatch(/Nobody has traded/);
  });
  it("calls a big liquidity drop dying and a moderate one weakening", () => {
    expect(scoreHolding({ ...healthy, reserveUsd: 30_000 }).status).toBe("dying");
    const r = scoreHolding({ ...healthy, reserveUsd: 70_000 });
    expect(r.status).toBe("weakening");
    expect(r.reasons[0]).toBe("Liquidity fell 30% since last week");
  });
  it("flags sellers outnumbering buyers", () => {
    const r = scoreHolding({ ...healthy, buyers24h: 10, sellers24h: 40 });
    expect(r.status).toBe("weakening");
    expect(r.reasons.join()).toMatch(/4\.0 to 1/);
  });
  it("calls dried-up trading plus a price crash dying", () => {
    expect(scoreHolding({ ...healthy, volume24hUsd: 1000, priceChange7d: -0.8 }).status).toBe("dying");
  });
  it("doesn't flag a first check with no previous reserve", () => {
    expect(scoreHolding({ ...healthy, previousReserveUsd: null }).status).toBe("healthy");
  });
});

describe("gotWorse", () => {
  it("only alerts when the status gets worse", () => {
    expect(gotWorse("healthy", "weakening")).toBe(true);
    expect(gotWorse(null, "dying")).toBe(true);
    expect(gotWorse("dying", "weakening")).toBe(false);
    expect(gotWorse("weakening", "weakening")).toBe(false);
  });
});
