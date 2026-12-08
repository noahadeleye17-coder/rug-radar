// Prints the raw top_holders list for a pool's token, marking which accounts are program-controlled (PDAs).
// Usage: npx tsx scripts/holders.ts <poolAddress>...
import "dotenv/config";
import { toCandidate } from "../server/agent.ts";
import { createCoinGecko } from "../server/coingecko.ts";
import { isOnCurve } from "../server/curve.ts";

const cg = createCoinGecko({ apiKey: process.env.COINGECKO_API_KEY ?? "" });
const pools = await cg.poolsMulti(process.argv.slice(2));
for (const p of pools.data) {
  const c = toCandidate(p, pools.included ?? []);
  if (!c) continue;
  console.log(`\n${c.symbol} ${c.dex} pool ${c.pool} token ${c.token}`);
  const res = await cg.topHolders(c.token, 20);
  if (Array.isArray(res.data)) { console.log("  no holder data yet"); continue; }
  for (const h of res.data.attributes.holders.slice(0, 6))
    console.log(String(h.rank).padStart(3), h.address, Number(h.percentage).toFixed(2).padStart(6), isOnCurve(h.address) ? "wallet" : "PDA   ", h.label ?? "", h.address === c.pool ? "<= this pool" : "");
}
