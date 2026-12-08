import { q } from "../server/db.js";

// GET /api/health : liveness and agent status. Reports only whether config is present, never any values.
export async function GET() {
  const [agent] = await q(
    `select (select row_to_json(r) from (select started_at, finished_at, discovered, scored, graded, calls, error
             from agent_runs order by started_at desc limit 1) r) as last_run,
            (select coalesce(sum(calls), 0)::int from api_usage where day = (now() at time zone 'utc')::date) as calls_today,
            (select count(*)::int from verdicts where is_call and scored_at > now() - interval '1 hour') as calls_last_hour`,
  ).catch(() => [null]);
  return Response.json(
    { ok: true, time: new Date().toISOString(), agent, config: { database: !!process.env.DATABASE_URL } },
    { headers: { "cache-control": "no-store" } },
  );
}
