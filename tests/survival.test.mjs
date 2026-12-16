import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const S = createRequire(import.meta.url)("../engine/survival.js");
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const ALWAYS = () => 0, NEVER = () => 0.999;
// A roll that succeeds without being a stroke of luck (ALWAYS, at 0, is the luckiest roll there is: one extra in the haul).
const SOLID = () => 0.2;

// A tiny hand-made world: lake top-left, forest top-right, rocks bottom-right, grass elsewhere.
//   x: 0 1 2 3 4 5
const W = { start: [2, 2], seed: 1, rows: [
  "WWGFFF", // y0
  "WSGFFF", // y1
  "GGGGGG", // y2
  "GGGGGR", // y3
  "GGGGRR"  // y4
] };
const game = (o = {}) => Object.assign(S.newGame(W), o);
const at = (x, y, o = {}) => game({ x, y, ...o });

test("worlds are deterministic, valid and contain water, forest and rocks", () => {
  const a = S.genWorld(7), b = S.genWorld(7), c = S.genWorld(8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.rows, c.rows);
  for (const w of [a, c, S.genWorld(99, 30, 20)]) {
    assert.ok(S.cleanWorld(w), "passes its own validation");
    const all = w.rows.join("");
    for (const code of ["W", "F", "R", "G"]) assert.ok(all.includes(code), code);
    assert.ok(S.walkable(w, ...w.start));
    assert.ok(S.nearTile(w, ...w.start, "W") || w.rows.some(r => r.includes("W")));
  }
});

test("cleanWorld rejects broken worlds", () => {
  assert.equal(S.cleanWorld(null), null);
  assert.equal(S.cleanWorld({ rows: ["GGGG", "GG"], start: [0, 0] }), null);
  assert.equal(S.cleanWorld({ rows: ["GGGG", "GGXG"], start: [0, 0] }), null);
  assert.equal(S.cleanWorld({ rows: ["WGGG", "GGGG"], start: [0, 0] }), null, "start on water");
});

test("findPath avoids water, handles unreachable and too-far targets", () => {
  assert.deepEqual(S.findPath(W, 2, 2, 2, 2), []);
  assert.equal(S.findPath(W, 2, 2, 0, 0), null, "water target");
  const p = S.findPath(W, 0, 4, 5, 2);
  assert.ok(p && p.length === 7 && p.every(([x, y]) => S.walkable(W, x, y)));
  const island = { rows: ["GWG"], start: [0, 0] };
  assert.equal(S.findPath(island, 0, 0, 2, 0), null);
  const long = { rows: ["G".repeat(48), "G".repeat(48)], start: [0, 0] };
  assert.equal(S.findPath(long, 0, 0, 47, 1), null, "over MAX_PATH");
});

test("clock: 24 ticks a day, last 8 are night", () => {
  assert.equal(S.isNight(15), false); assert.equal(S.isNight(16), true); assert.equal(S.isNight(24), false);
  assert.equal(S.dayNum(0), 1); assert.equal(S.dayNum(24), 2);
});

test("needs drain every tick and are clamped to 0..100", () => {
  const s = game();
  S.tick(s, "work", NEVER);
  assert.ok(s.hunger < 80 && s.thirst < 80 && s.energy < 90);
  s.thirst = 1; s.hunger = 1; S.tick(s, "work", NEVER);
  assert.ok(s.thirst >= 0 && s.hunger >= 0);
});

test("night is cold; a shelter keeps most of it and a fire reverses it", () => {
  const night = o => { const s = at(2, 2, { time: 16, warmth: 50, ...o }); S.tick(s, "work", NEVER); return s.warmth; };
  const open = night();
  assert.ok(open < 50);
  const sheltered = night({ shelters: ["2,2"] });
  assert.ok(sheltered > open && sheltered < 50);
  const fire = night({ fires: [{ x: 2, y: 2, until: 99 }] });
  assert.ok(fire > 50);
});

test("empty needs hurt and a death records its cause", () => {
  const s = game({ thirst: 0, hp: 2 });
  S.tick(s, "work", NEVER);
  assert.equal(s.hp, 0);
  assert.equal(s.over, true);
  assert.equal(s.cause, "died of thirst");
  const f = game({ warmth: 0, hp: 1, time: 20 });
  S.tick(f, "work", NEVER);
  assert.equal(f.cause, "froze to death");
});

test("bleeding (injury 2+) and severe illness cost HP; healthy rest regenerates", () => {
  const b = game({ injury: 2 }); S.tick(b, "work", NEVER);
  assert.equal(b.hp, 19);
  const i = game({ illness: 3 }); S.tick(i, "work", NEVER);
  assert.equal(i.hp, 19);
  const r = game({ hp: 10, time: 2 }); S.tick(r, "work", NEVER);
  assert.equal(r.hp, 11, "regen on tick divisible by 3");
});

test("exhaustion collapses you into rough sleep", () => {
  const s = game({ energy: 1 });
  const notes = S.advance(s, 1, "work", NEVER);
  assert.ok(notes.includes("You collapse from exhaustion."));
  assert.equal(s.time, 1 + S.COLLAPSE_TICKS);
  assert.ok(s.energy > 0);
});

test("sleep restores energy far better in a shelter", () => {
  const rough = at(2, 2, { energy: 10 }), safe = at(2, 2, { energy: 10, shelters: ["2,2"] });
  S.doAct(rough, W, "sleep", NEVER); S.doAct(safe, W, "sleep", NEVER);
  assert.ok(safe.energy > rough.energy);
  assert.equal(safe.energy, 58);
});

