# Rug Radar: plan

An AI agent that watches new Solana pools and warns traders before they buy a rug. Every few minutes it
pulls new and trending Solana pools from CoinGecko, scores each one in code, and writes a plain-English
verdict that shows every number it used. It keeps every call it makes and grades itself 24 hours and
7 days later, so anyone can see how often it was right.

Entry: CoinGecko × Superteam **Long Tail**, AI Agents track. Build Dec 7 to 15. Submissions close
Dec 16, 12:59am WAT (Dec 15, 23:59 UTC).

---

> **Hosting changed on Dec 8.** The Netlify account ran out of Free plan credits on Dec 7 (resets Dec 24, after the
> deadline), so Rug Radar moved: **Supabase** Postgres for the database (`db/migrations/`, row level security on every
> table), **GitHub Actions** running `scripts/agent.ts` every 5 minutes, and **Vercel** for the site and the `api/`
> routes. Netlify mentions below are historical. The AI explanation now needs its own `ANTHROPIC_API_KEY`, since the
> Netlify AI Gateway is gone. Wallet watch and sign-in endpoints get re-added on Vercel on Dec 11.

## 1. What we checked before writing this (live API, Dec 6)

These numbers come from real calls with our key, not from the docs.

- **Plan limits (`GET /key`):** 500 calls a minute, **500,000 calls a month**. 1,402 used so far in December.
  **The key is shared with Long Tail Wrapped**, which is still live.
- **`/onchain/networks/solana/new_pools`:** 20 pools a page. Ten pages covered only **7 minutes**, which works
  out to roughly 1,700 new Solana pools an hour, almost all pump.fun. We can't score every new pool and
  shouldn't: most never get a second buyer.
- **`/onchain/pools/megafilter`:** filters by age, liquidity, volume and transaction count, 20 a page. With
  1 to 48 hours old, at least $10k liquidity and at least $10k volume, it returned at least 300 pools (15 full pages).
  That's the pool of candidates worth scoring.
- **`/onchain/networks/solana/tokens/{token}/info`:** returns `mint_authority`, `freeze_authority`, `is_honeypot`,
  `developer_holding_percentage`, `gt_score` and `holders` (count plus top 10 / 11–20 / 21–40 / rest percentages).
  **Holder data is `null` on a 10-minute-old token** and filled in on older ones.
- **`/onchain/networks/solana/tokens/{token}/top_holders`:** works on our plan. It gives rank, address, label,
  amount and percentage. **The top holder list includes pool and exchange accounts.** RAY shows 82% in the
  top 10 because of that, so we must remove pool accounts before judging concentration.
- **`trending_pools`, `pools/multi` (several pools per call), `pools/{pool}/trades` and `holders_chart`** all work.

---

## 2. What we reuse from Long Tail Wrapped

| Keep | File(s) | Changes needed |
|---|---|---|
| CoinGecko client: rate pacing, retries, call stats | `server/coingecko.ts` | Add `trendingPools`, `poolsMulti`, `topHolders` and a typed `tokenInfo`. Add a daily call counter written to the DB (see the budget section). |
| DB layer: `q()`, the `token_cache` cache | `server/db.ts` | Keep `q` and `dbCache`. Drop the wrap and job helpers. |
| HTTP helpers: `json`, `isSolanaAddress`, `triggerBackground`, `isInternal` | `server/http.ts` | None. |
| Sign In With Solana | `server/siws.ts`, `server/session.ts`, `auth-*.mts`, `src/lib/wallet.ts`, `test/auth.test.ts` | Change the message wording to "Rug Radar". |
| Survival Watch | `server/watch.ts`, `server/watch-score.ts`, `server/watch-db.ts`, `watch*.mts`, `server/email.ts`, `src/pages/Watch.tsx` | Becomes "watch my wallet". Score each held token with the new rug scorer, not the old health scorer. Alert when one turns Danger. |
| Pool signals | `candleSignals` in `server/watch.ts`, `fetchCandles` in `server/scan.ts` | Reused for price change in grading and on the pool page. |
| Market benchmark | `server/benchmark.ts`, `benchmark-*.mts` | Repurposed as the **base rate**: what share of all scored pools rug anyway. The track record needs it to be honest. |
| AI writer pattern | `server/story.ts` | Same AI Gateway call: Haiku, low effort, JSON schema output, check for `end_turn`, template fallback. The prompt and output change completely, and we add a number checker (section 5). |
| `MAJORS`, `safeName` (slur masking) | `server/stats.ts` | Move both into a small `server/tokens.ts`. Delete the rest of the file. |
| Background plus scheduled function pattern, 16-minute stale-job rule | `scan-background.mts`, `watch-run-background.mts`, `watch-weekly.mts` | Same pattern for the agent loop. |
| Health endpoint | `health.mts` | Add the agent's last run time, today's call count and verdicts per hour. |
| Screenshot script | `scripts/screenshots.mjs` | None. |
| UI basics | `src/index.css` tokens, `Nav`, `explain.ts` pattern, Tailwind setup | New look (see 9). The "What does this mean?" buttons stay. |
| Migrations folder, `netlify.toml`, tsconfigs, vitest, oxlint | | Rename the package to `rug-radar`. |

