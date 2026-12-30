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
      ".pot-panel", ".daimon-button",
      // Direct remnants: not built in colony (scenario-only).
      ".hud-action", ".hud-party", ".hud-clock", ".hud-vitals",
      ".hud-needs", ".hud-mind"].filter((s) => document.querySelector(s)),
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
  // HUD polish: 320/360/390 zones do not overlap, targets >=44,
  // panels replace instead of stacking.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(() => window.__plcgame.openSheet(null));
    await page.waitForTimeout(250);
    const zones = await page.evaluate(() => {
      const rect = (sel) => {
        const n = document.querySelector(sel);
        if (!n || n.hidden || getComputedStyle(n).display === "none") return null;
        const r = n.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      const hit = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w &&
        a.y < b.y + b.h && b.y < a.y + a.h;
      const bar = rect(".colony-bar"), cards = rect(".colony-cards");
      const tabs = rect(".hud-bottom"), alerts = rect(".colony-alerts");
      const goal = rect(".hud-corner");
      const small = [...document.querySelectorAll(
        ".colony-speed,.colony-card,.hud-tab,.colony-tasks-tab," +
        ".colony-alert-icon,.colony-kin-ask")]
        .filter((n) => n.offsetParent !== null)
        .map((n) => n.getBoundingClientRect())
        .filter((r) => r.height < 44 || r.width < 24).length;
      return { barCards: hit(bar, cards), cardsTabs: hit(cards, tabs),
        alertsGoal: hit(alerts, goal), barGoal: hit(bar, goal),
        barAlerts: hit(bar, alerts), small,
        overflow: document.documentElement.scrollWidth > innerWidth };
    });
    if (Object.values(zones).some(Boolean)) {
      fail(`zones overlap at ${width}: ${JSON.stringify(zones)}`);
    }
    // Alert icons v2: rail top-left under clock, 44px icons or
    // all-quiet check, centre clear; tap expands ONE detail.
    const rail = await page.evaluate(() => {
      const icons = [...document.querySelectorAll(".colony-alert-icon")];
      const quiet = !!document.querySelector(".colony-alert-quiet");
      const box = document.querySelector(".colony-alerts")
        ?.getBoundingClientRect();
      return { icons: icons.length, quiet,
        sizes: icons.map((n) => n.getBoundingClientRect().width),
        left: box?.x ?? -1, top: box?.y ?? -1 };
    });
    if (!rail.icons && !rail.quiet) fail(`alert rail empty at ${width}`);
    if (rail.sizes.some((w) => w < 44)) fail(`alert icon <44 at ${width}`);
    if (rail.left > 24 || rail.top < 40) {
      fail(`alert rail misplaced at ${width}: ${JSON.stringify(rail)}`);
    }
    if (rail.icons) {
      await page.locator(".colony-alert-icon").first().click();
      await page.waitForTimeout(200);
      const detail = await page.evaluate(() => {
        const boxes = document.querySelectorAll(".colony-alert-detail");
        const r = boxes[0]?.getBoundingClientRect();
        return { count: boxes.length, right: r ? r.x + r.width : 0,
          jumps: document.querySelectorAll(".colony-alert-jump").length };
      });
      if (detail.count !== 1 || !detail.jumps || detail.right > width) {
        fail(`alert detail at ${width}: ${JSON.stringify(detail)}`);
      }
      await page.screenshot({ path: join(out, `alerts-${width}.png`) });
      await page.locator(".colony-alert-icon").first().click();
      await page.waitForTimeout(200);
      const closed = await page.evaluate(() =>
        document.querySelectorAll(".colony-alert-detail").length);
      if (closed) fail(`alert detail did not close at ${width}`);
    }
    await page.screenshot({ path: join(out, `hud-${width}.png`) });
  }
  await page.evaluate(() => window.__plcgame.openSheet("bag"));
  await page.waitForTimeout(250);
  await page.locator(".colony-card").first().click();
  await page.waitForTimeout(250);
  const replaced = await page.evaluate(() => ({
    sheet: !document.querySelector(".hud-sheet").hidden,
    inspector: !document.querySelector(".colony-inspector").hidden,
  }));
  if (replaced.sheet || !replaced.inspector) {
    fail(`panels stack instead of replace: ${JSON.stringify(replaced)}`);
  }
  await page.screenshot({ path: join(out, "hud-inspector.png") });
  // Compact inspector at 320: 4 need chips, pills, icon verbs
  // (no "Pin:"), roster 36px, sheet <=55dvh, no overflow.
  await page.setViewportSize({ width: 320, height: 740 });
  await page.waitForTimeout(250);
  const compact = await page.evaluate(() => {
    const sheet = document.querySelector(".colony-inspector");
    const verbs = [...document.querySelectorAll(".colony-verb")]
      .map((n) => n.textContent.trim());
    const picks = [...document.querySelectorAll(
      ".colony-inspector .colony-pick")]
      .map((n) => n.getBoundingClientRect().height);
    return {
      chips: document.querySelectorAll(".colony-chip").length,
      pills: document.querySelectorAll(".colony-pill").length,
      verbs, picks,
      sheetH: sheet.getBoundingClientRect().height,
      overflow: document.documentElement.scrollWidth > innerWidth,
      voice: !!document.querySelector(".colony-host"),
    };
  });
  if (compact.chips !== 4 || compact.pills < 2 || !compact.verbs.length ||
      compact.verbs.some((v) => v.includes("Pin:")) ||
      compact.picks.some((h) => h !== 36) ||
      compact.sheetH > 740 * 0.55 + 1 || compact.overflow) {
    fail(`compact inspector at 320: ${JSON.stringify(compact)}`);
  }
  await page.screenshot({ path: join(out, "inspector-320.png") });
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
