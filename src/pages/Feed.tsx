import { useCallback, useEffect, useState } from "react";
import { navigate } from "../App.tsx";
import { Badge, Shell } from "../components/Layout.tsx";
import { getFeed, type Feed as FeedData, type Verdict } from "../lib/api.ts";
import { ago, usd } from "../lib/format.ts";

const FILTERS: (Verdict | null)[] = [null, "danger", "caution", "safe"];

export function Feed() {
  const [filter, setFilter] = useState<Verdict | null>(null);
  const [data, setData] = useState<FeedData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getFeed(filter).then((d) => (setData(d), setError(null))).catch((e) => setError(e.message));
  }, [filter]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <Shell>
      <section>
        <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">Check a new Solana pool before you buy.</h1>
        <p className="mt-3 max-w-xl text-dim">
          An agent scores new and trending pools every 5 minutes on 12 checks: mint and freeze authority, liquidity, who's buying and
          selling, and who holds the supply. Every number is shown. Every call is graded 24 hours and 7 days later.
        </p>
        {data && (
          <p className="num mt-4 text-xs text-dim">
            <span className="relative mr-2 inline-flex h-2 w-2"><span className="ping absolute inline-flex h-full w-full rounded-full bg-safe" /><span className="relative inline-flex h-2 w-2 rounded-full bg-safe" /></span>
            last scan {ago(data.agent.last_run)} · {data.agent.scored_24h} pools scored in 24h · {data.agent.total} calls so far
          </p>
        )}
      </section>

      <div className="mt-6 flex gap-2" role="tablist" aria-label="Filter by verdict">
        {FILTERS.map((f) => (
          <button key={f ?? "all"} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium capitalize ring-1 ring-line transition ${filter === f ? "bg-text text-bg" : "text-dim hover:text-text"}`}>
            {f ?? "all"}
          </button>
        ))}
      </div>

      <ul className="mt-4 space-y-2">
        {error && <li className="panel p-4 text-sm text-danger">{error}</li>}
        {!data && !error && Array.from({ length: 5 }, (_, i) => <li key={i} className="panel h-[74px] animate-pulse" />)}
        {data && !data.verdicts.length && (
          <li className="panel p-6 text-center text-sm text-dim">No calls here yet. The agent scans every 5 minutes.</li>
        )}
        {data?.verdicts.map((v) => (
          <li key={v.id}>
            <a href={`/pool/${v.pool}`} onClick={(e) => (e.preventDefault(), navigate(`/pool/${v.pool}`))}
              className="panel flex items-center gap-3 p-3.5 transition hover:border-dim/40">
              <Badge v={v.verdict} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate font-semibold">{v.name || v.symbol}</span>
                  <span className="num shrink-0 text-xs text-dim">{v.dex}</span>
                </div>
                <p className="truncate text-sm text-dim">{v.summary}</p>
              </div>
              <div className="num shrink-0 text-right text-xs text-dim">
                <div className="text-text">{usd(v.reserve_usd)}</div>
                <div>{ago(v.scored_at)}</div>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