## 3. What we delete

- **Wrapped slides and pages:** `src/components/Slides.tsx`, `src/pages/WrapPage.tsx`, `src/pages/Leaderboard.tsx`, and the Wrapped half of `src/pages/Home.tsx`.
- **Share cards:** `src/lib/shareCard.ts`, `wrap-card.mts` and the Blobs use (Blink icons are drawn on the server instead, see 8).
- **Wrap API:** `wraps-create`, `wraps-get`, `wrap-public`, `wrap-page`, `wrap-settings`, `wrap-story`, `leaderboard`, `scan-background`.
- **Year-in-review logic:** `server/scan.ts` (except `fetchCandles`), `server/stats.ts` (except `MAJORS`/`safeName`), `server/story.ts` captions, `test/stats.test.ts`, `test/fixtures/wallet-small.json`.
- **Scripts:** `scripts/spike.ts`, `find-wallets.ts`, `make-fixtures.ts`. A new `scripts/probe.ts` replaces them, for scoring one pool from the command line.
- **Docs and copy:** `docs/SUBMISSION.md`, `docs/screenshots/*`, the README, all "Wrapped", "2026", "paper hands" and "graveyard" copy, `src/assets/hero.png`, `react.svg`, `vite.svg`.
- **Felt mascots** (`Mascot.tsx`): drop them. They belong to the other entry, and Rug Radar should look like a different product, not a reskin.
- **Migrations:** start a **fresh migration set** for the new database (Rug Radar is a new Netlify site with its own database). Copy only the tables we keep: `token_cache`, `auth_nonces`, `watchers`, `watch_checks`, `benchmarks`.

---

## 4. Scoring

Everything here is computed in `server/score.ts`, a pure function with unit tests. Each check returns
`pass`, `warn`, `fail` or `unknown`, together with the exact value and threshold it used. The verdict
is built from those results and nothing else.

### Which pools get scored

- Candidates come from megafilter (`networks=solana`, `pool_created_hour_min=1`, `pool_created_hour_max=6`, `reserve_in_usd_min=5000`,
  `tx_count_min=30`, newest first, 2 pages) plus `trending_pools?duration=1h` (1 page).
- Only pools **45 minutes to 72 hours old** are scored. *(Changed Dec 7 after the live spot-check: CoinGecko holder data
  only appears at about an hour old, so younger pools all came out Caution; and trending pools of long-established
  tokens like pippin were being judged as if new.)*
- If holder data is still missing on a pool under 3 hours old, the call waits for a later run instead of being made
  without it.
- Majors (SOL, USDC, USDT, JUP and the like) and pools we've already scored are skipped.
- At most **10 new pools per run**, newest first.
- Each pool gets **one graded call**: the first verdict. Later re-scores only happen for wallet watch and
  never replace the graded call.

### The checks and thresholds

