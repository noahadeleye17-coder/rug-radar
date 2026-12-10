import { useCallback, useEffect, useState } from "react";
import { CallCard } from "../components/CallCard.tsx";
import { Badge, Blip, Eyebrow, go, Shell } from "../components/Layout.tsx";
import { getFeed, getPool, type Feed, type PoolCall, type Verdict } from "../lib/api.ts";
import { EXPLAIN } from "../lib/explain.ts";
import { ago, usd } from "../lib/format.ts";
import { DiscoverButton } from "../components/obsidian/discover-button";
import { RollingNumber } from "../components/obsidian/rolling-number";

const FILTERS: { v: Verdict | null; label: string }[] = [
  { v: null, label: "All" },
  { v: "danger", label: "Danger" },
  { v: "caution", label: "Caution" },
  { v: "safe", label: "Safe" },
];

const CHECKS: { key: string; label: string; rule: string; source: "Solana" | "CoinGecko"; isNew?: boolean }[] = [
  { key: "mintAuthority", label: "Mint authority", rule: "Must be revoked", source: "Solana" },
  { key: "freezeAuthority", label: "Freeze authority", rule: "Must be revoked", source: "Solana" },
  { key: "token2022", label: "Token extensions", rule: "No permanent delegate or fee over 5%", source: "Solana" },
  { key: "honeypot", label: "Honeypot flag", rule: "Not flagged", source: "CoinGecko" },
  { key: "liquidity", label: "Liquidity", rule: "$25,000+ passes, under $10,000 fails", source: "CoinGecko" },
  { key: "age", label: "Pool age", rule: "Under an hour is a warning", source: "CoinGecko" },
  { key: "volumeToLiquidity", label: "Volume vs liquidity", rule: "Over 40× in a day fails", source: "CoinGecko" },
  { key: "sellersToBuyers", label: "Sellers vs buyers", rule: "Over 2× sellers in an hour fails", source: "CoinGecko" },
  { key: "buysPerBuyer", label: "Buys per buyer", rule: "Over 15 buys a wallet fails", source: "CoinGecko" },
  { key: "top10", label: "Top 10 holders", rule: "Over 50% of supply fails", source: "CoinGecko" },
  { key: "topHolder", label: "Largest holder", rule: "Over 15% of supply fails", source: "CoinGecko" },
  { key: "developer", label: "Developer holdings", rule: "Over 10% fails", source: "CoinGecko" },
  { key: "liquidityLock", label: "Can the liquidity be pulled?", rule: "Over half the LP still withdrawable fails", source: "Solana", isNew: true },
];

