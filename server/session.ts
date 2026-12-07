// Session cookie after Sign In With Solana: "<wallet>.<expiry>.<hmac>", signed with SESSION_SECRET.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "ltw_session";
const WEEK_S = 7 * 24 * 3600;

const sign = (payload: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "").update(payload).digest("base64url");

export function makeSession(wallet: string, now = Date.now()) {
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is not set");
  const payload = `${wallet}.${Math.floor(now / 1000) + WEEK_S}`;
  return `${payload}.${sign(payload)}`;
}

export function readSession(value: string | null | undefined, now = Date.now()): string | null {
  if (!value || !process.env.SESSION_SECRET) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [wallet, exp, mac] = parts;
  const expected = Buffer.from(sign(`${wallet}.${exp}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(exp) * 1000 < now) return null;
  return wallet;
}

export function getCookie(req: Request, name: string) {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export const sessionWallet = (req: Request) => readSession(getCookie(req, SESSION_COOKIE));

export function sessionCookie(value: string | null, req: Request) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return value
    ? `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${WEEK_S}${secure}`
    : `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
