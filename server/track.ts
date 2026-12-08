// The public track record. Pure: the API reads the graded calls and this turns them into the numbers on the page.
// Every figure is a count first; the page decides when a percentage is fair to show.

import type { Horizon, Outcome } from "./grade.js";
import type { Verdict } from "./score.js";

export interface GradedRow {
  pool: string;
  symbol: string | null;
  verdict: Verdict;
  scoring_version: string;
  scored_at: string;
  horizon: Horizon;
  outcome: Outcome;
  checked_at: string;
}

type Tally = Record<Outcome, number> & { total: number };
const tally = (): Tally => ({ rugged: 0, survived: 0, mixed: 0, total: 0 });

export interface HorizonRecord {
  horizon: Horizon;
  /** Every graded call, whatever the verdict: how often new pools rug anyway. */
  all: Tally;
  byVerdict: Record<Verdict, Tally>;
  /** Safe calls that rugged: the worst kind of mistake, listed by name. */
  safeMisses: { pool: string; symbol: string | null; scored_at: string }[];
  /** Danger calls that survived. */
  falseAlarms: number;
}

export interface VersionRecord {
  scoring_version: string;
  horizons: HorizonRecord[];
}

export function trackRecord(rows: GradedRow[]): VersionRecord[] {
  const versions = new Map<string, Map<Horizon, HorizonRecord>>();
  for (const r of rows) {
    let byHorizon = versions.get(r.scoring_version);
    if (!byHorizon) versions.set(r.scoring_version, (byHorizon = new Map()));
    let h = byHorizon.get(r.horizon);
    if (!h) {
      h = { horizon: r.horizon, all: tally(), byVerdict: { safe: tally(), caution: tally(), danger: tally() }, safeMisses: [], falseAlarms: 0 };
      byHorizon.set(r.horizon, h);
    }
    for (const t of [h.all, h.byVerdict[r.verdict]]) {
      t[r.outcome]++;
      t.total++;
    }
    if (r.verdict === "safe" && r.outcome === "rugged") h.safeMisses.push({ pool: r.pool, symbol: r.symbol, scored_at: r.scored_at });
    if (r.verdict === "danger" && r.outcome === "survived") h.falseAlarms++;
  }
  const order: Horizon[] = ["24h", "7d"];
  return [...versions.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([scoring_version, byHorizon]) => ({
      scoring_version,
      horizons: order.filter((o) => byHorizon.has(o)).map((o) => byHorizon.get(o)!),
    }));
}