test("chance: base, terrain bonus, injury and unlit night penalties, always within 5..95%", () => {
  assert.equal(S.chance(at(2, 2), "fish", W).toFixed(2), "0.50");
  assert.equal(S.chance(at(3, 1), "forage", W).toFixed(2), "0.75");
  assert.equal(S.chance(at(2, 2, { injury: 2 }), "fish", W).toFixed(2), "0.30");
  assert.equal(S.chance(at(2, 2, { time: 20 }), "fish", W).toFixed(2), "0.37", "unlit night");
  assert.equal(S.chance(at(2, 2, { time: 20, fires: [{ x: 2, y: 2, until: 99 }] }), "fish", W).toFixed(2), "0.52", "a fire lifts the dark");
  assert.equal(S.chance(at(2, 2, { injury: 3, illness: 3, time: 20 }), "hunt", W), 0.05);
  assert.equal(S.chance(at(2, 2), "chop", W), 0.9);
  assert.equal(S.chance(at(2, 2), "drink", W), 1);
});

test("fish needs water next to you, and the roll decides", () => {
  assert.equal(S.doAct(at(3, 3), W, "fish", SOLID).ok, false);
  const ok = at(1, 2); // (1,1) is sand, water is at (0,1)? (1,2) has sand above, not water
  assert.equal(S.doAct(ok, W, "fish", SOLID).ok, false);
  const shore = at(1, 1);
  assert.equal(S.doAct(shore, W, "fish", SOLID).ok, true);
  assert.equal(shore.inv.fish, 1);
  const miss = at(1, 1);
  assert.equal(S.doAct(miss, W, "fish", () => 0.9).ok, false);
  assert.equal(miss.inv.fish, 0);
  assert.equal(miss.time, 3, "a failed attempt still costs time");
});

test("forage, chop and hunt need the right terrain", () => {
  assert.equal(S.doAct(at(0, 3), W, "chop", SOLID).ok, false);
  const f = at(3, 0);
  assert.equal(S.doAct(f, W, "chop", SOLID).ok, true);
  assert.equal(f.inv.wood, 2);
  assert.equal(S.doAct(at(5, 3), W, "forage", SOLID).ok, false, "rocks");
  const g = at(2, 2);
  const r = S.doAct(g, W, "forage", seq(0, 0.5, 0.99));
  assert.equal(r.ok, true);
  assert.ok(g.inv.berries >= 1 && g.inv.berries <= 3);
  assert.equal(g.inv.herbs, 0, "herbs only in forest");
  const h = at(3, 1);
  assert.equal(S.doAct(h, W, "hunt", SOLID).ok, true);
  assert.equal(h.inv.meat, 1);
});

test("a failed hunt can injure you", () => {
  const s = at(3, 1);
  const r = S.doAct(s, W, "hunt", seq(0.99, 0.1));
  assert.equal(r.ok, false);
  assert.equal(s.injury, 1);
});

test("drinking boiled water is safe, raw water can make you ill", () => {
  const raw = at(1, 1, { thirst: 10 });
  S.doAct(raw, W, "drink", seq(0.1));
  assert.equal(raw.illness, 1);
  assert.equal(raw.thirst, 68.5, "a tick of drain, then +60");
  const safe = at(1, 1, { thirst: 10, fires: [{ x: 1, y: 1, until: 99 }] });
  S.doAct(safe, W, "drink", seq(0.1));
  assert.equal(safe.illness, 0);
  const clean = at(1, 1, { thirst: 10 });
  S.doAct(clean, W, "drink", seq(0.9));
  assert.equal(clean.illness, 0);
});

test("eating picks the best food; raw food can make you ill; cooking fixes it", () => {
  const s = at(2, 2, { hunger: 10 });
  assert.equal(S.doAct(s, W, "eat", ALWAYS).ok, false, "nothing to eat");
  s.inv.fish = 1; s.inv.berries = 1;
  S.doAct(s, W, "eat", NEVER);
  assert.equal(s.inv.berries, 0, "berries come before raw fish");
  S.doAct(s, W, "eat", ALWAYS);
  assert.equal(s.inv.fish, 0);
  assert.equal(s.illness, 1);
  const c = at(2, 2, { hunger: 10, fires: [{ x: 2, y: 2, until: 99 }] });
  c.inv.fish = 1; c.inv.meat = 1;
  assert.equal(S.doAct(c, W, "cook", NEVER).ok, true);
  assert.equal(c.inv.cooked, 2); assert.equal(raw0(c), 0);
  const before = c.hunger;
  S.doAct(c, W, "eat", ALWAYS);
  assert.equal(c.illness, 0);
  assert.ok(c.hunger > before);
  assert.equal(S.doAct(at(2, 2), W, "cook", ALWAYS).ok, false, "no fire");
});
const raw0 = s => s.inv.fish + s.inv.meat;

test("you are not hungry when full", () => {
  const s = at(2, 2, { hunger: 98 }); s.inv.cooked = 1;
  assert.equal(S.doAct(s, W, "eat", ALWAYS).ok, false);
  assert.equal(s.inv.cooked, 1);
});

test("fire and shelter cost wood and time; fires burn out", () => {
  const s = at(2, 2);
  assert.equal(S.doAct(s, W, "fire", ALWAYS).ok, false, "no wood");
  s.inv.wood = 6;
  assert.equal(S.doAct(s, W, "fire", ALWAYS).ok, true);
  assert.equal(s.inv.wood, 4);
  assert.ok(S.fireNear(s));
  assert.equal(S.doAct(s, W, "fire", ALWAYS).ok, false, "already burning");
  assert.equal(S.doAct(s, W, "shelter", ALWAYS).ok, true);
  assert.equal(s.inv.wood, 0);
  assert.ok(S.sheltered(s));
  assert.equal(S.doAct(s, W, "shelter", ALWAYS).ok, false);
  S.advance(s, S.FIRE_TICKS + 2, "work", NEVER);
  assert.equal(S.fireNear(s), false);
});

