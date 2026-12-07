import type { Config } from "@netlify/functions";
import { json } from "../../server/http.ts";
import { sessionCookie, sessionWallet } from "../../server/session.ts";

// GET /api/auth/session -> {wallet | null}. DELETE signs out.
export default async (req: Request) => {
  if (req.method === "DELETE") return json({ wallet: null }, 200, { "set-cookie": sessionCookie(null, req) });
  return json({ wallet: sessionWallet(req) });
};

export const config: Config = { path: "/api/auth/session", method: ["GET", "DELETE"] };
