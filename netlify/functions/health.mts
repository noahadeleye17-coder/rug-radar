import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";

// Liveness and agent status. Reports only whether config is present, never any values.
export default async () => {
  const [agent] = await q(
    `select (select row_to_json(r) from (select started_at, finished_at, discovered, scored, graded, calls, error
             from agent_runs order by started_at desc limit 1) r) as last_run,
            (select coalesce(sum(calls), 0)::int from api_usage where day = (now() at time zone 'utc')::date) as calls_today,
            (select count(*)::int from verdicts where is_call and scored_at > now() - interval '1 hour') as calls_last_hour`,
  ).catch(() => [null]);
  return Response.json({
    ok: true,
    time: new Date().toISOString(),
    agent,
    config: {
      coingecko: !!process.env.COINGECKO_API_KEY,
      sessionSecret: !!process.env.SESSION_SECRET,
      aiGateway: !!(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_BASE_URL),
      helius: !!process.env.HELIUS_API_KEY,
    },
  }, { headers: { "cache-control": "no-store" } });
};

export const config: Config = { path: "/api/health" };
