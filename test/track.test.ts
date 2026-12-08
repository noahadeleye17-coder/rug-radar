import { describe, expect, it } from "vitest";
import { trackRecord, type GradedRow } from "../server/track.ts";

const row = (verdict: GradedRow["verdict"], outcome: GradedRow["outcome"], horizon: GradedRow["horizon"] = "24h", scoring_version = "v1"): GradedRow => ({
  pool: `${verdict}-${outcome}`, symbol: "X", verdict, scoring_version, scored_at: "2026-12-08T12:00:00Z", horizon, outcome, checked_at: "2026-12-09T12:00:00Z",
});

describe("trackRecord", () => {
  it("counts outcomes per verdict and for all calls, which is the base rate", () => {
    const [v1] = trackRecord([row("danger", "rugged"), row("danger", "survived"), row("safe", "survived"), row("safe", "rugged"), row("caution", "mixed")]);
    const h = v1.horizons[0];
    expect(h.all).toEqual({ rugged: 2, survived: 2, mixed: 1, total: 5 });
    expect(h.byVerdict.danger).toEqual({ rugged: 1, survived: 1, mixed: 0, total: 2 });
    expect(h.falseAlarms).toBe(1);
    expect(h.safeMisses.map((m) => m.pool)).toEqual(["safe-rugged"]);
  });
  it("keeps scoring versions and horizons apart, 24h before 7d", () => {
    const r = trackRecord([row("danger", "rugged", "7d"), row("danger", "rugged", "24h"), row("safe", "survived", "24h", "v2")]);
    expect(r.map((v) => v.scoring_version)).toEqual(["v1", "v2"]);
    expect(r[0].horizons.map((h) => h.horizon)).toEqual(["24h", "7d"]);
  });
  it("is empty before anything is graded", () => {
    expect(trackRecord([])).toEqual([]);
  });
});
