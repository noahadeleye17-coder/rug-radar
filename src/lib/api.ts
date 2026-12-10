export type Verdict = "safe" | "caution" | "danger";
export type CheckResult = "pass" | "warn" | "fail" | "unknown";
export type Check = { key: string; label: string; value: unknown; display: string; threshold: string; result: CheckResult; hard?: boolean };

export type FeedItem = {
  id: string; pool: string; token: string; symbol: string; verdict: Verdict; risk_points: number; scored_at: string;
  scoring_version: string; summary: string; reserve_usd: number | null; name: string; dex: string | null; created_at: string | null;
};
export type Feed = { verdicts: FeedItem[]; agent: { last_run: string | null; scored_24h: number; total: number } };

export type Grade = { horizon: "24h" | "7d"; checked_at: string; reserve_change: string | null; price_change: string | null; outcome: "rugged" | "survived" | "mixed"; correct: boolean | null };
export type PoolCall = {
  verdict: {
    id: string; pool: string; token: string; symbol: string; verdict: Verdict; risk_points: number; scored_at: string; scoring_version: string;
    checks: Check[]; inputs: { summary?: string; priceUsd?: number | null }; explanation: string | null; name: string; dex: string | null; pool_created_at: string | null;
  };
  grades: Grade[];
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}). Try again.`);
  return data as T;
}

export type Outcome = "rugged" | "survived" | "mixed";
export type Tally = Record<Outcome, number> & { total: number };
export type HorizonRecord = {
  horizon: "24h" | "7d";
  all: Tally;
  byVerdict: Record<Verdict, Tally>;
  safeMisses: { pool: string; symbol: string | null; scored_at: string }[];
  falseAlarms: number;
};
export type VersionRecord = {
  scoring_version: string; calls: number; awaiting_24h: number; awaiting_7d: number; first_call: string; last_call: string;
  horizons: HorizonRecord[];
};
export type TrackRecord = { last_graded: string | null; versions: VersionRecord[] };

export const getTrackRecord = () => call<TrackRecord>("/api/track-record");
export const getFeed = (verdict?: Verdict | null) => call<Feed>(`/api/verdicts${verdict ? `?verdict=${verdict}` : ""}`);
export const getPool = (address: string) => call<PoolCall>(`/api/pools/${address}`);

// Sign In With Solana session and wallet watch (pages return on Dec 11)
export type WatchStatus = "healthy" | "weakening" | "dying";
export type Holding = { address: string; symbol: string; name: string; valueUsd: number | null; status: WatchStatus; reasons: string[] };
export type WatchState = {
  wallet: string; watching: boolean; email: string | null; emailVerified: boolean; checking: boolean; error: string | null;
  lastCheckAt: string | null; nextCheckAt: string | null; runAt: string | null; holdings: Holding[];
};
export const getSession = () => call<{ wallet: string | null }>("/api/auth/session");
export const signOut = () => call<{ wallet: null }>("/api/auth/session", { method: "DELETE" });
export const getWatch = () => call<WatchState>("/api/watch");
export const watchAction = (action: "enable" | "disable" | "check" | "email", email?: string) =>
  call<WatchState>("/api/watch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, email }) });
