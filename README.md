# Rug Radar

**An agent that checks new Solana pools for rug risk, shows every number it used, and grades its own calls in public.**

Live: **https://rug-radar-murex.vercel.app** · Built for CoinGecko × Superteam **Long Tail** (AI Agents track)

Every 5 minutes the agent finds pools created in the last few hours, runs 13 checks on each one, and publishes a
verdict: **Safe**, **Caution** or **Danger**. 24 hours and 7 days later it looks at the same pool again and records
whether the call held up. Nothing is hidden: each pool page lists every check with its value, its threshold and
the result, so you can check the agent instead of trusting it.

> Not financial advice. A Safe verdict is not a promise and a Danger verdict is not an accusation. It means the
> public numbers look risky.

---

## How it works

```
 Supabase pg_cron (every 5 min)
        │  POST /api/agent
        ▼
 ┌──────────────────────────── one agent run (~8 s) ────────────────────────────┐
 │ 1. Discover   CoinGecko megafilter: newest pools 1–6 h old and 3–6 h old     │
 │               + trending pools (1 h)                                          │
 │ 2. Filter     45 min – 72 h old, $5,000+ liquidity, not already called        │
 │ 3. Gather     token info + top 20 holders (CoinGecko)                         │
 │               mint, freeze, Token-2022, PumpSwap LP state (Solana RPC)        │
 │ 4. Score      13 checks in code → Safe / Caution / Danger                     │
 │ 5. Store      one call per pool, with every input, in Postgres                │
 │ 6. Grade      calls that are 24 h or 7 d old: fetch the pool again, record    │
 │               liquidity, price and volume, sort into rugged/survived/mixed    │
 └──────────────────────────────────────────────────────────────────────────────┘
        │
        ▼
 Vercel: React site + /api/verdicts, /api/pools/:address, /api/track-record, /api/health
```

- **The code decides, not a model.** Every verdict comes from fixed thresholds in
  [`server/score.ts`](server/score.ts). The same inputs always give the same verdict.
- **Calls wait for holder data.** CoinGecko's holder data shows up when a pool is about an hour old, so a pool under
  3 hours old with no holder data is retried on later runs instead of being called blind.
- **Pools aren't people.** Holder concentration leaves out pools, vaults, bonding curves and launchpad escrows.
  These are program-derived addresses: they sit off the ed25519 curve, so nobody holds a key to them
  ([`server/curve.ts`](server/curve.ts)). Without this, many pools would look like one wallet holds 90%+.
- **It can't overspend.** Every CoinGecko call is counted per day. The agent drops to 3 pools a run at 10,000
  calls and stops scoring at 12,000. A run never starts within 4 minutes of the last one, so extra triggers are
  simply skipped.

## The 13 checks (scoring `v2`, from Dec 10)

| # | Check | Source | Pass | Warn | Fail |
|---|---|---|---|---|---|
| 1 | Mint authority | Solana RPC | revoked | – | still set (**hard fail**) |
| 2 | Freeze authority | Solana RPC | revoked | – | still set (**hard fail**) |
| 3 | Token-2022 extensions | Solana RPC | none risky | fee 1–5% or transfer hook | permanent delegate or fee over 5% (**hard fail**) |
| 4 | Honeypot flag | CoinGecko token info | no flag | – | flagged (**hard fail**) |
| 5 | Liquidity | CoinGecko pool | $25,000+ | $10,000–25,000 | under $10,000 |
| 6 | Pool age | CoinGecko pool | 1 hour+ | under 1 hour | – |
| 7 | Volume vs liquidity (24h) | CoinGecko pool | 0.1–10× | 10–40× or under 0.1× | over 40× |
| 8 | Sellers vs buyers (1h) | CoinGecko pool | up to 1.3× | over 1.3× (10+ sellers) | over 2× (20+ sellers) |
| 9 | Buys per buyer (1h) | CoinGecko pool | up to 5 | over 5 (20+ buys) | over 15 (50+ buys) |
| 10 | Top 10 holders' share | CoinGecko top holders | under 30% | 30–50% | over 50% |
| 11 | Largest single holder | CoinGecko top holders | under 8% | 8–15% | over 15% |
| 12 | Developer still holds | CoinGecko token info | under 5% | 5–10% | over 10% |
| 13 | Liquidity can be pulled *(new in v2)* | Solana RPC | under 5% of LP tokens still in circulation (rest burned), or a bonding curve | 5–50% | over 50% (**hard fail**) |

Check 13 reads the PumpSwap pool account and its LP mint straight from the chain. CoinGecko's
`locked_liquidity_percentage` couldn't be used: it reports 0% both for pools whose LP was burned at graduation
and for pools where a wallet still holds every LP token. Bonding-curve launchpads (pump.fun, Meteora DBC, bags.fm,
LaunchLab, letsbonk) have no LP tokens, so they pass. On other exchanges the check shows "not checked" and doesn't
count against the pool.

**Verdict:**

