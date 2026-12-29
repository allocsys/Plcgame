// C-6 flip DOM smoke: colony chrome always on, no direct HUD,
// first-day naming wired, menu has no colony switch, PWA intact.
// Usage: npm run build && node scripts/colony-smoke.mjs
// Screenshots go to $SMOKE_OUT (default ../../screenshots).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const out = process.env.SMOKE_OUT ?? join(root, "..", "..", "screenshots");
mkdirSync(out, { recursive: true });
const MIME = { ".html": "text/html", ".js": "text/javascript",
  ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".png": "image/png",
  ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  const file = join(dist, path === "/" ? "index.html" : path);
  if (!existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const chrome = [process.env.CHROME_PATH, "/opt/meta-chromium/chrome",
  join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1255/chrome-linux64/chrome"),
  "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: chrome,
  args: ["--no-sandbox"] });
const fail = (msg) => { throw new Error(`SMOKE FAIL: ${msg}`); };
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/?seed=7`);
  await page.waitForFunction(() => window.__plcgame?.colony);
  const dom = await page.evaluate(() => ({
    colony: document.body.classList.contains("colony"),
    bar: !!document.querySelector(".colony-bar"),
    cards: document.querySelectorAll(".colony-card").length,
    direct: [".stick", ".slot-bar", ".fight-bar", ".sneak-toggle",
      ".main-action", ".hud-wheel", ".chest-panel", ".talk-panel",
      ".pot-panel", ".daimon-button"].filter((s) => document.querySelector(s)),
    inputs: [...document.querySelectorAll(".hud-create input")]
      .map((i) => i.getAttribute("aria-label")),
  }));
  if (!dom.colony || !dom.bar) fail(`colony chrome missing ${JSON.stringify(dom)}`);
  if (dom.cards < 3) fail(`expected household cards, got ${dom.cards}`);
  if (dom.direct.length) fail(`direct HUD rendered: ${dom.direct}`);
  const want = ["Household name", "Host name", "Daimon name"];
  if (JSON.stringify(dom.inputs) !== JSON.stringify(want)) {
    fail(`naming inputs ${JSON.stringify(dom.inputs)}`);
  }
  await page.screenshot({ path: join(out, "c6-naming.png") });
  const inputs = page.locator(".hud-create input");
  await inputs.nth(0).fill("Ash House");
  await inputs.nth(1).fill("Mara");
  await inputs.nth(2).fill("Itch");
  await page.locator(".hud-create button").click();
  await page.waitForTimeout(600);
  const named = await page.evaluate(() => ({
    party: window.__plcgame.party().map((a) => a.name),
    save: window.__plcgame.saveText(),
  }));
  if (!named.party.includes("Mara")) fail(`host not named: ${named.party}`);
  if (!named.save.includes("Ash House") || !named.save.includes("Itch")) {
    fail("household/voice not in save");
  }
  await page.screenshot({ path: join(out, "c6-colony-day1.png") });
  await page.evaluate(() => window.__plcgame.openSheet("menu"));
  await page.waitForTimeout(400);
  const menu = await page.evaluate(() => document.body.innerText);
  if (/Colony mode|Turn on|Turn off/.test(menu)) fail("menu switch still present");
  await page.screenshot({ path: join(out, "c6-menu.png") });
  // ?colony is gone: even =0 boots colony, no stick.
  const page2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page2.goto(`${base}/?seed=7&colony=0`);
  await page2.waitForFunction(() => window.__plcgame?.colony);
  const legacy = await page2.evaluate(() => ({
    colony: document.body.classList.contains("colony"),
    stick: !!document.querySelector(".stick"),
  }));
  if (!legacy.colony || legacy.stick) fail(`?colony=0 not flipped ${JSON.stringify(legacy)}`);
  for (const path of ["/manifest.webmanifest", "/sw.js", "/icons/icon-192.png"]) {
    const res = await fetch(base + path);
    if (!res.ok) fail(`PWA asset ${path} -> ${res.status}`);
  }
  console.log(`SMOKE OK cards=${dom.cards} party=${named.party.join(",")} ` +
    `screenshots=${out}`);
} finally {
  await browser.close();
  server.close();
}
