import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js"), Mood = require("../engine/mood.js"), P = require("../engine/planner.js");
const Hud = require("../engine/hud.js"), Journal = require("../engine/journal.js"), Turn = require("../engine/turn.js"), Icons = require("../view/icons.js");
const world = S.genWorld(7), OK = () => 0.3, SAFE = () => 0.99;
const man = (o = {}) => Object.assign(S.newGame(world), { time: 4, hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const forest = () => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === "F") return [x, y]; };

test("mood drifts toward its target a step a tick, never jittering or overshooting", () => {
  const up = man({ mood: 50 }), ctx = { weather: "calm", sheltered: true, bed: true, fire: true, discoveries: 2, signals: 1, restQ: 1.15 };
  assert.ok(Mood.target(up, ctx).target > 80);
  let last = up.mood;
  for (let i = 0; i < 10; i++) { up.time++; Mood.age(up, ctx); assert.ok(up.mood > last && up.mood - last <= Mood.DRIFT + 1e-9); last = up.mood; }
  const down = man({ mood: 50, injury: 2, illness: 1, hunger: 10 }), bad = { weather: "storm" };
  assert.ok(Mood.target(down, bad).target < 20);
  for (let i = 0; i < 10; i++) { down.time++; const before = down.mood; Mood.age(down, bad); assert.ok(down.mood < before && before - down.mood <= Mood.DRIFT + 1e-9); }
  const settled = man({ mood: Mood.target(man(), { weather: "clear", sheltered: true }).target });
  Mood.age(settled, { weather: "clear", sheltered: true });
  assert.ok(Math.abs(settled.mood - Mood.target(settled, { weather: "clear", sheltered: true }).target) <= Mood.DRIFT);
  assert.equal(Mood.band(man({ mood: 10 })).kind, "despairing");
  assert.equal(Mood.band(man({ mood: 55 })).kind, "steady");
  assert.equal(Mood.band(man({ mood: 90 })).kind, "elated");
});

test("drivers: food variety, shelter and fire, weather, discoveries, signals, loneliness, rest", () => {
  const base = { weather: "clear" }, t = (s, ctx = base) => Mood.target(s, ctx).target;
  const varied = man({ meals: [{ kind: "berries", at: 4 }, { kind: "cooked", at: 4 }, { kind: "dried", at: 4 }] });
  const monotonous = man({ meals: [{ kind: "fish", at: 4 }, { kind: "fish", at: 4 }, { kind: "fish", at: 4 }] });
  assert.ok(t(varied) > t(man()) && t(man()) > t(monotonous), "variety lifts, raw monotony drags");
  assert.ok(Mood.target(varied, base).drivers.some(d => /varied|variety/.test(d.label) && d.delta > 0));
  assert.ok(t(man(), { weather: "clear", sheltered: true, bed: true, fire: true }) > t(man(), base) + 10, "shelter, bed and fire comfort");
  assert.ok(t(man(), { weather: "calm" }) > t(man(), base) && t(man(), base) > t(man(), { weather: "fog" }) && t(man(), { weather: "fog" }) > t(man(), { weather: "storm" }), "calm up, fog and storm down");
  assert.ok(t(man(), { weather: "storm", sheltered: true }) > t(man(), { weather: "storm" }), "cover halves the sky's drag");
  assert.ok(t(man(), { ...base, discoveries: 3 }) > t(man()) && t(man(), { ...base, signals: 2 }) > t(man()), "discoveries and signal progress lift");
  assert.ok(t(man({ time: 24 * 9 + 4 })) < t(man()), "loneliness grows over days");
  assert.ok(t(man(), { ...base, restQ: 1.15 }) > t(man(), { ...base, restQ: 0.5 }), "rest quality counts");
  assert.ok(t(man({ injury: 2 })) < t(man()) && t(man({ illness: 2 })) < t(man()), "injury and illness drag");
});

