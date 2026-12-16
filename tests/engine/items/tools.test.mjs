import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Hud from "../../../engine/story/hud.js";
const world = S.genWorld(7), OK = () => 0.3;
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }), { hunger: 90, thirst: 90, warmth: 90, energy: 90, time: 3 }, o);
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const [fx, fy] = tileOf("F"), [rx, ry] = tileOf("R"), [hx, hy] = tileOf("H");
const shore = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.atKind(man(), world, "fishing", x, y)) return [x, y]; })();
const deer = S.animals(world).find(a => a.kind === "deer");
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);

test("tools: uses are spent per attempt at the job, win or lose", () => {
  const f = man({ x: shore[0], y: shore[1], tools: { spear: 20, axe: null, knife: null, line: 15 } });
  S.doAct(f, world, "fish", () => 0.99); // nothing bites, but the spear and line were used
  assert.equal(f.tools.spear, 19); assert.equal(f.tools.line, 14);
  const h = man({ x: deer.x, y: deer.y, tools: { spear: 20, axe: null, knife: 40, line: null } });
  S.doAct(h, world, "hunt", () => 0);
  assert.equal(h.tools.spear, 19); assert.equal(h.tools.knife, 39);
  const c = man({ x: fx, y: fy, tools: { spear: null, axe: 30, knife: null, line: null } });
  S.doAct(c, world, "chop", OK);
  assert.equal(c.tools.axe, 29);
  const idle = man({ x: fx, y: fy, tools: { ...S.emptyTools(), spear: 20, axe: 30, knife: 40, line: 15 } });
  S.doAct(idle, world, "wait", OK);
  assert.deepEqual(idle.tools, { ...S.emptyTools(), spear: 20, axe: 30, knife: 40, line: 15 }, "no job, no wear");
});

test("tools: a break is a note and removes the bonus from then on", () => {
  const g = man({ x: shore[0], y: shore[1], tools: { spear: 1, axe: null, knife: null, line: null } });
  const withSpear = S.chance(g, "fish", world), fight = S.boarOdds(g).fight;
  const e = S.doAct(g, world, "fish", OK);
  assert.equal(g.tools.spear, 0); assert.ok(e.notes.some(n => /spear breaks/.test(n)), e.notes.join());
  assert.ok(S.chance(g, "fish", world) < withSpear - 0.15, "no spear bonus after the break");
  assert.ok(S.boarOdds(g).fight < fight, "and no help in a boar fight");
  const nearly = man({ x: shore[0], y: shore[1], tools: { spear: 6, axe: null, knife: null, line: null } });
  assert.ok(S.doAct(nearly, world, "fish", OK).notes.some(n => /nearly worn out/.test(n)), "warned at a quarter left");
});

test("stone tools and line: recipes, and what each one does", () => {
  const g = man(); g.inv.stones = 4; g.inv.wood = 2; g.inv.leaves = 4;
  assert.equal(S.doAct(g, world, "make", OK, { item: "axe" }).ok, true);
  assert.equal(g.tools.axe, 30); assert.equal(g.inv.stones, 2); assert.equal(g.inv.wood, 1);
  assert.equal(S.doAct(g, world, "make", OK, { item: "axe" }).ok, false, "one axe is what he can carry");
  assert.equal(S.doAct(g, world, "make", OK, { item: "knife" }).ok, true);
  assert.equal(g.tools.knife, 40); assert.equal(g.inv.stones, 0);
  assert.equal(S.doAct(g, world, "make", OK, { item: "line" }).ok, true);
  assert.equal(g.tools.line, 15); assert.equal(g.inv.leaves, 0); assert.equal(g.inv.wood, 0);
  // Axe: one more wood from a chop. Knife: one more meat and a second hide from a deer. Line: fishing likelier by 15 points.
  const plain = man({ x: fx, y: fy }), axed = man({ x: fx, y: fy, tools: { spear: null, axe: 30, knife: null, line: null } });
  S.doAct(plain, world, "chop", OK); S.doAct(axed, world, "chop", OK);
  assert.equal(axed.inv.wood, plain.inv.wood + 1);
  const bare = man({ x: deer.x, y: deer.y }), knifed = man({ x: deer.x, y: deer.y, tools: { spear: null, axe: null, knife: 40, line: null } });
  S.doAct(bare, world, "hunt", () => 0); S.doAct(knifed, world, "hunt", () => 0);
  assert.equal(knifed.inv.meat, bare.inv.meat + 1); assert.equal(knifed.inv.hides, bare.inv.hides + 1);
  const noLine = man({ x: shore[0], y: shore[1] }), lined = man({ x: shore[0], y: shore[1], tools: { spear: null, axe: null, knife: null, line: 15 } });
  assert.ok(Math.abs(S.chance(lined, "fish", world) - S.chance(noLine, "fish", world) - 0.15) < 1e-9);
  assert.deepEqual(S.ITEMS.pot.make, { stones: 3 }, "the pot is 3 stones now that stones exist");
});

test("gather: stones from rocks and hills, and the spot runs out", () => {
  for (const [x, y] of [[rx, ry], [hx, hy]]) {
    const g = man({ x, y }), e = S.doAct(g, world, "gather", OK);
    assert.equal(e.ok, true); assert.ok(g.inv.stones >= 2, e.msg);
    assert.ok(S.usedAt(g, "gather", x, y) > 0, "gathering depletes the tile");
  }
  const spent = man({ x: rx, y: ry, used: { ["gather:" + rx + "," + ry]: [6, 3] } });
  assert.equal(S.spent(spent, "gather", rx, ry), true);
  assert.equal(S.atKind(spent, world, "stones", rx, ry), false, "a spent spot is skipped");
  assert.match(S.doAct(spent, world, "gather", OK).msg, /no loose stones/);
  const grass = man({ x: 0, y: 0 });
  assert.equal(S.doAct(grass, world, "gather", OK).ok, false, "no stones on grass");
  // A make order gathers its stones (and wood) first.
  const g = man(), r = run(g, [{ act: "make", item: "axe" }]);
  assert.ok(acts(r).includes("gather") && acts(r).at(-1) === "make", acts(r).join());
  assert.equal(g.tools.axe, 30, r.events.map(e => e.msg).join("\n"));
});

test("repair: about half the recipe restores a tool or garment; broken tools are remade", () => {
  const g = man({ tools: { spear: null, axe: 10, knife: null, line: 4 } }); g.inv.stones = 1; g.inv.leaves = 4;
  assert.equal(S.doAct(g, world, "repair", OK, { item: "axe" }).ok, true);
  assert.equal(g.tools.axe, 30); assert.equal(g.inv.stones, 0, "1 stone mends a 2-stone axe");
  assert.equal(S.doAct(g, world, "repair", OK, { item: "line" }).ok, true);
  assert.equal(g.tools.line, 15); assert.equal(g.inv.leaves, 2, "2 leaves mend a 4-leaf line");
  assert.equal(S.doAct(g, world, "repair", OK, { item: "axe" }).ok, false, "nothing to mend when whole");
  const broken = man({ tools: { spear: null, axe: 0, knife: null, line: null } }); broken.inv.stones = 2; broken.inv.wood = 1;
  assert.match(S.doAct(broken, world, "repair", OK, { item: "axe" }).msg, /broken beyond mending/);
  assert.equal(S.doAct(broken, world, "make", OK, { item: "axe" }).ok, true, "remade at full recipe");
  assert.equal(broken.tools.axe, 30);
  const coat = man({ worn: { body: "hidecoat", head: null }, wear: { hidecoat: 100 } }); coat.inv.hides = 2;
  assert.equal(S.doAct(coat, world, "repair", OK, { item: "hidecoat" }).ok, true);
  assert.equal(coat.wear.hidecoat, S.GARMENTS.hidecoat.life); assert.equal(coat.inv.hides, 0, "2 hides mend a 3-hide coat");
  const poor = man({ tools: { spear: null, axe: 10, knife: null, line: null } });
  assert.match(S.doAct(poor, world, "repair", OK, { item: "axe" }).msg, /need 1 stones/);
  // Unnamed, it mends the most worn thing he owns.
  const worst = man({ tools: { spear: 19, axe: 3, knife: null, line: null } }); worst.inv.stones = 1; worst.inv.wood = 1;
  S.doAct(worst, world, "repair", OK, {});
  assert.equal(worst.tools.axe, 30); assert.equal(worst.tools.spear, 19);
});

test("clothes wear in ticks, faster at work and in a storm, and floor at half protection", () => {
  const work = man({ worn: { body: "shirt", head: null }, wear: { shirt: 480 } });
  S.tick(work, "work", () => 0.99); assert.equal(work.wear.shirt, 478, "work wears 2 a tick");
  const walk = man({ worn: { body: "shirt", head: null }, wear: { shirt: 480 } });
  S.tick(walk, "move", () => 0.99); assert.equal(walk.wear.shirt, 479, "walking wears 1");
  const sleep = man({ worn: { body: "shirt", head: null }, wear: { shirt: 480 } });
  S.tick(sleep, "sleep", () => 0.99); assert.equal(sleep.wear.shirt, 480, "sleep does not wear clothes");
  let stormDay = 2; while (S.weatherOfDay(world.seed, stormDay) !== "storm") stormDay++;
  const storm = man({ time: (stormDay - 1) * 24 + 4, worn: { body: "shirt", head: null }, wear: { shirt: 480 } });
  S.tick(storm, "work", () => 0.99); assert.equal(storm.wear.shirt, 476, "a storm at work wears 4 a tick");
  const cover = man({ time: (stormDay - 1) * 24 + 4, x: fx, y: fy, shelters: [fx + "," + fy], worn: { body: "shirt", head: null }, wear: { shirt: 480 } });
  S.tick(cover, "work", () => 0.99); assert.equal(cover.wear.shirt, 478, "under cover the storm adds nothing");
  // At a quarter left, half protection; at none left, still half, and the garment stays on.
  const thin = man({ worn: { body: "hidecoat", head: null }, wear: { hidecoat: S.GARMENTS.hidecoat.life / 4 } });
  assert.ok(Math.abs(S.clothes(thin).warm - S.GARMENTS.hidecoat.warm / 2) < 1e-9);
  const gone = man({ worn: { body: "hidecoat", head: null }, wear: { hidecoat: 0 } });
  assert.deepEqual(S.clothes(gone), S.clothes(thin), "worn out is half, never nothing");
  for (let i = 0; i < 10; i++) S.tick(gone, "work", () => 0.99);
  assert.equal(gone.wear.hidecoat, 0); assert.equal(gone.worn.body, "hidecoat", "never left naked");
  const crossing = man({ worn: { body: "shirt", head: null }, wear: { shirt: 121 } });
  assert.ok(S.tick(crossing, "work", () => 0.99).some(n => /wearing thin/.test(n)), "told when it crosses");
});

test("planner: a broken axe is remade, gathering materials, before the next chop", () => {
  const g = man({ x: fx, y: fy, tools: { spear: null, axe: 0, knife: null, line: null } });
  const r = run(g, [{ act: "chop" }]), seen = acts(r);
  assert.ok(seen.indexOf("gather") >= 0 && seen.indexOf("gather") < seen.indexOf("make") && seen.indexOf("make") < seen.lastIndexOf("chop"), seen.join());
  assert.equal(g.tools.axe, 29, "remade at 30, then the chop spends one: " + r.events.map(e => e.msg).join("\n"));
  assert.ok(r.events.some(e => /make a new stone axe/.test(e.msg)));
});

test("planner: a nearly broken line is mended before fishing; a broken spear is re-carved", () => {
  const g = man({ x: shore[0], y: shore[1], tools: { spear: null, axe: null, knife: null, line: 4 } });
  const r = run(g, [{ act: "fish" }]), seen = acts(r);
  assert.ok(seen.indexOf("repair") >= 0 && seen.indexOf("repair") < seen.indexOf("fish"), seen.join());
  assert.equal(g.tools.line, 14, "mended to 15, then the catch spends one");
  const h = man({ x: shore[0], y: shore[1], tools: { spear: 0, axe: null, knife: null, line: null } }); h.inv.wood = 1;
  const rh = run(h, [{ act: "fish" }]);
  assert.ok(acts(rh).indexOf("spear") < acts(rh).indexOf("fish"), acts(rh).join());
  assert.equal(h.tools.spear, 19);
  // A tool never had is not made unasked.
  const fresh = man({ x: fx, y: fy }), rf = run(fresh, [{ act: "chop" }]);
  assert.ok(!acts(rf).includes("make") && !acts(rf).includes("gather"), acts(rf).join());
});

