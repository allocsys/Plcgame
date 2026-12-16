import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), T = require("../engine/turn.js"), Ch = require("../engine/character.js");
const world = S.genWorld(7), OK = () => 0.3, NEVER = () => 0.999, SICK = () => 0;
const man = (o = {}, char = {}) => Object.assign(S.newGame(world, { bg: "office", ...char }), o);
const dayOf = kind => { let d = 2; while (S.weatherOfDay(world.seed, d) !== kind) d++; return d; };
const hour = (day, h) => (day - 1) * 24 + h;
const tickN = (g, n, mode = "work", rng = NEVER) => { for (let i = 0; i < n; i++) S.tick(g, mode, rng); return g; };
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const [gx, gy] = tileOf("G"), [fx, fy] = tileOf("F");
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act + (e.ok ? "" : "!"));

test("everyone starts in their background's clothes; old saves keep them", () => {
  for (const [bg, b] of Object.entries(Ch.BACKGROUNDS)) assert.ok(S.GARMENTS[b.wear], bg + " has a garment");
  assert.equal(man().worn.body, "suit"); assert.equal(man({}, { bg: "survivalist" }).worn.body, "jacket");
  assert.equal(man({}, { bg: "castaway" }).worn.head, null);
  const old = S.cleanState({ x: gx, y: gy }, world);
  assert.equal(old.worn.body, "shirt"); assert.equal(old.wet, 0); assert.deepEqual(old.gear, []); assert.deepEqual(old.beds, []);
});

test("clothes: warmth and rain resistance add up, capped, and bad names are dropped from saves", () => {
  const g = man({ worn: { body: "hidecoat", head: "hidecap" } }), c = S.clothes(g);
  assert.ok(Math.abs(c.warm - 0.45) < 1e-9 && Math.abs(c.rain - 0.75) < 1e-9);
  assert.deepEqual(S.clothes(man({ worn: {} })), { warm: 0, rain: 0 });
  const s = S.cleanState({ x: gx, y: gy, worn: { body: "hidecap", head: "plate armour" }, gear: ["jacket", "jacket", "nonsense", 5], wet: 500, stiff: -3, beds: ["1,1", "x"] }, world);
  assert.equal(s.worn.body, "shirt", "a cap does not fit the body slot: back to the default"); assert.equal(s.worn.head, null);
  assert.deepEqual(s.gear, ["jacket"]); assert.equal(s.wet, 100); assert.equal(s.stiff, 0); assert.deepEqual(s.beds, ["1,1"]);
});

test("cold: clothes keep part of it out", () => {
  const night = worn => { const g = man({ time: 16, warmth: 50, worn }); S.tick(g, "work", NEVER); return g.warmth; };
  assert.ok(night({ body: "hidecoat" }) > night({}), "a hide coat helps");
  assert.ok(night({ body: "hidecoat", head: "hidecap" }) > night({ body: "hidecoat" }), "so does a cap");
});

test("rain soaks you, a shelter or an oilskin keeps it off, a fire dries you fast", () => {
  const rain = dayOf("rain"), wetAfter = (o, n = 6) => tickN(man({ time: hour(rain, 4), x: gx, y: gy, ...o }), n).wet;
  const bare = wetAfter({ worn: {} }), oil = wetAfter({ worn: { body: "oilskin" } });
  assert.ok(bare > 40, "bare skin soaks through in a few ticks"); assert.ok(oil < bare / 2, "an oilskin sheds most of it");
  assert.equal(wetAfter({ worn: {}, shelters: [gx + "," + gy] }), 0, "under cover you stay dry");
  const soaked = man({ time: hour(rain, 4), x: gx, y: gy, wet: 60, shelters: [gx + "," + gy], fires: [{ x: gx, y: gy, until: 999 }] });
  tickN(soaked, 4); assert.equal(soaked.wet, 12, "a fire dries about 12 a tick");
  assert.equal(S.wetLabel(0), "dry"); assert.equal(S.wetLabel(10), "damp"); assert.equal(S.wetLabel(30), "wet"); assert.equal(S.wetLabel(80), "soaked");
});