| # | Check | Source | Pass | Warn | Fail |
|---|---|---|---|---|---|
| 1 | **Mint authority** (can someone print more?) | Solana RPC: `getMultipleAccounts` on the mint, `jsonParsed` | revoked | – | **still set: hard fail** |
| 2 | **Freeze authority** (can someone freeze your tokens?) | Solana RPC, same call | revoked | – | **still set: hard fail** |
| 3 | **Token-2022 extensions** | Solana RPC, same call | none risky | transfer fee 1–5%, transfer hook | **permanent delegate, or transfer fee over 5%: hard fail** |
| 4 | **Honeypot flag** | CoinGecko token info `is_honeypot` | `no` / unknown | – | **`yes`: hard fail** |
| 5 | **Liquidity depth** | pool `reserve_in_usd` | ≥ $25,000 | $10,000–25,000 | < $10,000 |
| 6 | **Pool age** | `pool_created_at` | ≥ 1 h | < 1 h | – *(changed Dec 7: being young is a warning sign, not evidence)* |
| 7 | **Volume vs liquidity** (24h volume ÷ liquidity; very high means wash trading or a pump) | pool `volume_usd.h24`, `reserve_in_usd` | 0.1–10× | 10–40× or < 0.1× | > 40× |
| 8 | **Sellers vs buyers**, last hour, unique wallets | pool `transactions.h1.sellers/buyers` | sellers ≤ 1.3 × buyers | 1.3–2× | > 2×, with at least 20 sellers |
| 9 | **Fake activity** (many buys from few wallets) | `transactions.h1` | buys ÷ unique buyers ≤ 5 | 5–15 | > 15, with at least 50 buys |
| 10 | **Top 10 holders' share**, after removing pool, bonding-curve, burn and labelled exchange accounts | CoinGecko `top_holders` | < 30% | 30–50% | > 50% |
| 11 | **Largest single holder**, after the same removals | `top_holders` | < 8% | 8–15% | > 15% |
| 12 | **Developer still holds** | token info `developer_holding_percentage` | < 5% | 5–10% | > 10% |

Mint and freeze authority are read from **Solana RPC**, since that is the source of truth. CoinGecko's `mint_authority` and
`freeze_authority` are stored as a cross-check and logged if the two ever disagree.

### How results combine

- **Danger:** any hard fail (checks 1–4), **or** 2 or more fails, **or** 1 fail plus 2 or more warns.
- **Caution:** 1 fail, **or** 3 or more warns, **or** holder data (checks 10–11) unknown. A pool can't be
  called Safe while its holder data is missing, and that's common in a token's first hour.
- **Safe:** no fails, 2 or fewer warns, and all checks known.
- **Risk points**, for sorting the feed only: fail = 3, warn = 1, unknown = 1, hard fail = 10.

Every verdict stores `scoring_version` (starting at `v1`). **The thresholds are frozen when graded calls
start (end of Dec 8).** If we change them later, that's `v2`, and the track record shows each version
separately. Otherwise we'd be tuning on answers we've already seen.

**Frozen Dec 8 as `v1`.** Every threshold above is now fixed; any change becomes `v2` and is shown separately.
Two fixes on Dec 8 changed which data goes into the checks, not the thresholds, and both landed before the first
call in the Supabase database:
- Holders whose address is off the ed25519 curve (program-derived addresses: pools, vaults, bonding curves,
  launchpad escrows) are left out of checks 10–11. Nobody holds a key to them, so they aren't a person's holdings.
- Pools under $5,000 of liquidity are never scored, whichever list they came from. One drained trending pool was
  called before this; `/api/track-record` leaves out calls under the floor so it can't count as a free hit.

**`v2` from Dec 10.** v1's first ~1,000 24-hour grades: base rate 80% rugged, Danger 86%, Safe 87%, so v1 didn't
beat the base rate. Most Safe misses on PumpSwap lost nearly all their liquidity. Check 13 asks whether the
liquidity can be pulled: the share of a PumpSwap pool's LP still in circulation (pool account + LP mint supply via
RPC). Pass under 5%, warn 5–50%, hard fail over 50%. Bonding curves pass, other exchanges show "not checked" and
don't count. Thresholds were set from how LP works, not tuned on graded outcomes. CoinGecko's
`locked_liquidity_percentage` was rejected: it reads 0% for burned LP too.

**Checked Dec 7:** pump.fun and PumpSwap pools appear in `top_holders` as the pool address labelled "LP"; Raydium and
Meteora vaults appear under the program's pool authority, unlabelled. Both are removed (`POOL_AUTHORITIES` in `server/score.ts`).
Bonding-curve `reserve_in_usd` is real money in the curve, so check 5 applies to all pools.

Originally open questions for day 1: how pump.fun bonding-curve pools show up in `top_holders`
(the bonding-curve account must be removed), and whether `reserve_in_usd` on bonding curves is meaningful
enough for check 5. If it isn't, bonding-curve pools skip check 5 and the verdict says so.

---

## 5. The AI part, and how it is kept honest

- **The agent decides nothing.** The code picks the pools, computes the numbers and sets the verdict. Claude
  Haiku (through Netlify AI Gateway, the same call pattern as Wrapped) gets the verdict and the list of checks,
  each with its value, threshold and result. It writes a short explanation: what it means, which 2 or 3 numbers
  matter most, and what to look at before buying. It never says "buy" or "sell".