test("effects: grant, refresh without spam, opposites cancel, expiry notes, cap", () => {
  const s = man();
  assert.deepEqual(Mood.grant(s, "rested"), [Mood.EFFECTS.rested.gain]);
  const until = s.effects[0].until;
  s.time += 10;
  assert.deepEqual(Mood.grant(s, "rested"), [], "refreshing is quiet");
  assert.equal(s.effects[0].until, s.time + Mood.EFFECTS.rested.dur);
  assert.ok(s.effects[0].until > until);
  Mood.grant(s, "sore");
  assert.ok(Mood.has(s, "sore") && !Mood.has(s, "rested"), "opposite replaces");
  Mood.grant(s, "inspired"); Mood.grant(s, "homesick");
  assert.ok(Mood.has(s, "homesick") && !Mood.has(s, "inspired"));
  s.time = s.effects.find(e => e.kind === "sore").until;
  assert.ok(Mood.expire(s).includes(Mood.EFFECTS.sore.end), "expiry is noted for the log");
  assert.ok(!Mood.has(s, "sore"));
  const all = man();
  for (const k of Object.keys(Mood.EFFECTS)) Mood.grant(all, k);
  assert.ok(all.effects.length <= Mood.MAX_ACTIVE, "active effects are capped");
  for (const e of all.effects) assert.ok(!Mood.EFFECTS[e.kind].opposite || !Mood.has(all, Mood.EFFECTS[e.kind].opposite), "no opposites together");
});

test("meals: a varied table well-feds him, a raw-only stretch makes him homesick", () => {
  const s = man();
  Mood.ate(s, "berries"); Mood.ate(s, "berries");
  assert.ok(!Mood.has(s, "wellFed"), "one kind is not a varied table");
  const notes = Mood.ate(s, "dried");
  assert.ok(Mood.has(s, "wellFed") && notes.length === 1);
  const raw = man();
  for (let i = 0; i < 4; i++) Mood.ate(raw, i % 2 ? "meat" : "fish");
  assert.ok(Mood.has(raw, "homesick"), "four raw meals in a row");
  const same = man();
  for (let i = 0; i < 5; i++) Mood.ate(same, "berries");
  assert.ok(Mood.has(same, "homesick"), "one food over and over");
  Mood.ate(s, "cooked"); assert.equal(Mood.variety(s), 3);
});

test("triggers from play: good sleep rests, bare ground sores, fire warms, discovery inspires, signal hopes", () => {
  const [fx, fy] = forest();
  const camp = man({ x: fx, y: fy, shelters: [fx + "," + fy], beds: [fx + "," + fy], fires: [{ x: fx, y: fy, until: 99 }] });
  const slept = S.doAct(camp, world, "sleep", SAFE);
  assert.ok(Mood.has(camp, "rested") && Mood.has(camp, "warmed") && camp.lastRest > 1);
  assert.ok(slept.notes.some(n => /rested/.test(n)));
  const rough = man({ x: fx, y: fy });
  S.doAct(rough, world, "sleep", SAFE);
  assert.ok(Mood.has(rough, "sore") && rough.lastRest === 0.5);
  const chilled = man({ x: fx, y: fy, fires: [{ x: fx, y: fy, until: 99 }] });
  Mood.grant(chilled, "chilled");
  S.doAct(chilled, world, "wait", SAFE);
  assert.ok(Mood.has(chilled, "warmed") && !Mood.has(chilled, "chilled"), "resting by the fire cancels the chill");
  const spring = S.siteOf(world, "spring"), near = man({ x: spring.x, y: spring.y });
  S.runPlan(near, world, S.sanitizePlan({ steps: [{ act: "wait" }] }, world), SAFE);
  assert.ok(Mood.has(near, "inspired"), "finding a place inspires");
  let rock = null;
  for (let y = 0; y < world.rows.length && !rock; y++) for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === "R") rock = [x, y];
  const signaller = man({ x: rock[0], y: rock[1] }); signaller.inv.wood = 10;
  S.doAct(signaller, world, "signal", SAFE);
  assert.ok(Mood.has(signaller, "hopeful"), "lighting a signal hopes");
});

