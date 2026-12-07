// Reads mint accounts straight from Solana RPC: mint authority, freeze authority and Token-2022 extensions.
// One getMultipleAccounts call covers up to 100 mints. No CoinGecko credits used.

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

/** Mint facts for up to 100 mints per RPC call. Missing or unparsable accounts are left out of the map. */
export async function getMintFacts(mints: string[], url = rpcUrl()): Promise<Map<string, MintFacts>> {
  const out = new Map<string, MintFacts>();
  for (let i = 0; i < mints.length; i += 100) {
    const batch = mints.slice(i, i + 100);
    let attempt = 0;
    for (;;) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [batch, { encoding: "jsonParsed", commitment: "confirmed" }] }),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * ++attempt));
        continue;
      }
      if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
      const body = (await res.json()) as { result?: { value: unknown[] }; error?: { message: string } };
      if (body.error) throw new Error(`Solana RPC error: ${body.error.message}`);
      body.result?.value.forEach((acc, j) => {
        const facts = parseMint(batch[j], acc);
        if (facts) out.set(batch[j], facts);
      });
      break;
    }
  }
  return out;
}