export function Home() {
  const [filter, setFilter] = useState<Verdict | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [hero, setHero] = useState<PoolCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    getFeed(filter).then((d) => (setFeed(d), setError(null))).catch((e) => setError(e.message));
  }, [filter]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  // The hero shows the newest Danger call (or the newest call of any kind) with its real numbers.
  useEffect(() => {
    getFeed("danger")
      .then((d) => d.verdicts[0] ?? getFeed().then((all) => all.verdicts[0]))
      .then((top) => top && getPool(top.pool).then(setHero))
      .catch(() => {});
  }, []);

  return (
    <Shell>
      {/* Hero */}
      <section className="relative -mt-20 overflow-hidden px-5 pt-36 sm:pt-44">
        <div className="glow pointer-events-none absolute inset-0" />
        <div className="grid-fade pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-4xl text-center">
          <div className="rise"><Eyebrow>Live on Solana · scans every 5 minutes</Eyebrow></div>
          <h1 className="h-display rise mt-5 text-balance text-[42px] sm:text-7xl" style={{ "--d": "80ms" } as React.CSSProperties}>
            Know if a new pool is a rug <span className="text-dim">before you buy.</span>
          </h1>
          <p className="rise mx-auto mt-6 max-w-xl text-base leading-relaxed text-dim sm:text-lg" style={{ "--d": "160ms" } as React.CSSProperties}>
            An agent scores new Solana pools on 13 checks, shows you every number it used, and grades its own calls a day
            and a week later.
          </p>
          <div className="rise mt-8 flex flex-wrap justify-center gap-3" style={{ "--d": "240ms" } as React.CSSProperties}>
            <DiscoverButton href="#feed" label="See live calls" />
            <a href="#how" className="flex items-center rounded-full bg-raised px-6 py-3 font-semibold ring-1 ring-line transition hover:bg-raised/70">How it works</a>
          </div>
        </div>

        <div className="rise relative mx-auto mt-16 max-w-4xl" style={{ "--d": "320ms" } as React.CSSProperties}>
          {hero ? (
            <a href={`/pool/${hero.verdict.pool}`} onClick={go(`/pool/${hero.verdict.pool}`)} className="tilt block" aria-label="Open this call">
              <CallCard call={hero} />
            </a>
          ) : (
            <div className="tilt card h-[340px] animate-pulse" />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-bg to-transparent" />
        </div>
      </section>

      {/* Stats */}
      <section className="mx-auto mt-6 grid max-w-5xl grid-cols-2 gap-3 px-5 sm:grid-cols-4">
        {[
          { k: feed ? String(feed.agent.scored_24h) : "–", l: "pools scored in 24h" },
          { k: feed ? String(feed.agent.total) : "–", l: "calls so far" },
          { k: feed ? ago(feed.agent.last_run) : "–", l: "last scan" },
          { k: "13", l: "checks on every pool" },
        ].map((s) => (
          <div key={s.l} className="card p-5">
            <div className="num text-2xl sm:text-3xl">{/^[\d,]+$/.test(s.k) ? <RollingNumber value={Number(s.k).toLocaleString("en-US")} /> : s.k}</div>
            <div className="mt-1 text-sm text-dim">{s.l}</div>
          </div>
        ))}
      </section>

      {/* Feed */}
      <section id="feed" className="mx-auto max-w-5xl scroll-mt-24 px-5 pt-28">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Eyebrow>Live calls</Eyebrow>
            <h2 className="h-section mt-3 text-4xl sm:text-5xl">Every call, as it's made</h2>
          </div>
          <div className="flex gap-1 rounded-full bg-panel p-1 ring-1 ring-line" role="tablist" aria-label="Filter by verdict">
            {FILTERS.map((f) => (
              <button key={f.label} role="tab" aria-selected={filter === f.v} onClick={() => (setFilter(f.v), setShowAll(false))}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${filter === f.v ? "bg-text text-bg" : "text-dim hover:text-text"}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="card mt-8 overflow-hidden">
          <div className="hidden grid-cols-[110px_1fr_120px_110px] gap-4 border-b border-line px-5 py-3 text-xs text-dim sm:grid">
            <span>Verdict</span><span>Pool and the worst signs</span><span className="text-right">Liquidity</span><span className="text-right">Called</span>
          </div>
          <ul className="divide-y divide-line">
            {error && <li className="px-5 py-6 text-sm text-danger">{error}</li>}
            {!feed && !error && Array.from({ length: 6 }, (_, i) => <li key={i} className="h-[68px] animate-pulse bg-raised/20" />)}
            {feed && !feed.verdicts.length && (
              <li className="px-5 py-10 text-center text-sm text-dim">No calls here yet. The agent scans every 5 minutes.</li>
            )}
            {feed?.verdicts.slice(0, showAll ? 100 : 12).map((v) => (
              <li key={v.id}>
                <a href={`/pool/${v.pool}`} onClick={go(`/pool/${v.pool}`)}
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-4 transition hover:bg-raised/40 sm:grid-cols-[110px_1fr_120px_110px]">
                  <Badge v={v.verdict} />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate font-semibold">{v.name || v.symbol}</span>
                      <span className="num shrink-0 text-xs text-dim">{v.dex}</span>
                    </div>
                    <p className="truncate text-sm text-dim">{v.summary}</p>
                  </div>
                  <span className="num text-right text-sm">{usd(v.reserve_usd)}</span>
                  <span className="num hidden text-right text-xs text-dim sm:block">{ago(v.scored_at)}</span>
                </a>
              </li>
            ))}
          </ul>
          {feed && feed.verdicts.length > 12 && !showAll && (
            <button onClick={() => setShowAll(true)} className="w-full border-t border-line py-3.5 text-sm font-medium text-dim transition hover:bg-raised/40 hover:text-text">
              Show {feed.verdicts.length - 12} more
            </button>
          )}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-5xl scroll-mt-24 px-5 pt-28">
        <div className="text-center">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="h-section mx-auto mt-3 max-w-2xl text-balance text-4xl sm:text-5xl">Scan, score, then grade itself in public</h2>
        </div>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <Step n="01" title="Scan" text="Every 5 minutes the agent pulls new and trending Solana pools from CoinGecko and keeps the ones between 45 minutes and 3 days old.">
            <div className="relative mx-auto h-28 w-28">
              <div className="absolute inset-0 rounded-full ring-1 ring-lime/25" />
              <div className="absolute inset-5 rounded-full ring-1 ring-lime/20" />
              <svg viewBox="0 0 100 100" className="absolute inset-0" aria-hidden>
                <g className="sweep"><path d="M50 50 L50 0 A50 50 0 0 1 93.3 25 Z" fill="var(--color-lime)" fillOpacity=".25" /></g>
                <Blip cx={78} cy={24} r={3.6} center={50} fill="var(--color-danger)" />
                <Blip cx={26} cy={62} r={3.6} center={50} fill="var(--color-safe)" />
                <Blip cx={64} cy={74} r={3.6} center={50} fill="var(--color-caution)" />
                <circle cx={50} cy={50} r={2} fill="var(--color-lime)" />
              </svg>
            </div>
          </Step>
          <Step n="02" title="Score" text="13 checks, worked out in code: who can print or freeze the token, whether the liquidity can be pulled, who's buying and selling, who holds the supply.">
            <div className="mx-auto w-full max-w-[220px] space-y-1.5">
              {[["Mint authority", "bg-safe"], ["Top 10 holders", "bg-danger"], ["Sellers vs buyers", "bg-caution"], ["Liquidity", "bg-safe"]].map(([l, c]) => (
                <div key={l} className="flex items-center gap-2 rounded-lg bg-raised/70 px-3 py-1.5 text-xs">
                  <span className={`h-1.5 w-1.5 rounded-full ${c}`} /> <span className="text-text/80">{l}</span>
                </div>
              ))}
            </div>
          </Step>
          <Step n="03" title="Grade" text="Every call is checked again after 24 hours and 7 days. Did the liquidity get pulled? Did the price collapse? Right and wrong calls are both kept.">
            <div className="mx-auto flex h-28 items-end justify-center gap-2">
              {[40, 62, 35, 80, 55, 90, 70].map((h, i) => (
                <div key={i} className={`w-5 rounded-t-md ${i === 5 ? "bg-lime" : "bg-raised"}`} style={{ height: `${h}%` }} />
              ))}
            </div>
          </Step>
        </div>
        <p className="mx-auto mt-8 max-w-2xl text-center text-sm leading-relaxed text-dim">
          The AI never decides a verdict and never invents a number. It only explains the numbers the code worked out, and
          every one of them is on the page.
        </p>
      </section>

      {/* The 13 checks */}
      <section id="checks" className="mx-auto max-w-5xl scroll-mt-24 px-5 pt-28">
        <div className="text-center">
          <Eyebrow>The 13 checks</Eyebrow>
          <h2 className="h-section mx-auto mt-3 max-w-2xl text-balance text-4xl sm:text-5xl">What the agent looks at, in plain English</h2>
        </div>
        <div className="mt-12 grid grid-cols-2 gap-3 lg:grid-cols-3">
          {CHECKS.map((c, i) => (
            <div key={c.key} className={`card p-4 sm:p-5 ${c.isNew ? "col-span-2 ring-1 ring-lime/40 lg:col-span-3" : ""}`}>
              <div className="flex items-center justify-between">
                <span className="num text-xs text-dim">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex gap-1.5">
                  {c.isNew && <span className="rounded-full bg-lime/15 px-2 py-0.5 text-[11px] font-semibold text-lime">New in v2</span>}
                  <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] text-dim">{c.source}</span>
                </span>
              </div>
              <h3 className="mt-3 text-[15px] font-semibold sm:mt-4 sm:text-base">{c.label}</h3>
              <p className="mt-1 text-[13px] leading-snug text-lime sm:text-sm">{c.rule}</p>
              <p className="mt-3 hidden text-sm leading-relaxed text-dim sm:block">{EXPLAIN[c.key]}</p>
            </div>
          ))}
        </div>
        <div className="card mt-6 grid gap-4 p-6 text-sm sm:grid-cols-3">
          <p><Badge v="danger" /> <span className="mt-2 block text-dim">A red-line check fails (1–4 or 13), two fails, or one fail plus two warnings.</span></p>
          <p><Badge v="caution" /> <span className="mt-2 block text-dim">One fail, three warnings, or a check it couldn't run.</span></p>
          <p><Badge v="safe" /> <span className="mt-2 block text-dim">No fails, two warnings at most, and every check ran.</span></p>
        </div>
      </section>

      {/* Track record */}
      <section className="mx-auto max-w-5xl px-5 pt-28">
        <div className="card relative overflow-hidden p-8 sm:p-12">
          <div className="glow pointer-events-none absolute inset-0 opacity-60" />
          <div className="relative max-w-2xl">
            <Eyebrow>Graded in public</Eyebrow>
            <h2 className="h-section mt-3 text-balance text-4xl sm:text-5xl">Does it actually work? Check the grades.</h2>
            <p className="mt-4 leading-relaxed text-dim">
              Every call is checked again after a day and a week, and compared with how often all new pools rug anyway.
              The misses are listed by name.
            </p>
            <DiscoverButton href="/track-record" onClick={go("/track-record")} label="See the track record" className="mt-7" />
          </div>
        </div>
      </section>
    </Shell>
  );
}

function Step({ n, title, text, children }: { n: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="card flex flex-col p-6">
      <div className="flex h-36 items-center justify-center rounded-2xl bg-bg/60 ring-1 ring-line">{children}</div>
      <span className="num mt-6 text-xs text-lime">{n}</span>
      <h3 className="h-section mt-1 text-2xl">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-dim">{text}</p>
    </div>
  );
}