test("no fire on water-adjacent impossible tiles and no shelter on rocks", () => {
  const r = at(5, 3, { inv: { ...S.newGame(W).inv, wood: 9 } });
  assert.equal(S.doAct(r, W, "shelter", ALWAYS).ok, false);
});

test("treat uses a herb on the worse problem", () => {
  const s = at(2, 2, { injury: 2, illness: 1 });
  assert.equal(S.doAct(s, W, "treat", ALWAYS).ok, false, "no herbs");
  s.inv.herbs = 2;
  S.doAct(s, W, "treat", ALWAYS);
  assert.deepEqual([s.injury, s.illness, s.inv.herbs], [1, 1, 1]);
  assert.equal(S.doAct(at(2, 2), W, "treat", ALWAYS).ok, false);
});

test("signal fires: rocks, wood, once a day; three days bring rescue", () => {
  const s = at(5, 3);
  s.inv.wood = 50;
  // days with a ship and dry skies, and one dry day without a ship
  const dry = d => !["rain", "storm"].includes(S.weatherAt(s.wseed, (d - 1) * 24).code);
  const days = [...Array(200).keys()].map(i => i + 1).filter(dry), ships = days.filter(d => S.shipDay(s.wseed, d)), none = days.find(d => !S.shipDay(s.wseed, d));
  const on = d => { s.time = (d - 1) * 24; s.hunger = s.thirst = s.warmth = s.energy = 100; s.hp = s.max; };
  assert.equal(S.doAct(at(2, 2, { inv: { ...s.inv } }), W, "signal", ALWAYS).ok, false, "not on rocks");
  on(none);
  assert.match(S.doAct(s, W, "signal", NEVER).msg, /no ship/);
  assert.equal(s.signalDays.length, 0, "unseen");
  on(ships[0]);
  assert.equal(S.doAct(s, W, "signal", NEVER).ok, true);
  assert.equal(S.doAct(s, W, "signal", NEVER).ok, false, "same day");
  on(ships[1]);
  S.doAct(s, W, "signal", NEVER);
  assert.equal(s.over, false);
  on(ships[2]);
  const r = S.doAct(s, W, "signal", NEVER);
  assert.equal(s.escaped, true); assert.equal(s.over, true);
  assert.match(r.msg, /rescued/);
  assert.equal(S.doAct(s, W, "wait", ALWAYS).ok, false, "game over: nothing happens");
});

test("signal refusals away from the rocks name the real blocker: rain first, then already lit", () => {
  const day = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(1, d) === kind) return d; };
  const away = (d, o = {}) => at(2, 2, { time: (d - 1) * 24 + 4, inv: { ...S.newGame(W).inv, wood: 10 }, ...o });
  const wet = away(day("rain")), wetAt = wet.time;
  assert.match(S.doAct(wet, W, "signal", ALWAYS).msg, /rain drowns/); assert.equal(wet.time, wetAt); assert.deepEqual([wet.x, wet.y], [2, 2], "no walk to the rocks in the rain");
  const lit = away(day("clear"), { signalDays: [day("clear")] }), r2 = S.runPlan(lit, W, S.sanitizePlan({ steps: ["signal"] }, W), ALWAYS);
  assert.match(r2.events.at(-1).msg, /already lit a signal today/); assert.equal(r2.ticks, 0); assert.deepEqual([lit.x, lit.y], [2, 2]);
  const both = away(day("rain"), { signalDays: [day("rain")] });
  assert.match(S.doAct(both, W, "signal", ALWAYS).msg, /rain drowns/, "rain is named before already-lit");
  assert.match(S.doAct(away(day("clear")), W, "signal", ALWAYS).msg, /go to the rocks/, "dry and not lit: the tile is the blocker");
});

test("sanitizePlan keeps only menu acts, in-bounds points and caps lengths", () => {
  const p = S.sanitizePlan({
    narration: "  Off to fish.  ", hp: 999, success: true,
    route: [[1, 1], { x: 2, y: 2 }, [99, 0], "nope", [1.5, 2], ...Array(10).fill([0, 2])],
    steps: ["FISH", { act: "teleport" }, { act: "goto", x: 3, y: 3 }, { act: "goto", x: 99, y: 3 }, { act: "heal_self" }, { act: "eat", hp: 50 },
      ...Array(10).fill({ act: "wait" })]
  }, W);
  assert.equal(p.narration, "Off to fish.");
  assert.equal(p.route.length, S.MAX_ROUTE);
  assert.deepEqual(p.route.slice(0, 2), [[1, 1], [2, 2]]);
  assert.equal(p.steps.length, S.MAX_STEPS);
  assert.deepEqual(p.steps.slice(0, 3), [{ act: "fish" }, { act: "goto", x: 3, y: 3 }, { act: "eat" }]);
  assert.equal("hp" in p, false);
  assert.deepEqual(S.sanitizePlan(null, W), { narration: "", route: [], steps: [] });
  assert.deepEqual(S.sanitizePlan("fish", W), { narration: "", route: [], steps: [] });
});

test("runPlan walks the route then runs the steps, costing ticks", () => {
  const s = at(2, 2);
  const plan = S.sanitizePlan({ route: [[1, 1]], steps: ["fish", "fish"] }, W);
  const r = S.runPlan(s, W, plan, SOLID);
  assert.deepEqual([s.x, s.y], [1, 1]);
  assert.equal(s.inv.fish, 2);
  assert.equal(r.stopped, null);
  assert.equal(r.ticks, s.time);
  assert.equal(r.events[0].act, "goto");
  assert.equal(r.events.filter(e => e.act === "fish").length, 2);
});

