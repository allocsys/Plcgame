import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import I from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Hud from "../../../engine/story/hud.js";
import Turn from "../../../engine/story/turn.js";
import Planner from "../../../engine/planning/planner.js";
import Mood from "../../../engine/character/mood.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";
import Icons from "../../../view/icons.js";


const world = S.genWorld(7), OK = () => 0.3;
const tilesOf = c => { const out = []; for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === c) out.push([x, y]); return out };
const GRASS = tilesOf("G"), FOREST = tilesOf("F");
const shore = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.atKind(S.newGame(world), world, "shore", x, y)) return [x, y] })();
const dayWith = code => { for (let d = 3; d < 90; d++) if (S.weatherOfDay(world.seed, d) === code) return d; throw new Error("no " + code + " day") };
const at = (code, hour = 4) => (dayWith(code) - 1) * 24 + hour;
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: GRASS[0][0], y: GRASS[0][1], hunger: 90, thirst: 90, warmth: 90, energy: 90, time: 3 }, o);
const act = (s, a, rng = OK, opts) => S.doAct(s, world, a, rng, opts);
const plan = (s, steps, rng = OK) => S.runPlan(s, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);

test("rope: twisted from leaves by hand, and lashes a building in place of leaves", () => {
  const s = man(); s.inv.leaves = 4;
  assert.ok(act(s, "make", OK, { item: "rope" }).ok);
  assert.equal(s.inv.rope, 1); assert.equal(s.inv.leaves, 0);
  // A lookout wants 8 wood and 2 leaves: rope pays the leaf share, spent first.
  const b = man(); Object.assign(b.inv, { wood: 8, rope: 2, leaves: 0 });
  assert.ok(act(b, "lookout").ok, "rope lashes the lookout");
  assert.equal(b.inv.rope, 0); assert.equal(b.lookouts.length, 1);
  assert.equal(S.buildHave({ leaves: 1, rope: 2 }, "leaves"), 3);
});

test("salt: seawater boiled in a pot over a shore fire; the planner walks, lights and boils when told to cure", () => {
  const s = man(); Object.assign(s.inv, { wood: 10, pot: 1, fish: 6 });
  for (let d = 3; d < 90; d++) if (S.weatherOfDay(world.seed, d) === "clear" && S.weatherOfDay(world.seed, d + 1) === "clear") { s.time = (d - 1) * 24 + 3; break; }
  const r = plan(s, [{ act: "cure" }]);
  assert.deepEqual(acts(r).filter(x => ["fire", "salt", "cure"].includes(x)), ["fire", "salt", "cure"], acts(r).join());
  assert.equal(s.inv.salted, 6); assert.equal(s.inv.fish, 0); assert.equal(s.inv.salt, 0, "2 salt cured 6 portions");
  assert.deepEqual([s.x, s.y], shore, "he ends at the shore");
  // Refusals name what is missing.
  assert.match(act(man(), "salt").msg, /seawater/);
  const noPot = man({ x: shore[0], y: shore[1] }); noPot.fires = [{ x: shore[0], y: shore[1], until: 99 }];
  assert.match(act(noPot, "salt").msg, /clay pot/);
  const noFire = man({ x: shore[0], y: shore[1] }); noFire.inv.pot = 1;
  assert.match(act(noFire, "salt").msg, /fire/);
  const short = man(); short.inv.fish = 4; short.inv.salt = 1;
  assert.match(act(short, "cure").msg, /need 2 salt/);
});

test("salted food keeps about twenty days, far past dried; eating it is safe and filling", () => {
  const s = man({ time: at("clear") });
  S.stock(s, "salted", 2, s.time - 300); S.stock(s, "dried", 2, s.time - 300);
  S.tick(s, "work", () => 0.5, world);
  assert.equal(s.inv.salted, 2, "salted at 300 ticks is still good");
  assert.equal(s.inv.dried, 0, "dried at 300 ticks has rotted");
  const hungry = man({ hunger: 40 }); hungry.inv.salted = 1;
  const ev = act(hungry, "eat", () => 0, { item: "salted" });
  assert.ok(ev.ok); assert.match(ev.msg, /salted food \(\+32 hunger\)/); assert.equal(hungry.illness, 0);
});

test("planner: a raw surplus is salted when salt is in hand, no rack needed", () => {
  const s = man({ x: FOREST[0][0], y: FOREST[0][1] });
  Object.assign(s.inv, { fish: 6, salt: 2, wood: 5 });
  const r = plan(s, [{ act: "chop" }]);
  assert.ok(acts(r).includes("cure"), acts(r).join());
  assert.equal(s.inv.salted, 6);
  assert.ok(r.events.some(e => /salt to cure it/.test(e.msg)));
});

