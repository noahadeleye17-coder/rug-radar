import type { Config } from "@netlify/functions";
import { runAgent } from "../../server/agent.ts";
import { createCoinGecko } from "../../server/coingecko.ts";
import { addUsage, q, usageToday } from "../../server/db.ts";
import { isInternal } from "../../server/http.ts";

// One agent run. A run that started under 16 minutes ago and hasn't finished holds the lock.
export default async (req: Request) => {
  if (!isInternal(req)) return new Response("Forbidden", { status: 403 });
  const lock = await q<{ id: string }>(
    `insert into agent_runs (started_at) select now()
     where not exists (select 1 from agent_runs where finished_at is null and started_at > now() - interval '16 minutes')
     returning id`,
  );
  if (!lock.length) return console.log("agent: previous run still going, skipping");
  const id = lock[0].id;
  const cg = createCoinGecko({ apiKey: process.env.COINGECKO_API_KEY ?? "", perMinute: 200 });
  try {
    const r = await runAgent(cg, await usageToday("agent"));
    await q(`update agent_runs set finished_at = now(), discovered = $2, scored = $3, graded = $4, calls = $5 where id = $1`, [
      id, r.discovered, r.scored, r.graded, cg.stats.calls,
    ]);
    console.log("agent run", { ...r, calls: cg.stats.calls });
  } catch (e) {
    await q(`update agent_runs set finished_at = now(), calls = $2, error = $3 where id = $1`, [id, cg.stats.calls, (e as Error).message.slice(0, 500)]);
    console.log("agent run failed:", (e as Error).message);
  } finally {
    await addUsage("agent", cg.stats.calls);
  }
};

export const config: Config = { path: "/api/internal/agent", background: true };
