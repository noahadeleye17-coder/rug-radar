import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { isInternal, isSolanaAddress } from "../../server/http.ts";
import { checkWallet } from "../../server/watch-db.ts";

// Background (up to 15 min). {wallet} checks one wallet; {} checks every wallet with Watch on.
export default async (req: Request) => {
  if (!isInternal(req)) return new Response("Forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  const site = process.env.URL ?? new URL(req.url).origin;
  const wallets = isSolanaAddress(body.wallet)
    ? [body.wallet]
    : (await q<{ wallet: string }>(`select wallet from watchers where enabled order by last_check_at nulls first`)).map((r) => r.wallet);
  for (const wallet of wallets) {
    try {
      const r = await checkWallet(wallet, site);
      console.log(`watch ${wallet.slice(0, 4)}: ${r.holdings} holdings, ${r.worse} worse`);
    } catch (e) {
      console.log(`watch ${wallet.slice(0, 4)} failed:`, (e as Error).message);
    }
  }
};

export const config: Config = { path: "/api/internal/watch", background: true };
