// Typed CoinGecko Pro API client (onchain endpoints).
// Docs: https://docs.coingecko.com/reference/endpoint-overview

const BASE = "https://pro-api.coingecko.com/api/v3";
export const NETWORK = "solana";

export class CoinGeckoError extends Error {
  status: number;
  path: string;
  constructor(status: number, path: string, body: string) {
    super(`CoinGecko ${status} on ${path}: ${body.slice(0, 300)}`);
    this.status = status;
    this.path = path;
  }
}

type Query = Record<string, string | number | boolean | undefined>;

export interface ClientOptions {
  apiKey: string;
  /** Max requests per minute. Analyst plan allows 500 (confirmed via GET /key); stay a little under it. */
  perMinute?: number;
}

export function createCoinGecko({ apiKey, perMinute = 450 }: ClientOptions) {
  if (!apiKey) throw new Error("COINGECKO_API_KEY is missing");
  const minGapMs = 60_000 / perMinute;
  let nextSlot = 0;
  const stats = { calls: 0, errors: 0, byPath: {} as Record<string, number> };

  async function waitTurn() {
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + minGapMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }

  async function get<T>(path: string, query: Query = {}, attempt = 0): Promise<T> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
    await waitTurn();
    stats.calls++;
    const label = path.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, ":addr");
    stats.byPath[label] = (stats.byPath[label] ?? 0) + 1;
    let res: Response;
    try {
      res = await fetch(url, { headers: { accept: "application/json", "x-cg-pro-api-key": apiKey } });
    } catch (e) {
      // network blip ("fetch failed"): retry with backoff
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        return get<T>(path, query, attempt + 1);
      }
      stats.errors++;
      throw e;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      return get<T>(path, query, attempt + 1);
    }
    if (!res.ok) {
      stats.errors++;
      throw new CoinGeckoError(res.status, path, await res.text());
    }
    return (await res.json()) as T;
  }

  return {
    stats,
    get,
    keyUsage: () => get<unknown>("/key"),

    walletBalances: (wallet: string, page = 1) =>
      get<WalletBalancesResponse>(`/onchain/wallets/${wallet}/balances`, { networks: NETWORK, per_page: 100, page }),

    tokenInfo: (address: string) =>
      get<JsonApiOne<TokenInfo>>(`/onchain/networks/${NETWORK}/tokens/${address}/info`),

    /** Largest holders. The list includes pool and exchange accounts; the scorer removes them. */
    topHolders: (address: string, holders = 20) =>
      get<TopHoldersResponse>(`/onchain/networks/${NETWORK}/tokens/${address}/top_holders`, { holders }),

    /** Trending pools; duration is 5m, 1h, 6h or 24h. */
    trendingPools: (duration: "5m" | "1h" | "6h" | "24h" = "1h", page = 1) =>
      get<JsonApiList<PoolAttributes>>(`/onchain/networks/${NETWORK}/trending_pools`, { duration, page, include: "base_token,quote_token,dex" }),

    /** Up to 30 pools per call. */
    poolsMulti: (addresses: string[]) =>
      get<JsonApiList<PoolAttributes>>(`/onchain/networks/${NETWORK}/pools/multi/${addresses.join(",")}`, { include: "base_token,quote_token,dex" }),

    tokenPools: (address: string) =>
      get<JsonApiList<PoolAttributes>>(`/onchain/networks/${NETWORK}/tokens/${address}/pools`, {
        include_inactive_source: true,
      }),

    poolOhlcv: (pool: string, timeframe: "day" | "hour", opts: { before?: number; limit?: number; aggregate?: number } = {}) =>
      get<OhlcvResponse>(`/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/${timeframe}`, {
        before_timestamp: opts.before,
        limit: opts.limit ?? 1000,
        aggregate: opts.aggregate,
        currency: "usd",
      }),

    megafilter: (query: Query) => get<JsonApiList<PoolAttributes>>(`/onchain/pools/megafilter`, query),

    newPools: (page = 1) =>
      get<JsonApiList<PoolAttributes>>(`/onchain/networks/${NETWORK}/new_pools`, { page, include: "base_token,quote_token,dex" }),

  };
}

export type CoinGecko = ReturnType<typeof createCoinGecko>;

// ---- Response types (only the fields we use; everything else is kept loosely typed) ----

export interface JsonApiList<A> {
  data: { id: string; type: string; attributes: A; relationships?: Record<string, { data: { id: string; type: string } | null }> }[];
  included?: { id: string; type: string; attributes: Record<string, unknown> }[];
  meta?: Record<string, unknown>;
}
export interface JsonApiOne<A> {
  data: { id: string; type: string; attributes: A };
}

export interface Balance {
  address: string;
  token_type: string;
  name: string;
  symbol: string;
  balance: string;
  price_usd: number | string | null;
  value_usd: number | string | null;
  total_reserve_in_usd: number | string | null;
}
export interface WalletBalancesResponse {
  data: { attributes: { total_value_usd: number | string; total_holdings: number; balances: Balance[] } };
}

export interface TokenAttributes {
  address: string;
  name: string;
  symbol: string;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
  volume_usd?: { h24?: string | null };
  last_trade_timestamp?: string | number | null;
  launchpad_details?: {
    graduation_percentage?: number | null;
    completed?: boolean | null;
    completed_at?: string | null;
    migrated_destination_pool_address?: string | null;
  } | null;
}

export interface TxCounts {
  buys: number;
  sells: number;
  buyers?: number;
  sellers?: number;
  unique_traders?: number;
}
export interface PoolAttributes {
  address: string;
  name: string;
  pool_created_at: string;
  reserve_in_usd: string | null;
  base_token_price_usd?: string | null;
  fdv_usd?: string | null;
  market_cap_usd?: string | null;
  price_change_percentage?: Record<string, string | null>;
  volume_usd?: Record<string, string | null>;
  transactions?: Record<string, TxCounts>;
}

export interface TokenInfo {
  address: string;
  name: string;
  symbol: string;
  /** "yes" / "no" as strings in practice */
  mint_authority: string | null;
  freeze_authority: string | null;
  is_honeypot: string | boolean | null;
  developer_address?: string | null;
  developer_holding_percentage: string | number | null;
  gt_score: number | null;
  holders: {
    count: number | null;
    distribution_percentage: { top_10: string; "11_20": string; "21_40": string; rest: string } | null;
    last_updated: string | null;
  } | null;
}

export interface TopHolder {
  rank: number;
  address: string;
  label: string | null;
  amount: string;
  percentage: string | number;
  value: string | null;
}
export interface TopHoldersResponse {
  data: { id: string; type: string; attributes: { last_updated_at: string; holders: TopHolder[] } } | [];
}

export interface OhlcvResponse {
  data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } };
}

export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