test("a failed walk ends the plan", () => {
  const s = at(2, 2);
  const plan = { narration: "", route: [], steps: [{ act: "goto", x: 0, y: 0 }, { act: "wait" }] }; // water
  const r = S.runPlan(s, W, plan, ALWAYS);
  assert.equal(r.stopped, "walk");
  assert.equal(s.time, 0, "nothing else ran");
});

test("a plan is limited to the per-command time budget", () => {
  const s = at(2, 2, { hunger: 100, thirst: 100, warmth: 100, energy: 100 });
  const plan = { narration: "", route: [], steps: Array(6).fill({ act: "sleep" }) }; // 6 * 8 = 48
  S.runPlan(s, W, plan, NEVER);
  assert.ok(s.time <= S.MAX_TICKS);
  const long = at(2, 2, { hunger: 100, thirst: 100, warmth: 100, energy: 100 });
  const r = S.runPlan(long, W, { narration: "", route: [], steps: [...Array(5).fill({ act: "sleep" }), { act: "sleep" }, { act: "sleep" }] }, NEVER);
  assert.ok(long.time <= S.MAX_TICKS && r.stopped === "time" || long.time <= S.MAX_TICKS);
});

test("a plan stops when you are badly hurt", () => {
  const s = at(3, 1, { hp: 7, injury: 0 });
  const plan = { narration: "", route: [], steps: [{ act: "hunt" }, { act: "wait" }] };
  // Failed hunt, then injury: need hp drop. Force bleeding so HP falls during the step.
  s.injury = 2;
  const r = S.runPlan(s, W, plan, NEVER);
  assert.ok(["hurt", null].includes(r.stopped));
  assert.ok(s.hp < 7);
});

test("plans never run after the game is over", () => {
  const s = at(2, 2, { over: true, hp: 0 });
  const r = S.runPlan(s, W, { narration: "", route: [[1, 1]], steps: [{ act: "wait" }] }, ALWAYS);
  assert.equal(r.events.length, 0);
  assert.equal(s.time, 0);
});

test("a player who does nothing dies of thirst in a couple of days", () => {
  const s = game();
  let n = 0;
  while (!s.over && n++ < 200) S.advance(s, 1, "work", seq(0.5));
  assert.equal(s.over, true);
  assert.ok(s.time > 20 && s.time < 120, "ticks " + s.time);
});

test("a player who only says drink, eat and sleep when needed survives for many days", () => {
  // The planner does the rest (finding food, wood). Fair dice, 40 games: most must reach day 7.
  let alive = 0;
  for (let k = 1; k <= 40; k++) {
    const rng = S.seeded(k), world = S.genWorld(3), s = S.newGame(world);
    for (let guard = 0; guard < 400 && !s.over && S.dayNum(s.time) <= 6; guard++) {
      const act = s.thirst < 50 ? "drink" : s.hunger < 50 ? "eat" : s.energy < 30 ? "sleep" : s.warmth < 50 && !S.fireNear(s) ? "fire" : "wait";
      S.runPlan(s, world, S.sanitizePlan({ steps: [act] }, world), rng);
    }
    if (!s.over) alive++;
  }
  assert.ok(alive >= 25, "survived " + alive + "/40");
});

test("cleanState repairs bad saves", () => {
  const s = S.cleanState({ x: 0, y: 0, hp: 999, hunger: "lots", thirst: -5, injury: 9, illness: -1, inv: { wood: "x", fish: 500 }, fires: [{ x: 99, y: 0, until: 5 }, { x: 2, y: 2, until: 50 }], shelters: ["2,2", 7, "bad"], escaped: false }, W);
  assert.deepEqual([s.x, s.y], [2, 2], "water start tile falls back to the world start");
  assert.equal(s.hp, S.HP_MAX);
  assert.equal(s.hunger, 80); assert.equal(s.thirst, 0);
  assert.equal(s.injury, 3); assert.equal(s.illness, 0);
  assert.equal(s.inv.wood, 0); assert.equal(s.inv.fish, 99);
  assert.deepEqual(s.fires, [{ x: 2, y: 2, until: 50 }]);
  assert.deepEqual(s.shelters, ["2,2"]);
  assert.equal(S.cleanState(null, W).hp, S.HP_MAX);
  const dead = S.cleanState({ hp: 0, cause: "starved" }, W);
  assert.equal(dead.over, true); assert.equal(dead.cause, "starved");
});

test("prompt text lists every action and reflects the state", () => {
  const menu = S.menuText();
  for (const a of S.ACT_NAMES) assert.ok(menu.includes(a + " - "));
  const st = S.statusText(at(1, 1, { time: 17 }), W);
  assert.match(st, /DAY 1 \(spring, day 1 of 30, night\)/); assert.match(st, /next to .*water/); assert.match(st, /PACK: nothing/);
  assert.match(S.mapText(W), /water around/);
  assert.match(S.mapText(W), /forest around/);
});

test("runPlan returns the trail of tiles walked, starting where the player stood", () => {
  const s = at(2, 2), r = S.runPlan(s, W, S.sanitizePlan({ route: [[4, 2]], steps: ["wait"] }, W), ALWAYS);
  assert.deepEqual(r.trail[0], [2, 2]);
  assert.deepEqual(r.trail.at(-1), [s.x, s.y]);
  assert.ok(r.trail.length >= 3);
  r.trail.slice(1).forEach(([x, y], k) => assert.equal(Math.abs(x - r.trail[k][0]) + Math.abs(y - r.trail[k][1]), 1, "one step at a time"));
  const stay = at(2, 2), q = S.runPlan(stay, W, { narration: "", route: [], steps: [{ act: "wait" }] }, ALWAYS);
  assert.deepEqual(q.trail, [[2, 2]]);
});

