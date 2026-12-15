import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const E = createRequire(import.meta.url)("../engine.js");
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const d20 = n => (n - 0.5) / 20;
const die = (n, s) => (n - 0.5) / s;
const st = (o = {}) => ({ hp: 20, max: 20, st: { STR: 0, DEX: 0, WIS: 0, CHA: 0 }, inv: [], ...o });
const chk = (o = {}) => ({ stat: "STR", tier: "moderate", stakes: "harm", success: "ok", fail: "no", item: "", ...o });

test("DC comes from tier plus location, clamped to 5..20", () => {
  assert.equal(E.dcFor("moderate", "R"), 12);
  assert.equal(E.dcFor("moderate", "F"), 13);
  assert.equal(E.dcFor("moderate", "V"), 11);
  assert.equal(E.dcFor("trivial", "V"), 7);
  assert.equal(E.dcFor("deadly", "T"), 20);
  assert.equal(E.dcFor("nonsense", "R"), 12);
});

test("odds: nat 20 always hits, nat 1 always misses", () => {
  assert.equal(E.odds(0, 11), 0.5);
  assert.equal(E.odds(0, 40), 0.05);
  assert.equal(E.odds(10, 5), 0.95);
});

test("d20 is uniform over 1..20", () => {
  const seen = new Set(); let sum = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const v = E.roll(20); seen.add(v); sum += v; }
  assert.equal(seen.size, 20);
  assert.ok(Math.abs(sum / n - 10.5) < 0.3);
});

test("natural 20 succeeds and natural 1 fails regardless of DC and bonus", () => {
  assert.equal(E.resolve(chk({ tier: "deadly" }), st(), { code: "T" }, seq(d20(20))).ok, true);
  const r = E.resolve(chk({ tier: "trivial" }), st({ st: { STR: 9 } }), { code: "V" }, seq(d20(1), die(1, 2), die(1, 2)));
  assert.equal(r.ok, false);
  assert.equal(r.crit, "fail");
});

test("harm: damage only on failure, within the tier dice", () => {
  const fail = E.resolve(chk(), st(), { code: "R" }, seq(d20(5), die(4, 6)));
  assert.equal(fail.hp, -4);
  assert.equal(E.resolve(chk(), st(), { code: "R" }, seq(d20(15))).hp, 0);
  for (let i = 0; i < 2000; i++) {
    const r = E.resolve(chk({ tier: "hard" }), st(), { code: "R" });
    if (!r.ok) assert.ok(r.hp <= -2 && r.hp >= -12, "hard is 2d4, doubled on crit, capped"); else assert.equal(r.hp, 0);
  }
});

test("a single event never takes more than 60% of max HP", () => {
  const r = E.resolve(chk({ tier: "deadly" }), st(), { code: "R" }, seq(d20(1), die(6, 6), die(6, 6), die(6, 6), die(6, 6)));
  assert.equal(r.hp, -12);
});

test("loot: only on success; chance gate; crit always; AI name sanitised", () => {
  const s = E.sanitize({ check: { stat: "dex", tier: "easy", stakes: "loot", item: "Silver ring!!" } }).check;
  assert.equal(s.item, "Silver ring");
  const c = chk({ stakes: "loot", tier: "easy", item: s.item });
  assert.equal(E.resolve(c, st({ st: { STR: 5 } }), { code: "R" }, seq(d20(15), 0.1)).item, "Silver ring");
  assert.equal(E.resolve(c, st({ st: { STR: 5 } }), { code: "R" }, seq(d20(15), 0.9)).item, null);
  assert.equal(E.resolve(c, st(), { code: "R" }, seq(d20(20), 0.99)).item, "Silver ring");
  assert.equal(E.resolve(c, st(), { code: "R" }, seq(d20(2))).item, null);
});

test("loot falls back to the terrain table; none on the lake", () => {
  const c = chk({ stakes: "loot" });
  assert.equal(E.resolve(c, st({ st: { STR: 9 } }), { code: "R" }, seq(d20(15), 0.1, 0)).item, "Traveler's coin");
  assert.equal(E.resolve(c, st({ st: { STR: 9 } }), { code: "W" }, seq(d20(15), 0.1, 0)).item, null);
});

test("heal: only on success, capped at max HP when applied", () => {
  const c = chk({ stakes: "heal", tier: "easy" });
  const r = E.resolve(c, st({ st: { STR: 9 } }), { code: "R" }, seq(d20(15), die(3, 4)));
  assert.equal(r.hp, 3);
  assert.equal(E.resolve(c, st(), { code: "R" }, seq(d20(2))).hp, 0);
  const s = st({ hp: 19 });
  assert.equal(E.apply(s, r).hp, 1);
  assert.equal(s.hp, 20);
});

test("stakes none never changes HP or items", () => {
  for (let i = 0; i < 500; i++) {
    const r = E.resolve(chk({ stakes: "none" }), st(), { code: "C" });
    assert.equal(r.hp, 0); assert.equal(r.item, null);
  }
});

test("apply: HP floor, inventory cap and duplicates", () => {
  const s = st({ hp: 3, inv: ["a", "b", "c", "d", "e", "f", "g", "h"] });
  assert.equal(E.apply(s, { hp: -9, item: "x" }).hp, -3);
  assert.equal(s.hp, 0);
  assert.match(E.apply(s, { hp: 0, item: "x" }).blocked, /full/);
  const t = st({ inv: ["Key"] });
  assert.match(E.apply(t, { hp: 0, item: "Key" }).blocked, /already/);
  assert.equal(E.apply(t, { hp: 0, item: "Map" }).added, "Map");
});

test("sanitize drops AI numbers and unrolled outcomes", () => {
  const s = E.sanitize({ narration: "x", outcome: { hp: -6, add: ["Gold"] }, hp: 99, check: null });
  assert.equal(s.check, null);
  assert.ok(!("outcome" in s) && !("hp" in s));
  const l = E.sanitize({ check: { stat: "str", dc: 17, success: { text: "ok", hp: 3 }, fail: { text: "no", hp: -5 } } }).check;
  assert.equal(l.tier, "deadly"); assert.equal(l.stat, "STR"); assert.equal(l.stakes, "harm");
  assert.equal(l.success, "ok"); assert.ok(!("hp" in l) && !("dc" in l));
});

