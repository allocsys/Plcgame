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