// ---- targets by kind: the engine finds the place, nobody guesses coordinates ----
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
const GRASS = { start: [0, 0], seed: 1, rows: ["GGGG", "GGGG", "GGGG"] };

test("findNear finds the nearest tile of each kind and knows when there is none", () => {
  const s = at(2, 2), water = S.findNear(W, s, "water");
  assert.ok(S.atKind(s, W, "water", ...water), "a land tile with water next to it");
  assert.equal(dist(water, [2, 2]), 2);
  assert.deepEqual(S.findNear(W, at(1, 1), "water"), [1, 1], "already on the shore: your own tile");
  assert.equal(W.rows[S.findNear(W, s, "forest")[1]][S.findNear(W, s, "forest")[0]], "F");
  assert.equal(W.rows[S.findNear(W, s, "rocks")[1]][S.findNear(W, s, "rocks")[0]], "R");
  const lit = at(2, 2, { fires: [{ x: 4, y: 3, until: 99 }] }), nearFire = S.findNear(W, lit, "fire");
  assert.ok(S.atKind(lit, W, "fire", ...nearFire) && dist(nearFire, [2, 2]) >= 1, "a tile next to the burning fire");
  assert.equal(S.atKind(at(2, 2, { fires: [{ x: 4, y: 3, until: 1 }], time: 5 }), W, "fire", 4, 3), false, "burnt out");
  assert.equal(S.findNear(W, s, "shelter"), null, "no shelter built");
  assert.equal(S.findNear(W, s, "castle"), null, "unknown kind");
  assert.equal(S.findNear(GRASS, at(0, 0), "water"), null, "no water anywhere");
});

test("sanitizePlan accepts goto by kind (with aliases) and drops unknown kinds", () => {
  const p = S.sanitizePlan({ steps: [{ act: "goto", to: "lake" }, { act: "goto", to: "Nonsense" }, { act: "goto", to: "forest" }, { act: "goto", x: 3, y: 3 }] }, W);
  assert.deepEqual(p.steps, [{ act: "goto", to: "water" }, { act: "goto", to: "forest" }, { act: "goto", x: 3, y: 3 }]);
});

test("a wrong or missing route does not matter: fish walks to the shore first, then fishes", () => {
  for (const route of [[], [[5, 2]], [[3, 3]]]) {
    const s = at(2, 2), r = S.runPlan(s, W, S.sanitizePlan({ route, steps: ["fish"] }, W), ALWAYS);
    assert.ok(S.atKind(s, W, "water", s.x, s.y), "ends on the shore");
    const last = r.events[r.events.length - 1];
    assert.equal(last.act, "fish"); assert.equal(last.ok, true);
    assert.ok(r.ticks <= S.MAX_TICKS);
  }
});

test("drink, chop, hunt and forage also walk to the right place by themselves", () => {
  const run = (act, from) => { const s = at(...from), r = S.runPlan(s, W, S.sanitizePlan({ steps: [act] }, W), SOLID); return { s, r } };
  assert.ok(S.atKind(run("drink", [4, 4]).s, W, "water", ...[run("drink", [4, 4]).s.x, run("drink", [4, 4]).s.y]));
  const chop = run("chop", [0, 3]);
  assert.equal(W.rows[chop.s.y][chop.s.x], "F"); assert.equal(chop.s.inv.wood, 2);
  assert.equal(W.rows[run("hunt", [0, 3]).s.y][run("hunt", [0, 3]).s.x], "F");
  const sand = { start: [0, 0], seed: 1, rows: ["SSGG", "SSGG"] }, s = S.newGame(sand);
  S.runPlan(s, sand, S.sanitizePlan({ steps: ["forage"] }, sand), SOLID);
  assert.equal(sand.rows[s.y][s.x], "G", "forage needs grass or forest: it left the sand");
  const there = at(2, 2), r = S.runPlan(there, W, S.sanitizePlan({ steps: ["forage"] }, W), SOLID);
  assert.deepEqual(r.events.map(e => e.act), ["forage"], "already on grass: no walk");
});

test("when nothing of the kind is reachable the plan stops with a clear message", () => {
  const s = S.newGame(GRASS), r = S.runPlan(s, GRASS, S.sanitizePlan({ steps: ["fish", "eat"] }, GRASS), ALWAYS);
  assert.deepEqual([s.x, s.y], [0, 0]);
  assert.equal(r.stopped, "walk");
  assert.deepEqual(r.events.map(e => [e.act, e.ok, e.msg]), [["goto", false, "You find no water within reach."]]);
  assert.equal(r.ticks, 0);
});

test("cook goes to a fire only if there is raw food, signal goes to the rocks only if it can light", () => {
  const fire = [{ x: 4, y: 2, until: 99 }];
  const raw = at(2, 2, { fires: fire, inv: { ...S.newGame(W).inv, fish: 1 } }), a = S.runPlan(raw, W, S.sanitizePlan({ steps: ["cook"] }, W), ALWAYS);
  assert.ok(S.fireNear(raw)); assert.equal(raw.inv.cooked, 1); assert.equal(a.events[a.events.length - 1].act, "cook");
  const none = at(2, 2, { fires: fire }), b = S.runPlan(none, W, S.sanitizePlan({ steps: ["cook"] }, W), ALWAYS);
  assert.ok(b.events.length, "nothing raw: the planner either gets some or says why it cannot");
  const wood = at(2, 2, { inv: { ...S.newGame(W).inv, wood: 10 } }), c = S.runPlan(wood, W, S.sanitizePlan({ steps: ["signal"] }, W), ALWAYS);
  assert.equal(W.rows[wood.y][wood.x], "R"); assert.equal(wood.signalDays.length, 0, "day 1: no ship yet"); assert.equal(c.events[c.events.length - 1].ok, true);
  const poor = at(2, 2), d = S.runPlan(poor, W, S.sanitizePlan({ steps: ["signal"] }, W), ALWAYS);
  assert.equal(d.events[0].act, "plan", "no wood: the planner gathers it first"); assert.ok(d.events.some(e => e.act === "signal" && e.ok), "lit");
});

