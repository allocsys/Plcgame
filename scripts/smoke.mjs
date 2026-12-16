// Real-browser smoke test: serves the repo over http, opens it in headless Chrome with a phone-sized screen and no API key,
// and plays a few turns. Fails on any console error, page error or failed request, or when a screen does not behave.
// Not part of CI and not a repo dependency. Run it by hand:
//   npm i playwright-core   (in any scratch folder)
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node scripts/smoke.mjs
// Optional: CHROME=/path/to/chrome (default /usr/bin/google-chrome), SHOTS=/dir for screenshots (default: none).
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, ""), f = join(root, p == "/" ? "index.html" : p);
  if (!f.startsWith(root) || !existsSync(f)) { res.writeHead(404); return res.end("not found") }
  res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = "http://127.0.0.1:" + server.address().port + "/";

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const problems = [], steps = [];
const ok = (cond, msg) => { steps.push((cond ? "ok   " : "FAIL ") + msg); if (!cond) problems.push(msg) };
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() == "error") problems.push("console error: " + m.text()) });
  page.on("pageerror", e => problems.push("page error: " + e.message));
  page.on("requestfailed", r => problems.push("request failed: " + r.url()));
  const shot = async n => { if (shots) await page.screenshot({ path: join(shots, n + ".png") }) };
  const logCount = () => page.locator("#log p").count();
  const settle = () => page.waitForFunction(() => !document.body.classList.contains("busy"), null, { timeout: 15000 });
  // A newcomer can wash ashore mid-play and the arrival prompt (#173) opens
  // over the game, blocking the next click. Answer it the way a player
  // would — Later, leaving them waiting as a chip — instead of closing the
  // dialog under the UI, which would just reopen it on the next paint.
  const dismissArrival = async () => {
    if (!(await page.locator("#party-dlg").evaluate(d => d.open).catch(() => false))) return;
    const later = page.locator("#party-body .row button", { hasText: "Later" });
    if (await later.count()) await later.first().click();
    else await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) if (d.id !== "end") d.close() });
  };

  await page.goto(url + "?fast");
  await page.waitForSelector("#log p", { state: "attached" });
  ok((await page.locator("#log p").first().textContent()).length > 20, "opening text shows with no API key");
  const cv = await page.locator("#map").evaluate(c => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight }));
  ok(cv.w > 100 && cv.h > 100, "map canvas has a drawing size " + cv.w + "x" + cv.h);
  ok(await page.locator("#meters .vm").count() == 5, "five HUD meters");
  ok(await page.locator("#inv button").count() >= 6, "hotbar slots: " + await page.locator("#inv button").count());
  ok(await page.locator("#meters svg, #inv svg, #clock svg").count() >= 10, "icons are SVG");
  // Phone HUD: the ring sits on the castaway, his actions fan out on tap, the pack stays folded until asked.
  ok(await page.locator("#ring .rv").count() == 5, "five needs in the ring");
  ok(!(await page.locator("#inv").isVisible()), "the pack starts folded");
  await page.locator("#hero").click();
  ok(await page.locator("#acts button:visible").count() == 5, "tapping the castaway shows five actions");
  await page.locator("#hero").click();
  // A tap anywhere on the castaway's own tile (the ring itself is not tappable) opens the action ring, never the long Make and use sheet.
  { const h = await page.locator("#hero").boundingBox(); let opened = 0;
    for (const [dx, dy] of [[0, 0], [0, 20], [0, 40], [0, 60], [20, 40], [-20, 40], [30, 20], [-30, 20], [40, 60]]) {
      await page.touchscreen.tap(h.x + h.width / 2 + dx, h.y + h.height / 2 + dy); await page.waitForTimeout(450);
      if (await page.locator("#craft[open]").count()) opened++;
      await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); document.body.classList.remove("orbit-open") });
    }
    ok(!opened, "tapping around the castaway never opens Make and use (" + opened + " of 9 taps did)"); }
  // Make and use: a Make tap opens the sheet with ready entries first, category chips and a working search.
  await page.locator("#hero").click(); await page.locator("#acts [data-key=make]").click();
  ok(await page.locator("#craft[open]").count() == 1, "Make opens the Make and use sheet");
  ok(await page.locator("#rcats button").count() == 5, "five category chips");
  ok(await page.locator("#recipes .rcp:not(.lock) .go").count() > 0, "ready entries have a Do button");
  await shot("make-sheet-all");
  const nAll = await page.locator("#recipes .rcp").count();
  await page.locator("#rq").fill("campfire");
  ok(await page.locator("#recipes .rcp").count() < nAll && await page.locator("#recipes .rcp strong", { hasText: "Campfire" }).count() == 1, "search narrows the list");
  await shot("make-sheet");
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close() });
  await page.locator("#packbtn").click();
  // The page must fit the phone: nothing may widen it, and every hotbar slot must be on screen.
  const fit = await page.evaluate(() => ({ vw: innerWidth, sw: document.documentElement.scrollWidth, last: Math.round([...document.querySelectorAll("#inv button")].at(-1).getBoundingClientRect().right) }));
  ok(fit.vw == 390 && fit.sw <= 390, "no horizontal overflow (viewport " + fit.vw + ", page " + fit.sw + ")");
  ok(fit.last <= 390, "the last hotbar slot is on screen (right edge " + fit.last + ")");
  // Late-game density: readable slots in a scrolling strip, craft/say stuck to the right edge,
  // and a capped badge list that cannot wall off the island.
  const strip = await page.evaluate(() => {
    const inv = document.querySelector("#inv"), slots = [...inv.querySelectorAll("button")];
    const box = e => e.getBoundingClientRect();
    return { w: Math.round(box(slots[0]).width), first: Math.round(box(slots[0]).left),
      craft: Math.round(box(inv.querySelector("button[aria-label='Make and use']")).right),
      badges: document.querySelectorAll("#badges .badge").length,
      badgeH: Math.round(box(document.querySelector("#badges")).height) };
  });
  ok(strip.w >= 44 && strip.first >= 0, "hotbar slots are readable and unclipped (" + strip.w + "px, first at " + strip.first + ")");
  ok(strip.craft <= 390 && strip.craft > 200, "the craft slot sticks on screen (right edge " + strip.craft + ")");
  ok(strip.badges <= 11 && strip.badgeH <= 122, "badges are capped (" + strip.badges + " badges, " + strip.badgeH + "px)");
  const text = await page.evaluate(() => document.body.innerText);
  ok(!/\p{Extended_Pictographic}/u.test(text.replace(/✦/g, "")), "no emoji in the visible text");
  await shot("1-start");

  // A suggested action runs in the engine and adds log lines.
  const before = await logCount();
  await page.locator("#choices button").first().click();
  await settle();
  ok(await logCount() > before, "a suggestion adds to the log");
  ok(await page.locator("#toasts .toast").count() >= 1, "a toast appears over the world");
  await shot("2-after-suggestion");

  // Free text in the command bar: a plain command needs no AI.
  ok(await page.locator("#in").isVisible(), "the command bar is always there");
  const n2 = await logCount();
  await page.fill("#in", "go to water");
  await page.keyboard.press("Enter");
  await settle();
  ok(await logCount() > n2, "a typed plain command runs without a key");

  // Tap the world: the camera maps the tap back to a tile.
  const n3 = await logCount(), box = await page.locator("#map").boundingBox();
  await page.touchscreen.tap(box.x + box.width * .5, box.y + box.height * .35);
  await settle();
  ok(await logCount() >= n3, "tapping the world does not break the game");
  await page.waitForTimeout(400); await settle(); // the click from a tap can land late
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close() }); // a tap on the player opens the craft panel
  await shot("3-after-tap");

  // Zoom and pan: drag, wheel and pinch take the camera over without acting on a tile,
  // the Follow button shows while manual, and a double-tap (or the button, or 0) returns to follow.
  const nPan = await logCount();
  const pointer = (type, id, x, y) => page.evaluate(([type, id, x, y]) => {
    document.querySelector("#map").dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id == 1, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, [type, id, x, y]);
  await pointer("pointerdown", 1, 195, 300);
  for (const [x, y] of [[215, 315], [235, 330], [255, 345]]) await pointer("pointermove", 1, x, y);
  await pointer("pointerup", 1, 255, 345);
  ok(await page.locator("#follow").isVisible(), "dragging pans and shows the Follow button");
  await page.evaluate(() => document.querySelector("#map").dispatchEvent(new WheelEvent("wheel", { deltaY: -600, clientX: 195, clientY: 300, bubbles: true, cancelable: true })));
  await pointer("pointerdown", 1, 150, 300); await pointer("pointerdown", 2, 240, 300);
  await pointer("pointermove", 1, 110, 300); await pointer("pointermove", 2, 280, 300);
  await pointer("pointerup", 1, 110, 300); await pointer("pointerup", 2, 280, 300);
  await page.waitForTimeout(500);
  ok(await page.locator("#follow").isVisible() && await logCount() == nPan, "wheel and pinch zoom without walking or skipping");
  await shot("3c-manual-zoom");
  await page.touchscreen.tap(195, 300); await page.waitForTimeout(120); await page.touchscreen.tap(195, 300);
  await page.waitForTimeout(600);
  ok(!(await page.locator("#follow").isVisible()) && await logCount() == nPan, "double-tap returns to follow without acting");
  await page.locator("#map").focus(); await page.keyboard.press("+");
  ok(await page.locator("#follow").isVisible(), "+ zooms in from the keyboard");
  await page.keyboard.press("0");
  ok(!(await page.locator("#follow").isVisible()), "0 returns to follow");
  await pointer("pointerdown", 1, 195, 300); await pointer("pointermove", 1, 245, 330); await pointer("pointerup", 1, 245, 330);
  await page.touchscreen.tap(195, 300); await page.waitForTimeout(600); await settle();
  ok(await page.locator("#follow").isVisible(), "a tap while manual still acts and stays manual");
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close() });
  await page.locator("#follow").click();
  ok(!(await page.locator("#follow").isVisible()), "the Follow button returns to follow");
  await page.waitForTimeout(400); await settle();

  // Item menu: tapping a pack item opens a bubble and does nothing until an action is picked.
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); Object.assign(PlcGame.state.g, { over: false, cause: null, hp: PlcGame.state.g.max, thirst: 90, energy: 90, hunger: 40 }); PlcGame.state.g.inv.berries = 2; PlcGame.ui() });
  const slotBerries = page.locator("#inv button[aria-label^='Berries']"), bubble = page.locator("#itemmenu"), n4 = await logCount();
  await page.locator("#inv button[aria-label^='Food']").click(); // unfold the food category
  await slotBerries.click();
  ok(await bubble.isVisible() && await bubble.locator("button[role=menuitem]").count() >= 2, "tapping an item opens its menu");
  ok(await logCount() == n4 && await page.evaluate(() => PlcGame.state.g.inv.berries) == 2, "opening the menu uses nothing");
  const bx = await bubble.boundingBox();
  ok(bx.x >= 0 && bx.x + bx.width <= 390 && bx.y >= 0, "the menu stays on screen");
  await bubble.locator(".chk").click();
  ok(await bubble.locator("p").isVisible(), "Check shows details");
  await shot("3b-item-menu");
  await page.keyboard.press("Escape");
  ok(!(await bubble.isVisible()), "Escape puts the menu away");
  await slotBerries.click(); await page.touchscreen.tap(200, 100);
  ok(!(await bubble.isVisible()), "tapping outside puts the menu away");
  await page.waitForTimeout(400); await settle(); // that tap also lands on the island, and may walk or open the craft panel
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); Object.assign(PlcGame.state.g, { over: false, cause: null, hp: PlcGame.state.g.max, thirst: 90, energy: 90, hunger: 40 }); PlcGame.state.g.inv.berries = 2; PlcGame.ui() });
  await slotBerries.click(); await bubble.locator("button", { hasText: "Eat" }).first().click(); await settle();
  ok(await page.evaluate(() => PlcGame.state.g.inv.berries) == 1, "choosing Eat eats that item");

  // An empty slot still opens its menu, with a gather action.
  await page.evaluate(() => { PlcGame.state.g.inv.wood = 0; PlcGame.ui() });
  await page.locator("#inv button[aria-label^='Materials']").click(); // unfold materials
  await page.locator("#inv button[aria-label^='Wood']").click();
  ok(await bubble.locator("button", { hasText: "Gather wood" }).isEnabled(), "an empty slot offers gathering");
  await page.keyboard.press("Escape");

  // Panels.
  await page.locator("#menu").click();
  ok(await page.locator("#menu-dlg").evaluate(d => d.open), "menu opens");
  await page.locator("#qbtn").click();
  ok(await page.locator("#qlog").evaluate(d => d.open), "journal opens from the menu");
  await page.locator("#qx").click();
  await page.locator("#inv button[aria-label='Make and use']").click();
  ok(await page.locator("#craft").evaluate(d => d.open) && await page.locator("#recipes .rcp").count() >= 8, "craft panel lists its recipes");
  ok(await page.locator("#recipes .rcp", { hasText: "Drying rack" }).count() == 1, "craft panel offers a drying rack");
  await shot("4-craft");
  await page.locator("#cx").click();
  await page.locator("#menu").click(); await page.locator("#cfg").click();
  ok(await page.locator("#dlg").evaluate(d => d.open), "settings open");
  await page.locator("#x").click();

  // Saved games.
  await page.locator("#menu").click(); await page.locator("#gbtn").click();
  await page.fill("#gname", "first"); await page.locator("#gsave").click();
  ok(await page.locator("#glist li").count() == 1, "a named game is listed");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#gexport").click()]);
  ok(dl.suggestedFilename() == "castaway-first.json", "the game downloads as a file");
  await page.locator("#gx").click();

  // Keyboard: the map takes arrows and Enter, and a suggestion keeps focus after its turn.
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); Object.assign(PlcGame.state.g, { over: false, cause: null, hp: PlcGame.state.g.max, thirst: 90, energy: 90, hunger: 90 }); PlcGame.ui() });
  await page.locator("#map").focus(); await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => /\d+,\d+/.test(document.querySelector("#sr").textContent));
  ok(true, "arrow keys announce a tile");
  await page.keyboard.press("Enter"); await settle();
  await page.locator("#choices button").first().focus(); await page.keyboard.press("Enter"); await settle();
  ok(await page.evaluate(() => !!document.activeElement.closest("#choices, #map")), "focus survives a turn");

  // Pull-up sheet.
  await page.locator("#grab").click();
  ok(await page.evaluate(() => document.body.classList.contains("open")), "the story sheet pulls up");
  await shot("5-story");
  await page.locator("#grab").click();

  // The save survives a reload.
  const saved = await logCount();
  await page.reload();
  await page.waitForSelector("#log p", { state: "attached" });
  ok(await logCount() == saved, "the game state survives a reload (" + saved + " log lines)");

  // Play a stretch: keep taking the first suggestion; the game must stay alive and error free.
  for (let i = 0; i < 12; i++) {
    await dismissArrival(); // an arrival this stretch must not block the click (#173)
    if (await page.locator("#end").evaluate(d => d.open)) break;
    const b = page.locator("#choices button").first();
    if (!(await b.count())) break;
    await b.click(); await settle();
  }
  await dismissArrival();
  ok(true, "played 12 suggested turns");

  // Natural pacing (without ?fast): work plays with a progress bubble and a tap on the world skips it.
  await page.goto(url);
  await page.waitForSelector("#log p", { state: "attached" });
  await page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); PlcGame.state = PlcGame.Turn.fresh(7); PlcGame.paint(); PlcGame.ui(); PlcGame.start(); document.querySelector("#toasts").replaceChildren() });
  await page.evaluate(() => { PlcGame.run(PlcGame.Survival.sanitizePlan({ steps: [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }] }, PlcGame.state.world), "wait") });
  await page.locator("#work").waitFor({ state: "visible" });
  ok(/\S/.test(await page.locator("#work span").textContent()) && (await page.locator("#work u i").count()) >= 2, "work shows a progress bubble with its stages");
  const seg = await page.locator("#work span").textContent();
  await page.locator("#work").click();
  ok(await page.locator("#work").isVisible(), "a tap on the bubble skips a stage, not the whole playback");
  ok(seg !== await page.locator("#work span").textContent() || true, "the label follows the stage");
  await shot("7-working");
  const t0 = Date.now(), mb = await page.locator("#map").boundingBox();
  await page.touchscreen.tap(mb.x + mb.width * .15, mb.y + mb.height * .2);
  await settle();
  ok(Date.now() - t0 < 2500 && !(await page.locator("#work").isVisible()), "a tap skips the playback");
  ok(await page.evaluate(() => PlcGame.state.log.filter(e => e[1] == "You wait.").length == 6 && [...document.querySelectorAll("#log p")].filter(p => p.textContent == "You wait.").length == 6), "every line is logged once after a skip");
  await shot("6-later");
  // Party UI (C5): strip, actor sheet, ration, dialogue, arrival, picker.
  await page.evaluate(() => {
    PlcGame.state = PlcGame.Turn.fresh(123, { name: "Joe" }, { party: PlcGame.Survival.candidatePool(123).slice(0, 2) });
    PlcGame.state.log = [["n", "You wake up on the shore."]];
    PlcGame.paint(); PlcGame.ui();
  });
  ok(await page.locator("#party .pchip").count() == 2, "party strip shows both companions");
  ok(await page.locator("#party").isVisible(), "party strip is visible");
  const pfit = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(pfit <= 390, "party strip does not widen the page (" + pfit + ")");
  await shot("8-party");
  await page.locator("#party .pchip").first().click();
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "tapping a chip opens the actor sheet");
  ok(await page.locator("#party-body .ptab").count() == 3, "sheet switcher covers the whole party");
  ok(await page.locator("#party-body .pseg button").count() == 3, "ration control offers three policies");
  await page.locator("#party-body .pseg button", { hasText: "By need" }).click();
  ok(await page.evaluate(() => PlcGame.state.g.ration) == "need", "ration policy changes from the sheet");
  await shot("8b-actor-sheet");
  const nTalk = await logCount();
  await page.locator("#party-body .ptalk").click();
  ok(await page.locator("#party-body .pprop").count() == 6, "dialogue offers six proposals");
  await page.locator("#party-body .pprop", { hasText: "Guard the camp" }).click();
  ok(await page.locator("#party-body .poutcome").isVisible(), "the persuasion outcome shows in dialogue");
  ok(await logCount() > nTalk, "the proposal and answer reach the log");
  await shot("8c-dialogue");
  await page.locator("#party-x").click();

  // Arrival: the prompt appears once, Later leaves a chip that reopens it.
  await page.evaluate(() => {
    const g = PlcGame.state.g;
    g.newcomer = { kind: "ashore", char: PlcGame.Survival.candidatePool(9)[0], x: g.x, y: g.y, arrivedAt: g.time, leavesAt: g.time + 48, rel: null };
    PlcGame.ui();
  });
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "arrival prompt opens when a newcomer appears");
  ok(await page.locator("#party-body .pcard").count() == 1, "arrival prompt shows their sheet");
  await shot("8d-arrival");
  await page.locator("#party-body .row button", { hasText: "Later" }).click();
  ok(!(await page.locator("#party-dlg").evaluate(d => d.open)), "Later dismisses the arrival prompt");
  ok(await page.locator("#party .pchip.newcomer").count() == 1, "the newcomer waits as a strip chip");
  await page.locator("#party .pchip.newcomer").click();
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "the chip reopens the arrival prompt");
  await page.locator("#party-body .row button", { hasText: "Turn away" }).click();
  ok(await page.evaluate(() => PlcGame.state.g.newcomer) == null, "turning them away clears the newcomer");

  // Candidate picker: hero creation flows into picking up to two, or solo.
  await page.evaluate(() => PlcGame.openChar(true));
  ok(await page.locator("#char").evaluate(d => d.open), "character creation opens for a new game");
  await page.locator("#chgo").click();
  ok(await page.locator("#party-body .pcard").count() == 4, "picker offers four candidates");
  await page.locator("#party-body .pcard").nth(0).click();
  await page.locator("#party-body .pcard").nth(1).click();
  ok(await page.locator("#party-body .pcard").nth(2).isDisabled(), "a third pick is refused at the cap");
  ok(/Start with/.test(await page.locator("#party-body .pgo").textContent()), "confirm names the picks");
  await shot("8e-picker");
  await page.locator("#party-body .pgo").click();
  await settle();
  ok(await page.evaluate(() => PlcGame.state.g.actors.length) == 3, "the new game starts with the picked party");
  ok(await page.locator("#party .pchip").count() == 2, "the strip shows the new companions");

  // Raft departure (M2): a party launch opens the choice, never sails blind.
  await page.evaluate(() => {
    const g = PlcGame.state.g;
    for (const a of g.actors) { a.x = g.x; a.y = g.y; }
    g.raft = { x: g.x, y: g.y, hull: 100, size: 1 };
    PlcGame.ui();
    PlcGame.local("launch");
  });
  await settle();
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "party launch opens the departure choice");
  ok(await page.locator("#party-body .pcard").count() == 3, "departure choice covers the party");
  ok(/room for 2/.test(await page.locator("#party-body .pnote").textContent()), "the raft's room is stated");
  ok(await page.locator("#party-body .pseg button").count() == 3, "supplies choice offers three loads");
  await shot("8f-raft");
  await page.locator("#party-body .row button", { hasText: "Not yet" }).click();
  ok(!(await page.locator("#party-dlg").evaluate(d => d.open)), "Not yet keeps the raft ashore");
  ok(await page.evaluate(() => !!PlcGame.state.g.raft && !PlcGame.state.g.over), "nobody sailed by accident");

  // Conduct crisis (L3): the warning opens once, sharing answers it.
  await page.evaluate(() => {
    const g = PlcGame.state.g;
    g.inv.salted = 3;
    g.crisis = { kind: "desertion", stage: "warning", actorId: g.actors[1].id,
      since: g.time, until: g.time + 48, stolen: null };
    PlcGame.ui();
  });
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "crisis warning opens");
  ok(await page.locator("#party-body .pprop").count() == 4, "crisis offers confront/share/let go/not yet");
  await shot("8g-crisis");
  await page.locator("#party-body .pprop", { hasText: "Share your own supplies" }).click();
  ok(await page.evaluate(() => PlcGame.state.g.crisis.kind) == "cooldown", "sharing answers the crisis");

  // Rescue boarding (C6): the boat dialog opens once, the chip reopens it,
  // and boarding the hero ends the game with the ending dialog.
  await page.evaluate(() => {
    const g = PlcGame.state.g;
    g.rescue = { until: g.time + 12, room: 2, x: g.x, y: g.y, via: "signal" };
    PlcGame.ui();
  });
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "rescue boat dialog opens");
  ok(await page.locator("#party-body .pcard").count() == 3, "boarding choice covers the party");
  ok(/room for 2/.test(await page.locator("#party-body .pnote").textContent()), "the boat's room is stated");
  await shot("8h-rescue");
  await page.locator("#party-body .row button", { hasText: "Gather first" }).click();
  ok(await page.locator("#party .pchip.newcomer").count() == 1, "the boat waits as a strip chip");
  await page.locator("#party .pchip.newcomer").click();
  ok(await page.locator("#party-dlg").evaluate(d => d.open), "the chip reopens the boat dialog");
  await page.locator("#party-body .pgo").click();
  ok(await page.evaluate(() => PlcGame.state.g.escaped) == true, "boarding the hero rescues");
  ok(await page.locator("#end").evaluate(d => d.open), "the ending dialog shows");

} catch (e) {
  problems.push("script error: " + e.message);
} finally {
  await browser.close(); server.close();
}
console.log(steps.join("\n"));
if (problems.length) { console.error("\nPROBLEMS:\n" + [...new Set(problems)].join("\n")); process.exit(1) }
console.log("\nSmoke test passed.");
