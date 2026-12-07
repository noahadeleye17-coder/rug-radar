import bs58 from "bs58";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

/** A Solana address is base58 that decodes to exactly 32 bytes. */
export function isSolanaAddress(s: unknown): s is string {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  try {
    return bs58.decode(s).length === 32;
  } catch {
    return false;
  }
}

export const newSlug = () => {
  const abc = "abcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
};

/** Shared secret for function-to-function calls (background jobs). */
export const internalSecret = () => process.env.SESSION_SECRET ?? "";
export const isInternal = (req: Request) => !!internalSecret() && req.headers.get("x-internal") === internalSecret();

export async function triggerBackground(req: Request | string, path: string, body: unknown) {
  const origin = typeof req === "string" ? req : new URL(req.url).origin;
  const res = await fetch(new URL(path, origin), {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal": internalSecret() },
    body: JSON.stringify(body),
    // don't follow redirects: a login wall in front of the site would otherwise look like success
    redirect: "manual",
  });
  // background functions always answer 202; anything else (a login page, a 404) means the job never started
  if (res.status !== 202) throw new Error(`Background trigger for ${path} failed: got ${res.status}, expected 202`);
}

export const shortWallet = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;
