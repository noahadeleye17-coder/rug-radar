import { useEffect, useState } from "react";
import { RESULT, worstFirst } from "../components/CallCard.tsx";
import { Badge, Eyebrow, go, Shell } from "../components/Layout.tsx";
import { getPool, type Grade, type PoolCall } from "../lib/api.ts";
import { EXPLAIN } from "../lib/explain.ts";
import { ago, short } from "../lib/format.ts";

const pctChange = (x: string | null) => (x === null ? "–" : `${Number(x) >= 0 ? "+" : ""}${Math.round(Number(x) * 100)}%`);

export function Pool({ address }: { address: string }) {
  const [data, setData] = useState<PoolCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    getPool(address).then(setData).catch((e) => setError(e.message));
  }, [address]);

  if (error)
    return (
      <Shell>
        <div className="mx-auto max-w-3xl px-5 pt-16">
          <div className="card p-8 text-center">
            <p className="text-lg">{error}</p>
            <p className="mt-2 text-sm text-dim">The agent only scores new pools that have some trading and at least $5,000 in liquidity.</p>
            <a href="/" onClick={go("/")} className="mt-6 inline-block rounded-full bg-lime px-5 py-2.5 font-semibold text-bg">Back to live calls</a>
          </div>
        </div>
      </Shell>
    );
  if (!data)
    return (
      <Shell>
        <div className="mx-auto max-w-3xl space-y-4 px-5 pt-16">
          <div className="card h-48 animate-pulse" />
          <div className="card h-96 animate-pulse" />
        </div>
      </Shell>
    );

  const v = data.verdict;
  const counts = v.checks.reduce((m, c) => ((m[c.result] = (m[c.result] ?? 0) + 1), m), {} as Record<string, number>);
  const share = () => {
    navigator.clipboard?.writeText(location.href).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)));
  };

  return (
    <Shell>
      <div className="relative">
        <div className="glow pointer-events-none absolute inset-x-0 -top-20 h-80" />
        <div className="relative mx-auto max-w-3xl px-5 pt-10">
          <a href="/" onClick={go("/")} className="text-sm text-dim transition hover:text-text">← All calls</a>

          <section className="card mt-5 p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <Badge v={v.verdict} big />
              <span className="num text-xs text-dim">scored {ago(v.scored_at)} · scoring {v.scoring_version}</span>
            </div>
            <h1 className="h-display mt-5 text-4xl sm:text-5xl">{v.name || v.symbol}</h1>
            <p className="num mt-2 text-xs text-dim">
              {v.dex} · pool {short(v.pool)} · token {short(v.token)}
            </p>
            <p className="mt-5 text-lg leading-relaxed">{v.inputs.summary}</p>
            <div className="mt-6 grid grid-cols-4 gap-2">
              {(["fail", "warn", "unknown", "pass"] as const).map((r) => (
                <div key={r} className="rounded-2xl bg-raised/60 px-3 py-3">
                  <div className={`num text-2xl ${RESULT[r].text}`}>{counts[r] ?? 0}</div>
                  <div className="text-xs text-dim">{RESULT[r].label}</div>
                </div>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={share} className="rounded-full bg-lime px-4 py-2 text-sm font-semibold text-bg transition active:scale-95">
                {copied ? "Link copied" : "Copy link to this check"}
              </button>
              <a href={`https://www.geckoterminal.com/solana/pools/${v.pool}`} target="_blank" rel="noreferrer"
                className="rounded-full bg-raised px-4 py-2 text-sm font-semibold ring-1 ring-line">
                See it on GeckoTerminal ↗
              </a>
            </div>
          </section>

          <section className="mt-14">
            <Eyebrow>Every number it used</Eyebrow>
            <h2 className="h-section mt-3 text-3xl">Every check, worst first</h2>
            <ul className="card mt-6 divide-y divide-line overflow-hidden">
              {worstFirst(v.checks).map((c) => (
                <li key={c.key} className="px-5 py-4">
                  <div className="flex items-center gap-3">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${RESULT[c.result].dot}`} />
                    <span className="flex-1 font-medium">{c.label}</span>
                    <span className="num text-right text-sm">{c.display}</span>
                    <span className={`w-16 shrink-0 text-right text-xs font-semibold ${RESULT[c.result].text}`}>{RESULT[c.result].label}</span>
                  </div>
                  <div className="mt-1.5 flex items-start gap-3 pl-5 text-xs text-dim">
                    <span className="flex-1">{c.threshold}</span>
                    {EXPLAIN[c.key] && (
                      <button className="shrink-0 underline underline-offset-4 hover:text-text" aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}>
                        {open === c.key ? "Hide" : "What does this mean?"}
                      </button>
                    )}
                  </div>
                  {open === c.key && <p className="mt-3 rounded-xl bg-raised/60 p-3 pl-5 text-sm leading-relaxed text-text/90">{EXPLAIN[c.key]}</p>}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-14">
            <Eyebrow>Graded in public</Eyebrow>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <h2 className="h-section text-3xl">How the call held up</h2>
              <a href="/track-record" onClick={go("/track-record")} className="text-sm text-dim underline underline-offset-4 hover:text-text">All calls, against the base rate →</a>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {(["24h", "7d"] as const).map((h) => <GradeCard key={h} horizon={h} grade={data.grades.find((g) => g.horizon === h)} />)}
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}

function GradeCard({ horizon, grade }: { horizon: "24h" | "7d"; grade?: Grade }) {
  const label = horizon === "24h" ? "After 24 hours" : "After 7 days";
  if (!grade)
    return (
      <div className="card p-5">
        <div className="text-sm text-dim">{label}</div>
        <div className="mt-2 text-lg">Not due yet</div>
      </div>
    );
  const tone = grade.outcome === "rugged" ? "text-danger" : grade.outcome === "survived" ? "text-safe" : "text-caution";
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between text-sm text-dim">
        <span>{label}</span>
        {grade.correct !== null && <span className={grade.correct ? "text-safe" : "text-danger"}>{grade.correct ? "Call was right" : "Call was wrong"}</span>}
      </div>
      <div className={`mt-2 text-2xl font-semibold capitalize ${tone}`}>{grade.outcome}</div>
      <div className="num mt-3 flex gap-4 text-xs text-dim">
        <span>liquidity {pctChange(grade.reserve_change)}</span>
        <span>price {pctChange(grade.price_change)}</span>
      </div>
    </div>
  );
}