- **Danger:** a hard fail, 2 or more fails, or 1 fail with 2 or more warns.
- **Caution:** 1 fail, 3 or more warns, or any check with no data (except check 13 on exchanges it doesn't cover).
- **Safe:** everything else.

Each version's thresholds are frozen before its calls are graded, and each version is graded separately, so the
track record is never tuned on answers already seen. `v1` (checks 1–12) ran Dec 8–10; `v2` added check 13 on Dec 10.
Every call stores the version it was made with.

## The track record

Each call is checked again at **24 hours** and **7 days**:

| Outcome | Rule |
|---|---|
| **Rugged** | liquidity down 80%+, or price down 90%+, or under $1 traded in 24 h, or the pool is gone |
| **Survived** | liquidity at least half of what it was, and price down less than 50% |
| **Mixed** | anything in between |

A Danger call is right if the pool rugged; a Safe call is right if it survived. Caution isn't graded. The
numbers always sit next to the **base rate**, the share of *all* scored pools that rugged, because "80% of
Danger calls rugged" means nothing if 80% of everything rugs.

Live numbers: [`/api/track-record`](https://rug-radar-murex.vercel.app/api/track-record).

**What the first two days showed.** The base rate is brutal: about 4 in 5 new Solana pools we scored were dead or
drained within 24 hours. Under `v1`, Safe calls rugged about as often as Danger calls, so `v1` does **not** beat
the base rate yet. The misses point at a gap: most Safe pools that rugged lost almost all their liquidity within a
day while their trading numbers still looked healthy, and none of v1's 12 checks looked at whether a pool's
liquidity could be pulled. That's what `v2` adds (check 13), and it's graded on its own from Dec 10. We publish
this rather than hide it: a track record is only worth something if it's allowed to look bad.

## CoinGecko API usage

All market and holder data comes from the [CoinGecko](https://www.coingecko.com/en/api) on-chain (GeckoTerminal)
API. The client is [`server/coingecko.ts`](server/coingecko.ts).

| Endpoint | Used for | Calls per run |
|---|---|---|
| `GET /onchain/pools/megafilter` | Discovery: the newest Solana pools 1–6 h old, and the newest 3–6 h old (so pools put on hold for holder data come back), $5k+ liquidity, 30+ transactions | 2 |
| `GET /onchain/networks/solana/trending_pools` | Discovery: pools trending in the last hour | 1 |
| `GET /onchain/networks/solana/tokens/{address}/info` | Honeypot flag, developer holding %, mint/freeze cross-check | 1 per new pool |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Holder concentration (checks 10–11) | 1 per new pool |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | Grading: liquidity, price and volume 24 h and 7 d later, 30 pools a call | 1 per 30 due |

A typical run makes about 23 calls, so the agent stays around 7,000 a day at most.

## Solana

Mint authority, freeze authority and Token-2022 extensions (transfer fee, transfer hook, permanent delegate) are
read straight from the chain with one `getMultipleAccounts` call (`jsonParsed`) for up to 100 mints
([`server/solana.ts`](server/solana.ts)). For check 13, two more `getMultipleAccounts` calls read each PumpSwap
pool account (LP mint and LP issued, at fixed byte offsets) and then the LP mints' supply. The withdrawable share
is LP still in circulation divided by LP issued: LP that was burned no longer counts. The chain is the source of truth for those three checks; CoinGecko's
values are stored alongside, and any disagreement is logged.

## Stack

- **Site and API:** React 19, Vite, Tailwind v4, Vercel functions ([`api/`](api))
- **Database:** Supabase Postgres ([`db/migrations/`](db/migrations)). Row level security is on for every table
  with no policies, so Supabase's public REST API can't read or write anything. The app connects as the owner.
- **Schedule:** Supabase `pg_cron` + `pg_net` call `/api/agent` every 5 minutes. A GitHub Actions workflow
  ([`.github/workflows/agent.yml`](.github/workflows/agent.yml)) is the backup trigger.

## Run it yourself

```bash
git clone https://github.com/noahadeleye17-coder/rug-radar.git
cd rug-radar
npm install
cp .env.example .env      # then fill in the values below
```

| Variable | What it is |
|---|---|
| `COINGECKO_API_KEY` | A CoinGecko API key with on-chain access (megafilter and top holders need a paid plan) |
| `DATABASE_URL` | Postgres connection string. For Supabase, the transaction pooler string (port 6543) |
| `SOLANA_RPC_URL` | Optional. Defaults to the public mainnet RPC |

Apply the SQL files in [`db/migrations/`](db/migrations) in order (skip `..._agent_schedule.sql` when running
locally), then:

```bash
npm run dev                         # the site, on http://localhost:5173
npx tsx scripts/agent.ts            # one agent run against your database
npx tsx scripts/probe.ts 15         # score 15 live pools without a database
npx tsx scripts/holders.ts <pool>   # a pool's raw top holders, with pools and vaults marked
npm test                            # scoring, grading and track record tests
```

## Project layout

```
api/                 Vercel functions: agent, verdicts, pools/[address], track-record, health
server/score.ts      the 13 checks and the verdict rules (pure, no I/O)
server/grade.ts      24 h / 7 d outcomes (pure)
server/track.ts      track record and base rate (pure)
server/agent.ts      discovery, gathering, storing calls, grading
server/curve.ts      tells wallets from program-derived addresses
server/solana.ts     mint facts and PumpSwap LP state from Solana RPC
server/coingecko.ts  CoinGecko client with rate limiting and retries
src/                 the React site
test/                unit tests, including 25 real pools saved on Dec 7
```

---

Data provided by [CoinGecko](https://www.coingecko.com/en/api). Mint and freeze authority read from Solana.
