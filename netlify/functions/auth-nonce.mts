import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { isSolanaAddress, json } from "../../server/http.ts";
import { siwsMessage } from "../../server/siws.ts";

// POST /api/auth/nonce {wallet} -> the exact message the wallet should sign. Valid for 10 minutes, once.
export default async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (!isSolanaAddress(body.wallet)) return json({ error: "That doesn't look like a Solana address." }, 400);
  const url = new URL(req.url);
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const message = siwsMessage(url.host, url.origin, body.wallet, nonce, new Date().toISOString());
  await q(`delete from auth_nonces where created_at < now() - interval '1 hour'`);
  await q(`insert into auth_nonces (nonce, wallet, message) values ($1, $2, $3)`, [nonce, body.wallet, message]);
  return json({ nonce, message });
};

export const config: Config = { path: "/api/auth/nonce", method: "POST", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };
