import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { sendVerifyEmail } from "../../server/email.ts";
import { json, triggerBackground } from "../../server/http.ts";
import { sessionWallet } from "../../server/session.ts";
import { getWatcher, latestHoldings } from "../../server/watch-db.ts";

const DAY_MS = 24 * 3600_000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;

async function state(wallet: string) {
  const w = await getWatcher(wallet);
  const { runAt, holdings } = await latestHoldings(wallet);
  const manual = w?.last_manual_check_at ? new Date(w.last_manual_check_at).getTime() : 0;
  return {
    wallet,
    watching: !!w?.enabled,
    email: w?.email ?? null,
    emailVerified: !!w?.email_verified,
    checking: !!w?.checking,
    error: w?.check_error ?? null,
    lastCheckAt: w?.last_check_at ?? null,
    nextCheckAt: manual ? new Date(manual + DAY_MS).toISOString() : null,
    runAt,
    holdings,
  };
}

// GET /api/watch -> your Watch. POST {action: "enable" | "disable" | "check" | "email", email?}
export default async (req: Request) => {
  const wallet = sessionWallet(req);
  if (!wallet) return json({ error: "Sign in with your wallet first." }, 401);
  if (req.method === "GET") return json(await state(wallet));

  const body = await req.json().catch(() => ({}));
  const site = process.env.URL && !new URL(req.url).hostname.includes("localhost") ? process.env.URL : new URL(req.url).origin;

  if (body.action === "enable") {
    await q(`insert into watchers (wallet, enabled) values ($1, true) on conflict (wallet) do update set enabled = true`, [wallet]);
    // first check is free; after that, "check now" is once a day
    const fresh = await getWatcher(wallet);
    if (!fresh?.last_check_at && !fresh?.checking) {
      await q(`update watchers set checking = true, check_started_at = now() where wallet = $1`, [wallet]);
      await triggerBackground(req, "/api/internal/watch", { wallet });
    }
    return json(await state(wallet));
  }

  const w = await getWatcher(wallet);
  if (!w) return json({ error: "Turn on Watch first." }, 400);

  if (body.action === "disable") {
    await q(`update watchers set enabled = false where wallet = $1`, [wallet]);
    return json(await state(wallet));
  }

  if (body.action === "check") {
    if (w.checking) return json({ error: "A check is already running." }, 409);
    const last = w.last_manual_check_at ? new Date(w.last_manual_check_at).getTime() : 0;
    if (Date.now() - last < DAY_MS) return json({ error: "You can check once a day. The weekly check still runs on its own." }, 429);
    await q(`update watchers set checking = true, check_started_at = now(), last_manual_check_at = now() where wallet = $1`, [wallet]);
    await triggerBackground(req, "/api/internal/watch", { wallet });
    return json(await state(wallet));
  }

  if (body.action === "email") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL.test(email)) return json({ error: "That email address doesn't look right." }, 400);
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await q(`update watchers set email = $2, email_verified = false, verify_token = $3 where wallet = $1`, [wallet, email, token]);
    try {
      await sendVerifyEmail(email, `${site}/api/watch/verify?token=${token}`);
    } catch (e) {
      console.log("verify email failed:", (e as Error).message);
      return json({ error: "We couldn't send the email right now. Try again later." }, 502);
    }
    return json(await state(wallet));
  }

  return json({ error: "Unknown action." }, 400);
};

export const config: Config = { path: "/api/watch", method: ["GET", "POST"], rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] } };
