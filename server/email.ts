// Survival Watch emails through Resend. Plain, short, no financial advice.

import { Resend } from "resend";
import type { Holding } from "./watch.js";

const FROM = () => process.env.RESEND_FROM || "Long Tail Wrapped <onboarding@resend.dev>";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const LABEL = { healthy: "Healthy", weakening: "Weakening", dying: "Dying" } as const;

async function send(to: string, subject: string, html: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const { error } = await new Resend(key).emails.send({ from: FROM(), to, subject, html, text });
  if (error) throw new Error(`Email failed: ${error.message}`);
}

const wrap = (body: string) =>
  `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:24px;color:#121214">${body}
  <p style="color:#6f6a64;font-size:12px;margin-top:32px">Survival Watch by Long Tail Wrapped. Data by CoinGecko. Estimates, not financial advice.</p></div>`;

export function sendVerifyEmail(to: string, link: string) {
  return send(
    to,
    "Confirm your email for Survival Watch",
    wrap(`<h2 style="margin:0 0 12px">One click and you're set</h2>
      <p>Confirm this address and we'll email you when a token you hold starts to look like it's dying.</p>
      <p><a href="${esc(link)}" style="display:inline-block;background:#e2312b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Confirm my email</a></p>
      <p style="color:#6f6a64;font-size:13px">If you didn't ask for this, ignore it and nothing happens.</p>`),
    `Confirm your email for Survival Watch: ${link}\n\nIf you didn't ask for this, ignore it.`,
  );
}

export function sendAlertEmail(to: string, worse: Holding[], pageUrl: string) {
  const names = worse.map((h) => h.symbol).join(", ");
  const rows = worse
    .map((h) => `<li style="margin-bottom:12px"><b>${esc(h.symbol)}</b>: ${LABEL[h.status]}<br><span style="color:#6f6a64">${h.reasons.map(esc).join(". ")}.</span></li>`)
    .join("");
  return send(
    to,
    worse.length === 1 ? `${worse[0].symbol} is looking ${LABEL[worse[0].status].toLowerCase()}` : `${worse.length} of your tokens got worse this week`,
    wrap(`<h2 style="margin:0 0 12px">Something changed in your bags</h2><ul style="padding-left:18px">${rows}</ul>
      <p><a href="${esc(pageUrl)}" style="color:#e2312b;font-weight:600">See all your holdings</a></p>`),
    `These tokens got worse: ${names}\n\n${worse.map((h) => `${h.symbol}: ${LABEL[h.status]}. ${h.reasons.join(". ")}.`).join("\n")}\n\n${pageUrl}`,
  );
}
