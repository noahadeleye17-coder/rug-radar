import type { Config, Context } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { isSolanaAddress, json } from "../../server/http.ts";

// One pool's call: every check with its value and threshold, plus any grades so far.
export default async (_req: Request, ctx: Context) => {
  const address = ctx.params.address;
  if (!isSolanaAddress(address)) return json({ error: "Not a Solana address" }, 400);
  const [v] = await q(
    `select v.*, p.name, p.dex, p.created_at as pool_created_at from verdicts v join pools p on p.address = v.pool
     where v.pool = $1 and v.is_call`,
    [address],
  );
  if (!v) return json({ error: "We haven't scored this pool" }, 404);
  const grades = await q(`select horizon, checked_at, reserve_usd, price_usd, reserve_change, price_change, outcome, correct from grades where verdict_id = $1 order by horizon`, [v.id]);
  return json({ verdict: v, grades }, 200, { "cache-control": "public, max-age=60" });
};

export const config: Config = { path: "/api/pools/:address" };
