import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const S = req("../engine/survival.js"), T = req("../engine/turn.js"), M = req("../engine/memory.js");

const SEED = 7, rng = () => 0.5;
// A walkable tile that is `n` or more steps from the start (so a walk to it takes a while).
function farTile(world, n) {
  for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++) {
    const p = S.walkable(world, x, y) && S.findPath(world, ...world.start, x, y);
    if (p && p.length >= n && p.length <= n + 3) return [x, y];
  }
  throw new Error("no tile");
}
// A permadeath castaway who has died: the final save, locked.
function dead(over = {}) {
  const s = T.fresh(SEED, { name: "Mara", age: 34, bg: "hunter" }, { mode: "permadeath" }), [x, y] = farTile(s.world, 5);
  Object.assign(s.g, { x, y, time: 5 * S.DAY_LEN + 10, hp: 0, over: true, cause: "starved", tools: { spear: 7, axe: null, knife: null, line: null }, shelters: ["3,3", "4,4"], beds: ["3,3"], fires: [{ x, y, until: 9999 }], ...over });
  s.g.inv = { ...s.g.inv, wood: 10, berries: 5, fish: 2, cooked: 1, hides: 2 };
  s.g.worn = { body: "jacket", head: null };
  s.log = [["n", "You wake on the shore."], ["dice ok", "You catch a fish."], ["n", "Night falls over the island."]];
  return T.cleanSave(JSON.parse(JSON.stringify(s)));
}
const next = (s, gap = 20, char = { name: "Joe", bg: "fisher" }) => T.continueLegacy(s, char, gap);

test("a game is normal unless permadeath was chosen, and the mode survives a save", () => {
  assert.equal(T.fresh(1).mode, "normal");
  assert.equal(T.fresh(1, null, { mode: "permadeath" }).mode, "permadeath");
  assert.equal(T.cleanSave(JSON.parse(JSON.stringify(T.fresh(1, null, { mode: "permadeath" })))).mode, "permadeath");
  assert.equal(T.cleanSave({ ...T.fresh(1), mode: "banana" }).mode, "normal");
});
test("v4 saves migrate to v5 as normal games with no earlier castaways", () => {
  const old = JSON.parse(JSON.stringify(T.fresh(3))); old.v = 4; delete old.mode; delete old.legacy; delete old.g.camps;
  const s = T.cleanSave(old);
  assert.equal(s.v, T.SAVE_V); assert.equal(s.mode, "normal"); assert.deepEqual(s.legacy, []); assert.deepEqual(s.g.camps, []);
});
test("a death locks only a permadeath save", () => {
  assert.equal(T.isLocked(dead()), true);
  assert.equal(T.isLocked({ ...dead(), mode: "normal" }), false);
  const alive = T.fresh(SEED, null, { mode: "permadeath" });
  assert.equal(T.isLocked(alive), false);
  const rescued = dead(); rescued.g.escaped = true; assert.equal(T.isLocked(rescued), false);
  assert.equal(T.isLocked(T.cleanSave(JSON.parse(JSON.stringify(dead())))), true, "still locked after a reload");
});
test("continuing needs a locked save", () => {
  assert.equal(T.continueLegacy(T.fresh(SEED), { name: "x" }, 20), null);
  assert.equal(T.continueLegacy({ ...dead(), mode: "normal" }, { name: "x" }, 20), null);
});