test("torch: made by hand, lit for 10 ticks, quarters predator risk, lights the dark, safe in the cave", () => {
  const s = man({ x: FOREST[0][0], y: FOREST[0][1], time: at("clear", 17) }); // night, day 3+
  Object.assign(s.inv, { wood: 1, leaves: 2 });
  assert.ok(act(s, "make", OK, { item: "torch" }).ok);
  const riskBefore = S.predatorRisk(s, world);
  assert.ok(riskBefore > 0, "forest at night is predator ground");
  assert.ok(act(s, "light").ok);
  assert.ok(S.torchLit(s)); assert.equal(s.inv.torch, 0);
  assert.ok(Math.abs(S.predatorRisk(s, world) - riskBefore / 4) < 1e-9, "a small fire: a quarter of the risk");
  assert.equal(S.chance(s, "forage", world), S.chance({ ...s, time: at("clear", 4) }, "forage", world), "no dark penalty by torchlight");
  assert.match(act(s, "light").msg, /already burning/);
  // The cave: a fall in the dark without light, safe with a torch (rng 0 would hurt him).
  const cave = S.siteOf(world, "cave");
  const dark = man({ x: cave.x, y: cave.y, time: at("clear", 17) });
  act(dark, "search", () => 0, { item: "cave" });
  assert.equal(dark.injury, 1, "unlit cave search hurts");
  const lit = man({ x: cave.x, y: cave.y, time: at("clear", 17), torchUntil: at("clear", 17) + 10 });
  act(lit, "search", () => 0, { item: "cave" });
  assert.equal(lit.injury, 0, "torchlit cave search is safe");
});

test("torch: burns out, rain kills it, sleep puts it out; the planner lights one at dusk with no wood", () => {
  const out = man({ time: 100, torchUntil: 101 });
  assert.ok(S.tick(out, "work", () => 0.5, world).some(n => /burns out/.test(n)));
  assert.equal(out.torchUntil, 0);
  const wet = man({ time: at("rain", 4), torchUntil: at("rain", 4) + 10 });
  assert.ok(S.tick(wet, "work", () => 0.5, world).some(n => /rain kills your torch/.test(n)));
  const sleepy = man({ time: 100, torchUntil: 110 });
  assert.ok(S.tick(sleepy, "sleep", () => 0.5, world).some(n => /goes out as you settle/.test(n)));
  const s = man({ time: 60 }); s.inv.torch = 1; s.inv.wood = 0;
  const q = { acts: S.ACTS, isNight: S.isNight, dayNum: S.dayNum, weather: S.weatherOf, sheltered: () => false,
    predatorRisk: () => 0.04, hasNear: () => false, WOOD: S.WOOD };
  const due = Planner.predatorDue(s, "chop", "chop", q);
  assert.deepEqual(due.steps, [{ act: "light" }]);
});

test("raft parts are bench work; three assemble on the shore; a battered raft is mended with a part and rope", () => {
  const s = man(); Object.assign(s.inv, { planks: 6, rope: 3, wood: 10 });
  assert.match(act(s, "make", OK, { item: "raftpart" }).msg, /need a workbench/);
  s.benches = [[s.x, s.y]];
  for (let i = 0; i < 3; i++) assert.ok(act(s, "make", OK, { item: "raftpart" }).ok);
  assert.equal(s.inv.raftpart, 3); assert.equal(s.inv.planks, 0); assert.equal(s.inv.rope, 0);
  assert.match(act(s, "raft").msg, /water/, "not assembled inland");
  const r = plan(s, [{ act: "raft" }]);
  assert.ok(acts(r).includes("raft"));
  assert.deepEqual(s.raft, { x: shore[0], y: shore[1], hull: 100, size: 1 });
  assert.match(act(s, "raft").msg, /sound/);
  s.raft.hull = 65; Object.assign(s.inv, { raftpart: 1, rope: 1 });
  assert.ok(act(s, "raft").ok);
  assert.equal(s.raft.hull, 100); assert.equal(s.inv.raftpart, 0); assert.equal(s.inv.rope, 0);
});

test("raft odds ride on weather, supplies and hull; signal fires stay the safe road", () => {
  const base = man({ x: shore[0], y: shore[1], raft: { x: shore[0], y: shore[1], hull: 100 } });
  const clear = { ...base, time: at("clear") }, storm = { ...base, time: at("storm") }, calm = { ...base, time: at("calm") };
  assert.ok(S.raftOdds(calm) > S.raftOdds(clear) && S.raftOdds(clear) > S.raftOdds(storm));
  const stocked = { ...clear, inv: { ...clear.inv, salted: 4, pot: 1 }, water: { clean: 4, dirty: 0, risk: 0 } };
  assert.ok(S.raftOdds(stocked) > S.raftOdds(clear) + 0.2, "supplies aboard steady her");
  assert.ok(S.raftOdds({ ...stocked, raft: { ...stocked.raft, hull: 30 } }) < S.raftOdds(stocked), "a battered hull hurts");
  assert.ok(S.raftLostOdds(storm) > S.raftLostOdds(clear), "foul weather can lose him");
  assert.equal(S.raftOdds(man()), 0, "no raft, no odds");
});

