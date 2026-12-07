import type { Check, CheckResult, PoolCall } from "../lib/api.ts";
import { ago, short } from "../lib/format.ts";
import { Badge } from "./Layout.tsx";

export const RESULT: Record<CheckResult, { label: string; dot: string; text: string }> = {
  pass: { label: "Pass", dot: "bg-safe", text: "text-safe" },
  warn: { label: "Warn", dot: "bg-caution", text: "text-caution" },
  fail: { label: "Fail", dot: "bg-danger", text: "text-danger" },
  unknown: { label: "No data", dot: "bg-dim", text: "text-dim" },
};

const ORDER: Record<CheckResult, number> = { fail: 0, warn: 1, unknown: 2, pass: 3 };
export const worstFirst = (checks: Check[]) => [...checks].sort((a, b) => ORDER[a.result] - ORDER[b.result]);

/** A real call, drawn like a product screenshot. Used in the hero. */
export function CallCard({ call }: { call: PoolCall }) {
  const v = call.verdict;
  const counts = v.checks.reduce((m, c) => ((m[c.result] = (m[c.result] ?? 0) + 1), m), {} as Record<CheckResult, number>);
  return (
    <div className="card overflow-hidden p-0 text-left shadow-[0_40px_120px_-40px_rgb(140_255_46/0.25)]">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3 text-xs text-dim">
        <span className="h-2.5 w-2.5 rounded-full bg-raised" />
        <span className="h-2.5 w-2.5 rounded-full bg-raised" />
        <span className="h-2.5 w-2.5 rounded-full bg-raised" />
        <span className="num ml-3 truncate">rugradar / pool / {short(v.pool)}</span>
        <span className="ml-auto shrink-0">scored {ago(v.scored_at)}</span>
      </div>
      <div className="grid gap-5 p-5 sm:grid-cols-[1fr_1.35fr] sm:p-6">
        <div>
          <Badge v={v.verdict} big />
          <h3 className="h-section mt-4 text-3xl">{v.name || v.symbol}</h3>
          <p className="num mt-1 text-xs text-dim">{v.dex}</p>
          <p className="mt-4 text-sm leading-relaxed text-text/85">{v.inputs.summary}</p>
          <div className="mt-5 grid grid-cols-3 gap-2">
            {(["fail", "warn", "pass"] as const).map((r) => (
              <div key={r} className="card-sm rounded-2xl bg-raised/60 px-3 py-2.5">
                <div className={`num text-xl ${RESULT[r].text}`}>{counts[r] ?? 0}</div>
                <div className="text-[11px] text-dim">{RESULT[r].label}</div>
              </div>
            ))}
          </div>
        </div>
        <ul className="space-y-1.5">
          {worstFirst(v.checks).slice(0, 6).map((c) => (
            <li key={c.key} className="flex items-center gap-3 rounded-xl bg-raised/50 px-3 py-2 text-sm">
              <span className={`h-2 w-2 shrink-0 rounded-full ${RESULT[c.result].dot}`} />
              <span className="flex-1 truncate text-text/85">{c.label}</span>
              <span className="num shrink-0 text-xs">{c.display}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
