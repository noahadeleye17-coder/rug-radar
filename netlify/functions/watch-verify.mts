import type { Config } from "@netlify/functions";
import { q } from "../../server/db.ts";

// GET /api/watch/verify?token= -> confirms the email from the link we sent, then back to the Watch page.
export default async (req: Request) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const ok = /^[a-f0-9]{48}$/.test(token)
    ? (await q(`update watchers set email_verified = true, verify_token = null where verify_token = $1 returning wallet`, [token])).length > 0
    : false;
  return Response.redirect(new URL(`/watch?email=${ok ? "confirmed" : "expired"}`, url.origin), 302);
};

export const config: Config = { path: "/api/watch/verify", method: "GET" };