test("the next castaway lands on the same island, days later at dawn, as a new person", () => {
  const old = dead(), n = next(old, 20);
  assert.deepEqual(n.world, old.world);
  assert.equal(n.mode, "permadeath"); assert.equal(T.isLocked(n), false);
  assert.equal(n.g.time % S.DAY_LEN, 0);
  assert.equal(n.g.time, (5 + 20) * S.DAY_LEN);
  assert.equal(n.g.char.name, "Joe"); assert.equal(S.skill(n.g, "fishing"), 4);
  assert.equal(n.g.hp, n.g.max); assert.equal(n.g.over, false); assert.deepEqual([n.g.x, n.g.y], old.world.start);
  assert.equal(n.g.inv.wood, 0); assert.deepEqual(n.g.fires, []); assert.deepEqual(n.g.beds, []); assert.deepEqual(n.g.signalDays, []);
  assert.deepEqual(n.h, []); assert.deepEqual(n.choices, []);
  assert.match(n.log.at(-1)[1], /Weeks later: day 26\. A new castaway washes ashore\./);
  assert.equal(n.log.length, old.log.length + 1);
});
test("the gap is clamped to days..months", () => {
  const old = dead();
  assert.equal(next(old, 1).g.time, (5 + S.MIN_GAP) * S.DAY_LEN);
  assert.equal(next(old, 99999).g.time, (5 + S.MAX_GAP) * S.DAY_LEN);
  assert.equal(next(old, "soon").g.time, (5 + 30) * S.DAY_LEN);
});
test("the gap is rolled from the world, within its band", () => {
  const old = dead();
  for (const [k, [lo, hi]] of Object.entries(T.GAPS)) {
    const d = T.rollGap(k, old.world, old.g);
    assert.ok(d >= lo && d <= hi, k); assert.equal(d, T.rollGap(k, old.world, old.g));
  }
  assert.equal(T.rollGap("nonsense", old.world, old.g), T.rollGap("weeks", old.world, old.g));
  assert.equal(T.gapText(5), "A few days later"); assert.equal(T.gapText(30), "Weeks later"); assert.equal(T.gapText(90), "Months later");
});

test("the old castaway becomes history: a legacy record and a line in the story memory", () => {
  const old = dead(); old.mem.summary = "He found a cave.";
  const n = next(old), rec = n.legacy[0];
  assert.equal(n.legacy.length, 1);
  assert.deepEqual([rec.name, rec.bg, rec.age, rec.days, rec.cause], ["Mara", "hunter", 34, 6, "starved"]);
  assert.equal(n.mem.summary, "");
  assert.match(n.mem.past[0], /Mara \(hunter, age 34\) lasted 6 days and starved\. He found a cave\./);
  assert.match(M.memoryText(n.mem), /PREVIOUS CASTAWAYS .*Mara/);
  // the story bible, people and facts stay
  const o2 = dead(); o2.mem = { bible: "A cursed isle.", npcs: [{ name: "Ghost", note: "" }], facts: ["f"], summary: "", past: [] };
  const n2 = next(o2); assert.equal(n2.mem.bible, "A cursed isle."); assert.equal(n2.mem.npcs.length, 1); assert.deepEqual(n2.mem.facts, ["f"]);
});
test("earlier castaways pile up, the last few kept", () => {
  let s = dead();
  for (let i = 0; i < T.MAX_LEGACY + 2; i++) { s = next(s, 5); Object.assign(s.g, { hp: 0, over: true, cause: "froze to death", x: s.g.x, y: s.g.y }); s = T.cleanSave(JSON.parse(JSON.stringify(s))); }
  const last = next(s, 5);
  assert.equal(last.legacy.length, T.MAX_LEGACY);
  assert.equal(last.mem.past.length, M.MAX_PAST);
  assert.equal(last.g.camps.length, S.MAX_CAMPS);
});
test("the journal says who they were and ends on the last day", () => {
  const j = T.deathRecord(dead()).journal;
  assert.match(j[0], /I am Mara, 34, hunter\./);
  assert.ok(j.some(l => /good at (hunting|sneaking)/.test(l)));
  assert.ok(j.includes("Night falls over the island."));
  assert.equal(j.at(-1), "The last page is dated day 6.");
  assert.ok(j.length <= 6 && j.every(l => l.length <= 160));
});