test("standing facts grant their effects in the tick, and expiry reaches the log", () => {
  const fever = man({ illness: 2 }); S.tick(fever, "work", SAFE, world);
  assert.ok(Mood.has(fever, "feverish"));
  const cold = man({ warmth: 10 }); S.tick(cold, "work", SAFE, world);
  assert.ok(Mood.has(cold, "chilled"));
  const alone = man({ time: 24 * 3 + 23 }); S.tick(alone, "work", SAFE, world); // dawn of day 4
  assert.ok(Mood.has(alone, "lonely"));
  const hopeful = man({ time: 24 * 3 + 23 }); Mood.grant(hopeful, "hopeful"); S.tick(hopeful, "work", SAFE, world);
  assert.ok(!Mood.has(hopeful, "lonely"), "hope keeps loneliness off");
  const ending = man(); Mood.grant(ending, "warmed", 1);
  const notes = S.tick(ending, "work", SAFE, world);
  assert.ok(notes.includes(Mood.EFFECTS.warmed.end) && !Mood.has(ending, "warmed"));
});

test("modifiers reach odds, pace, drain, rest and xp; the total is bounded", () => {
  const [fx, fy] = forest(), at = o => man({ x: fx, y: fy, ...o });
  assert.ok(S.chance(at({ mood: 90 }), "chop", world) > S.chance(at({ mood: 55 }), "chop", world));
  assert.ok(S.chance(at({ mood: 55 }), "chop", world) > S.chance(at({ mood: 10 }), "chop", world), "despairing works worse, elated better");
  const rested = at({}); Mood.grant(rested, "rested");
  const sore = at({}); Mood.grant(sore, "sore");
  assert.ok(S.pace(rested, "chop", world) < S.pace(at({}), "chop", world) && S.pace(at({}), "chop", world) < S.pace(sore, "chop", world), "work speed bends both ways");
  const fed = man({ hunger: 50 }); Mood.grant(fed, "wellFed");
  const plain = man({ hunger: 50 });
  S.tick(fed, "work", SAFE, world); S.tick(plain, "work", SAFE, world);
  assert.ok(fed.hunger > plain.hunger, "well-fed drains slower");
  const sleepy = o => man({ energy: 20, shelters: [man().x + "," + man().y], ...o });
  const goodRest = sleepy({}); Mood.grant(goodRest, "hopeful");
  const badRest = sleepy({ mood: 10 });
  S.tick(goodRest, "sleep", SAFE, world); S.tick(badRest, "sleep", SAFE, world);
  assert.ok(goodRest.energy > badRest.energy, "hope rests better than despair");
  const keen = man({}); Mood.grant(keen, "inspired");
  const dull = man({});
  S.train(keen, "fish", true); S.train(dull, "fish", true);
  assert.ok(keen.xp.fishing > dull.xp.fishing, "inspired learns faster");
  assert.ok(Mood.modifiers(rested).wake > 0, "wake chance bends");
  // The fever's body numbers live once in conditions.js: the mood effect alone bends no wake chance.
  assert.equal(Mood.modifiers(at({ effects: [{ kind: "feverish", until: 99 }] })).wake, 0);
  for (const mood of [0, 100]) {
    const pile = man({ mood, effects: Object.keys(Mood.EFFECTS).map(kind => ({ kind, until: 999 })) });
    const m = Mood.modifiers(pile);
    for (const [k, [lo, hi]] of Object.entries(Mood.BOUNDS)) assert.ok(m[k] >= lo && m[k] <= hi, k + " stays bounded at mood " + mood);
  }
  assert.deepEqual(Mood.modifiers(man()), { odds: 0, pace: 1, drain: 1, rest: 1, wake: 0, xp: 1 }, "steady with no effects is neutral");
});

test("planner: low mood takes a comfort once a command when needs allow; sore and feverish shun the hunt", () => {
  const [fx, fy] = forest();
  const low = man({ x: fx, y: fy, mood: 25, hunger: 70, fires: [{ x: fx, y: fy, until: 99 }] });
  low.inv.fish = 1;
  const q = { acts: S.ACTS, WOOD: S.WOOD, fireNear: s => S.fireNear(s), weather: s => S.weatherOf(s) };
  assert.deepEqual(P.comfortDue(low, "chop", "chop", q).steps.map(s => s.act), ["cook", "eat"]);
  assert.equal(P.comfortDue(man({ mood: 55 }), "chop", "chop", q), null, "steady mood works on");
  assert.equal(P.comfortDue({ ...low, hunger: 20 }, "chop", "chop", q), null, "a pressing need comes first");
  const r = S.runPlan(low, world, S.sanitizePlan({ steps: [{ act: "chop" }, { act: "chop" }] }, world), OK);
  const acts = r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);
  assert.deepEqual(acts.slice(0, 3), ["cook", "eat", "chop"], "the meal comes before the work");
  assert.equal(acts.filter(a => a === "cook").length, 1, "once a command, no loop");
  assert.ok(Mood.has(low, "wellFed") || low.meals.some(m => m.kind === "cooked"));
  const sore = man({ x: fx, y: fy, hunger: 40, tools: { spear: 20 } }); Mood.grant(sore, "sore");
  const preps = [0, 1, 2, 3, 4, 5].map(t => S.prerequisite(sore, world, { act: "eat" }, t)?.act);
  assert.ok(!preps.includes("hunt"), "sore, he will not choose a hunt himself");
  const feverish = man({}); Mood.grant(feverish, "feverish");
  assert.equal(Mood.avoids(feverish, "hunt"), true);
});

