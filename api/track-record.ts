import { MIN_RESERVE_USD } from "../server/agent.js";
import { q } from "../server/db.js";
import { json } from "../server/http.js";
import { trackRecord, type GradedRow } from "../server/track.js";

// GET /api/track-record : how the agent's calls held up after 24 hours and 7 days, against the base rate.
// Calls on pools under the liquidity floor are left out: they were made before the floor applied to every list,
// and a pool that was already drained proves nothing.
export async function GET() {
  const floor = `(v.inputs->'pool'->>'reserveUsd')::numeric >= ${MIN_RESERVE_USD}`;
  const rows = await q<GradedRow>(
    `select v.pool, v.symbol, v.verdict, v.scoring_version, v.scored_at, g.horizon, g.outcome, g.checked_at
     from grades g join verdicts v on v.id = g.verdict_id
     where v.is_call and ${floor}
     order by v.scored_at`,
  );
  const [counts] = await q(
    `select count(*)::int as calls,
            count(*) filter (where v.scored_at > now() - interval '24 hours')::int as awaiting_24h,
            count(*) filter (where v.scored_at > now() - interval '7 days')::int as awaiting_7d,
            min(v.scored_at) as first_call,
            (select max(checked_at) from grades) as last_graded
     from verdicts v where v.is_call and ${floor}`,
  );
  return json({ ...counts, versions: trackRecord(rows) }, 200, { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
}
