// One agent run with its lock and bookkeeping. Triggered every 5 minutes by Supabase pg_cron calling /api/agent,
// with the GitHub Actions schedule as a backup.

import { runAgent } from "./agent.js";
import { createCoinGecko } from "./coingecko.js";
import { addUsage, q, usageToday } from "./db.js";

/**
 * A run that started under 16 minutes ago and hasn't finished holds the lock, and no run starts within 4 minutes
 * of the last one. So however often (or by whom) the trigger is called, the agent runs at most once per 4 minutes.
 */
export async function agentRun(): Promise<"ran" | "skipped"> {
  // before the lock: if this throws (no API key), no half-open run is left blocking the next 16 minutes
  const cg = createCoinGecko({ apiKey: process.env.COINGECKO_API_KEY ?? "", perMinute: 200 });
  const lock = await q<{ id: string }>(
    `insert into agent_runs (started_at) select now()
     where not exists (select 1 from agent_runs where finished_at is null and started_at > now() - interval '16 minutes')
       and not exists (select 1 from agent_runs where started_at > now() - interval '4 minutes')
     returning id`,
  );
  if (!lock.length) {
    console.log("agent: a run is going or ran in the last 4 minutes, skipping");
    return "skipped";
  }
  const id = lock[0].id;
  try {
    const r = await runAgent(cg, await usageToday("agent"));
    await q(`update agent_runs set finished_at = now(), discovered = $2, scored = $3, graded = $4, calls = $5 where id = $1`, [
      id, r.discovered, r.scored, r.graded, cg.stats.calls,
    ]);
    console.log("agent run", { ...r, calls: cg.stats.calls });
    return "ran";
  } catch (e) {
    await q(`update agent_runs set finished_at = now(), calls = $2, error = $3 where id = $1`, [id, cg.stats.calls, (e as Error).message.slice(0, 500)]);
    throw e;
  } finally {
    await addUsage("agent", cg.stats.calls);
  }
}
