import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";
import { isSolanaAddress, json } from "../../server/http.ts";
import { makeSession, sessionCookie } from "../../server/session.ts";
import { verifySignature } from "../../server/siws.ts";

// POST /api/auth/verify {wallet, nonce, signature} -> sets the session cookie if the signature is good.
export default async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (!isSolanaAddress(body.wallet) || typeof body.nonce !== "string" || typeof body.signature !== "string")
    return json({ error: "Missing sign-in details." }, 400);
  // single use: the row is deleted whether or not the signature checks out
  const [row] = await q<{ message: string }>(
    `delete from auth_nonces where nonce = $1 and wallet = $2 and created_at > now() - interval '10 minutes' returning message`,
    [body.nonce, body.wallet],
  );
  if (!row?.message) return json({ error: "That sign-in request expired. Try again." }, 400);
  if (!verifySignature(body.wallet, row.message, body.signature)) return json({ error: "The signature didn't match this wallet." }, 401);
  return json({ wallet: body.wallet }, 200, { "set-cookie": sessionCookie(makeSession(body.wallet), req) });
};

export const config: Config = { path: "/api/auth/verify", method: "POST", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };
