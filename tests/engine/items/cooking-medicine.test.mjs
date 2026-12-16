import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Cd from "../../../engine/character/conditions.js";
import Mood from "../../../engine/character/mood.js";
import P from "../../../engine/planning/planner.js";
import Intent from "../../../engine/planning/intent.js";
import Hud from "../../../engine/story/hud.js";
import Journal from "../../../engine/story/journal.js";
import Craft from "../../../engine/items/craft.js";
import Turn from "../../../engine/story/turn.js";
import Icons from "../../../view/icons.js";

const world = S.genWorld(7), SAFE = () => 0.99;
const man = (o = {}) => Object.assign(S.newGame(world), { time: 4, hunger: 60, thirst: 60, warmth: 80, energy: 90 }, o);
const fire = g => { g.fires = [{ x: g.x, y: g.y, until: g.time + 99 }]; return g; };
const run = (g, steps, rng = SAFE) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const msgs = r => r.events.flatMap(e => [e.msg, ...e.notes]).join("\n");

test("recipes: stew combines ingredients oldest-batch-first at a fire; plain cook is unchanged", () => {
  const g = fire(man({ time: 100 }));
  S.stock(g, "meat", 1, 60); S.stock(g, "meat", 1, 100); // old portion first
  S.stock(g, "berries", 2, 100);
  const r = run(g, [{ act: "cook", item: "stew" }]);
  assert.match(msgs(r), /cook stew \(1 meat and 1 berries\)/);
  assert.deepEqual([g.inv.stew, g.inv.meat, g.inv.berries], [1, 1, 1]);
  assert.equal(g.batches.meat[0][1], 100, "the oldest meat went in the pot");
  assert.equal(g.batches.stew[0][0], 1, "the stew is batched and will spoil on its own clock");
  const plain = fire(man()); plain.inv.fish = 2; plain.inv.meat = 1;
  run(plain, [{ act: "cook" }]);
  assert.deepEqual([plain.inv.cooked, plain.inv.fish, plain.inv.meat], [3, 0, 0], "unnamed cook still cooks all raw food");
  const noFire = man(); noFire.inv.meat = 1; noFire.inv.berries = 1;
  assert.equal(S.doAct(noFire, world, "cook", SAFE, { item: "stew" }).ok, false, "stew needs a fire");
  const missing = fire(man()); missing.inv.meat = 1;
  const ev = S.doAct(missing, world, "cook", SAFE, { item: "stew" });
  assert.equal(ev.ok, false); assert.match(ev.msg, /1 more berries/);
  assert.equal(missing.inv.meat, 1, "a refused recipe spends nothing");
});

test("recipes: soup and tea boil water in a vessel (dirty counts, made safe); jam and trail mix keep", () => {
  const g = fire(man()); g.inv.fish = 1; g.inv.herbs = 2; g.inv.pot = 1;
  g.water = { clean: 1, dirty: 1, risk: 0.25 };
  run(g, [{ act: "cook", item: "soup" }]);
  assert.deepEqual([g.inv.soup, g.inv.fish, g.inv.herbs], [1, 0, 1]);
  assert.deepEqual([g.water.clean, g.water.dirty], [1, 0], "dirty water is spent first: it boils safe in the soup");
  run(g, [{ act: "cook", item: "tea" }]);
  assert.deepEqual([g.inv.tea, g.inv.herbs, g.water.clean], [1, 0, 0], "tea takes the clean drink when no dirty is left");
  const crab = fire(man()); crab.inv.crab = 1; crab.inv.herbs = 1; crab.inv.flask = 1; crab.water = { clean: 1, dirty: 0, risk: 0 };
  run(crab, [{ act: "cook", item: "soup" }]);
  assert.equal(crab.inv.soup, 1, "crab makes soup too, in a flask");
  const shell = fire(man()); shell.inv.herbs = 1; shell.inv.shell = 1; shell.water = { clean: 1, dirty: 0, risk: 0 };
  assert.equal(S.doAct(shell, world, "cook", SAFE, { item: "tea" }).ok, false, "a shell cannot boil tea");
  const jam = fire(man()); jam.inv.berries = 3; jam.inv.salt = 1;
  run(jam, [{ act: "cook", item: "jam" }]);
  assert.deepEqual([jam.inv.jam, jam.inv.berries, jam.inv.salt], [1, 1, 0]);
  const mix = man(); mix.inv.dried = 1; mix.inv.berries = 1; // no fire
  run(mix, [{ act: "cook", item: "trailmix" }]);
  assert.deepEqual([mix.inv.trailmix, mix.inv.dried, mix.inv.berries], [1, 0, 0], "trail mix needs no fire");
  assert.ok(S.ITEMS.jam.life.gone > S.ITEMS.berries.life.gone && S.ITEMS.trailmix.life.gone >= S.ITEMS.dried.life.gone, "preserves keep");
});