test("clear air dries you slowly, and wet clothes chill you", () => {
  const g = man({ time: 4, wet: 50, worn: {} }); tickN(g, 3); assert.equal(g.wet, 35);
  const dry = man({ time: 16, warmth: 50, worn: {} }), wet = man({ time: 16, warmth: 50, worn: {}, wet: 100 });
  S.tick(dry, "work", NEVER); S.tick(wet, "work", NEVER); assert.ok(wet.warmth < dry.warmth, "a soaked body loses heat faster");
  const cover = man({ time: 16, warmth: 50, worn: {}, wet: 100, shelters: ["0,0"], x: 0, y: 0 });
  if (S.walkable(world, 0, 0)) { S.tick(cover, "work", NEVER); assert.ok(cover.warmth > wet.warmth, "cover keeps half the chill off"); }
});

test("heavy clothes at a clear midday overheat you; shade, night and light clothes do not", () => {
  const midday = (o = {}) => man({ time: 6, x: gx, y: gy, worn: { body: "hidecoat" }, ...o });
  assert.equal(S.overheating(midday()), true);
  assert.equal(S.overheating(midday({ worn: { body: "shirt" } })), false);
  assert.equal(S.overheating(midday({ time: 18 })), false, "night");
  assert.equal(S.overheating(midday({ shelters: [gx + "," + gy] })), false, "shade");
  const hot = midday(), cool = midday({ worn: { body: "shirt" } });
  S.tick(hot, "work", NEVER); S.tick(cool, "work", NEVER);
  assert.ok(hot.thirst < cool.thirst && hot.energy < cool.energy);
  const dawn = midday({ time: 3 }), notes = S.tick(dawn, "work", NEVER); // the sun comes up on the heavy coat
  assert.ok(notes.some(n => /overheating/.test(n))); assert.ok(!S.tick(dawn, "work", NEVER).some(n => /overheating/.test(n)), "said once");
});

test("rest: shelter best, a bed makes open ground tolerable, bare ground is worst, and it leaves you stiff", () => {
  const slept = o => { const g = man({ energy: 10, time: 2, x: gx, y: gy, ...o }); const r = S.doAct(g, world, "sleep", NEVER); return { g, r }; };
  const bare = slept({}), bed = slept({ beds: [gx + "," + gy] }), roof = slept({ shelters: [gx + "," + gy] });
  assert.ok(roof.g.energy > bed.g.energy && bed.g.energy > bare.g.energy, [roof.g.energy, bed.g.energy, bare.g.energy].join());
  assert.ok(S.stiff(bare.g)); assert.ok(bare.r.notes.some(n => /stiff/.test(n)));
  assert.ok(!S.stiff(bed.g) && !S.stiff(roof.g));
  assert.match(bed.r.msg, /bed of leaves/);
  const after = man({ stiff: 40, time: 30, x: gx, y: gy }), fresh = man({ x: gx, y: gy, time: 30 });
  assert.ok(S.chance(after, "forage", world) < S.chance(fresh, "forage", world), "stiff hands work worse");
  after.time = 40; assert.ok(!S.stiff(after), "it wears off");
});

test("the cold ground can make a night's rough sleeper ill, a bed or a fire prevents it", () => {
  const night = (o = {}) => man({ time: 16, x: gx, y: gy, warmth: 80, ...o });
  const cold = night(); S.tick(cold, "sleep", SICK); assert.equal(cold.illness, 1);
  for (const o of [{ beds: [gx + "," + gy] }, { shelters: [gx + "," + gy] }, { fires: [{ x: gx, y: gy, until: 99 }] }, { time: 4 }]) {
    const g = night(o); S.tick(g, "sleep", SICK); assert.equal(g.illness, 0, JSON.stringify(o));
  }
});

test("making a bed: leaves, dry ground, once, and it trains building", () => {
  const g = man({ x: gx, y: gy }); g.inv.leaves = 5;
  const e = S.doAct(g, world, "bed", OK);
  assert.equal(e.ok, true); assert.equal(g.inv.leaves, 1); assert.ok(S.bedHere(g)); assert.ok(g.xp.building > Ch.startXp(g.char).building);
  assert.equal(S.doAct(g, world, "bed", OK).ok, false, "one bed per tile");
  const poor = man({ x: gx, y: gy }); poor.inv.leaves = 3; assert.match(S.doAct(poor, world, "bed", OK).msg, /4 leaves/);
  const roofed = man({ x: gx, y: gy, shelters: [gx + "," + gy] }); roofed.inv.leaves = 9; assert.match(S.doAct(roofed, world, "bed", OK).msg, /bed of leaves inside your shelter/); assert.ok(S.restQuality(roofed) > 1);
  const rock = tileOf("R"); if (rock) { const r = man({ x: rock[0], y: rock[1] }); r.inv.leaves = 9; assert.equal(S.doAct(r, world, "bed", OK).ok, false); }
});

