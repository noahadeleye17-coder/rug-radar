import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { json } from "../../server/http.ts";

// The live feed: newest calls first, optionally filtered by verdict.
export default async (req: Request) => {
  const url = new URL(req.url);
  const v = url.searchParams.get("verdict");
  const verdict = v === "safe" || v === "caution" || v === "danger" ? v : null;
  const rows = await q(
    `select v.id, v.pool, v.token, v.symbol, v.verdict, v.risk_points, v.scored_at, v.scoring_version,
            v.inputs->>'summary' as summary, (v.inputs->'pool'->>'reserveUsd')::float as reserve_usd,
            p.name, p.dex, p.created_at
     from verdicts v join pools p on p.address = v.pool
     where v.is_call and ($1::text is null or v.verdict = $1)
     order by v.scored_at desc limit 100`,
    [verdict],
  );
  const [stats] = await q(
    `select (select max(started_at) from agent_runs where finished_at is not null and error is null) as last_run,
            (select count(*)::int from verdicts where is_call and scored_at > now() - interval '24 hours') as scored_24h,
            (select count(*)::int from verdicts where is_call) as total`,
  );
  return json({ verdicts: rows, agent: stats }, 200, { "cache-control": "public, max-age=30" });
};

export const config: Config = { path: "/api/verdicts" };
