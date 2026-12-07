// Runs Survival Watch for one wallet and stores the result. Shared by "check now" and the weekly job.

import { createCoinGecko } from "./coingecko.ts";
import { dbCache, q } from "./db.ts";
import { sendAlertEmail } from "./email.ts";
import { runWatch, type Holding } from "./watch.ts";
import { gotWorse, type WatchStatus } from "./watch-score.ts";

export interface WatcherRow {
  wallet: string;
  email: string | null;
  email_verified: boolean;
  verify_token: string | null;
  enabled: boolean;
  checking: boolean;
  check_started_at: string | null;
  last_check_at: string | null;
  last_manual_check_at: string | null;
  last_alert_at: string | null;
  check_error: string | null;
}

/** A check that has run longer than a background function can live has crashed; treat it as finished. */
export const STALE_CHECK = "interval '16 minutes'";

export const getWatcher = async (wallet: string) =>
  (await q<WatcherRow>(
    `select *, (checking and coalesce(check_started_at < now() - ${STALE_CHECK}, true)) as stale from watchers where wallet = $1`,
    [wallet],
  ).then((rows) => rows.map((r) => ({ ...r, checking: r.checking && !(r as WatcherRow & { stale: boolean }).stale }))))[0] ?? null;

/** Latest stored run for a wallet, as holdings. */
export async function latestHoldings(wallet: string): Promise<{ runAt: string | null; holdings: Holding[] }> {
  const rows = await q<{ token: string; status: WatchStatus; signals: Holding & { reasons: string[] }; run_at: string }>(
    `select token, status, signals, run_at from watch_checks
     where wallet = $1 and run_at = (select max(run_at) from watch_checks where wallet = $1)`,
    [wallet],
  );
  return { runAt: rows[0]?.run_at ?? null, holdings: rows.map((r) => ({ ...r.signals, address: r.token, status: r.status })).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)) };
}

export async function checkWallet(wallet: string, site: string) {
  await q(`update watchers set checking = true, check_started_at = now(), check_error = null where wallet = $1`, [wallet]);
  try {
    const prev = await latestHoldings(wallet);
    const prevStatus = new Map(prev.holdings.map((h) => [h.address, h.status]));
    const prevReserve = new Map(prev.holdings.map((h) => [h.address, h.signals?.reserveUsd ?? null]));
    const cg = createCoinGecko({ apiKey: process.env.COINGECKO_API_KEY ?? "", perMinute: 120 });
    const holdings = await runWatch(cg, dbCache, wallet, prevReserve);
    const runAt = new Date().toISOString();
    for (const h of holdings)
      await q(`insert into watch_checks (wallet, token, status, signals, run_at, checked_at) values ($1, $2, $3, $4, $5, $5)`, [
        wallet, h.address, h.status, JSON.stringify(h), runAt,
      ]);
    // Alert only when a token we checked before got worse, never on the first run
    const worse = prev.runAt ? holdings.filter((h) => prevStatus.has(h.address) && gotWorse(prevStatus.get(h.address)!, h.status)) : [];
    const w = await getWatcher(wallet);
    if (worse.length && w?.email && w.email_verified) {
      await sendAlertEmail(w.email, worse, `${site}/watch`);
      await q(`update watchers set last_alert_at = now() where wallet = $1`, [wallet]);
    }
    await q(`update watchers set checking = false, last_check_at = now() where wallet = $1`, [wallet]);
    return { holdings: holdings.length, worse: worse.length };
  } catch (e) {
    await q(`update watchers set checking = false, check_error = $2 where wallet = $1`, [wallet, "The check didn't finish. Try again later."]);
    throw e;
  }
}
