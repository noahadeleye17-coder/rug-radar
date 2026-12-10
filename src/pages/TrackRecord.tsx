import { useEffect, useMemo, useState } from "react";
import { Badge, Eyebrow, go, Shell } from "../components/Layout.tsx";
import { getTrackRecord, type HorizonRecord, type Outcome, type Tally, type TrackRecord as Data, type Verdict, type VersionRecord } from "../lib/api.ts";
import { ago } from "../lib/format.ts";
import { RollingNumber } from "../components/obsidian/rolling-number";

/** Below this many grades, a percentage would claim more than the data can show, so we give counts only. */
const MIN_FOR_PCT = 20;
/** How far apart (in points) a verdict's rug rate must be from the base rate to count as telling you something. */
const MARGIN = 5;

const HORIZONS = [
  { h: "24h", label: "After 24 hours", ms: 86_400_000 },
  { h: "7d", label: "After 7 days", ms: 7 * 86_400_000 },
] as const;

const VERSION_NOTE: Record<string, string> = {
  v1: "Checks 1–12. Ran Dec 8–10.",
  v2: "Adds check 13: can the liquidity be pulled? From Dec 10.",
};

const OUTCOME: Record<Outcome, { label: string; bar: string; text: string }> = {
  rugged: { label: "Rugged", bar: "bg-danger", text: "text-danger" },
  mixed: { label: "Mixed", bar: "bg-dim/50", text: "text-dim" },
  survived: { label: "Survived", bar: "bg-safe", text: "text-safe" },
};

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
/** "41 of 52 (79%)", or just "4 of 6" when there are too few to make a percentage fair. */
const share = (n: number, d: number) => (d >= MIN_FOR_PCT ? `${n.toLocaleString()} of ${d.toLocaleString()} (${pct(n, d)}%)` : `${n} of ${d}`);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function TrackRecord() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<"24h" | "7d">("24h");

  useEffect(() => {
    getTrackRecord()
      .then((d) => (setData(d), setVersion((v) => v ?? d.versions.at(-1)?.scoring_version ?? null)))
      .catch((e) => setError(e.message));
  }, []);

  const v = data?.versions.find((x) => x.scoring_version === version) ?? null;
  const h = v?.horizons.find((x) => x.horizon === horizon) ?? null;

  return (
    <Shell>
      <div className="relative">
        <div className="glow pointer-events-none absolute inset-x-0 -top-20 h-96" />
        <div className="relative mx-auto max-w-5xl px-5 pt-14 sm:pt-20">
          <Eyebrow>Graded in public</Eyebrow>
          <h1 className="h-display mt-4 max-w-3xl text-balance text-[40px] sm:text-6xl">How the agent's calls held up</h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-dim sm:text-lg">
            Every call is checked again after 24 hours and after 7 days. Next to it sits the base rate: how often <em>every</em>{" "}
            new pool we scored rugged anyway. A verdict only means something if it does better than that.
          </p>

          {error && <div className="card mt-10 p-6 text-danger">{error}</div>}
          {!data && !error && <div className="card mt-10 h-72 animate-pulse" />}

          {data && v && (
            <>
              <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Tabs
                  label="Scoring version"
                  value={v.scoring_version}
                  onChange={setVersion}
                  options={[...data.versions].reverse().map((x, i) => ({ value: x.scoring_version, label: i === 0 ? `${x.scoring_version} · current` : x.scoring_version }))}
                />
                <Tabs label="When it was checked" value={horizon} onChange={(x) => setHorizon(x as "24h" | "7d")} options={HORIZONS.map((x) => ({ value: x.h, label: x.label }))} />
              </div>
              <p className="mt-3 text-sm text-dim">
                {VERSION_NOTE[v.scoring_version] ?? ""} {v.calls.toLocaleString()} {v.calls === 1 ? "call" : "calls"} so far.
              </p>

              {h && h.all.total > 0 ? <Graded v={v} h={h} /> : <NotYet v={v} horizon={horizon} />}
            </>
          )}

          {data && !v && <div className="card mt-10 p-8 text-center text-dim">No calls yet. The agent scans every 5 minutes.</div>}

          <Rules />

          {data && (
            <p className="num mt-10 text-xs text-dim">
              Last graded {ago(data.last_graded)} · <a className="underline underline-offset-4 hover:text-text" href="/api/track-record">raw data (JSON)</a>
            </p>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Tabs({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="flex w-fit gap-1 rounded-full bg-panel p-1 ring-1 ring-line" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${value === o.value ? "bg-text text-bg" : "text-dim hover:text-text"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function NotYet({ v, horizon }: { v: VersionRecord; horizon: "24h" | "7d" }) {
  const ms = HORIZONS.find((x) => x.h === horizon)!.ms;
  const due = new Date(Date.parse(v.first_call) + ms).toISOString();
  const waiting = horizon === "24h" ? v.awaiting_24h : v.awaiting_7d;
  return (
    <div className="card mt-8 p-8 sm:p-10">
      <div className="text-sm text-dim">{horizon === "24h" ? "24-hour grades" : "7-day grades"} for {v.scoring_version}</div>
      <div className="h-section mt-2 text-3xl">Not due yet</div>
      <p className="mt-3 max-w-xl leading-relaxed text-dim">
        The first {v.scoring_version} call was made {ago(v.first_call)}, so its {horizon === "24h" ? "24-hour" : "7-day"} grade lands around{" "}
        <span className="text-text">{when(due)}</span>. {waiting === v.calls ? `All ${v.calls.toLocaleString()} ${v.calls === 1 ? "call is" : "calls are"} still waiting.` : `${waiting.toLocaleString()} of ${v.calls.toLocaleString()} calls are still waiting.`}
      </p>
    </div>
  );
}

function Graded({ v, h }: { v: VersionRecord; h: HorizonRecord }) {
  const base = pct(h.all.rugged, h.all.total);
  const d = h.byVerdict.danger;
  const s = h.byVerdict.safe;
  const enough = d.total >= MIN_FOR_PCT && s.total >= MIN_FOR_PCT;
  const dRug = pct(d.rugged, d.total);
  const sRug = pct(s.rugged, s.total);
  const beats = enough && dRug >= base + MARGIN && sRug <= base - MARGIN;
  const when = h.horizon === "24h" ? "within 24 hours" : "within 7 days";

  return (
    <>
      {/* The answer first */}
      <section className="card mt-8 p-6 sm:p-8">
        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ${!enough ? "text-dim ring-line" : beats ? "bg-safe/12 text-safe ring-safe/35" : "bg-caution/12 text-caution ring-caution/35"}`}>
          {!enough ? "Too few grades to tell" : beats ? "Beats the base rate" : "Doesn't beat the base rate yet"}
        </span>
        <p className="mt-4 max-w-3xl text-balance text-xl leading-snug sm:text-2xl">
          {!enough
            ? `${h.all.total} calls graded so far. We show percentages once Danger and Safe each have ${MIN_FOR_PCT} grades.`
            : `${dRug}% of Danger calls rugged ${when}, and ${sRug}% of Safe calls did too, against ${base}% of all pools we scored.`}
        </p>
        {enough && (
          <p className="mt-3 max-w-3xl leading-relaxed text-dim">
            {beats
              ? `A Danger call made a rug more likely than average, and a Safe call made it less likely. Under ${v.scoring_version}, the verdict tells you something the base rate doesn't.`
              : `Under ${v.scoring_version}, a verdict doesn't tell you much more than the base rate. We show this instead of hiding it: a track record is only worth something if it's allowed to look bad.`}
          </p>
        )}
      </section>

      {/* Three numbers */}
      <section className="mt-3 grid gap-3 sm:grid-cols-3">
        <Stat label="Base rate: all pools that rugged" value={share(h.all.rugged, h.all.total)} big={h.all.total >= MIN_FOR_PCT ? `${base}%` : null} />
        <Stat label="Danger calls that rugged" sub="higher is better" value={share(d.rugged, d.total)} big={d.total >= MIN_FOR_PCT ? `${dRug}%` : null} tone="text-danger" />
        <Stat label="Safe calls that survived" sub="higher is better" value={share(s.survived, s.total)} big={s.total >= MIN_FOR_PCT ? `${pct(s.survived, s.total)}%` : null} tone="text-safe" />
      </section>

      <Breakdown h={h} base={base} />
      <Misses h={h} />
    </>
  );
}

function Stat({ label, sub, value, big, tone = "text-text" }: { label: string; sub?: string; value: string; big: string | null; tone?: string }) {
  return (
    <div className="card p-5">
      <div className="text-sm text-dim">{label}</div>
      <div className={`num mt-2 text-4xl ${tone}`}>{big ? <RollingNumber value={big} /> : value}</div>
      <div className="num mt-2 text-xs text-dim">{big ? value.replace(/ \(\d+%\)$/, "") : ""}{big && sub ? " · " : ""}{sub}</div>
    </div>
  );
}

/** One stacked bar per verdict, with the base rate marked, so you can see at a glance which verdicts beat it. */
function Breakdown({ h, base }: { h: HorizonRecord; base: number }) {
  const rows: { key: string; label: React.ReactNode; t: Tally }[] = [
    { key: "all", label: <span className="text-sm font-semibold">All pools</span>, t: h.all },
    ...(["danger", "caution", "safe"] as Verdict[]).map((k) => ({ key: k, label: <Badge v={k} />, t: h.byVerdict[k] })),
  ];
  return (
    <section className="mt-14">
      <Eyebrow>By verdict</Eyebrow>
      <h2 className="h-section mt-3 text-3xl">What happened to each kind of call</h2>
      <div className="card mt-6 p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-dim">
          {(Object.keys(OUTCOME) as Outcome[]).map((o) => (
            <span key={o} className="inline-flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${OUTCOME[o].bar}`} />{OUTCOME[o].label}</span>
          ))}
          <span className="inline-flex items-center gap-2"><span className="h-3 w-px bg-text" />Base rate ({base}% rugged)</span>
        </div>
        <ul className="space-y-5">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[88px_1fr] items-center gap-3 sm:grid-cols-[110px_1fr_150px] sm:gap-4">
              <div>{r.label}</div>
              <div className="relative">
                <div className="flex h-7 overflow-hidden rounded-lg bg-raised" role="img"
                  aria-label={`${r.t.rugged} rugged, ${r.t.mixed} mixed, ${r.t.survived} survived out of ${r.t.total}`}>
                  {r.t.total > 0 && (["rugged", "mixed", "survived"] as Outcome[]).map((o) => (
                    <div key={o} className={`${OUTCOME[o].bar} h-full`} style={{ width: `${(r.t[o] / r.t.total) * 100}%` }} />
                  ))}
                </div>
                <div className="pointer-events-none absolute -inset-y-1 w-px bg-text" style={{ left: `${base}%` }} />
              </div>
              <div className="num col-span-2 text-xs text-dim sm:col-span-1 sm:text-right">
                <span className="text-danger">{r.t.rugged}</span> · {r.t.mixed} · <span className="text-safe">{r.t.survived}</span>
                <span className="ml-1">of {r.t.total}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Misses({ h }: { h: HorizonRecord }) {
  const [all, setAll] = useState(false);
  const list = useMemo(() => (all ? h.safeMisses : h.safeMisses.slice(0, 12)), [all, h.safeMisses]);
  return (
    <section className="mt-14">
      <Eyebrow>The worst kind of mistake</Eyebrow>
      <h2 className="h-section mt-3 text-3xl">Safe calls that rugged anyway</h2>
      <p className="mt-3 max-w-2xl text-dim">
        Every one is listed, so you can open it and see which numbers looked fine at the time.
        {h.falseAlarms > 0 && ` The other way round, ${h.falseAlarms} Danger ${h.falseAlarms === 1 ? "call was a false alarm" : "calls were false alarms"}: the pool survived.`}
      </p>
      {h.safeMisses.length === 0 ? (
        <div className="card mt-6 p-6 text-dim">None so far.</div>
      ) : (
        <>
          <ul className="card mt-6 divide-y divide-line overflow-hidden">
            {list.map((m) => (
              <li key={m.pool}>
                <a href={`/pool/${m.pool}`} onClick={go(`/pool/${m.pool}`)} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-raised/50">
                  <Badge v="safe" />
                  <span className="flex-1 truncate font-medium">{m.symbol ?? "Unknown"}</span>
                  <span className="num text-xs text-dim">called {ago(m.scored_at)}</span>
                  <span className="text-dim">→</span>
                </a>
              </li>
            ))}
          </ul>
          {h.safeMisses.length > list.length && (
            <button onClick={() => setAll(true)} className="mt-4 rounded-full bg-raised px-5 py-2.5 text-sm font-semibold ring-1 ring-line transition hover:bg-raised/70">
              Show all {h.safeMisses.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Rules() {
  return (
    <section className="mt-14">
      <Eyebrow>How grading works</Eyebrow>
      <h2 className="h-section mt-3 text-3xl">The rules, fixed in advance</h2>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          { o: "rugged" as const, rule: "Liquidity down 80% or more, or price down 90% or more, or under $1 traded in a day, or the pool is gone." },
          { o: "survived" as const, rule: "Liquidity at least half of what it was, and price down less than 50%." },
          { o: "mixed" as const, rule: "Anything in between. Not counted as right or wrong." },
        ].map((x) => (
          <div key={x.o} className="card p-5">
            <div className={`font-semibold ${OUTCOME[x.o].text}`}>{OUTCOME[x.o].label}</div>
            <p className="mt-2 text-sm leading-relaxed text-dim">{x.rule}</p>
          </div>
        ))}
      </div>
      <ul className="card mt-3 space-y-2 p-5 text-sm leading-relaxed text-dim">
        <li>A <span className="text-danger">Danger</span> call is right if the pool rugged. A <span className="text-safe">Safe</span> call is right if it survived. Caution isn't graded.</li>
        <li>Each scoring version is frozen before its calls are graded, and versions are never mixed, so the rules can't be tuned on answers already seen.</li>
        <li>Calls on pools under $5,000 of liquidity are left out: a pool that was already drained proves nothing.</li>
      </ul>
    </section>
  );
}
