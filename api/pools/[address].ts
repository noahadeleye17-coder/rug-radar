import { q } from "../../server/db.js";
import { isSolanaAddress, json } from "../../server/http.js";

// GET /api/pools/:address : one pool's call, every check with its value and threshold, plus any grades so far.
export async function GET(req: Request) {
  const address = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
  if (!isSolanaAddress(address)) return json({ error: "Not a Solana address" }, 400);
  const [v] = await q<{ id: string }>(
    `select v.*, p.name, p.dex, p.created_at as pool_created_at from verdicts v join pools p on p.address = v.pool
     where v.pool = $1 and v.is_call`,
    [address],
  );
  if (!v) return json({ error: "We haven't scored this pool" }, 404);
  const grades = await q(
    `select horizon, checked_at, reserve_usd, price_usd, reserve_change, price_change, outcome, correct
     from grades where verdict_id = $1 order by horizon`,
    [v.id],
  );
  return json({ verdict: v, grades }, 200, { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" });
}
