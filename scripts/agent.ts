// Runs the agent once against the real database. GitHub Actions calls this every 5 minutes.
// Usage: npx tsx scripts/agent.ts   (needs COINGECKO_API_KEY and DATABASE_URL)
import "dotenv/config";
import { agentRun } from "../server/agent-run.js";
import { closeDb } from "../server/db.js";

try {
  await agentRun();
} catch (e) {
  console.error("agent run failed:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