test("foraging yields leaves, hunting yields hides", () => {
  const f = man({ x: fx, y: fy }); S.doAct(f, world, "forage", () => 0); assert.equal(f.inv.leaves, 2, "two among the trees");
  const gr = man({ x: gx, y: gy }); S.doAct(gr, world, "forage", () => 0); assert.equal(gr.inv.leaves, 1);
  const deer = S.animals(world).find(a => a.kind === "deer"), h = man({ x: deer.x, y: deer.y });
  const r = S.doAct(h, world, "hunt", () => 0); assert.equal(r.ok, true); assert.equal(h.inv.hides, 1); assert.match(r.msg, /hide/);
  const small = man({ x: fx, y: fy }); if (!S.gameAt(world, fx, fy)) { S.doAct(small, world, "hunt", () => 0); assert.equal(small.inv.hides, 0, "small game has no usable hide"); }
});

test("make, wear and strip: materials, slots, swapping and keeping the old garment", () => {
  const g = man(); g.inv.hides = 4; g.inv.leaves = 6;
  assert.match(S.doAct(g, world, "make", () => 0, {}).msg, /do not know/);
  const poor = man(); poor.inv.hides = 2; assert.match(S.doAct(poor, world, "make", OK, { item: "hidecoat" }).msg, /3 hides/);
  const coat = S.doAct(g, world, "make", OK, { item: "hidecoat" });
  assert.equal(coat.ok, true); assert.equal(g.worn.body, "hidecoat"); assert.equal(g.inv.hides, 1); assert.deepEqual(g.gear, ["suit"], "the suit went into the pack");
  assert.ok(g.xp.crafting > Ch.startXp(g.char).crafting);
  assert.equal(S.doAct(g, world, "make", OK, { item: "hidecoat" }).ok, false, "already have one");
  const cap = S.doAct(g, world, "make", OK, { item: "hidecap" }); assert.equal(g.worn.head, "hidecap"); assert.equal(cap.ok, true);
  assert.equal(S.doAct(g, world, "wear", OK, { item: "suit" }).ok, true); assert.equal(g.worn.body, "suit"); assert.ok(g.gear.includes("hidecoat"));
  assert.equal(S.doAct(g, world, "wear", OK, { item: "suit" }).ok, false, "already on");
  assert.equal(S.doAct(g, world, "wear", OK, { item: "oilskin" }).ok, false, "not carried");
  const off = S.doAct(g, world, "strip", OK, { item: "head" }); assert.equal(off.ok, true); assert.equal(g.worn.head, null); assert.ok(g.gear.includes("hidecap"));
  assert.equal(S.doAct(g, world, "strip", OK, { item: "head" }).ok, false, "nothing there");
  assert.equal(S.doAct(g, world, "strip", OK, { item: "jacket" }).ok, false, "not what you wear");
  assert.equal(S.doAct(g, world, "strip", OK, {}).ok, true, "no item: the body garment"); assert.equal(g.worn.body, null);
  const light = man(); light.inv.leaves = 6; light.worn.body = "hidecoat";
  S.doAct(light, world, "make", OK, { item: "leafcloak" }); assert.equal(light.worn.body, "hidecoat", "a worse garment stays in the pack"); assert.ok(light.gear.includes("leafcloak"));
});

test("sanitizePlan: garments are validated; make only knows craftables", () => {
  const p = S.sanitizePlan({ steps: [{ act: "make", item: "hidecoat" }, { act: "make", item: "jacket" }, { act: "make" }, { act: "wear", item: "JACKET" }, { act: "wear", item: "tank" }, { act: "strip", item: "body" }, { act: "strip", item: "toga" }, { act: "bed" }] }, world);
  assert.deepEqual(p.steps, [{ act: "make", item: "hidecoat" }, { act: "wear", item: "jacket" }, { act: "strip", item: "body" }, { act: "strip" }, { act: "bed" }]);
  assert.ok(S.menuText().includes("make - ") && S.menuText().includes("strip - "));
});