test("sanitize survives malformed input", () => {
  for (const bad of [null, undefined, 5, "x", [], { check: 7 }, { check: { stat: "LUCK" } }, { choices: "no" }]) {
    const s = E.sanitize(bad);
    assert.equal(s.check, null); assert.deepEqual(s.choices.length <= 4, true);
  }
  const s = E.sanitize({ choices: ["a", " b ", "", "c", "d", "e"] });
  assert.deepEqual(s.choices, ["a", "b", "c", "d"]);
  assert.equal(E.sanitize({ check: { stat: "WIS", tier: "bogus", stakes: "bogus" } }).check.tier, "moderate");
});

test("arrive: only the Hollow Tower wins, only once, and never after death", () => {
  const s = st();
  assert.equal(E.arrive(s, "F"), false);
  assert.ok(!s.over);
  assert.equal(E.arrive(s, "T"), true);
  assert.ok(s.won && s.over);
  assert.equal(E.arrive(s, "T"), false);
  const dead = st({ hp: 0, over: true });
  assert.equal(E.arrive(dead, "T"), false);
  assert.ok(!dead.won);
});

test("memory: sanitize keeps only short text fields", () => {
  const s = E.sanitize({ bible: "B".repeat(900), summary: 5, memory: { npcs: [{ name: "Mira", note: "x".repeat(300) }, { name: "" }, 7], facts: ["a", "", 3] } });
  assert.equal(s.bible.length, 600);
  assert.equal(s.summary, "");
  assert.deepEqual(s.memory.npcs.map(n => n.name), ["Mira"]);
  assert.equal(s.memory.npcs[0].note.length, 120);
  assert.deepEqual(s.memory.facts, ["a"]);
  assert.deepEqual(E.sanitize(null).memory, { npcs: [], facts: [] });
});

test("memory: merge sets the bible once, upserts NPCs, dedups and caps", () => {
  const m = E.emptyMem();
  E.mergeMemory(m, { bible: "first", npcs: [{ name: "Mira", note: "wants key" }], facts: ["f1"] });
  E.mergeMemory(m, { bible: "second", npcs: [{ name: "mira", note: "has key" }], facts: ["f1", "f2"], summary: "sum" });
  assert.equal(m.bible, "first");
  assert.deepEqual(m.npcs, [{ name: "mira", note: "has key" }]);
  assert.deepEqual(m.facts, ["f1", "f2"]);
  assert.equal(m.summary, "sum");
  for (let i = 0; i < 20; i++) E.mergeMemory(m, { npcs: [{ name: "N" + i, note: "" }], facts: ["x" + i] });
  assert.equal(m.npcs.length, E.MAX_NPC);
  assert.equal(m.facts.length, E.MAX_FACT);
  assert.equal(m.facts.at(-1), "x19");
});

test("memory: cleanMemory repairs bad saves, memoryText renders", () => {
  assert.deepEqual(E.cleanMemory(undefined), E.emptyMem());
  assert.deepEqual(E.cleanMemory({ npcs: "no", facts: [1], bible: 3 }), E.emptyMem());
  const t = E.memoryText({ bible: "B", npcs: [{ name: "Mira", note: "k" }], facts: ["f"], summary: "S" });
  assert.match(t, /STORY BIBLE: B\nNPCS: Mira \(k\)\nFACTS: f\nEARLIER EVENTS: S/);
  assert.equal(E.memoryText(E.emptyMem()), "");
});

test("clock: day is 12 ticks, last 4 are night, night adds 2 to the DC", () => {
  assert.equal(E.isNight(7), false);
  assert.equal(E.isNight(8), true);
  assert.equal(E.isNight(11), true);
  assert.equal(E.isNight(12), false);
  assert.equal(E.dayNum(0), 1);
  assert.equal(E.dayNum(12), 2);
  assert.equal(E.dcFor("moderate", "R", true), E.dcFor("moderate", "R") + 2);
  assert.equal(E.dcFor("deadly", "T", true), 20);
  const r = E.resolve(chk(), st(), { code: "R", night: true }, seq(d20(10)));
  assert.equal(r.dc, 14);
});

test("rest: only at a village or camp, heals a share, costs time", () => {
  const s = st({ hp: 5, x: 1, y: 1, time: 0, camps: [] });
  assert.equal(E.rest(s, "F").ok, false);
  assert.equal(s.hp, 5);
  const v = E.rest(s, "V");
  assert.deepEqual([v.ok, v.hp, s.hp, s.time], [true, 10, 15, E.REST_TICKS]);
  s.camps.push("1,1");
  const c = E.rest(s, "F");
  assert.deepEqual([c.ok, c.hp, s.hp], [true, 5, 20]);
  assert.equal(E.rest(s, "F").msg, "You are already rested.");
  assert.equal(E.rest(st({ hp: 1, over: true }), "V").ok, false);
});

test("camp: not in a village, once per tile, at most 3, costs time", () => {
  const s = st({ x: 0, y: 0, time: 0, camps: [] });
  assert.equal(E.makeCamp(s, "V").ok, false);
  assert.equal(E.makeCamp(s, "F").ok, true);
  assert.equal(s.time, E.CAMP_TICKS);
  assert.equal(E.makeCamp(s, "F").msg, "You already have a camp here.");
  [1, 2].forEach(x => { s.x = x; assert.equal(E.makeCamp(s, "F").ok, true); });
  s.x = 3;
  assert.equal(E.makeCamp(s, "F").ok, false);
  assert.equal(s.camps.length, E.MAX_CAMPS);
});

// ---- combat ----
const fighter = (o = {}) => st({ st: { STR: 2, DEX: 1, WIS: 0, CHA: 0 }, ...o });
const enc = (o = {}) => ({ name: "Wolf", tier: "easy", ...o });