test("meals: eating a recipe restores more, well-feds for its duration, and soup/tea care for the ill", () => {
  const g = man({ hunger: 20, thirst: 20, warmth: 50 }); g.inv.stew = 1;
  const ev = S.doAct(g, world, "eat", SAFE, { item: "stew" });
  assert.match(ev.msg, /eat stew \(\+62 hunger, \+5 warmth\)/);
  assert.ok(g.hunger >= 80 && Mood.has(g, "wellFed"), "a proper meal well-feds him on its own");
  assert.ok(g.effects.find(e => e.kind === "wellFed").until - g.time >= 40, "stew's well-fed lasts about two days");
  const ill = man({ hunger: 50, thirst: 30, illness: 2 }); ill.inv.soup = 1; ill.inv.tea = 1;
  S.doAct(ill, world, "eat", SAFE, { item: "soup" });
  assert.ok(ill.thirst > 45 && ill.sick.careUntil > ill.time, "broth drinks, warms and puts remedy care on him");
  const full = man({ hunger: 99, thirst: 30, illness: 1 }); full.inv.tea = 1;
  assert.equal(S.doAct(full, world, "eat", SAFE, { item: "tea" }).ok, true, "tea is drunk even on a full belly");
  assert.ok(full.sick.careUntil > full.time);
  const best = man(); best.inv.cooked = 1; best.inv.stew = 1; best.inv.tea = 1;
  S.doAct(best, world, "eat", SAFE, {});
  assert.equal(best.inv.stew, 0, "the best meal is eaten first, tea last");
  assert.equal(best.inv.tea, 1);
});

test("illness stages: queasy, feverish, delirious bend odds, pace, drain, rest, wake and judgement once", () => {
  assert.deepEqual([1, 2, 3].map(n => Cd.illnessLabel({ illness: n })), ["queasy", "feverish", "delirious"]);
  const fx = n => Cd.effects(man({ illness: n }));
  assert.ok(fx(1).penalty < fx(2).penalty && fx(2).penalty < fx(3).penalty, "odds worsen by stage");
  assert.ok(fx(1).drain > 1 && fx(3).drain > fx(2).drain && fx(3).rest < fx(2).rest && fx(3).wake < fx(2).wake, "drain, rest and waking follow");
  assert.equal(fx(3).fog >= 2, true, "delirium clouds judgement");
  assert.ok(S.chance(man({ illness: 3 }), "chop", world) < S.chance(man({ illness: 1 }), "chop", world));
  assert.ok(S.pace(man({ illness: 3 }), "chop", world) > S.pace(man(), "chop", world), "delirious work drags");
  assert.equal(Cd.shuns(man({ illness: 2 }), "hunt"), true, "feverish, he will not choose a hunt");
  assert.equal(Cd.shuns(man({ illness: 1 }), "hunt"), false);
  const hungry = n => { const g = man({ illness: n, hunger: 80, thirst: 80 }); S.tick(g, "work", SAFE, world); return g; };
  assert.ok(hungry(3).hunger < hungry(1).hunger && hungry(1).hunger < hungry(0).hunger, "needs drain faster the worse it is");
  const rest = n => { const g = man({ illness: n, energy: 20 }); g.shelters = [g.x + "," + g.y]; S.tick(g, "sleep", SAFE, world); return g.energy; };
  assert.ok(rest(3) < rest(0), "ill sleep restores less");
  // The mood feverish effect carries no second copy of the body numbers.
  const fever = man({ illness: 2 }); S.tick(fever, "work", SAFE, world);
  assert.ok(Mood.has(fever, "feverish"), "the mood effect still marks the fever");
  assert.equal(Mood.EFFECTS.feverish.fx.odds, undefined);
});