- **Number checker:** every number in the AI's text (digits, %, $, ×) must match a value in the checks it was
  given, after normal formatting. If any doesn't, we throw the text away and use the template explanation, and
  log why. This is unit-tested with made-up numbers.
- **Every number is on screen:** the pool page always shows the full check table under the explanation, so a
  reader can check the AI against the data.
- **Cost control:** explanations are written **on first view** of a pool page or Blink and then saved. The feed
  uses template one-liners. The AI route is rate-limited. Danger calls also get an explanation written
  straight away, because those are the ones people share.

---

## 6. The agent loop and the call budget

Two functions, the same pattern as Wrapped:

- `agent-tick` is a scheduled function that runs **every 5 minutes**. It only triggers the background function,
  because scheduled functions are limited to 30 seconds.
- `agent-run-background` (up to 15 minutes) does discovery, scoring, grading and wallet-watch alerts. A lock
  row with the 16-minute stale rule stops two runs overlapping.

### Why 5 minutes: the maths

The limit that matters is the **monthly** 500,000 credits. The per-minute limit (500) allows 720,000
calls a day, so it never binds.

```
Monthly credits                                      500,000
Already used in December                              ~1,400
Kept back for Long Tail Wrapped (live, judges)       ~60,000
Kept back for development and testing                ~40,000
Left for the Rug Radar agent, Dec 7–31 (25 days)    ~300,000  →  12,000 calls a day at most
```

Calls in one run, worst case:

```
Discovery: megafilter 2 pages + trending 1 page            3
Scoring: 10 new pools × (token info + top_holders)        20
Grading: 24h and 7d re-checks, pools/multi, 30 per call    2
                                                          ---
                                                           25 calls a run (5% of one minute's limit)
```

| Interval | Runs a day | Worst case a day | Fits in 12,000? |
|---|---|---|---|
| 2 min | 720 | 18,000 | no |
| 3 min | 480 | 12,000 | no room for wallet watch |
| **5 min** | **288** | **7,200** | **yes**, with ~4,800 a day left for wallet watch and AI page views |
| 10 min | 144 | 3,600 | yes, but warnings arrive slower |

The real number will be lower than the worst case: on a quiet run most of the 10 scoring slots are empty.
**Safety net:** every CoinGecko call adds to an `api_usage (day, source, calls)` row. Once the agent passes
10,000 calls in a day, it switches to scoring 3 pools a run. At 12,000 it stops scoring until midnight UTC,
and grading still runs. The health page shows the count.

Solana RPC calls (mint and freeze authority) don't use CoinGecko credits: one `getMultipleAccounts` call per
run for up to 100 mints. We use Helius if `HELIUS_API_KEY` is set, otherwise the public mainnet RPC.

---

## 7. Track record

### Stored for every call

`verdicts`: pool, token, scored time, `scoring_version`, verdict, risk points, the full check list with
values and thresholds, the raw inputs, and the explanation.

### Re-checked at 24 hours and 7 days

The grader runs inside each agent run and picks up calls that are due. Pools are batched into `pools/multi`
calls, 30 at a time. For each pool we record liquidity, price and whether it still trades, then sort the
result into one of three outcomes:

| Outcome | Rule |
|---|---|
| **Rugged** | liquidity down 80% or more from the verdict, **or** price down 90% or more, **or** the pool is gone / less than $1 traded in 24h (the same "dead" rule as Wrapped) |
| **Survived** | liquidity at least 50% of where it was, and price down less than 50% |
| **Mixed** | anything in between |

| Verdict | Rugged | Survived | Mixed |
|---|---|---|---|
| **Danger** | ✅ hit | ❌ false alarm | not counted |
| **Safe** | ❌ **miss** (the worst kind, listed publicly) | ✅ hit | not counted |
| **Caution** | shown as a spread of outcomes, not graded |

### The public page (`/track-record`)

- Headline: "**X% of Danger calls rugged within 7 days**, against **Y% of all pools we scored**." The second
  number is the base rate, so the first one means something.
- Under it: "**Z% of Safe calls** rugged anyway", with every Safe miss listed and linked.
- A table by verdict and horizon (24h, 7d), call counts, scoring version, and a "last graded" time.
- Small numbers are shown as counts ("4 of 6"), not big percentages.

### Timing

- **The agent must be live on Dec 7.** That gives us a day of slack on the Dec 8 deadline.
- Calls made on Dec 7–8 get their 7-day grade on Dec 14–15. Calls made on Dec 9 or later only get a 24-hour grade
  before submission, so the page must handle "7-day grade pending".