test("sanitize keeps a valid encounter and drops junk", () => {
  assert.deepEqual(E.sanitize({ encounter: { name: "Bandit", tier: "hard", hp: 999 } }).encounter, { name: "Bandit", tier: "hard" });
  assert.equal(E.sanitize({ encounter: { name: "Bandit", tier: "nope" } }).encounter.tier, "moderate");
  assert.equal(E.sanitize({ encounter: { name: "  ", tier: "hard" } }).encounter, null);
  assert.equal(E.sanitize({ encounter: "wolf" }).encounter, null);
  assert.equal(E.sanitize({}).encounter, null);
});

test("startFight sets engine-owned enemy HP and refuses a second or post-game fight", () => {
  const s = fighter();
  assert.deepEqual(E.startFight(s, enc({ tier: "deadly" })), { name: "Wolf", tier: "deadly", hp: 24, max: 24, round: 0 });
  assert.equal(E.startFight(s, enc()), null);
  const over = fighter({ over: true });
  assert.equal(E.startFight(over, enc()), null);
  assert.equal(E.startFight(fighter(), { name: "X", tier: "bogus" }), null);
});

test("attack hits, deals STR-scaled damage, and the enemy answers", () => {
  const s = fighter(); E.startFight(s, enc({ tier: "moderate" }));
  // player d20 14 + 2 = 16 vs AC 12 hits; d6 4 + 1 = 5; enemy d20 15 + 2 = 17 vs AC 11 hits; d6 3
  const r = E.fightRound(s, "attack", {}, seq(d20(14), die(4, 6), d20(15), die(3, 6)));
  assert.equal(s.fight.hp, 11 - 5);
  assert.equal(s.hp, 20 - 3);
  assert.equal(r.end, null);
  assert.equal(r.hp, -3);
});

test("killing blow ends the fight without a counterattack and may drop loot", () => {
  const s = fighter(); E.startFight(s, enc({ tier: "trivial" })); // 4 hp
  const r = E.fightRound(s, "attack", { code: "F" }, seq(d20(15), die(6, 6), 0.1, 0));
  assert.equal(r.end, "won");
  assert.equal(s.fight, null);
  assert.equal(s.hp, 20);
  assert.equal(r.item, "Wild herbs");
});

test("defend raises armour so a borderline enemy hit misses", () => {
  const a = fighter(), b = fighter(); E.startFight(a, enc({ tier: "moderate" })); E.startFight(b, enc({ tier: "moderate" }));
  // enemy d20 12 + 2 = 14: hits AC 11 but misses AC 15
  E.fightRound(a, "attack", {}, seq(d20(1), d20(12), die(3, 6)));
  E.fightRound(b, "defend", {}, seq(d20(12), die(3, 6)));
  assert.ok(a.hp < 20);
  assert.equal(b.hp, 20);
});

test("flee: success ends the fight, failure gives the enemy a free attack", () => {
  const ok = fighter(); E.startFight(ok, enc());
  const r1 = E.fightRound(ok, "flee", {}, seq(d20(18)));
  assert.equal(r1.end, "fled"); assert.equal(ok.fight, null); assert.equal(ok.hp, 20);
  const bad = fighter(); E.startFight(bad, enc());
  const r2 = E.fightRound(bad, "flee", {}, seq(d20(2), d20(19), die(2, 4), die(2, 4)));
  assert.equal(r2.end, null); assert.ok(bad.hp < 20); assert.ok(bad.fight);
});

test("night makes attacking and fleeing harder", () => {
  const day = fighter(), night = fighter(); E.startFight(day, enc()); E.startFight(night, enc());
  // d20 9 + 2 = 11 beats easy AC 10 by day, but not AC 12 at night
  E.fightRound(day, "attack", { night: false }, seq(d20(9), die(3, 6), d20(1)));
  E.fightRound(night, "attack", { night: true }, seq(d20(9), die(3, 6), d20(1)));
  assert.ok(day.fight.hp < day.fight.max);
  assert.equal(night.fight.hp, night.fight.max);
});

test("damage to the player is capped at 60% of max HP and HP reaching 0 loses", () => {
  const s = fighter({ hp: 3 }); E.startFight(s, enc({ tier: "deadly" }));
  const r = E.fightRound(s, "defend", {}, seq(d20(20), die(6, 6), die(6, 6), die(6, 6), die(6, 6)));
  assert.equal(r.end, "lost"); assert.equal(s.hp, 0); assert.equal(s.fight, null);
  const big = fighter(); E.startFight(big, enc({ tier: "deadly" }));
  E.fightRound(big, "defend", {}, seq(d20(20), die(6, 6), die(6, 6), die(6, 6), die(6, 6)));
  assert.equal(big.hp, 20 - Math.ceil(20 * E.MAX_HIT));
});

test("fightRound ignores bad actions and finished games", () => {
  const s = fighter(); E.startFight(s, enc());
  assert.equal(E.fightRound(s, "dance"), null);
  assert.equal(E.fightRound(fighter(), "attack"), null);
  s.over = true;
  assert.equal(E.fightRound(s, "attack"), null);
});

test("cleanFight repairs or drops a stored fight", () => {
  assert.equal(E.cleanFight(null), null);
  assert.equal(E.cleanFight({ name: "Wolf", tier: "bogus", hp: 3 }), null);
  assert.equal(E.cleanFight({ name: "", tier: "easy", hp: 3 }), null);
  assert.deepEqual(E.cleanFight({ name: "Wolf", tier: "easy", hp: 999, round: -4 }), { name: "Wolf", tier: "easy", hp: 7, max: 7, round: 0 });
  assert.deepEqual(E.cleanFight({ name: "Wolf", tier: "easy", hp: 0 }), { name: "Wolf", tier: "easy", hp: 1, max: 7, round: 0 });
});

