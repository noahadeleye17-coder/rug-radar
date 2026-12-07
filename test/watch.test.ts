import { describe, expect, it } from "vitest";
import { candleSignals } from "../server/watch.ts";
import type { Candle } from "../server/tokens.ts";

const day = (i: number, close: number, volume: number): Candle => [1_700_000_000 + i * 86400, close, close, close, close, volume];

describe("candleSignals", () => {
  it("compares today's volume base with the 7 days before, and the price with a week ago", () => {
    const candles = [day(0, 2, 100), ...[1, 2, 3, 4, 5, 6, 7].map((i) => day(i, 1, 70)), day(8, 0.5, 10)].reverse();
    // newest is day 8 (close 0.5); the 7 days before average 70 + day 0's 100 isn't in range
    const s = candleSignals(candles);
    expect(s.avgDailyVolume7dUsd).toBeCloseTo(70);
    expect(s.priceChange7d).toBeCloseTo(-0.5);
  });
  it("returns nulls without enough history", () => {
    expect(candleSignals([day(0, 1, 5)])).toEqual({ avgDailyVolume7dUsd: null, priceChange7d: null });
  });
});
