import type { ReactNode } from "react";
import { navigate } from "../App.tsx";
import type { Verdict } from "../lib/api.ts";

export function Radar({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="14" fill="none" stroke="var(--color-safe)" strokeOpacity=".35" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="var(--color-safe)" strokeOpacity=".25" />
      <g className="sweep"><path d="M16 16 L16 2 A14 14 0 0 1 28.1 9 Z" fill="var(--color-safe)" fillOpacity=".35" /></g>
      <circle cx="22" cy="11" r="2" fill="var(--color-danger)" />
    </svg>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 pt-5">
        <a href="/" onClick={(e) => (e.preventDefault(), navigate("/"))} className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <Radar /> Rug Radar
        </a>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-10 pt-6">{children}</main>
      <footer className="mx-auto w-full max-w-3xl px-4 pb-8 text-xs leading-relaxed text-dim">
        <p>
          Estimates from public onchain data, not financial advice. A Safe verdict is not a promise. Data by{" "}
          <a className="underline" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>.
        </p>
      </footer>
    </div>
  );
}

const STYLE: Record<Verdict, string> = {
  safe: "bg-safe/15 text-safe ring-safe/40",
  caution: "bg-caution/15 text-caution ring-caution/40",
  danger: "bg-danger/15 text-danger ring-danger/40",
};
export function Badge({ v, big = false }: { v: Verdict; big?: boolean }) {
  return (
    <span className={`num inline-flex items-center rounded-full font-semibold uppercase tracking-wider ring-1 ${STYLE[v]} ${big ? "px-4 py-1.5 text-base" : "px-2.5 py-0.5 text-[11px]"}`}>
      {v}
    </span>
  );
}