test("planner: a make order gathers leaves or hunts for hides first; a bed order gathers leaves", () => {
  const a = man({ x: fx, y: fy }), r = run(a, [{ act: "make", item: "leafcloak" }]);
  const seen = acts(r); assert.ok(seen.includes("forage") && seen.at(-1) === "make", seen.join());
  assert.equal(a.worn.body === "leafcloak" || a.gear.includes("leafcloak"), true);
  const b = man({ x: gx, y: gy }), rb = run(b, [{ act: "bed" }]); assert.ok(acts(rb).includes("forage") && acts(rb).includes("bed"), acts(rb).join());
  const h = man({}); const rh = run(h, [{ act: "make", item: "hidecap" }]); assert.ok(acts(rh).includes("hunt"), acts(rh).join());
});

test("character decisions: one who knows bare ground is poor makes a bed when there is no wood for a shelter", () => {
  const bare = { rows: ["GGGG", "GGGG", "GGGG"], start: [1, 1], seed: 1 }, go = (g, steps) => S.runPlan(g, bare, S.sanitizePlan({ steps }, bare), OK);
  const pro = Object.assign(S.newGame(bare, { bg: "survivalist" }), { x: 1, y: 1 }); pro.inv.leaves = 4;
  assert.deepEqual(acts(go(pro, [{ act: "sleep" }])).slice(0, 2), ["bed", "sleep"]);
  const office = Object.assign(S.newGame(bare, { bg: "office" }), { x: 1, y: 1 }); office.inv.leaves = 4;
  assert.deepEqual(acts(go(office, [{ act: "sleep" }])), ["sleep"], "who does not know just lies down");
});

test("status text reports clothes, wetness and the bed", () => {
  const g = man({ x: gx, y: gy, wet: 70, beds: [gx + "," + gy], gear: ["jacket"] }), t = S.statusText(g, world);
  assert.match(t, /Wearing: office suit \(also carrying: jacket\), soaked/); assert.match(t, /bed of leaves is here/);
});

test("item menus for leaves and hides: beds and garments, with the reason when not possible", () => {
  const { world: w, g } = T.fresh(3); g.inv.leaves = 2; g.inv.hides = 1;
  const leaves = T.itemMenu("leaves", g, w), bed = leaves.actions.find(a => a.cmd === "bed");
  assert.match(bed.why, /Needs 4/); assert.ok(leaves.actions.some(a => a.cmd.item === "leafcloak" && /Needs 6/.test(a.why)));
  g.inv.leaves = 9; assert.equal(T.itemMenu("leaves", g, w).actions.find(a => a.cmd === "bed").why, "");
  const hides = T.itemMenu("hides", g, w);
  assert.equal(hides.actions.find(a => a.cmd.item === "hidecap").why, ""); assert.match(hides.actions.find(a => a.cmd.item === "hidecoat").why, /Needs 3/);
  for (const m of [leaves, hides]) for (const a of m.actions) assert.ok(T.localPlan(a.cmd, w), a.label);
  assert.equal(T.itemMenu("hides", g, w).actions.at(-1).cmd, "hunt");
});

test("a lazy player in all weathers still gets through the first week (with clothes, wetness and rough sleep in play)", () => {
  let alive = 0;
  for (let k = 1; k <= 40; k++) {
    const rng = S.seeded(k), w = S.genWorld(3), s = S.newGame(w);
    for (let guard = 0; guard < 400 && !s.over && S.dayNum(s.time) <= 6; guard++) {
      const act = s.thirst < 50 ? "drink" : s.hunger < 50 ? "eat" : s.energy < 30 ? "sleep" : s.warmth < 50 && !S.fireNear(s) ? "fire" : "wait";
      S.runPlan(s, w, S.sanitizePlan({ steps: [act] }, w), rng);
    }
    if (!s.over) alive++;
  }
  assert.ok(alive >= 25, "survived " + alive + "/40");
});