test("the camp ages: food rots, wood slowly goes, hides, clothes and a spear keep", () => {
  const c = next(dead(), 14).g.camps[0];
  assert.equal(c.found, false); assert.deepEqual([c.x, c.y], [dead().g.x, dead().g.y]);
  assert.deepEqual(c.loot.inv, { wood: 9 + (c.loot.inv.wood - 9), hides: 2 }); // wood from fallen shelters aside
  assert.ok(c.loot.inv.wood >= 9 && !("berries" in c.loot.inv) && !("fish" in c.loot.inv) && !("cooked" in c.loot.inv));
  assert.equal(c.spoiled, 8); assert.deepEqual(c.loot.gear, ["jacket"]); assert.equal(c.loot.tools.spear, 7, "tools keep with the uses they had left");
  const late = next(dead({ shelters: [] }), 150).g.camps[0];
  assert.equal(late.loot.inv.wood, 3); assert.equal(late.loot.inv.hides, 2);
});
test("shelters come down over the months; each leaves a little wood", () => {
  const n = next(dead(), 150);
  assert.deepEqual(n.g.shelters, []);
  assert.equal(n.g.camps[0].loot.inv.wood, Math.floor(12 * 0.3)); // 10 dry wood and 2 fallen shelters, aged
  const soon = next(dead(), 3);
  assert.ok(soon.g.shelters.every(p => ["3,3", "4,4"].includes(p)));
  const fell = 2 - soon.g.shelters.length;
  assert.equal(soon.g.camps[0].loot.inv.wood, Math.floor((10 + fell) * 0.98));
});

test("walking up to a camp finds it once: the journal, the remains and what is left", () => {
  const n = next(dead(), 14), g = n.g, c = g.camps[0], inv0 = { ...g.inv };
  const ev1 = S.runPlan(g, n.world, { narration: "", route: [[c.x, c.y]], steps: [] }, rng).events;
  const finds = ev1.filter(e => e.act === "find" && !e.site), jr = ev1.filter(e => e.act === "journal"); // a site found on the way is its own find
  assert.equal(finds.length, 2); assert.equal(jr.length, T.deathRecord(dead()).journal.length);
  assert.match(finds[0].msg, /^You find the ruins of an old camp\. Mara starved here after 6 days\. A cairn marks the grave, its cross carved: "Mara — 6 days, starved\." Pay respects here/);
  assert.match(finds[1].msg, /You take .*wood.*2 hides.*jacket.*spear.* from what is left\. The food has long since rotted\./);
  assert.deepEqual(finds[0].camp, { who: "Mara", days: 6, cause: "starved" });
  assert.equal(c.found, true); assert.deepEqual(c.loot, { inv: {}, gear: [], wear: {}, tools: S.emptyTools() });
  assert.ok(g.inv.wood > inv0.wood && g.inv.hides === 2 && g.gear.includes("jacket") && g.tools.spear === 7);
  assert.ok(jr.every(e => /^Journal: /.test(e.msg)));
  const again = S.runPlan(g, n.world, { narration: "", route: [[c.x, c.y]], steps: [] }, rng).events;
  assert.equal(again.filter(e => e.act === "find" || e.act === "journal").length, 0);
});
test("a camp beside the landing place is found at once, and one far away is not", () => {
  const n = next(dead(), 14);
  const far = S.runPlan(n.g, n.world, { narration: "", route: [], steps: [{ act: "wait" }] }, rng);
  assert.equal(far.events.filter(e => e.act === "find").length, 0);
  const close = next(dead({}), 14); const [sx, sy] = close.world.start; close.g.camps[0].x = sx; close.g.camps[0].y = sy;
  assert.equal(S.runPlan(close.g, close.world, { narration: "", route: [], steps: [] }, rng).events.filter(e => e.act === "find").length, 2);
});
test("goto remains works only once a camp has been found", () => {
  const n = next(dead(), 14), c = n.g.camps[0], plan = { narration: "", route: [], steps: [{ act: "goto", to: "remains" }] };
  assert.deepEqual(S.sanitizePlan(plan, n.world).steps, [{ act: "goto", to: "remains" }]);
  const before = S.runPlan(n.g, n.world, plan, rng).events;
  assert.match(before.at(-1).msg, /no remains within reach/);
  c.found = true; n.g.x = n.world.start[0]; n.g.y = n.world.start[1];
  S.runPlan(n.g, n.world, plan, rng);
  assert.deepEqual([n.g.x, n.g.y], [c.x, c.y]);
  assert.equal(S.kindOf?.("grave") ?? "remains", "remains");
});
test("the status line tells the AI about found camps", () => {
  const n = next(dead(), 14), c = n.g.camps[0];
  assert.doesNotMatch(S.statusText(n.g, n.world), /Old camps/);
  c.found = true;
  assert.match(S.statusText(n.g, n.world), new RegExp("Old camps found \\(goto remains; respects at a grave once a day teaches its lesson\\): Mara's grave at " + c.x + "," + c.y));
});
test("camp finds become log lines, story moments' facts and nothing else", () => {
  const n = next(dead(), 14), c = n.g.camps[0], ev = S.runPlan(n.g, n.world, { narration: "", route: [[c.x, c.y]], steps: [] }, rng).events;
  const lines = T.logLines(ev);
  assert.equal(lines.filter(([k]) => k === "n").length, T.deathRecord(dead()).journal.length, "journal lines read as story");
  const f = T.finds(ev); assert.equal(f.filter(e => e.camp).length, 1);
  assert.deepEqual(T.campFacts(f), ["Found the old camp of Mara, who starved on day 6."]);
  assert.deepEqual(T.finds(undefined), []);
});