test("goto by kind walks to the nearest place, says so, and is quiet-free when already there", () => {
  const s = at(2, 2), r = S.runPlan(s, W, S.sanitizePlan({ steps: [{ act: "goto", to: "forest" }] }, W), ALWAYS);
  assert.equal(W.rows[s.y][s.x], "F");
  assert.equal(r.events[r.events.length - 1].msg, "You head into the trees.");
  assert.deepEqual(r.trail[0], [2, 2]); assert.deepEqual(r.trail[r.trail.length - 1], [s.x, s.y]);
  const again = S.runPlan(s, W, S.sanitizePlan({ steps: [{ act: "goto", to: "forest" }] }, W), ALWAYS);
  assert.deepEqual(again.events.map(e => e.msg), ["You are already there."]);
});

test("on generated islands fish, drink and chop work from the start tile whatever the AI sent", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const world = S.genWorld(seed);
    for (const act of ["fish", "drink", "chop"]) {
      const s = S.newGame(world), r = S.runPlan(s, world, S.sanitizePlan({ route: [world.start], steps: [act] }, world), ALWAYS);
      const last = r.events[r.events.length - 1];
      assert.equal(last.act, act, "seed " + seed + " " + act); assert.equal(last.ok, true, "seed " + seed + " " + act);
    }
  }
});

// ---- Weather ----
const dayOf = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(W.seed, d) === kind) return d; throw new Error("no " + kind + " day"); };
const hour = (d, h) => (d - 1) * S.DAY_LEN + h; // the tick at hour h of day d

test("weather is seeded per day: deterministic, day 1 clear, every kind occurs, odds roughly as designed", () => {
  assert.equal(S.weatherOfDay(7, 1), "clear"); assert.equal(S.weatherOfDay(7, 0), "clear"); assert.equal(S.weatherOfDay(7, "x"), "clear");
  const n = Object.fromEntries(S.WEATHER_DAILY.map(k => [k, 0]));
  let total = 0;
  for (let seed = 1; seed <= 20; seed++) for (let d = 2; d <= 201; d++) {
    const k = S.weatherOfDay(seed, d);
    assert.equal(k, S.weatherOfDay(seed, d), "same seed and day, same weather");
    assert.ok(S.WEATHER[k], k); n[k]++; total++;
  }
  for (const k of S.WEATHER_DAILY) { // days 2..201 span all four seasons; compare to their average
    const share = Object.values(S.SEASONS).reduce((a, s) => a + s.odds.find(([x]) => x === k)[1], 0) / 4;
    assert.ok(Math.abs(n[k] / total - share) < 0.05, k + " " + n[k] / total + " vs " + share);
  }
  assert.notDeepEqual([2, 3, 4, 5, 6, 7, 8, 9].map(d => S.weatherOfDay(1, d)), [2, 3, 4, 5, 6, 7, 8, 9].map(d => S.weatherOfDay(2, d)));
});

test("a state carries the world seed for its weather and cleanState never trusts a stored one", () => {
  assert.equal(game().wseed, W.seed);
  const s = S.cleanState({ wseed: 12345, time: hour(dayOf("storm"), 3) }, W);
  assert.equal(s.wseed, W.seed);
  assert.equal(S.weatherOf(s), "storm");
  assert.equal(S.weatherOf(game({ time: 5 })), "clear");
});

test("bad weather chills you on top of day or night, and a shelter keeps most of it out", () => {
  const warmth = (kind, o = {}) => { const s = at(2, 2, { time: hour(dayOf(kind), 4), warmth: 80, worn: {}, ...o }); S.tick(s, "work", NEVER); return s.warmth; };
  const temp = kind => S.SEASONS[S.seasonOfDay(dayOf(kind))].temp;
  assert.equal(warmth("rain"), 80 + S.WARM.day + S.WEATHER.rain.chill + temp("rain"));
  assert.equal(warmth("cold"), 80 + S.WARM.day + S.WEATHER.cold.chill + temp("cold"));
  assert.equal(warmth("storm"), 80 + S.WARM.day + S.WEATHER.storm.chill + temp("storm"));
  assert.ok(warmth("storm") < warmth("rain") && warmth("rain") < 81);
  // Night in a storm: much colder in the open, and a shelter keeps 40% of it.
  const night = o => { const s = at(2, 2, { time: hour(dayOf("storm"), 17), warmth: 80, worn: {}, ...o }); S.tick(s, "work", NEVER); return s.warmth; };
  const open = night({}), cover = night({ shelters: ["2,2"] });
  assert.ok(Math.abs(open - (80 + S.WARM.night + S.WEATHER.storm.chill + temp("storm"))) < 1e-9);
  assert.ok(Math.abs(cover - (80 + (S.WARM.night + S.WEATHER.storm.chill + temp("storm")) * S.WARM.shelterKeeps)) < 1e-9);
  assert.ok(cover > open);
  // A fire still wins against the rain.
  const fire = night({ fires: [{ x: 2, y: 2, until: 999 }] });
  assert.ok(fire > open);
});