test("saves: v6 spear:true migrates to full uses; tools and wear are validated", () => {
  const save = T.fresh(7); save.v = 6; save.g.spear = true;
  save.g = { ...JSON.parse(JSON.stringify(save.g)), ...JSON.parse(JSON.stringify(save.g)).actors[0], spear: true }; delete save.g.actors; delete save.g.tools; delete save.g.wear; // a real v6 save is flat
  const c = T.cleanSave(JSON.parse(JSON.stringify(save)));
  assert.equal(c.v, 8); assert.deepEqual(c.g.tools, { ...S.emptyTools(), spear: 20 });
  assert.equal(c.g.spear, undefined);
  assert.equal(c.g.wear[c.g.worn.body], S.GARMENTS[c.g.worn.body].life, "old clothes start unworn");
  const noSpear = T.fresh(7); noSpear.v = 6;
  noSpear.g = { ...JSON.parse(JSON.stringify(noSpear.g)), ...JSON.parse(JSON.stringify(noSpear.g)).actors[0], spear: false }; delete noSpear.g.actors; delete noSpear.g.tools;
  assert.equal(T.cleanSave(JSON.parse(JSON.stringify(noSpear))).g.tools.spear, null);
  const bad = S.cleanState({ x: fx, y: fy, tools: { spear: 999, axe: -1, knife: "x", line: 3 }, worn: { body: "jacket", head: null }, wear: { jacket: 99999, crown: 5 } }, world);
  assert.deepEqual(bad.tools, { ...S.emptyTools(), spear: 20, axe: 0, line: 3 });
  assert.deepEqual(bad.wear, { jacket: S.GARMENTS.jacket.life }, "wear clamped, unowned dropped");
  assert.deepEqual(S.newGame(world).tools, S.emptyTools());
  assert.deepEqual(T.cleanSave(JSON.parse(JSON.stringify(T.fresh(7)))).g.tools, S.newGame(world).tools, "a new save round-trips");
});

test("camp loot: tools come with their uses left, only when they beat what he has", () => {
  const g = man({ x: fx, y: fy, tools: { spear: null, axe: 20, knife: 0, line: null } });
  g.camps = [{ x: fx + 1, y: fy, who: "Mara", bg: "hunter", days: 9, cause: "starved", died: 40, journal: [], found: false,
    loot: { inv: { stones: 2 }, gear: [], wear: {}, tools: { spear: 5, axe: 10, knife: 12, line: null } }, spoiled: 0 }];
  const events = []; S.discover(g, events);
  assert.equal(g.tools.spear, 5); assert.equal(g.tools.axe, 20, "the better axe stays"); assert.equal(g.tools.knife, 12, "a working knife replaces the broken one");
  assert.equal(g.inv.stones, 2, "stones keep in a camp");
});

test("plain commands, craft panel, HUD and menus cover tools and stones", () => {
  assert.deepEqual(I.parse("gather stones").steps, [{ act: "gather" }]);
  assert.deepEqual(I.parse("gather 3 stones").steps, [{ act: "gather", want: { item: "stones", n: 3, total: false } }]);
  assert.deepEqual(I.parse("make a stone axe").steps, [{ act: "make", item: "axe" }]);
  assert.deepEqual(I.parse("make a fishing line").steps, [{ act: "make", item: "line" }]);
  assert.deepEqual(I.parse("mend my axe").steps, [{ act: "repair", item: "axe" }]);
  assert.deepEqual(I.parse("repair my clothes").steps, [{ act: "repair", item: "body" }]);
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "make", item: "knife" }, { act: "repair", item: "line" }, { act: "repair" }, { act: "gather" }] }, world).steps,
    [{ act: "make", item: "knife" }, { act: "repair", item: "line" }, { act: "repair" }, { act: "gather" }]);
  const g = man({ tools: { spear: null, axe: null, knife: null, line: 4 } }); g.inv.stones = 2; g.inv.wood = 1; g.inv.leaves = 2;
  const opts = Craft.options(g);
  assert.equal(opts.find(o => o.name === "Make a stone axe").enabled, true);
  assert.equal(opts.find(o => o.name === "Mend your fishing line").enabled, true);
  assert.ok(opts.some(o => o.name === "Gather stones"));
  for (const o of opts) assert.ok(T.localPlan(o.act, world), o.name + " runs through localPlan");
  const badge = Hud.badges(g).find(b => /fishing line/.test(b.text));
  assert.equal(badge.text, "1 tool \u00B7 fishing line 4"); assert.equal(badge.cls, "bad", "nearly worn out shows bad on the gear badge");
  const menu = T.itemMenu("stones", g, world);
  assert.ok(menu.actions.some(a => a.label === "Make a stone axe") && menu.actions.some(a => a.label === "Gather stones"));
  for (const a of menu.actions) assert.ok(T.localPlan(a.cmd, world), a.label);
  assert.match(S.statusText(man({ tools: { spear: 0, axe: 12, knife: null, line: null } }), world), /Tools: spear \(broken\), stone axe \(12 uses left\)/);
  assert.ok(I.suggest(man({ tools: { spear: null, axe: 0, knife: null, line: null } }), world).includes("make a stone axe"));
});