// ---- XP and levels ----
test("level thresholds: 10, 30, 60 total XP, capped at the max level", () => {
  assert.deepEqual([1, 2, 3, 4].map(E.xpAt), [0, 10, 30, 60]);
  assert.deepEqual([0, 9, 10, 29, 30, 59, 60].map(E.levelFor), [1, 1, 2, 2, 3, 3, 4]);
  assert.equal(E.levelFor(1e9), E.MAX_LVL);
});

test("XP comes only from successful checks and won fights, by tier", () => {
  assert.equal(E.checkXp({ ok: true, tier: "moderate" }), 4);
  assert.equal(E.checkXp({ ok: true, tier: "deadly" }), 12);
  assert.equal(E.checkXp({ ok: false, tier: "deadly" }), 0);
  assert.equal(E.checkXp({ ok: true, tier: "bogus" }), 0);
  assert.equal(E.checkXp(null), 0);
  assert.equal(E.fightXp({ tier: "hard" }), 17);
  assert.equal(E.fightXp({ tier: "bogus" }), 0);
  assert.equal(E.fightXp(null), 0);
});

test("gainXp: level-up grants a point and max HP, heals the same, never above max", () => {
  const s = st({ hp: 5 });
  assert.deepEqual(E.gainXp(s, 9), { xp: 9, levels: 0 });
  assert.deepEqual([s.xp, s.lvl, s.pts, s.max, s.hp], [9, 1, 0, 20, 5]);
  assert.deepEqual(E.gainXp(s, 1), { xp: 1, levels: 1 });
  assert.deepEqual([s.xp, s.lvl, s.pts, s.max, s.hp], [10, 2, 1, 22, 7]);
  const full = st();
  E.gainXp(full, 10);
  assert.equal(full.hp, 22);
});

test("gainXp: one big gain can grant several levels; bad or post-game gains do nothing", () => {
  const s = st();
  assert.equal(E.gainXp(s, 35).levels, 2);
  assert.deepEqual([s.lvl, s.pts, s.max], [3, 2, 24]);
  for (const bad of [0, -3, 1.5, NaN, "5", null]) assert.deepEqual(E.gainXp(st(), bad), { xp: 0, levels: 0 });
  const dead = st({ over: true });
  assert.deepEqual(E.gainXp(dead, 50), { xp: 0, levels: 0 });
  assert.ok(!dead.xp);
});

test("spend: needs a point, a real stat and room under the cap", () => {
  const s = st({ pts: 1 });
  assert.equal(E.spend(s, "LUCK"), false);
  assert.equal(E.spend(s, "STR"), true);
  assert.deepEqual([s.st.STR, s.pts], [1, 0]);
  assert.equal(E.spend(s, "STR"), false);
  const capped = st({ pts: 2, st: { STR: E.MAX_STAT, DEX: 0, WIS: 0, CHA: 0 } });
  assert.equal(E.spend(capped, "STR"), false);
  assert.equal(capped.pts, 2);
  assert.equal(E.spend(capped, "DEX"), true);
  assert.equal(E.spend(st({ pts: 1, over: true }), "STR"), false);
});

test("cleanProgress repairs old or tampered saves", () => {
  const old = E.cleanProgress(st());
  assert.deepEqual([old.xp, old.lvl, old.pts], [0, 1, 0]);
  const bad = E.cleanProgress(st({ xp: -5, lvl: 9, pts: 4 }));
  assert.deepEqual([bad.xp, bad.lvl, bad.pts], [0, 1, 0]);
  const junk = E.cleanProgress(st({ xp: "x", pts: "y" }));
  assert.deepEqual([junk.xp, junk.lvl, junk.pts], [0, 1, 0]);
  const big = E.cleanProgress(st({ xp: 35, pts: 99 }));
  assert.deepEqual([big.lvl, big.pts], [3, 2]);
  assert.equal(E.cleanProgress(st({ xp: 1e12 })).lvl, E.MAX_LVL);
});

const geared = (o = {}) => st({ inv: ["Rusty sword", "Torch", "Herb bundle", "Bone charm"], eq: { weapon: null, charm: null }, time: 0, ...o });

test("equipping gear adds to the stat for checks, and swapping or unequipping works", () => {
  const s = geared();
  assert.equal(E.statBonus(s, "STR"), 0);
  assert.equal(E.useItem(s, "Rusty sword").ok, true);
  assert.equal(E.statBonus(s, "STR"), 1);
  assert.equal(E.resolve(chk(), s, {}, seq(d20(10), 0.5)).bonus, 1);
  assert.equal(E.useItem(s, "Bone charm").ok, true);
  assert.equal(E.statBonus(s, "WIS"), 1);
  assert.match(E.useItem(s, "Rusty sword").msg, /unequip/i);
  assert.equal(E.statBonus(s, "STR"), 0);
});

test("equipped gear feeds combat: sword raises the attack bonus", () => {
  const s = geared({ eq: { weapon: "Rusty sword", charm: null } });
  E.startFight(s, { name: "Wolf", tier: "trivial" });
  const r = E.fightRound(s, "attack", { night: false }, seq(d20(10), die(3, 6), d20(1)));
  assert.match(r.lines[0], /d20 10 \+ 1 vs 8/);
});

test("herbs heal capped at max HP, are consumed, and are refused at full health", () => {
  const s = geared({ hp: 18 });
  const r = E.useItem(s, "Herb bundle");
  assert.deepEqual([r.ok, r.hp, s.hp, s.inv.includes("Herb bundle")], [true, 2, 20, false]);
  const full = geared();
  assert.equal(E.useItem(full, "Herb bundle").ok, false);
  assert.ok(full.inv.includes("Herb bundle"));
});

test("a lit torch removes the night penalty for a few turns and is consumed", () => {
  const s = geared({ time: 9 });
  assert.equal(E.dark(s), true);
  assert.equal(E.useItem(s, "Torch").ok, true);
  assert.equal(s.inv.includes("Torch"), false);
  assert.equal(E.dark(s), false);
  assert.equal(E.useItem(geared({ time: 9, lit: 12 }), "Torch").ok, false);
  assert.equal(E.dark({ time: 10, lit: 10 }), true);
  assert.equal(E.dark({ time: 10, lit: 11 }), false);
});