test("illness causes are recorded, and stages sink under hardship and lift with rest and care", () => {
  const raw = man({ hunger: 50 }); raw.inv.meat = 1;
  S.doAct(raw, world, "eat", () => 0, { item: "meat" });
  assert.equal(raw.illness, 1); assert.equal(raw.sick.cause, "raw food"); assert.equal(raw.sick.since !== null, true);
  const dirty = man({ thirst: 30 }); dirty.water = { clean: 0, dirty: 1, risk: 0.55 }; dirty.inv.flask = 1;
  // No source underfoot at the start tile is not guaranteed; drink the carried water directly via a dry tile search.
  const dryTile = (() => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++)
    if (S.walkable(world, x, y) && !S.waterAt(dirty, world, x, y)) return [x, y]; })();
  [dirty.x, dirty.y] = dryTile;
  S.doAct(dirty, world, "drink", () => 0, {});
  assert.equal(dirty.sick.cause, "dirty water");
  // Sinking: queasy, cold, wet and hungry, working on — over a seeded run it deepens.
  const sink = man({ illness: 1, warmth: 10, wet: 90, hunger: 10, thirst: 10, time: 100 });
  sink.sick = { since: 90, cause: "exposure", careUntil: 0, changed: 90, lastVomit: -99 };
  const rng = S.seeded(42); let deepened = false;
  for (let i = 0; i < 300 && !sink.over; i++) { sink.warmth = 10; sink.hunger = sink.thirst = 40; sink.hp = sink.max;
    const notes = S.tick(sink, "work", rng, world); if (notes.some(n => /illness deepens/.test(n))) { deepened = true; break; } }
  assert.ok(deepened && sink.illness >= 2, "hardship sinks the stage");
  // Lifting: feverish in a hut with remedy care, fed and warm, sleeping — it eases and clears.
  const lift = man({ illness: 2, hunger: 80, thirst: 80, warmth: 80, time: 100 });
  lift.shelters = [lift.x + "," + lift.y]; lift.huts = [lift.x + "," + lift.y];
  lift.sick = { since: 90, cause: "venom", careUntil: 1000, changed: 90, lastVomit: -99 };
  const rng2 = S.seeded(7); let cleared = false;
  for (let i = 0; i < 300; i++) { lift.hunger = lift.thirst = lift.warmth = 80; lift.sick.careUntil = lift.time + 99;
    S.tick(lift, "sleep", rng2, world); if (!lift.illness) { cleared = true; break; } }
  assert.ok(cleared, "hut rest with care clears a fever");
  assert.deepEqual(lift.sick, Cd.emptySick(), "the record clears with the illness");
  // Vomiting: feverish and awake, over a seeded run he is sick where he stands.
  const vom = man({ illness: 2, time: 100 }); vom.sick = { since: 90, cause: "raw food", careUntil: 0, changed: 90, lastVomit: -99 };
  const rng3 = S.seeded(3); let sickNote = false;
  for (let i = 0; i < 300; i++) { vom.hunger = vom.thirst = vom.warmth = 80; vom.hp = vom.max;
    if (S.tick(vom, "work", rng3, world).some(n => /sick where you stand/.test(n))) { sickNote = true; break; } }
  assert.ok(sickNote, "feverish vomiting happens");
});

test("remedies: medicine and herbs drop a stage and leave care; tea and broth extend it", () => {
  const g = man({ illness: 3, injury: 1 }); g.inv.medicine = 1;
  S.doAct(g, world, "treat", SAFE, {});
  assert.deepEqual([g.illness, g.injury], [2, 0]);
  assert.ok(g.sick.careUntil > g.time + 20, "medicine leaves remedy care");
  const h = man({ illness: 2 }); h.inv.herbs = 1;
  const ev = S.doAct(h, world, "treat", SAFE, {});
  assert.equal(h.illness, 1); assert.match(ev.msg, /queasy now/);
  assert.ok(h.sick.careUntil > h.time);
});

test("planner: recipes only from a surplus or for the ill, once a command, never the last meal", () => {
  const q = { acts: S.ACTS, WOOD: S.WOOD, fireNear: s => S.fireNear(s), weather: s => S.weatherOf(s), atWater: () => false };
  const low = fire(man({ mood: 25, hunger: 70 })); low.inv.meat = 2; low.inv.berries = 3;
  assert.deepEqual(P.recipeDue(low, "chop", "chop", q).steps, [{ act: "cook", item: "stew" }, { act: "eat", item: "stew" }]);
  const lastMeal = fire(man({ mood: 25, hunger: 70 })); lastMeal.inv.meat = 1; lastMeal.inv.berries = 1;
  assert.equal(P.recipeDue(lastMeal, "chop", "chop", q), null, "two portions is not a surplus");
  const steady = fire(man({ mood: 55, hunger: 70 })); steady.inv.meat = 2; steady.inv.berries = 3;
  assert.equal(P.recipeDue(steady, "chop", "chop", q), null, "steady and fed: no recipe detour");
  const hungry = fire(man({ mood: 55, hunger: 45 })); hungry.inv.meat = 2; hungry.inv.berries = 3;
  assert.ok(P.recipeDue(hungry, "chop", "chop", q), "hunger with a surplus cooks a proper meal");
  const ill = fire(man({ illness: 2, hunger: 80 })); ill.inv.herbs = 1; ill.inv.pot = 1; ill.water = { clean: 1, dirty: 0, risk: 0 };
  assert.deepEqual(P.recipeDue(ill, "chop", "chop", q).steps.map(s => s.item), ["tea", "tea"], "the ill get herb tea");
  ill.sick = { ...Cd.emptySick(), careUntil: ill.time + 10 };
  assert.equal(P.recipeDue(ill, "chop", "chop", q), null, "care already on him: no second brew");
  // Integration: low mood, surplus, a chop order — one stew cooked and eaten first, once.
  const g = fire(man({ mood: 25, hunger: 70 })); g.inv.meat = 2; g.inv.berries = 3; g.inv.wood = 4;
  const forest = (() => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === "F") return [x, y]; })();
  [g.x, g.y] = forest; fire(g);
  const r = run(g, [{ act: "chop" }, { act: "chop" }], () => 0.3);
  const acts = r.events.filter(e => e.act === "cook");
  assert.equal(acts.length, 1, "once a command");
  assert.ok(g.meals.some(m => m.kind === "stew") && Mood.has(g, "wellFed"));
});

