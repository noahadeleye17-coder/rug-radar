import { agentRun } from "../server/agent-run.js";
import { json } from "../server/http.js";

// POST /api/agent : runs the agent once. Called every 5 minutes by Supabase pg_cron.
// Safe to leave open: agentRun refuses to start within 4 minutes of the last run, and the daily
// CoinGecko budget caps scoring, so extra calls only get "skipped".
export async function POST() {
  try {
    return json({ result: await agentRun() });
  } catch (e) {
    console.error("agent run failed:", (e as Error).message);
    return json({ error: "Agent run failed" }, 500);
  }
}