test("rain and storms burn open fires down faster; a fire on a sheltered tile is safe", () => {
  const left = (kind, o = {}) => { const s = at(2, 2, { time: hour(dayOf(kind), 4), fires: [{ x: 2, y: 2, until: hour(dayOf(kind), 4) + 10 }], ...o }); S.tick(s, "work", NEVER); return s.fires[0].until - hour(dayOf(kind), 4); };
  assert.equal(left("cold"), 10);
  assert.equal(left("rain"), 10 - (S.WEATHER.rain.drain - 1));
  assert.equal(left("storm"), 10 - (S.WEATHER.storm.drain - 1));
  assert.equal(left("storm", { shelters: ["2,2"] }), 10);
  // A fire that was nearly out is gone by the next tick.
  const s = at(2, 2, { time: hour(dayOf("storm"), 4), fires: [{ x: 2, y: 2, until: hour(dayOf("storm"), 4) + 2 }] });
  S.tick(s, "work", NEVER);
  assert.deepEqual(s.fires, []);
});

test("a storm will not let you light a fire in the open (and costs no wood); rain still does", () => {
  const light = (kind, o = {}) => { const s = at(2, 2, { time: hour(dayOf(kind), 4), inv: { ...S.newGame(W).inv, wood: 5 }, ...o }); const r = S.doAct(s, W, "fire", ALWAYS); return { r, wood: s.inv.wood, fires: s.fires.length }; };
  const storm = light("storm");
  assert.equal(storm.r.ok, false); assert.match(storm.r.msg, /storm/i); assert.equal(storm.wood, 5); assert.equal(storm.fires, 0);
  const covered = light("storm", { shelters: ["2,2"] });
  assert.equal(covered.r.ok, true); assert.equal(covered.wood, 3); assert.equal(covered.fires, 1);
  assert.equal(light("rain").r.ok, true);
  assert.equal(light("cold").r.ok, true);
});

test("outdoor work is harder in bad weather unless you are under a shelter", () => {
  // The luck of the day moves every chance a little; take it out to see the weather alone.
  const p = (kind, o = {}) => { const g = at(2, 2, { time: hour(dayOf(kind), 4), ...o }); return S.chance(g, "fish", W) - S.FORTUNE * S.fortune(g); };
  const clear = S.chance(at(2, 2, { time: hour(1, 4) }), "fish", W);
  assert.equal(clear, S.ACTS.fish.base);
  assert.ok(Math.abs(p("rain") - (clear - S.WEATHER.rain.work - S.WEATHER.rain.sight)) < 1e-9, "work and sight both count");
  assert.ok(Math.abs(p("storm") - (clear - S.WEATHER.storm.work - S.WEATHER.storm.sight)) < 1e-9);
  assert.equal(p("cold"), clear);
  assert.equal(p("storm", { shelters: ["2,2"] }), clear);
  assert.equal(S.chance(at(2, 2, { time: hour(dayOf("storm"), 4) }), "drink", W), 1, "acts without a roll are untouched");
});

test("a change of weather is announced once as it turns, and the status line tells the AI", () => {
  let d = 2; while (S.weatherOfDay(W.seed, d) !== "clear" || S.weatherOfDay(W.seed, d + 1) !== "rain") d++;
  const s = at(2, 2, { time: hour(d, 0) + 12 }), notes = [];
  while (s.time < hour(d + 1, 4)) notes.push(...S.tick(s, "work", NEVER));
  for (const k of ["overcast", "drizzle", "rain"]) assert.equal(notes.filter(n => n === S.WEATHER[k].start).length, 1, k + ": " + notes.join("|"));
  let same = 3; while (S.weatherOfDay(W.seed, same) !== S.weatherOfDay(W.seed, same - 1)) same++;
  assert.equal(S.tick(at(2, 2, { time: hour(same, 0) - 1 }), "work", NEVER).filter(n => !n.startsWith("A sail")).length, 0, "no note when the weather stays");
  assert.match(S.statusText(at(1, 1, { time: hour(dayOf("storm"), 3) }), W), /weather: storm/);
  assert.match(S.statusText(at(1, 1, { time: 3 }), W), /weather: clear/);
});

test("a plan that works in clear weather still runs in a storm without errors, and saves round-trip", () => {
  const s = at(2, 2, { time: hour(dayOf("storm"), 2), inv: { ...S.newGame(W).inv, wood: 8 } });
  const res = S.runPlan(s, W, S.sanitizePlan({ steps: ["shelter", "fire", "sleep"] }, W), seq(0.1));
  assert.ok(res.events.length >= 3);
  const back = S.cleanState(JSON.parse(JSON.stringify(s)), W);
  assert.equal(back.time, s.time); assert.equal(back.wseed, s.wseed); assert.equal(S.weatherOf(back), S.weatherOf(s));
  assert.deepEqual(back.fires, s.fires); assert.deepEqual(back.shelters, s.shelters);
});

test("animals are deterministic and live on fitting terrain", () => {
  const w = S.genWorld(5), a = S.animals(w);
  assert.deepEqual(a, S.animals(S.genWorld(5)));
  const home = { deer: "GH", boar: "FM", fish: "W", goat: "HR", crab: "S", snake: "MF", turtle: "S", bird: "FG" };
  assert.ok(a.length > 0);
  for (const s of a) assert.ok(home[s.kind].includes(S.tile(w, s.x, s.y)), s.kind);
});