test("launch: rescued, washed back battered, or lost at sea — seeded rolls decide", () => {
  const ready = () => { const s = man({ x: shore[0], y: shore[1], time: at("clear"), raft: { x: shore[0], y: shore[1], hull: 100 } });
    Object.assign(s.inv, { salted: 4, pot: 1 }); s.water = { clean: 4, dirty: 0, risk: 0 }; return s };
  const won = ready();
  const ev = act(won, "launch", () => 0);
  assert.ok(ev.ok); assert.equal(won.escaped, true); assert.equal(won.over, true); assert.equal(won.cause, "rescued by raft");
  assert.match(Turn.endText(won), /sail beyond the horizon/);
  assert.equal(Turn.isLocked({ mode: "permadeath", g: won }), false, "rescued is not locked");
  const back = ready();
  const ev2 = act(back, "launch", () => 0.99);
  assert.equal(ev2.ok, false); assert.equal(back.over, false);
  assert.equal(back.raft.hull, 65); assert.equal(back.injury, 1); assert.equal(back.wet, 100);
  assert.equal(back.inv.salted, 0, "supplies spent"); assert.equal(back.water.clean, 0);
  assert.match(ev2.msg, /throws you back/);
  const rolls = [0.99, 0]; const lost = ready();
  const ev3 = act(lost, "launch", () => rolls.length ? rolls.shift() : 0.5);
  assert.equal(ev3.ok, false); assert.equal(lost.over, true); assert.equal(lost.escaped, false);
  assert.equal(lost.cause, "lost at sea"); assert.equal(lost.hp, 0);
  assert.match(Turn.endText(lost, "permadeath"), /lost at sea.*gone for good/);
  assert.equal(Turn.isLocked({ mode: "permadeath", g: lost }), true, "lost at sea is a permadeath death");
  // A raft battered past mending breaks up and salvages planks.
  const wreck = ready(); wreck.raft.hull = 30;
  assert.match(act(wreck, "launch", () => 0.99).msg, /breaks up/);
  assert.equal(wreck.raft, null); assert.equal(wreck.inv.planks, 2);
  assert.match(act(man(), "launch").msg, /no raft/);
});

test("the planner never launches unasked, and a raft being built lifts his spirits", () => {
  const s = man({ x: shore[0], y: shore[1], raft: { x: shore[0], y: shore[1], hull: 100 } });
  Object.assign(s.inv, { salted: 4, wood: 10, leaves: 10 });
  const r = plan(s, [{ act: "chop" }, { act: "wait" }]);
  assert.ok(!acts(r).includes("launch"), acts(r).join());
  assert.equal(s.over, false);
  assert.ok(!I.suggest(s, world).some(c => /launch|sail/.test(c)), "not even suggested");
  const ctx = S.moodContext(s, world);
  assert.equal(ctx.raft, 1);
  assert.ok(Mood.target(s, ctx).drivers.some(d => /raft ready/.test(d.label) && d.delta === 8));
  const partial = man(); partial.inv.raftpart = 1;
  assert.ok(Math.abs(S.moodContext(partial, world).raft - 1 / 3) < 1e-9);
});

test("old saves: no rope, salt, torch or raft; corrupt fields cleaned; a legacy raft weathers", () => {
  const old = JSON.parse(JSON.stringify(man({ time: 60 })));
  for (const k of ["rope", "salt", "salted", "torch", "raftpart"]) delete old.actors[0].inv[k];
  delete old.actors[0].torchUntil; delete old.raft; delete old.actors[0].batches.salted;
  const c = S.cleanState(old, world);
  for (const k of ["rope", "salt", "salted", "torch", "raftpart"]) assert.equal(c.inv[k], 0, k);
  assert.equal(c.torchUntil, 0); assert.equal(c.raft, null); assert.deepEqual(c.batches.salted, []);
  const bad = S.cleanState({ ...old, actors: [{ ...old.actors[0], torchUntil: 99999 }], raft: { x: -1, y: 0, hull: 50 } }, world);
  assert.equal(bad.torchUntil, 70, "clamped to one torch's burn"); assert.equal(bad.raft, null);
  const badHull = S.cleanState({ ...old, raft: { x: shore[0], y: shore[1], hull: 0 } }, world);
  assert.equal(badHull.raft, null, "a hull of nothing is no raft");
  const prev = man({ raft: { x: shore[0], y: shore[1], hull: 100 } });
  assert.equal(S.legacyGame(world, { bg: "office" }, prev, 30, []).raft.hull, 85);
  prev.raft.hull = 10;
  assert.equal(S.legacyGame(world, { bg: "office" }, prev, 30, []).raft, null, "a battered raft does not survive the gap");
});

