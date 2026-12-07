// Runs the agent's discovery and scoring against live data, without the database.
// Usage: npx tsx scripts/probe.ts [count=20] [--save]
//   --save writes the gathered inputs to test/fixtures/pools.json for the scoring tests.

import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { discover, gatherAndScore, isReady } from "../server/agent.ts";
import { createCoinGecko } from "../server/coingecko.ts";

const count = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 20);
const save = process.argv.includes("--save");
const cg = createCoinGecko({ apiKey: process.env.COINGECKO_API_KEY ?? "" });

const now = Date.now();
const candidates = (await discover(cg)).filter((c) => isReady(c, now));
const seen = new Set<string>();
const picked = candidates.filter((c) => !seen.has(c.token) && seen.add(c.token)).slice(0, count);
console.log(`${candidates.length} candidates old enough, scoring ${picked.length}\n`);
const results = await gatherAndScore(cg, picked, now);

const tally = { safe: 0, caution: 0, danger: 0 };
for (const g of results) {
  tally[g.result.verdict]++;
  const marks = g.result.checks.map((c) => ({ pass: ".", warn: "w", fail: "F", unknown: "?" })[c.result]).join("");
  console.log(
    `${g.result.verdict.padEnd(7)} ${String(g.result.riskPoints).padStart(2)} ${marks}  ${g.candidate.symbol.slice(0, 12).padEnd(12)} ${(g.candidate.dex ?? "").padEnd(16)} ${g.candidate.pool}`,
  );
  console.log(`        ${g.result.summary}`);
}
console.log("\nchecks: mint freeze ext honeypot liquidity age vol/liq sellers buys/buyer top10 top1 dev");
console.log("tally", tally, "coingecko calls", cg.stats.calls);

if (save) {
  mkdirSync("test/fixtures", { recursive: true });
  writeFileSync(
    "test/fixtures/pools.json",
    JSON.stringify(results.map((g) => ({ symbol: g.candidate.symbol, pool: g.candidate.pool, inputs: g.inputs, verdict: g.result.verdict })), null, 2),
  );
  console.log("saved test/fixtures/pools.json");
}