test("surfaces: intent, craft, item menus, HUD, journal, status and icons name recipes and stages", () => {
  for (const [cmd, item] of [["cook stew", "stew"], ["brew herb tea", "tea"], ["make trail mix", "trailmix"], ["cook broth", "soup"], ["eat jam", "jam"]]) {
    const plan = Intent.parse(cmd);
    assert.equal(plan.steps[0].item, item, cmd);
  }
  const g = fire(man({ illness: 2 })); g.inv.meat = 1; g.inv.berries = 1; g.inv.herbs = 1; g.inv.pot = 1; g.water = { clean: 1, dirty: 0, risk: 0 };
  const craft = Craft.options(g);
  for (const k of Object.keys(S.RECIPES)) assert.ok(craft.some(c => c.act.item === k), "craft offers " + k);
  assert.ok(craft.find(c => c.act.item === "stew").enabled && craft.find(c => c.act.item === "tea").enabled);
  const menu = Turn.itemMenu("herbs", g, world);
  assert.ok(menu.actions.some(a => a.cmd.item === "tea"), "herbs menu offers tea");
  assert.ok(Hud.badges(g, world).some(b => b.text === "ill: feverish"));
  const journal = Journal.journal({ g, world, mem: null }).map(b => b.text || "").join("\n");
  assert.match(journal, /Health/); assert.match(journal, /feverish/); assert.match(journal, /Remedy:/);
  const sheet = Journal.sheet({ g, world, legacy: [] }).flatMap(pg => pg.blocks).flatMap(b => b.rows || []).flat().join(" ");
  assert.match(sheet, /Illness/); assert.match(sheet, /Feverish/);
  assert.match(S.statusText(g, world), /illness feverish.*Remedy|illness feverish.*medicine/);
  for (const k of Object.keys(S.RECIPES)) assert.ok(Icons.has(S.ITEMS[k].icon), "icon for " + k);
  assert.ok(Intent.suggest(g, world).includes("brew herb tea"), "the ill are suggested tea");
});

test("saves: sick record and meals round-trip; an old save defaults; corrupt fields are cleaned", () => {
  const old = S.cleanState({ time: 50, hunger: 70, illness: 2, inv: { stew: 2 } }, world);
  assert.equal(old.inv.stew, 2, "new items load");
  assert.deepEqual(old.sick, { since: 50, cause: "unknown", careUntil: 0, changed: 50, lastVomit: -99 },
    "an old save's illness starts its clock now");
  assert.equal(S.cleanState({ time: 50 }, world).sick.since, null, "a healthy old save has no record");
  const g = man({ time: 100, illness: 1 }); g.inv.tea = 1;
  g.sick = { since: 90, cause: "venom", careUntil: 120, changed: 95, lastVomit: 99 };
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.deepEqual(back.sick, g.sick); assert.equal(back.inv.tea, 1);
  const corrupt = S.cleanState({ time: 100, illness: 2, sick: { since: "x", cause: "aliens", careUntil: 99999, changed: -5, lastVomit: "y" } }, world);
  assert.equal(corrupt.sick.cause, "unknown");
  assert.ok(corrupt.sick.careUntil <= 172 && corrupt.sick.since === 100);
  const healthy = S.cleanState({ time: 100, illness: 0, sick: { since: 1, cause: "venom", careUntil: 200, changed: 1, lastVomit: 1 } }, world);
  assert.deepEqual(healthy.sick, Cd.emptySick(), "no illness, no record");
});
