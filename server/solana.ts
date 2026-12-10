// Reads accounts straight from Solana RPC: mint authority, freeze authority, Token-2022 extensions, and
// PumpSwap LP state. One getMultipleAccounts call covers up to 100 accounts. No CoinGecko credits used.

import bs58 from "bs58";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export function rpcUrl() {
  if (process.env.SOLANA_RPC_URL) return process.env.SOLANA_RPC_URL;
  if (process.env.HELIUS_API_KEY) return `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
  return "https://api.mainnet-beta.solana.com";
}

export interface MintFacts {
  mint: string;
  program: "token" | "token-2022" | "other";
  mintAuthority: string | null;
  freezeAuthority: string | null;
  /** Token-2022 only */
  transferFeeBps: number | null;
  permanentDelegate: string | null;
  transferHook: string | null;
}

interface ParsedExtension {
  extension: string;
  state?: Record<string, unknown>;
}

/** Pure: turns one jsonParsed account into MintFacts. Exported for tests. */
export function parseMint(mint: string, account: unknown): MintFacts | null {
  const acc = account as { owner?: string; data?: { parsed?: { type?: string; info?: Record<string, unknown> } } } | null;
  const info = acc?.data?.parsed?.type === "mint" ? acc.data.parsed.info : null;
  if (!acc || !info) return null;
  const exts = (info.extensions as ParsedExtension[] | undefined) ?? [];
  const ext = (name: string) => exts.find((e) => e.extension === name)?.state;
  const fee = ext("transferFeeConfig") as { newerTransferFee?: { transferFeeBasisPoints?: number }; olderTransferFee?: { transferFeeBasisPoints?: number } } | undefined;
  const feeBps = fee ? Math.max(fee.newerTransferFee?.transferFeeBasisPoints ?? 0, fee.olderTransferFee?.transferFeeBasisPoints ?? 0) : null;
  const hook = ext("transferHook") as { programId?: string | null } | undefined;
  const delegate = ext("permanentDelegate") as { delegate?: string | null } | undefined;
  return {
    mint,
    program: acc.owner === TOKEN_PROGRAM ? "token" : acc.owner === TOKEN_2022_PROGRAM ? "token-2022" : "other",
    mintAuthority: (info.mintAuthority as string | null | undefined) ?? null,
    freezeAuthority: (info.freezeAuthority as string | null | undefined) ?? null,
    transferFeeBps: feeBps,
    permanentDelegate: delegate?.delegate ?? null,
    transferHook: hook?.programId ?? null,
  };
}

/** getMultipleAccounts for up to 100 addresses per call, with retries on 429 and 5xx. Missing accounts are null. */
async function getAccounts(addresses: string[], encoding: "jsonParsed" | "base64", url: string): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    for (let attempt = 0; ; ) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [batch, { encoding, commitment: "confirmed" }] }),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * ++attempt));
        continue;
      }
      if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
      const body = (await res.json()) as { result?: { value: unknown[] }; error?: { message: string } };
      if (body.error) throw new Error(`Solana RPC error: ${body.error.message}`);
      out.push(...(body.result?.value ?? batch.map(() => null)));
      break;
    }
  }
  return out;
}

/** Mint facts for up to 100 mints per RPC call. Missing or unparsable accounts are left out of the map. */
export async function getMintFacts(mints: string[], url = rpcUrl()): Promise<Map<string, MintFacts>> {
  const out = new Map<string, MintFacts>();
  const accounts = await getAccounts(mints, "jsonParsed", url);
  accounts.forEach((acc, j) => {
    const facts = parseMint(mints[j], acc);
    if (facts) out.set(mints[j], facts);
  });
  return out;
}

// ---------- LP tokens: can the liquidity be pulled? ----------

export const PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";

export interface LpFacts {
  lpMint: string;
  /** LP the AMM has issued and not had back through a withdrawal. Burning LP doesn't lower this. */
  lpIssued: string;
  /** LP tokens that still exist (the LP mint's supply). Whoever holds them can withdraw that share of the pool. */
  lpCirculating: string;
  /** lpCirculating as a share of lpIssued, 0–100 */
  withdrawablePct: number | null;
  creator: string;
}

/**
 * Pure: reads a PumpSwap pool account (base64). Layout checked on Dec 10 against live pools: 8-byte discriminator,
 * pool_bump (1), index (2), creator (32) at 11, base_mint at 43, quote_mint at 75, lp_mint at 107,
 * the two pool token accounts at 139 and 171, lp_supply (u64) at 203.
 */
export function parsePumpSwapPool(account: unknown): { lpMint: string; lpIssued: bigint; creator: string } | null {
  const acc = account as { owner?: string; data?: [string, string] } | null;
  if (!acc || acc.owner !== PUMPSWAP_PROGRAM || !acc.data) return null;
  const d = Buffer.from(acc.data[0], "base64");
  if (d.length < 211) return null;
  return { creator: bs58.encode(d.subarray(11, 43)), lpMint: bs58.encode(d.subarray(107, 139)), lpIssued: d.readBigUInt64LE(203) };
}

/** Pure: the withdrawable share, from LP issued by the pool and LP still in circulation. */
export function withdrawablePct(lpIssued: bigint, lpCirculating: bigint): number | null {
  if (lpIssued <= 0n) return null;
  const pct = Number((lpCirculating * 1_000_000n) / lpIssued) / 10_000;
  return Math.min(100, pct);
}

/** LP facts for PumpSwap pools: two getMultipleAccounts calls (the pools, then their LP mints). */
export async function getLpFacts(pools: string[], url = rpcUrl()): Promise<Map<string, LpFacts>> {
  const out = new Map<string, LpFacts>();
  if (!pools.length) return out;
  const parsed = (await getAccounts(pools, "base64", url)).map(parsePumpSwapPool);
  const found = pools.map((pool, i) => ({ pool, p: parsed[i] })).filter((x): x is { pool: string; p: NonNullable<typeof x.p> } => !!x.p);
  const mints = await getAccounts(found.map((x) => x.p.lpMint), "jsonParsed", url);
  found.forEach(({ pool, p }, i) => {
    const supply = (mints[i] as { data?: { parsed?: { info?: { supply?: string } } } } | null)?.data?.parsed?.info?.supply;
    if (supply === undefined) return;
    const circulating = BigInt(supply);
    out.set(pool, {
      lpMint: p.lpMint, creator: p.creator, lpIssued: p.lpIssued.toString(), lpCirculating: circulating.toString(),
      withdrawablePct: withdrawablePct(p.lpIssued, circulating),
    });
  });
  return out;
}