test("saves: mood, effects and meals round-trip; an old save starts steady; corrupt fields are cleaned", () => {
  const old = S.cleanState({ time: 50, hunger: 70 }, world);
  assert.equal(old.mood, Mood.START); assert.deepEqual(old.effects, []); assert.deepEqual(old.meals, []); assert.equal(old.lastRest, null);
  const s = man({ time: 50, mood: 72, lastRest: 1.15, effects: [{ kind: "warmed", until: 55 }, { kind: "inspired", until: 80 }], meals: [{ kind: "cooked", at: 49 }] });
  const back = S.cleanState(JSON.parse(JSON.stringify(s)), world);
  assert.equal(back.mood, 72); assert.deepEqual(back.effects, s.effects); assert.deepEqual(back.meals, s.meals); assert.equal(back.lastRest, 1.15);
  const corrupt = S.cleanState({ time: 100, mood: 999, lastRest: 9, effects: [{ kind: "nope", until: 199 }, { kind: "rested", until: 90 }, { kind: "rested", until: 110 }, { kind: "sore", until: 120 }, { kind: "inspired", until: 9999 }],
    meals: [{ kind: "wood", at: 99 }, { kind: "berries", at: 1 }, { kind: "dried", at: 99 }] }, world);
  assert.equal(corrupt.mood, 100); assert.equal(corrupt.lastRest, S.HUT_REST); // capped at a bed in a hut, the best rest
  assert.deepEqual(corrupt.effects.map(e => e.kind), ["sore", "inspired"], "unknown, expired and opposite-cancelled effects drop");
  assert.ok(corrupt.effects.find(e => e.kind === "inspired").until <= 100 + Mood.EFFECTS.inspired.dur, "durations are capped");
  assert.deepEqual(corrupt.meals, [{ kind: "dried", at: 99 }], "only remembered food, only recent");
});

test("HUD, journal, sheet, status and icons show mood and effects", () => {
  const s = man({ mood: 25 }); Mood.grant(s, "homesick"); Mood.grant(s, "chilled");
  const badges = Hud.badges(s, world);
  assert.ok(badges.some(b => b.text === "mood: low" && b.cls === "bad"));
  assert.ok(badges.some(b => /^homesick \d+$/.test(b.text) && b.cls === "bad"));
  const save = Turn.fresh(7); save.g = s; save.world = world;
  const journal = Journal.journal(save).flatMap(b => b.items || [b.text]);
  assert.ok(journal.some(t => /Mood: low/.test(t) && /homesick/.test(t)), "journal spirits line");
  const sheet = Journal.sheet(save).flatMap(p => p.blocks).flatMap(b => b.rows ? b.rows.flat() : b.items || [b.text]);
  assert.ok(sheet.includes("Mood") && sheet.includes("Effects") && sheet.some(t => /Homesick/.test(t)) && sheet.some(t => /ticks left/.test(t)), "sheet lists effects with time left");
  assert.ok(sheet.some(t => /No cover|The weather|Homesick/.test(t)), "sheet summarises the drivers");
  assert.match(S.statusText(s, world), /Mood low \(\d+\), effects: .*homesick \(\d+ ticks left\)/);
  for (const d of [...Object.values(Mood.EFFECTS), ...Mood.BANDS]) assert.ok(Icons.has(d.icon), "icon " + d.icon);
});