test("items cannot be used in a fight, when over, or when not carried", () => {
  const s = geared({ hp: 5 });
  E.startFight(s, { name: "Wolf", tier: "easy" });
  assert.equal(E.useItem(s, "Herb bundle").ok, false);
  assert.ok(s.inv.includes("Herb bundle"));
  assert.equal(E.useItem(geared({ over: true }), "Torch").msg, "");
  assert.equal(E.useItem(geared(), "Hunting knife").ok, false);
  assert.equal(E.useItem(geared(), "constructor").ok, false);
});

test("cleanGear repairs saves: old saves equip the sword, bad or missing gear is dropped", () => {
  assert.deepEqual(E.cleanGear(st({ inv: ["Rusty sword"] })).eq, { weapon: "Rusty sword", charm: null });
  assert.deepEqual(E.cleanGear(st({ inv: [], eq: { weapon: "Rusty sword", charm: "Bone charm" } })).eq, { weapon: null, charm: null });
  assert.deepEqual(E.cleanGear(st({ inv: ["Bone charm"], eq: { weapon: "Bone charm", charm: "Bone charm" } })).eq, { weapon: null, charm: "Bone charm" });
  assert.equal(E.cleanGear(st({ inv: [], eq: "x", lit: "y" })).lit, 0);
  assert.equal(E.cleanGear(st({ inv: [], time: 3, lit: 999 })).lit, 3 + E.LIT_TICKS);
});

test("rollEvent: only wild terrain triggers, at the event chance, weighted by kind", () => {
  assert.equal(E.rollEvent("V", false, () => 0), null);
  assert.equal(E.rollEvent("T", false, () => 0), null);
  assert.equal(E.rollEvent("W", false, () => 0), null);
  assert.equal(E.rollEvent("constructor", false, () => 0), null);
  assert.equal(E.rollEvent("F", false, seq(E.EVENT_CHANCE + 0.01, 0)), null);
  assert.deepEqual(E.rollEvent("F", false, seq(0, 0)), { kind: "ambush", name: "Feral wolf", tier: "easy" });
  assert.deepEqual(E.rollEvent("F", false, seq(0, 0.7)), { kind: "cache" });
  assert.deepEqual(E.rollEvent("F", false, seq(0, 0.99)), { kind: "shrine" });
  assert.equal(E.rollEvent("C", false, seq(0, 0.99)).kind, "cache");
});

test("night makes ambushes likelier", () => {
  // Road: day weights ambush 2 / cache 1 (r=0.7*3=2.1 -> cache); night ambush 3 (r=0.7*4=2.8 -> ambush).
  assert.equal(E.rollEvent("R", false, seq(0, 0.7)).kind, "cache");
  assert.equal(E.rollEvent("R", true, seq(0, 0.7)).kind, "ambush");
});

test("applyEvent: ambush starts a fight, shrine heals capped, cache adds loot or reports why not", () => {
  const s = st({ hp: 10 });
  const a = E.applyEvent(s, { kind: "ambush", name: "Feral wolf", tier: "easy" });
  assert.equal(s.fight.name, "Feral wolf");
  assert.match(a.text, /ambushes/);
  assert.equal(E.applyEvent(s, { kind: "shrine" }), null); // already in a fight
  s.fight = null;
  const sh = E.applyEvent(s, { kind: "shrine" });
  assert.equal(s.hp, 16);
  assert.match(sh.text, /\+6 HP/);
  const full = st();
  assert.match(E.applyEvent(full, { kind: "shrine" }).text, /need no healing/);
  const c = st();
  const r = E.applyEvent(c, { kind: "cache" }, { code: "F" }, () => 0);
  assert.deepEqual(c.inv, ["Wild herbs"]);
  assert.match(r.note, /gained Wild herbs/);
  assert.match(E.applyEvent(c, { kind: "cache" }, { code: "F" }, () => 0).text, /already carry/);
  assert.match(E.applyEvent(st(), { kind: "cache" }, { code: "W" }).text, /empty/);
  assert.equal(E.applyEvent(st({ over: true }), { kind: "shrine" }), null);
  assert.equal(E.applyEvent(st(), null), null);
});

test("eventHint names the event for the AI without numbers", () => {
  assert.match(E.eventHint({ kind: "ambush", name: "Feral wolf", tier: "easy" }), /Feral wolf ambushes/);
  assert.match(E.eventHint({ kind: "shrine" }), /shrine/);
  assert.match(E.eventHint({ kind: "cache" }), /cache/);
});

// ---- companion Fen ----
const withFen = (o = {}) => fighter({ fen: E.freshFen(), ...o });

test("Fen on his feet adds his help to checks; down or lost he adds nothing", () => {
  const on = E.resolve(chk(), withFen(), {}, seq(d20(10), 0.5));
  assert.deepEqual([on.bonus - 2, on.fen], [E.FEN_HELP, true]);
  const down = E.resolve(chk(), withFen({ fen: { hp: 0, max: 12, gone: false } }), {}, seq(d20(10), 0.5));
  assert.deepEqual([down.bonus, down.fen], [2, false]);
  assert.equal(E.resolve(chk(), withFen({ fen: { hp: 0, max: 12, gone: true } }), {}, seq(d20(10), 0.5)).bonus, 2);
  assert.equal(E.resolve(chk(), fighter(), {}, seq(d20(10), 0.5)).fen, false);
});

test("Fen strikes in a fight and can finish the enemy", () => {
  const s = withFen(); E.startFight(s, enc({ tier: "trivial" })); // 4 hp, AC 8
  // you miss (nat 1); Fen d20 15 + 2 beats AC 8 and d4 4 kills; no loot
  const r = E.fightRound(s, "attack", {}, seq(d20(1), d20(15), die(4, 4), 0.99));
  assert.equal(r.end, "won");
  assert.equal(s.hp, 20);
  assert.match(r.lines.join(" "), /Fen strikes Wolf for 4/);
});