test("surfaces: intent, craft, tiles, journal, HUD, status, item menus, icons", () => {
  for (const [cmd, step] of [["make rope", { act: "make", item: "rope" }], ["light a torch", { act: "light" }],
    ["make salt", { act: "salt" }], ["salt the fish", { act: "cure" }], ["build a raft", { act: "raft" }],
    ["launch the raft", { act: "launch" }], ["enlarge the raft", { act: "enlarge" }], ["set sail", { act: "launch" }], ["go to my raft", { act: "goto", to: "raft" }]])
    assert.deepEqual(I.parse(cmd).steps, [step], cmd);
  const s = man({ x: shore[0], y: shore[1], raft: { x: shore[0], y: shore[1], hull: 65 }, torchUntil: 13 });
  Object.assign(s.inv, { pot: 1, fish: 3, salt: 1, torch: 1, raftpart: 1, rope: 1 });
  const opts = Craft.options(s);
  for (const name of ["Make salt", "Salt raw food", "Light a torch", "Assemble / mend the raft", "Launch the raft", "Make rope", "Make torch", "Make raft parts"])
    assert.ok(opts.some(o => o.name === name), name);
  for (const o of opts) assert.ok(Turn.localPlan(o.act, world), o.name + " runs through localPlan");
  assert.equal(Tiles.action(man(), world, { i: shore[0], j: shore[1] }).label, undefined, "no raft there yet");
  assert.equal(Tiles.action({ ...man(), raft: s.raft }, world, { i: shore[0], j: shore[1] }).label, "go to the raft");
  assert.match(Tiles.describe(s, world, { i: shore[0], j: shore[1] }), /your raft, hull 65/);
  const journal = Journal.journal({ g: s, world, mem: {} }).flatMap(b => [b.text || "", ...(b.items || [])]).join("\n");
  assert.match(journal, /Raft/); assert.match(journal, /hull 65\/100/); assert.match(journal, /torch burns/);
  const scene = Hud.scene(s, world);
  assert.deepEqual(scene.raft, { x: shore[0], y: shore[1], hull: 65, size: 1 }); assert.equal(scene.torch, true);
  assert.equal(Hud.after({ ...scene, raft: null }, { act: "raft", ok: true }).raft.hull, 100);
  assert.ok(Hud.badges(s, world).some(b => /torch/.test(b.text)));
  assert.ok(Hud.badges(s, world).some(b => b.text === "raft 65/100 · room 2"));
  assert.match(S.statusText(s, world), /lit torch/);
  assert.match(S.statusText(s, world), /raft waits/);
  for (const k of ["rope", "salt", "salted", "torch", "raftpart"]) {
    const menu = Turn.itemMenu(k, s, world);
    assert.ok(menu.actions.length, k + " menu");
    for (const a of menu.actions) assert.ok(Turn.localPlan(a.cmd, world), k + ": " + a.label);
  }
  for (const it of Object.values(S.ITEMS)) assert.ok(Icons.has(it.icon), it.name + " icon");
  assert.ok(S.KINDS.includes("raft") && S.atKind(s, world, "raft", shore[0], shore[1]));
});

test("painter: torch glow and held flame are dynamic and deterministic; the raft paints in both paths", () => {
  const rec = () => {
    const log = [], x = { fills: [], log };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect");
    x.moveTo = (a, b) => log.push("m" + a + "," + b); x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
    return x;
  };
  const rows = ["GGG", "GSW", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const draw = o => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 2, y: 2 }, time: 1, dark: 1, ...o }); return x };
  assert.ok(draw({ torch: true }).log.length > draw({}).log.length, "torch flame and glow paint");
  assert.deepEqual(draw({ torch: true }).log, draw({ torch: true }).log, "same t, same ops");
  assert.ok(draw({ raft: { x: 1, y: 1, hull: 100 } }).log.length > draw({}).log.length, "raft paints");
  assert.ok(draw({ raft: { x: 1, y: 1, hull: 40 } }).log.length > draw({}).log.length, "torn raft paints");
  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  const cache = {}, cached = o => V.drawScene(rec(), v, rows, { player: { x: 2, y: 2 }, time: 1, dark: 1, cache, makeCanvas, ...o });
  cached({}); const built = made.length;
  cached({ time: 5, torch: true }); assert.equal(made.length, built, "torch and time rebuild nothing");
  cached({ raft: { x: 1, y: 1, hull: 100 } }); assert.ok(made.length > built, "a raft rebuilds the static layers");
  const built2 = made.length;
  cached({ raft: { x: 1, y: 1, hull: 40 } }); assert.ok(made.length > built2, "a torn sail rebuilds too");
});
