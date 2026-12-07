// Takes the README screenshots with headless Chrome over the DevTools protocol.
// Usage: node scripts/screenshots.mjs <out-dir> <shot.json>   (shot list: [{name, url, width?, height?, full?, scale?, cookie?, wait?}])
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [outDir, listFile] = process.argv.slice(2);
const shots = JSON.parse(readFileSync(listFile, "utf8"));
const chrome = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9333;
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "ltw-"))}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(250);
  target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) pending.get(m.id)(m), pending.delete(m.id);
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });

await send("Page.enable");
await send("Network.enable");
for (const s of shots) {
  const w = s.width ?? 390, h = s.height ?? 844;
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: s.scale ?? 2, mobile: w < 600 });
  if (s.cookie) await send("Network.setCookie", { name: s.cookie.name, value: s.cookie.value, url: s.url });
  await send("Page.navigate", { url: s.url });
  await sleep(s.wait ?? 5000);
  let clip;
  if (s.full) {
    const m = await send("Page.getLayoutMetrics");
    clip = { x: 0, y: 0, width: w, height: Math.ceil(m.result.cssContentSize.height), scale: 1 };
  }
  const { result } = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  writeFileSync(join(outDir, `${s.name}.png`), Buffer.from(result.data, "base64"));
  console.log("saved", s.name);
}
ws.close();
proc.kill();