test("a foe may target Fen: he goes down, and only a critical hit kills him", () => {
  const down = withFen(); down.fen.hp = 3; E.startFight(down, enc({ tier: "moderate" }));
  // you miss, Fen misses, foe picks Fen (0 < 1/3), d20 15 + 2 beats AC 11, d6 4 drops him to 0
  const r = E.fightRound(down, "attack", {}, seq(d20(1), d20(1), 0, d20(15), die(4, 6)));
  assert.deepEqual([down.fen.hp, down.fen.gone, down.hp, E.fenOn(down)], [0, false, 20, false]);
  assert.match(r.lines.join(" "), /knocks Fen down/);
  const dead = withFen(); dead.fen.hp = 3; E.startFight(dead, enc({ tier: "moderate" }));
  E.fightRound(dead, "attack", {}, seq(d20(1), d20(1), 0, d20(20), die(3, 6), die(3, 6)));
  assert.deepEqual([dead.fen.hp, dead.fen.gone], [0, true]);
  const hurt = withFen(); E.startFight(hurt, enc({ tier: "moderate" }));
  E.fightRound(hurt, "attack", {}, seq(d20(1), d20(1), 0, d20(20), die(1, 6), die(1, 6)));
  assert.deepEqual([hurt.fen.hp, hurt.fen.gone], [10, false]);
});

test("a foe not aiming at Fen hits you as before, and a downed Fen is never targeted or helps", () => {
  const s = withFen(); E.startFight(s, enc({ tier: "moderate" }));
  // you miss, Fen misses, foe picks you (0.9), d20 15 + 2 beats AC 11, d6 3
  E.fightRound(s, "attack", {}, seq(d20(1), d20(1), 0.9, d20(15), die(3, 6)));
  assert.deepEqual([s.hp, s.fen.hp], [17, 12]);
  const d = withFen({ fen: { hp: 0, max: 12, gone: false } }); E.startFight(d, enc({ tier: "moderate" }));
  // no Fen rolls at all: you miss, then the foe's own attack goes straight to you
  E.fightRound(d, "attack", {}, seq(d20(1), d20(15), die(3, 6)));
  assert.equal(d.hp, 17);
});

test("rest and shrines heal Fen and revive a downed Fen; a dead Fen stays dead", () => {
  const s = withFen({ hp: 20, x: 0, y: 0, time: 0, camps: [] }); s.fen.hp = 0;
  const r = E.rest(s, "V");
  assert.deepEqual([r.ok, s.fen.hp, E.fenOn(s)], [true, 6, true]);
  assert.match(r.msg, /Fen recovers 6/);
  assert.equal(E.rest(withFen({ hp: 20 }), "V").msg, "You are already rested.");
  const t = withFen({ hp: 20 }); t.fen.hp = 2;
  assert.match(E.applyEvent(t, { kind: "shrine" }).text, /Fen recovers 4/);
  assert.equal(t.fen.hp, 6);
  const gone = withFen({ hp: 10, fen: { hp: 0, max: 12, gone: true } });
  assert.match(E.applyEvent(gone, { kind: "shrine" }).text, /\+6 HP/);
  assert.equal(gone.fen.hp, 0);
});

test("cleanFen: old saves get a fresh Fen, bad values are repaired, lost stays lost", () => {
  assert.deepEqual(E.cleanFen(st()).fen, E.freshFen());
  assert.deepEqual(E.cleanFen(st({ fen: "x" })).fen, E.freshFen());
  assert.equal(E.cleanFen(st({ fen: { hp: 99, max: 99 } })).fen.hp, E.FEN_MAX);
  assert.equal(E.cleanFen(st({ fen: { hp: -3 } })).fen.hp, 0);
  assert.deepEqual(E.cleanFen(st({ fen: { hp: 5, gone: true } })).fen, { hp: 0, max: E.FEN_MAX, gone: true });
});

test("fenStatus tells the AI where Fen stands", () => {
  assert.match(E.fenStatus(withFen()), /with you, 12\/12 HP/);
  assert.match(E.fenStatus(withFen({ fen: { hp: 0, max: 12, gone: false } })), /down/);
  assert.match(E.fenStatus(withFen({ fen: { hp: 0, max: 12, gone: true } })), /lost/);
});

test("questLog shows the goal and the story memory, and the run status", () => {
  const mem = { bible: "A drowned kingdom.", npcs: [{ name: "Mara", note: "ferrywoman" }], facts: ["The bridge is out"], summary: "You crossed the marsh." };
  const q = E.questLog(st({ mem }));
  assert.match(q.goal, /Hollow Tower/);
  assert.deepEqual([q.bible, q.npcs, q.facts, q.summary], [mem.bible, mem.npcs, mem.facts, mem.summary]);
  assert.deepEqual([q.done, q.failed], [false, false]);
  assert.deepEqual([E.questLog(st({ won: true })).done, E.questLog(st({ won: true })).failed], [true, false]);
  assert.deepEqual([E.questLog(st({ over: true })).done, E.questLog(st({ over: true })).failed], [false, true]);
  assert.deepEqual([E.questLog(st({ over: true, won: true })).done, E.questLog(st({ over: true, won: true })).failed], [true, false]);
});

test("questLog is read-only and tolerates missing or broken memory", () => {
  const s = st({ mem: { bible: "b", npcs: [{ name: "Mara", note: "x" }], facts: ["f"], summary: "s" } });
  const before = JSON.stringify(s);
  E.questLog(s);
  assert.equal(JSON.stringify(s), before);
  for (const bad of [undefined, null, "x", 5, {}, { mem: null }, { mem: "x" }, { mem: { npcs: "x", facts: 3 } }]) {
    const q = E.questLog(bad);
    assert.deepEqual([q.bible, q.npcs, q.facts, q.summary], ["", [], [], ""]);
    assert.match(q.goal, /crown/);
  }
});