### If the start slips

- **Up to Dec 9:** no backfill. We still get 24-hour grades for six days and 7-day grades for the first day or
  two. Say so on the page.
- **Later than Dec 9:** run a **clearly labelled replay** on pools created in the past 7 days. Use hourly candles
  (`ohlcv/hour`) to rebuild price and volume as they were at 1 hour old, plus current mint and freeze authority,
  which rarely change back. **Holder checks are skipped** because there's no history, so replayed calls can only be
  Danger or Caution. They're shown in a separate "replay" section and never mixed into the live numbers.
  It's weaker, and the page says why.

---

## 8. Solana

- **Solana RPC:** mint authority, freeze authority and Token-2022 extensions for every scored token (checks 1–3).
- **Solana Actions and Blinks**, so every check can be shared on X:
  - `/actions.json` at the site root maps `/pool/*` to `/api/actions/pool/*`.
  - `GET /api/actions/pool/:address` returns the Action: a title like "Rug Radar: DANGER on XYZ/SOL", a description
    with the 3 worst checks and their numbers, and an icon drawn on the server (verdict colour plus the key numbers,
    SVG turned into PNG, cached). It sends the CORS, `X-Action-Version` and `X-Blockchain-Ids` headers the spec asks for.
  - Buttons:
    - **"Full check":** an external link to the pool page.
    - **"Watch this token":** a sign-message action. Signing proves the wallet and adds the token to that wallet's
      watch list, with no transaction.
  - **To verify on day 4 against the current Actions spec:** the exact response types for the external-link and
    sign-message buttons. If sign-message isn't supported by the blink clients we test, that button becomes a link
    to `/watch`.
  - Unfurling on X needs the action to be registered with Dialect's registry. We apply on Dec 12. Until then
    (and as the fallback) we share `dial.to` links, which render the Blink anywhere.
- **Sign In With Solana (kept from Wrapped):** "watch my wallet". The wallet's holdings come from CoinGecko
  `wallets/{wallet}/balances`. Each token is scored with the same scorer, at most 25 tokens per wallet, checked every
  6 hours. You get an email the moment one turns Danger, and only once per token per day.

---

## 9. Pages

| Page | What it shows |
|---|---|
| `/` **Live feed** | Newest verdicts first: verdict badge, pair, age, liquidity, the worst check in one line. Filter by verdict. Shows the agent's last run ("checked 2 minutes ago") and pools scored today. |
| `/pool/:address` **Pool detail** | The verdict, the AI explanation, the full check table (value, threshold, result, "What does this mean?"), and the 24h / 7d grade once it exists. Buttons for "Share as Blink" and "Watch this token". |
| `/track-record` | As described in section 7. |
| `/watch` | Sign in, your held tokens each with its current verdict, the email alert setting. Reuses the Wrapped Watch page. |

Every page that shows CoinGecko data says "Data by CoinGecko" with a link. The footer says "Estimates, not
financial advice. A Safe verdict is not a promise." The design is a different look from Wrapped: a dark radar
theme with clear red, amber and green verdict colours. It works at phone width first, because Blinks are
opened on phones.

---

## 10. Data model (fresh migrations)

```
pools        address pk, dex, base_token, quote_token, name, created_at, first_seen_at
verdicts     id, pool fk, token, scored_at, scoring_version, verdict, risk_points,
             checks jsonb, inputs jsonb, explanation, explanation_source, index on scored_at desc
grades       verdict_id fk, horizon ('24h'|'7d'), checked_at, reserve_usd, price_usd,
             reserve_change, price_change, outcome, correct (bool|null), pk (verdict_id, horizon)
api_usage    day, source, calls, pk (day, source)
agent_runs   id, started_at, finished_at, discovered, scored, graded, calls, error
kept: token_cache, auth_nonces, watchers, watch_checks, benchmarks
```

## 11. Environment

`COINGECKO_API_KEY`, `SESSION_SECRET`, `RESEND_API_KEY`, `RESEND_FROM`, `HELIUS_API_KEY` (optional),
`SOLANA_RPC_URL` (optional override). AI Gateway is injected by Netlify. `.env.example` lists them all, with
empty values. **No key ever goes in the repo.** A pre-commit check greps for `CG-` and `re_` patterns.

---

## 12. Schedule

