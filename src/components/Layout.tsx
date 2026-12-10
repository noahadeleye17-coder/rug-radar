import type { MouseEvent, ReactNode } from "react";
import { navigate } from "../App.tsx";
import type { Verdict } from "../lib/api.ts";

export const go = (to: string) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  navigate(to);
};

/** One full turn of the radar sweep, in seconds. Must match .sweep in index.css. */
export const SWEEP_SECONDS = 4;
/** The sweep's leading edge starts 60° clockwise from 12 o'clock (the wedge spans 0–60°). */
const SWEEP_LEAD_DEG = 60;

/**
 * A radar blip: hidden until the sweep's leading edge reaches it, then it flashes and fades.
 * The delay comes from the blip's angle around the centre, so it lights up exactly as the sweep passes.
 */
export function Blip({ cx, cy, r, center, fill }: { cx: number; cy: number; r: number; center: number; fill: string }) {
  const angle = (Math.atan2(cx - center, center - cy) * 180) / Math.PI;
  const delay = (((angle - SWEEP_LEAD_DEG) % 360) + 360) % 360 / 360 * SWEEP_SECONDS;
  return <circle cx={cx} cy={cy} r={r} fill={fill} className="blip" style={{ animationDelay: `${delay.toFixed(3)}s` }} />;
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="14.5" fill="none" stroke="var(--color-lime)" strokeOpacity=".35" />
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="var(--color-lime)" strokeOpacity=".25" />
      <g className="sweep"><path d="M16 16 L16 1.5 A14.5 14.5 0 0 1 28.6 8.8 Z" fill="var(--color-lime)" fillOpacity=".4" /></g>
      <circle cx="16" cy="16" r="1.6" fill="var(--color-lime)" />
      <Blip cx={22.5} cy={10.5} r={2.2} center={16} fill="var(--color-danger)" />
    </svg>
  );
}

function Nav() {
  const link = "rounded-full px-3 py-1.5 text-sm text-dim transition hover:text-text";
  return (
    <div className="sticky top-3 z-30 px-3 sm:top-4">
      <nav className="glass mx-auto flex max-w-5xl items-center justify-between rounded-full py-1.5 pl-4 pr-1.5">
        <a href="/" onClick={go("/")} className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <Logo /> Rug Radar
        </a>
        <div className="hidden items-center gap-1 md:flex">
          <a href="/#feed" className={link}>Live calls</a>
          <a href="/#how" className={link}>How it works</a>
          <a href="/#checks" className={link}>The 13 checks</a>
          <a href="/track-record" onClick={go("/track-record")} className={link}>Track record</a>
        </div>
        <a href="/#feed" className="rounded-full bg-lime px-4 py-2 text-sm font-semibold text-bg transition hover:brightness-110 active:scale-95">
          See live calls ↗
        </a>
      </nav>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Nav />
      <main className="flex-1">{children}</main>
      <footer className="mx-auto mt-24 w-full max-w-5xl border-t border-line px-5 py-10 text-sm text-dim">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-2 font-semibold text-text"><Logo size={22} /> Rug Radar</div>
          <p className="max-w-md leading-relaxed">
            Estimates from public onchain data, not financial advice. A Safe verdict is not a promise, and a Danger verdict
            is not an accusation. It means the numbers look risky.
          </p>
        </div>
        <p className="mt-8 text-xs">
          Data by{" "}
          <a className="text-text underline underline-offset-4" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>
          {" "}· Mint and freeze authority read from Solana.
        </p>
      </footer>
    </div>
  );
}

/** Small label above a section heading: a lime dot and a word. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 text-sm font-medium text-lime">
      <span className="h-1.5 w-1.5 rounded-full bg-lime shadow-[0_0_10px_var(--color-lime)]" />
      {children}
    </p>
  );
}

const STYLE: Record<Verdict, string> = {
  safe: "bg-safe/12 text-safe ring-safe/35",
  caution: "bg-caution/12 text-caution ring-caution/35",
  danger: "bg-danger/12 text-danger ring-danger/35",
};
const LABEL: Record<Verdict, string> = { safe: "Safe", caution: "Caution", danger: "Danger" };

export function Badge({ v, big = false }: { v: Verdict; big?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold ring-1 ${STYLE[v]} ${big ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs"}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {LABEL[v]}
    </span>
  );
}