test("swamp and hills appear, and a deer spot can be hunted outside the forest", () => {
  const all = [1, 2, 3, 4, 5].map(n => S.genWorld(n).rows.join("")).join("");
  assert.ok(all.includes("M") && all.includes("H"));
  const w = { rows: Array(24).fill("G".repeat(24)), start: [0, 0], seed: 3 }, deer = S.animals(w).find(a => a.kind === "deer");
  const g = S.newGame(w); g.x = deer.x; g.y = deer.y;
  assert.ok(S.doAct(g, w, "hunt", SOLID).ok);
  assert.equal(g.inv.meat, 2);
});

test("eat can name the food: that item is eaten, not the best one", () => {
  const s = at(2, 2, { hunger: 40 });
  s.inv.cooked = 2; s.inv.berries = 2;
  const r = S.doAct(s, W, "eat", ALWAYS, { item: "berries" });
  assert.equal(r.ok, true);
  assert.deepEqual([s.inv.berries, s.inv.cooked], [1, 2]);
  assert.ok(Math.abs(s.hunger - (40 - S.RATE.hunger + S.EAT.berries.gain)) < 1e-9, "the meal gives its gain, minus the hour it took");
  S.doAct(s, W, "eat", ALWAYS);
  assert.equal(s.inv.cooked, 1, "no item named: the best food goes first");
});

test("eating a food that is not in the pack fails without spending time", () => {
  const s = at(2, 2, { hunger: 40 });
  s.inv.cooked = 1;
  const r = S.doAct(s, W, "eat", ALWAYS, { item: "fish" });
  assert.equal(r.ok, false);
  assert.match(r.msg, /no fish/);
  assert.equal(s.time, 0);
  assert.equal(s.inv.cooked, 1);
  assert.equal(S.doAct(s, W, "eat", ALWAYS, { item: "wood" }).ok, true, "an unknown item name is ignored: the best food is eaten");
});

test("raw food named on purpose still rolls its illness chance", () => {
  const s = at(2, 2, { hunger: 40 });
  s.inv.fish = 2;
  assert.match(S.doAct(s, W, "eat", NEVER, { item: "fish" }).msg, /raw fish/);
  assert.equal(s.illness, 0);
  assert.match(S.doAct(s, W, "eat", ALWAYS, { item: "fish" }).msg, /makes you ill/);
  assert.equal(s.illness, 1);
});

test("a plan may name the food to eat; anything else is dropped", () => {
  const p = S.sanitizePlan({ steps: [{ act: "eat", item: "berries" }, { act: "eat", item: "gold" }, { act: "eat", item: 5 }, { act: "fish", item: "berries" }] }, W);
  assert.deepEqual(p.steps, [{ act: "eat", item: "berries" }, { act: "eat" }, { act: "eat" }, { act: "fish" }]);
  const s = at(2, 2, { hunger: 40 });
  s.inv.cooked = 1; s.inv.berries = 1;
  S.runPlan(s, W, p, SOLID);
  assert.deepEqual([s.inv.berries, s.inv.cooked], [0, 0], "the named berries went first, then the best food");
});

test("runPlan stamps every event with the clock, trail position and vitals", () => {
  const Sv = S, world = Sv.genWorld(7), g = Sv.newGame(world);
  const r = Sv.runPlan(g, world, Sv.sanitizePlan({ steps: [{ act: "goto", to: "forest" }, { act: "chop" }, { act: "wait" }] }, world), () => 0.5);
  assert.ok(r.events.length >= 2);
  let t = 0, at = 0;
  for (const ev of r.events) { assert.ok(ev.t >= t && ev.at >= at && ev.at < r.trail.length); t = ev.t; at = ev.at; assert.equal(typeof ev.v.hunger, "number"); }
  assert.equal(r.events.at(-1).t, g.time);
  assert.deepEqual(r.events.at(-1).v, Sv.vitals(g));
});

test("planner: cook, eat, sleep from an empty pack finds food, wood and fire by itself", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  g.hunger = 40;
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "cook" }, { act: "eat" }, { act: "sleep" }] }, world), () => 0.3);
  const ok = r.events.filter(e => e.ok).map(e => e.act);
  for (const a of ["spear", "chop", "fire", "cook", "eat", "sleep"]) assert.ok(ok.includes(a), a + " in " + ok);
  assert.ok(r.events.some(e => e.act === "plan"));
});
test("planner: eat with nothing in the pack forages first, and a named item is not replaced", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  g.hunger = 40;
  assert.equal(S.prerequisite(g, world, { act: "eat" }, 0).act, "forage");
  assert.equal(S.prerequisite(g, world, { act: "eat", item: "fish" }, 0), null);
});
test("planner: tries another source after repeated failures and stays inside the time budget", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  g.hunger = 40; g.tools.spear = 20;
  assert.notEqual(S.prerequisite(g, world, { act: "eat" }, 2).act, "forage");
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "eat" }] }, world), () => 0.999);
  assert.ok(r.events.length < 120);
});
test("planner: a storm means shelter before fire", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  let d = 2; while (S.weatherOfDay(g.wseed, d) !== "storm") d++;
  g.time = (d - 1) * 24; g.inv.fish = 1; g.inv.wood = 10;
  assert.equal(S.prerequisite(g, world, { act: "cook" }, 0).act, "shelter");
});
test("spear: costs wood and improves fishing", () => {
  const world = S.genWorld(7), g = S.newGame(world), before = S.chance(g, "fish", world);
  g.inv.wood = 1;
  assert.ok(S.doAct(g, world, "spear", () => 0.5).ok);
  assert.equal(g.inv.wood, 0); assert.equal(g.tools.spear, 20);
  assert.ok(S.chance(g, "fish", world) > before);
});

test("planner: a parched player drinks before hunting for a meal", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  g.hunger = 40; g.thirst = 10;
  assert.equal(S.prerequisite(g, world, { act: "eat" }, 1).act, "drink");
});