test("stored camps are repaired on load: junk dropped, loot bounded", () => {
  const n = next(dead(), 14), save = JSON.parse(JSON.stringify(n));
  save.g.camps = [null, 5, { x: 999, y: 1 }, { x: n.world.start[0], y: n.world.start[1], who: "W".repeat(99), days: -4, cause: "", loot: { inv: { wood: 5000, berries: -2, bogus: 3 }, gear: ["jacket", "jacket", "crown"], spear: "yes" }, journal: ["a", 7, "b".repeat(500)] }, ...save.g.camps];
  const c = T.cleanSave(save).g.camps;
  assert.equal(c.length, 2);
  assert.equal(c[0].who.length, 30); assert.equal(c[0].days, 1); assert.equal(c[0].cause, "died");
  assert.deepEqual(c[0].loot, { inv: { wood: 99 }, gear: ["jacket"], wear: { jacket: S.GARMENTS.jacket.life }, tools: S.emptyTools() });
  assert.deepEqual(c[0].journal.map(l => l.length), [1, 160]);
  const water = JSON.parse(JSON.stringify(n)); const [wx, wy] = [...Array(n.world.rows.length).keys()].flatMap(y => [...n.world.rows[y]].map((ch, x) => ch === "W" ? [x, y] : null)).find(Boolean);
  water.g.camps[0].x = wx; water.g.camps[0].y = wy; assert.equal(T.cleanSave(water).g.camps.length, 0);
});
test("legacy records are repaired on load", () => {
  const s = JSON.parse(JSON.stringify(next(dead())));
  s.legacy = [null, { name: "N".repeat(99), bg: "wizard", age: 999, days: 0, cause: "", journal: [1, "ok"] }, ...Array(9).fill({ name: "x", days: 2 })];
  const l = T.cleanSave(s).legacy;
  assert.equal(l.length, T.MAX_LEGACY);
  assert.deepEqual(T.cleanLegacy([{ name: "N".repeat(99), bg: "wizard", age: 999, days: 0, cause: "", journal: [1, "ok"] }]), [{ name: "N".repeat(30), bg: "castaway", age: 70, days: 1, cause: "died", journal: ["ok"] }]);
});

test("story memory: carry keeps the bible, drops the summary, caps the past; old memories load with an empty past", () => {
  const m = M.carry({ bible: "B", npcs: [], facts: ["f"], summary: "S", past: ["a", "b", "c"] }, "d");
  assert.deepEqual([m.bible, m.summary, m.past], ["B", "", ["b", "c", "d"]]);
  assert.deepEqual(M.cleanMemory({ bible: "B" }).past, []);
  assert.deepEqual(M.cleanMemory({ past: ["x".repeat(900), 4, ""] }).past, ["x".repeat(300)]);
  assert.equal(M.memoryText(M.emptyMem()), "");
});

test("the death text names permadeath only in that mode", () => {
  assert.match(T.endText({ escaped: false, cause: "starved" }, "permadeath"), /gone for good/);
  assert.doesNotMatch(T.endText({ escaped: false, cause: "starved" }, "normal"), /gone for good/);
  assert.doesNotMatch(T.endText({ escaped: true }, "permadeath"), /gone for good/);
});