test("scenarios: unique ids, complete fields, all keep the crown goal", () => {
  assert.ok(E.SCENARIOS.length >= 3);
  assert.equal(new Set(E.SCENARIOS.map(c => c.id)).size, E.SCENARIOS.length);
  for (const c of E.SCENARIOS) {
    for (const k of ["id", "name", "blurb", "tone", "hook"]) assert.ok(typeof c[k] === "string" && c[k].length > 0, c.id + "." + k);
    assert.match(c.hook, /crown/);
  }
  assert.equal(E.scenario(E.DEFAULT_SCN).id, E.DEFAULT_SCN);
});

test("scenario lookup falls back to the default for unknown ids", () => {
  for (const bad of [undefined, null, "", "nope", 5, {}, "__proto__", "constructor"]) assert.equal(E.scenario(bad).id, E.DEFAULT_SCN);
  assert.equal(E.scenario("heist").id, "heist");
});

test("cleanScenario repairs saves and keeps valid ids", () => {
  assert.equal(E.cleanScenario({}).scn, E.DEFAULT_SCN);
  assert.equal(E.cleanScenario({ scn: "bogus" }).scn, E.DEFAULT_SCN);
  assert.equal(E.cleanScenario({ scn: "haunt" }).scn, "haunt");
});

test("scenarioText names the scenario, tone and hook for the prompt", () => {
  for (const c of E.SCENARIOS) {
    const t = E.scenarioText(c.id);
    assert.ok(t.includes(c.name) && t.includes(c.tone) && t.includes(c.hook));
  }
  assert.equal(E.scenarioText("nope"), E.scenarioText(E.DEFAULT_SCN));
});

// ---- character creation ----
test("classes: unique ids, 4 stat points none above 3, kit holds the equipped gear in a valid slot", () => {
  assert.ok(E.CLASSES.length >= 3);
  assert.equal(new Set(E.CLASSES.map(c => c.id)).size, E.CLASSES.length);
  assert.equal(E.heroClass(E.DEFAULT_CLS).id, E.DEFAULT_CLS);
  for (const c of E.CLASSES) {
    for (const k of ["id", "name", "blurb"]) assert.ok(typeof c[k] === "string" && c[k].length > 0, c.id + "." + k);
    assert.ok(Number.isInteger(c.hp) && c.hp >= 15 && c.hp <= 25, c.id + " hp");
    assert.deepEqual(Object.keys(c.st), E.STATS);
    assert.equal(Object.values(c.st).reduce((a, b) => a + b, 0), 4, c.id + " points");
    assert.ok(Object.values(c.st).every(v => v >= 0 && v <= 3), c.id + " cap");
    assert.ok(c.inv.length <= E.MAX_INV);
    for (const slot of E.SLOTS) {
      const n = c.eq[slot];
      if (!n) continue;
      assert.ok(c.inv.includes(n), c.id + " carries " + n);
      assert.equal(E.itemInfo(n).slot, slot);
    }
  }
});

test("heroClass falls back to the first class for unknown ids", () => {
  for (const bad of [undefined, null, "", "nope", 5, {}, "__proto__", "constructor"]) assert.equal(E.heroClass(bad).id, E.CLASSES[0].id);
  assert.equal(E.heroClass("sage").id, "sage");
});

test("heroName keeps letters, spaces, apostrophes and hyphens, caps at 20, defaults when empty", () => {
  assert.equal(E.heroName("  Mira   Dusk "), "Mira Dusk");
  assert.equal(E.heroName("O'Neil-Smith"), "O'Neil-Smith");
  assert.equal(E.heroName("A\u00ebl-r\u00edc"), "A\u00ebl-r\u00edc");
  assert.equal(E.heroName("<b>Bob</b> 123!"), "bBobb");
  assert.equal(E.heroName("x".repeat(40)).length, 20);
  assert.equal(E.heroName("a".repeat(19) + " b"), "a".repeat(19));
  for (const bad of [undefined, null, "", "   ", "123!?", 5, {}, []]) assert.equal(E.heroName(bad), E.DEFAULT_NAME);
});

test("makeHero returns the class start as fresh copies and sanitises the name", () => {
  const h = E.makeHero("scout", "  Ren ");
  assert.deepEqual([h.cls, h.name, h.hp, h.max], ["scout", "Ren", 20, 20]);
  assert.deepEqual(h.st, { STR: 1, DEX: 2, WIS: 1, CHA: 0 });
  assert.deepEqual(h.eq, { weapon: "Hunting knife", charm: null });
  h.st.STR = 9; h.inv.push("x"); h.eq.weapon = null;
  const again = E.makeHero("scout");
  assert.equal(again.st.STR, 1);
  assert.ok(!again.inv.includes("x"));
  assert.equal(again.eq.weapon, "Hunting knife");
  assert.equal(again.name, E.DEFAULT_NAME);
  assert.equal(E.makeHero("bogus", "Zed").cls, E.CLASSES[0].id);
});

test("a new hero's gear survives cleanGear and feeds the stat bonus", () => {
  const s = E.cleanGear(E.makeHero("sage", "Ila"));
  assert.deepEqual(s.eq, { weapon: null, charm: "Bone charm" });
  assert.equal(E.statBonus(s, "WIS"), 4);
  const w = E.cleanGear(E.makeHero("warrior"));
  assert.equal(E.statBonus(w, "STR"), 4);
});

test("cleanHero repairs saves: old saves get the default class and name, bad values are replaced", () => {
  const old = E.cleanHero({});
  assert.deepEqual([old.cls, old.name], [E.DEFAULT_CLS, E.DEFAULT_NAME]);
  const bad = E.cleanHero({ cls: "nope", name: "<<>>" });
  assert.deepEqual([bad.cls, bad.name], [E.CLASSES[0].id, E.DEFAULT_NAME]);
  const ok = E.cleanHero({ cls: "bard", name: "Lyra" });
  assert.deepEqual([ok.cls, ok.name], ["bard", "Lyra"]);
});

test("heroText names the hero and class for the prompt, quest log and STATE line", () => {
  assert.equal(E.heroText({ cls: "sage", name: "Ila" }), "Ila the Sage");
  assert.equal(E.heroText({}), E.DEFAULT_NAME + " the " + E.CLASSES[0].name);
  assert.equal(E.questLog(st({ cls: "bard", name: "Lyra" })).hero, "Lyra the Bard");
});

