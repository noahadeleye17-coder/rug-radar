import { useEffect, useState } from "react";
import { navigate } from "../App.tsx";
import { Badge, Shell } from "../components/Layout.tsx";
import { getPool, type CheckResult, type PoolCall } from "../lib/api.ts";
import { EXPLAIN } from "../lib/explain.ts";
import { ago, short } from "../lib/format.ts";

const MARK: Record<CheckResult, { t: string; c: string }> = {
  pass: { t: "pass", c: "text-safe" },
  warn: { t: "warn", c: "text-caution" },
  fail: { t: "fail", c: "text-danger" },
  unknown: { t: "no data", c: "text-dim" },
};

export function Pool({ address }: { address: string }) {
  const [data, setData] = useState<PoolCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    getPool(address).then(setData).catch((e) => setError(e.message));
  }, [address]);

  if (error)
    return (
      <Shell>
        <p className="panel p-6 text-sm">{error}</p>
        <button onClick={() => navigate("/")} className="mt-4 text-sm underline">Back to the feed</button>
      </Shell>
    );
  if (!data) return <Shell><div className="panel h-64 animate-pulse" /></Shell>;

  const v = data.verdict;
  return (
    <Shell>
      <a href="/" onClick={(e) => (e.preventDefault(), navigate("/"))} className="text-sm text-dim hover:text-text">← All calls</a>
      <section className="mt-4">
        <Badge v={v.verdict} big />
        <h1 className="mt-3 text-3xl font-bold tracking-tight">{v.name || v.symbol}</h1>
        <p className="num mt-1 text-xs text-dim">
          {v.dex} · pool {short(v.pool)} · token {short(v.token)} · scored {ago(v.scored_at)} · scoring {v.scoring_version}
        </p>
        <p className="mt-4 text-lg">{v.inputs.summary}</p>
      </section>

      <section className="panel mt-6 divide-y divide-line">
        {v.checks.map((c) => (
          <div key={c.key} className="p-3.5">
            <div className="flex items-center gap-3">
              <span className={`num w-16 shrink-0 text-xs font-semibold uppercase ${MARK[c.result].c}`}>{MARK[c.result].t}</span>
              <span className="flex-1 text-sm">{c.label}</span>
              <span className="num text-right text-sm">{c.display}</span>
            </div>
            <div className="mt-1 flex items-start gap-3 pl-[76px] text-xs text-dim">
              <span className="flex-1">{c.threshold}</span>
              {EXPLAIN[c.key] && (
                <button className="shrink-0 underline" aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}>
                  What does this mean?
                </button>
              )}
            </div>
            {open === c.key && <p className="mt-2 pl-[76px] text-sm text-text/90">{EXPLAIN[c.key]}</p>}
          </div>
        ))}
      </section>

      <section className="mt-6">
        <h2 className="font-semibold">How the call held up</h2>
        {data.grades.length ? (
          <ul className="mt-2 space-y-1 text-sm">
            {data.grades.map((g) => (
              <li key={g.horizon} className="num">
                {g.horizon}: {g.outcome}
                {g.correct === true ? " · call was right" : g.correct === false ? " · call was wrong" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-dim">Graded 24 hours and 7 days after the call. Not due yet.</p>
        )}
      </section>

      <p className="mt-6 text-xs text-dim">
        <a className="underline" href={`https://www.geckoterminal.com/solana/pools/${v.pool}`} target="_blank" rel="noreferrer">See this pool on GeckoTerminal</a>
      </p>
    </Shell>
  );
}