| Day | Goal | Done when |
|---|---|---|
| **Mon Dec 7** | Strip Wrapped, new migrations, new client methods, RPC authority check, `score.ts` with tests on saved real pools, agent tick and run, call counter. New Netlify site, env vars set, deploy. | **Agent live and storing verdicts by end of day.** Spot-check 20 verdicts by hand against GeckoTerminal. |
| Tue Dec 8 | Grader (24h / 7d), base rate, health page with call count. Fix any wrong scoring from the spot-check. | **Thresholds frozen as `v1` at end of day.** First 24h grades due Dec 8 evening. |
| Wed Dec 9 | Pool detail page, AI explanation with the number checker and tests, live feed. | A real Danger pool page explains itself with no invented numbers. |
| Thu Dec 10 | Track record page. Blink: `actions.json`, GET/POST endpoints, server-drawn icon, tested on dial.to. | A Blink link renders on dial.to and in Phantom. |
| Fri Dec 11 | Wallet watch: reuse SIWS and Watch, score holdings, Danger alert email. "Watch this token" from the Blink. | Signed-in wallet sees its tokens with verdicts, and a test alert email arrives. |
| Sat Dec 12 | Loading, empty and error states, mobile pass, rate limits, attribution everywhere. Apply to Dialect registry. | Every page works on a phone with the agent paused and running. |
| Sun Dec 13 | **Senior review:** security (SIWS, internal calls, rate limits, no keys), the call budget against real usage, the honesty of the track record wording. README, `.env.example`, screenshots. | Review findings fixed and deployed. |
| Mon Dec 14 | Demo video (3 min), Superteam description, X post with a live Blink. First 7-day grades land (Dec 7 calls). | Video uploaded, copy written. |
| Tue Dec 15 | Buffer. Final track record screenshot with the Dec 8 7-day grades. **Submit before 23:59 UTC** (12:59am WAT). | Submitted with a few hours to spare. |

---

## 13. Biggest risks and fallbacks

| Risk | Fallback |
|---|---|
| **The agent goes live late, so there are few graded calls** | Day 1 is only about getting the loop live; the UI can wait. Past Dec 9, use the labelled replay (section 7). |
| **Running out of shared CoinGecko credits** (two apps, one key) | Daily counter, slowing down at 10k and stopping at 12k. Grading always runs. If the month runs hot, move to a 10-minute interval. |
| **Holder data missing on young tokens** | They count as unknown and get Caution at best. The page says why. We don't pretend. |
| **Pool accounts in `top_holders` making concentration look huge** | Remove the pool address, bonding-curve account, burn addresses and labelled exchanges. Checked on day 1 against real pump.fun and Raydium pools. |
| **The track record looks bad** | Show it anyway, with the base rate. An honest 60% beats a made-up 95%, and judges can check it. The Safe miss list is the honesty signal. |
| **Blinks don't unfurl on X** (registry not approved in time) | Share `dial.to` links and show the Blink in Phantom in the demo video. The pool page link always works. |
| **The AI adds numbers** | The number checker throws the text away and the template is used. The check table is always shown under it. |
| **Changing thresholds after seeing outcomes** | Frozen `v1` from Dec 8, and any change is shown as a separate version. |
| **Calling a token a "rug" could be wrong or unfair** | The wording is "Danger signs", never "this is a scam". The footer says it isn't financial advice and lists the exact numbers. |
| **Netlify scheduled function limits** (30 seconds, overlapping runs) | The tick only triggers the background run, and a lock row with the stale rule stops overlaps. |
| **Public RPC rate limits** | One batched call per run. Helius free key as the main option. |
| **Two entries from one person sharing code in the same hackathon** (Long Tail Wrapped is also entered in Long Tail) | **Check the Long Tail rules before Dec 7** to confirm several entries are allowed and that shared code is fine. Rug Radar's README describes it as its own project. |

---

## 14. Submission checklist

- Live app on its own Netlify site. Public GitHub repo `rug-radar`. Demo video of 3 minutes or less.
- README (Long Tail only):
  - setup
  - `.env.example`
  - **How CoinGecko API is used**, with every endpoint: `pools/megafilter`, `networks/solana/trending_pools`,
    `networks/solana/pools/multi`, `networks/solana/tokens/{t}/info`, `tokens/{t}/top_holders`,
    `pools/{p}/ohlcv/{day,hour}`, `wallets/{w}/balances`, `tokens/{t}/pools`, and `/key` for the budget check
  - **How Solana is used**: RPC authority checks, Actions and Blinks, SIWS
  - the scoring table
  - 2 to 4 screenshots
- CoinGecko attribution on every page and in the Blink description.
- Commits in plain English, with no AI attribution lines. No keys ever committed.