test("factions: sanitize keeps only a faction id and a one-step direction", () => {
  const s = x => E.sanitize({ narration: "n", standing: x }).standing;
  assert.deepEqual(s({ faction: "folk", shift: 5 }), { faction: "folk", shift: 1 });
  assert.deepEqual(s({ faction: "court", shift: -9 }), { faction: "court", shift: -1 });
  assert.equal(s({ faction: "nobody", shift: 1 }), null);
  assert.equal(s({ faction: "folk", shift: 0 }), null);
  assert.equal(s({ faction: "folk", shift: "x" }), null);
  assert.equal(s(null), null);
  assert.equal(E.sanitize({ narration: "n" }).standing, null);
});

test("factions: labels, text and fresh standing", () => {
  assert.equal(E.repLabel(0), "Neutral");
  assert.equal(E.repLabel(-3), "Hated");
  assert.equal(E.repLabel(3), "Revered");
  assert.equal(E.repLabel(99), "Revered");
  assert.equal(E.repLabel("x"), "Neutral");
  assert.deepEqual(E.freshRep(), { folk: 0, wardens: 0, court: 0 });
  assert.match(E.repText({ rep: { folk: 2 } }), /Oakhollow Folk Trusted.*Crown Wardens Neutral/);
  assert.equal(E.standingList({}).length, 3);
});

test("factions: shiftRep moves one step, caps at limits and respects cooldown", () => {
  const s = st({ rep: E.freshRep(), repAt: {}, time: 0 });
  const r = E.shiftRep(s, { faction: "folk", shift: 1 });
  assert.equal(r.to, 1); assert.equal(r.up, true); assert.equal(s.rep.folk, 1);
  assert.equal(E.shiftRep(s, { faction: "folk", shift: 1 }), null); // same tick: cooldown
  s.time = E.REP_COOL;
  assert.equal(E.shiftRep(s, { faction: "folk", shift: 1 }).to, 2);
  assert.equal(E.shiftRep(s, { faction: "wardens", shift: -1 }).to, -1); // other faction unaffected
  s.rep.court = 3; s.time = 50;
  assert.equal(E.shiftRep(s, { faction: "court", shift: 1 }), null); // at the cap
  assert.equal(E.shiftRep(s, { faction: "bad", shift: 1 }), null);
  assert.equal(E.shiftRep(s, { faction: "folk", shift: 0 }), null);
  assert.equal(E.shiftRep({ ...s, over: true }, { faction: "folk", shift: 1 }), null);
});

test("factions: land modifier changes check DC by one, clamped", () => {
  const s = st({ rep: { folk: 2, wardens: -2, court: 1 } });
  assert.equal(E.repMod(s, "V"), -1);
  assert.equal(E.repMod(s, "F"), 1);
  assert.equal(E.repMod(s, "T"), 0);
  assert.equal(E.repMod(s, "?"), 0);
  const base = E.resolve(chk(), s, { code: "R" }, seq(d20(10))).dc;
  assert.equal(E.resolve(chk(), s, { code: "R", rep: -1 }, seq(d20(10))).dc, base - 1);
  assert.equal(E.resolve(chk(), s, { code: "R", rep: 1 }, seq(d20(10))).dc, base + 1);
  assert.equal(E.resolve(chk(), s, { code: "R", rep: 50 }, seq(d20(10))).dc, base + 1);
  assert.equal(E.resolve(chk({ tier: "deadly" }), s, { code: "T", rep: 1 }, seq(d20(10))).dc, 20);
});

test("factions: cleanRep repairs bad saves, keeps valid values", () => {
  const a = E.cleanRep({});
  assert.deepEqual(a.rep, { folk: 0, wardens: 0, court: 0 }); assert.deepEqual(a.repAt, {});
  const b = E.cleanRep({ rep: { folk: 9, wardens: "x", court: -2 }, repAt: { folk: 4, court: -1, wardens: 1.5 } });
  assert.deepEqual(b.rep, { folk: 3, wardens: 0, court: -2 });
  assert.deepEqual(b.repAt, { folk: 4 });
  assert.deepEqual(E.cleanRep({ rep: [1], repAt: 5 }).rep, { folk: 0, wardens: 0, court: 0 });
});

test("factions: quest log lists standing", () => {
  const q = E.questLog({ rep: { folk: 1 } });
  assert.equal(q.standing.find(f => f.id === "folk").label, "Friendly");
  assert.equal(E.questLog(null).standing.length, 3);
});

test("fight: healing item costs the round and the enemy still answers", () => {
  const s = st({ hp: 8, max: 20, inv: ["Torch", "Herb bundle"], fight: { name: "Wolf", tier: "easy", hp: 30, max: 30, round: 0 } });
  assert.equal(E.healItem(s), "Herb bundle");
  assert.equal(E.canHeal(s), true);
  const r = E.fightRound(s, "heal", {}, seq(d20(1))); // enemy rolls a natural 1 and misses
  assert.ok(r.lines[0].includes("Herb bundle"));
  assert.ok(r.lines.some(l => /misses/.test(l)));
  assert.ok(s.hp > 8 && !s.inv.includes("Herb bundle"));
  assert.equal(s.fight.hp, 30); // no attack from you
  assert.equal(s.fight.round, 1);
});

test("fight: heal is refused at full health, with no item or outside a fight", () => {
  const f = { name: "Wolf", tier: "easy", hp: 10, max: 10, round: 0 };
  assert.equal(E.fightRound(st({ hp: 20, inv: ["Herb bundle"], fight: { ...f } }), "heal"), null);
  assert.equal(E.fightRound(st({ hp: 5, inv: ["Torch"], fight: { ...f } }), "heal"), null);
  assert.equal(E.fightRound(st({ hp: 5, inv: ["Herb bundle"] }), "heal"), null);
  assert.equal(E.canHeal(st({ hp: 5, inv: ["Herb bundle"] })), false);
});
