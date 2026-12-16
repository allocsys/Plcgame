import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import T from "../../../engine/story/turn.js";
import Sv from "../../../engine/index.js";
import Mem from "../../../engine/story/memory.js";


test("system prompt: carries the action menu, the map and the memory", () => {
  const { world, mem } = T.fresh(3);
  mem.bible = "A cook wrecked in a storm.";
  const p = T.system(world, mem);
  for (const a of Sv.ACT_NAMES) assert.ok(p.includes("\n" + a + " - "), a);
  assert.ok(p.includes("STORY BIBLE: A cook wrecked in a storm."));
  assert.ok(p.includes("(no memory yet)") === false);
  assert.ok(T.system(world, Mem.emptyMem()).includes("(no memory yet)"));
  const rows = T.mapRows(world).split("\n");
  assert.equal(rows.length, world.rows.length + 1);
  assert.equal(rows[1], "00  " + world.rows[0]);
  assert.ok(p.includes(rows[rows.length - 1]));
});

test("user message: state line, player text, optional summarize flag", () => {
  const { world, g } = T.fresh(3);
  const m = T.userMessage(g, world, "let's fish", false);
  assert.ok(m.startsWith("[STATE DAY 1"));
  assert.ok(m.includes("\nPLAYER: let's fish"));
  assert.ok(!m.includes("[SUMMARIZE]"));
  assert.ok(T.userMessage(g, world, "x", true).endsWith("\n[SUMMARIZE]"));
});

test("parseReply: finds the JSON, rejects the rest", () => {
  assert.deepEqual(T.parseReply('Sure! {"narration":"hi"} done'), { narration: "hi" });
  assert.deepEqual(T.parseReply('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => T.parseReply("no json here"), /did not answer/);
  assert.throws(() => T.parseReply("{broken"), /did not answer/);
  assert.throws(() => T.parseReply("{not: json}"), /could not be read/);
  assert.throws(() => T.parseReply(undefined));
});

test("readReply: a plan from the AI is cut down to what the engine allows", () => {
  const { world } = T.fresh(3);
  const raw = JSON.stringify({
    narration: "You head for the shore.", hp: 99, dice: 20,
    route: [[1, 1], [999, 3], "bad"], steps: [{ act: "fish", hp: 50 }, { act: "teleport" }, "chop", { act: "goto", x: 2, y: 2 }],
    choices: ["Build a fire", "", "  Sleep  ", "c", "d", 7],
    bible: "A pilot.", memory: { npcs: [{ name: "Gull", note: "loud" }], facts: ["The radio is smashed"] }, summary: "Earlier."
  });
  const r = T.readReply(raw, world);
  assert.equal(r.plan.narration, "You head for the shore.");
  assert.deepEqual(r.plan.route, [[1, 1]]);
  assert.deepEqual(r.plan.steps.map(s => s.act), ["fish", "chop", "goto"]);
  assert.ok(!("hp" in r.plan.steps[0]) && !("hp" in r.plan));
  assert.deepEqual(r.choices, ["Build a fire", "Sleep", "c"]);
  assert.equal(r.update.bible, "A pilot.");
  assert.deepEqual(r.update.npcs, [{ name: "Gull", note: "loud" }]);
  assert.deepEqual(r.update.facts, ["The radio is smashed"]);
  assert.equal(r.update.summary, "Earlier.");
});

test("readReply: an empty or odd plan is fine, never throws on shape", () => {
  const { world } = T.fresh(3);
  const r = T.readReply('{"narration":7,"route":"x","steps":null,"choices":"y","memory":5}', world);
  assert.deepEqual(r.plan, { narration: "", route: [], steps: [] });
  assert.deepEqual(r.choices, []);
  assert.deepEqual(r.update, Mem.emptyMem());
});

test("logLines: classes follow the result, notes are warnings", () => {
  const ev = [
    { act: "goto", ok: true, msg: "You arrive at sand.", notes: [] },
    { act: "goto", ok: true, msg: "", notes: ["You are parched."] },
    { act: "fish", ok: true, msg: "You catch a fish.", notes: [] },
    { act: "fish", ok: false, msg: "Nothing bites.", notes: [] },
    { act: "goto", ok: false, msg: "You cannot find a way there.", notes: [] }
  ];
  assert.deepEqual(T.logLines(ev), [
    ["dice", "You arrive at sand."], ["dice no", "You are parched."], ["dice ok", "You catch a fish."],
    ["dice no", "Nothing bites."], ["dice no", "You cannot find a way there."]
  ]);
  assert.deepEqual(T.logLines(null), []);
});

test("outcome: engine results and the new state go to the history, long results are cut", () => {
  const { world, g } = T.fresh(3);
  const o = T.outcome([{ act: "fish", ok: true, msg: "You catch a fish.", notes: [] }], g, world);
  assert.ok(o.startsWith(" [ENGINE: You catch a fish. Now: DAY 1"));
  assert.ok(o.endsWith("]"));
  assert.ok(T.outcome([], g, world).includes("nothing happened"));
  const long = T.outcome([{ act: "x", ok: true, msg: "a".repeat(2000), notes: [] }], g, world);
  assert.ok(long.length < 1200 && long.includes("... Now: "));
});

test("endText: rescue or death", () => {
  assert.ok(T.endText({ escaped: true }).includes("rescued"));
  assert.ok(T.endText({ escaped: false, cause: "starved" }).includes("starved"));
});

test("fresh: a new save is valid and reproducible from the seed", () => {
  const a = T.fresh(11), b = T.fresh(11), c = T.fresh(12);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.world.rows, c.world.rows);
  assert.deepEqual(T.cleanSave(JSON.parse(JSON.stringify(a))), a);
});

test("cleanSave: rejects junk, repairs fields", () => {
  for (const v of [null, 5, "x", {}, { v: 1 }, { v: T.SAVE_V }, { v: T.SAVE_V, world: { rows: ["ZZ"] } }]) assert.equal(T.cleanSave(v), null);
  const s = JSON.parse(JSON.stringify(T.fresh(5)));
  s.g.actors[0].hp = 9999; s.g.actors[0].hunger = "a lot"; s.g.actors[0].inv.wood = -4;
  s.log = [["n", "ok"], ["n"], "x", [1, 2], ["dice ok", "y".repeat(5000)]];
  s.h = [{ role: "user", content: "hi" }, { role: "system", content: "no" }, { role: "assistant" }, null];
  s.choices = ["go", "", 3, "a", "b", "c"];
  s.mem = { bible: "b", npcs: "bad", facts: [1, "f"] };
  const c = T.cleanSave(s);
  assert.equal(c.g.hp, Sv.HP_MAX);
  assert.equal(c.g.hunger, 80);
  assert.equal(c.g.inv.wood, 0);
  assert.equal(c.log.length, 2);
  assert.equal(c.log[1][1].length, 900);
  assert.deepEqual(c.h, [{ role: "user", content: "hi" }]);
  assert.deepEqual(c.choices, ["go", "a", "b"]);
  assert.deepEqual(c.mem, { bible: "b", npcs: [], facts: ["f"], summary: "", past: [] });
});

test("cleanSave: caps the log and the history", () => {
  const s = T.fresh(5);
  s.log = Array.from({ length: 500 }, (_, i) => ["n", "line " + i]);
  s.h = Array.from({ length: 500 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i }));
  const c = T.cleanSave(s);
  assert.equal(c.log.length, T.MAX_LOG);
  assert.equal(c.log.at(-1)[1], "line 499");
  assert.equal(c.h.length, T.MAX_HIST);
});

test("a whole turn: AI plan in, engine runs it, log and history out", () => {
  const { world, g } = T.fresh(4);
  const raw = JSON.stringify({ narration: "You wait and watch the tide.", route: [], steps: [{ act: "wait" }, { act: "wait" }] });
  const { plan } = T.readReply(raw, world);
  const res = Sv.runPlan(g, world, plan, () => 0.5);
  assert.equal(res.ticks, 2);
  assert.deepEqual(T.logLines(res.events).map(l => l[1]), ["You wait.", "You wait."]);
  assert.ok(T.outcome(res.events, g, world).includes("You wait. You wait."));
});

test("the prompt tells the AI to use goto kinds instead of guessing coordinates, and a goto kind survives readReply", () => {
  const { world } = T.fresh(3), p = T.system(world, Mem.emptyMem());
  assert.ok(p.includes('"to":"water|forest|rocks|sand|grass|swamp|hills|fire|shelter|remains|rack|trap|wreck|cave|spring|hut|storage|firepit|lookout|garden|bench|raft|dog"'));
  assert.ok(p.includes("Do NOT guess coordinates"));
  const r = T.readReply(JSON.stringify({ narration: "x", steps: [{ act: "goto", to: "lake" }, { act: "fish" }], choices: [] }), world);
  assert.deepEqual(r.plan.steps, [{ act: "goto", to: "water" }, { act: "fish" }]);
});

test("localPlan builds a safe plan for a tap, with no AI: act names, goto by kind, goto by tile", () => {
  const { world } = T.fresh(3);
  assert.deepEqual(T.localPlan("fish", world), { narration: "", route: [], steps: [{ act: "fish" }] });
  assert.deepEqual(T.localPlan({ to: "lake" }, world).steps, [{ act: "goto", to: "water" }]);
  assert.deepEqual(T.localPlan({ act: "goto", x: 1, y: 2 }, world).steps, [{ act: "goto", x: 1, y: 2 }]);
  assert.deepEqual(T.localPlan({ x: 1, y: 2 }, world).steps, [{ act: "goto", x: 1, y: 2 }], "no act means a walk");
  for (const bad of ["teleport", "", null, 7, { to: "moon" }, { x: 999, y: 0 }, { act: "goto" }]) assert.equal(T.localPlan(bad, world), null, JSON.stringify(bad));
});

test("a local action runs through the engine and leaves a history pair the AI can read later", () => {
  const { world, g } = T.fresh(3), plan = T.localPlan("fish", world), res = Sv.runPlan(g, world, plan, () => 0);
  assert.equal(res.events[res.events.length - 1].act, "fish");
  const h = T.localHistory("fish", res.events, g, world);
  assert.deepEqual(h.map(m => m.role), ["user", "assistant"]);
  assert.equal(h[0].content, "PLAYER (tapped, no AI): fish");
  assert.ok(h[1].content.startsWith("[ENGINE: ") && h[1].content.includes("DAY 1"));
  assert.equal(T.cleanHistory(h).length, 2, "survives save cleaning");
});

test("moments: first terrain, nightfall once a day, injury, illness, death", () => {
  const S = T.fresh(3), { g, world } = S, ok = { injury: 0, illness: 0 };
  assert.deepEqual(T.moments(ok, g, world, [[g.x, g.y]], S).list, []);
  const other = "GFSR".split("").find(c => !S.seen.includes(c));
  const ty = world.rows.findIndex(r => r.includes(other)), tx = world.rows[ty].indexOf(other);
  assert.equal(T.moments(ok, g, world, [[tx, ty]], S).list.length, 1);
  g.time = Sv.NIGHT_FROM;
  const night = T.moments(ok, g, world, [], S);
  assert.deepEqual(night.list, ["night falls"]);
  assert.deepEqual(T.moments(ok, g, world, [], night).list, []);
  g.injury = 1; g.illness = 1; g.over = true;
  assert.deepEqual(T.moments(ok, g, world, [], night).list, ["a new injury", "falling ill", "death"]);
});

test("narrate: a templated line per routine action, seeded", () => {
  const { g, world } = T.fresh(3);
  for (const act of Sv.ACT_NAMES) assert.ok(T.narrate([{ act }], g, world), act);
  assert.equal(T.narrate([{ act: "fish" }], g, world), T.narrate([{ act: "fish" }], g, world));
  assert.equal(T.narrate([], g, world), "");
});

test("saves keep the story markers; old saves get them", () => {
  const S = T.fresh(3); S.seen = ["S", "F", "?"]; S.nightDay = 2;
  const back = T.cleanSave(JSON.parse(JSON.stringify(S)));
  assert.deepEqual([back.seen, back.nightDay], [["S", "F"], 2]);
  delete S.seen; delete S.nightDay;
  assert.equal(T.cleanSave(S).seen.length, 1);
});

test("the AI is told the weather: the prompt explains it and the state line names it", () => {
  const { world, mem, g } = T.fresh(3);
  assert.match(T.system(world, mem), /STATE names the weather now/);
  assert.match(T.system(world, mem), /storm stops you lighting a fire in the open/);
  assert.match(T.userMessage(g, world, "look around", false), /weather: clear/);
  let d = 2; while (Sv.weatherOfDay(world.seed, d) !== "storm") d++;
  assert.match(T.userMessage({ ...g, time: (d - 1) * Sv.DAY_LEN + 2 }, world, "look around", false), /weather: storm/);
});

test("an old v2 save migrates to the current format", () => {
  const { name, ...rest } = T.fresh(4), out = T.cleanSave({ ...rest, v: 2 });
  assert.equal(out.v, T.SAVE_V);
  assert.equal(out.name, "");
  assert.deepEqual(out.g, rest.g);
  assert.equal(T.cleanSave({ ...rest, v: 99 }), null);
});

test("export and import round trip; junk is refused; slots are capped", () => {
  const s = { ...T.fresh(5), name: "a" };
  assert.deepEqual(T.importSave(T.exportSave(s)), s);
  for (const bad of ["", "nope", "{}", JSON.stringify({ app: "plcgame", save: 1 })]) assert.throws(() => T.importSave(bad), /not a Castaway save/);
  let slots = [];
  for (let i = 0; i < T.MAX_SLOTS; i++) slots = T.putSlot(slots, { ...s, name: "g" + i });
  assert.equal(T.putSlot(slots, { ...s, name: "extra" }), null);
  assert.equal(T.putSlot(slots, { ...s, name: "g0" }).length, T.MAX_SLOTS);
  assert.equal(T.cleanSlots([s, null, { ...s, name: "" }]).length, 1);
});

test("itemMenu: only pack items have a menu", () => {
  const { world, g } = T.fresh(3);
  for (const bad of ["sword", "", null, undefined, "toString", "__proto__"]) assert.equal(T.itemMenu(bad, g, world), null, String(bad));
  assert.equal(T.itemMenu("wood", null, world), null);
  assert.deepEqual(Object.keys(T.ITEM_NAMES), Object.keys(g.inv), "one menu per pack item");
});

test("itemMenu: every action it offers is something the engine can plan", () => {
  const { world, g } = T.fresh(3);
  Object.assign(g.inv, { wood: 9, berries: 1, fish: 1, meat: 1, cooked: 1, herbs: 1 });
  for (const item of Object.keys(g.inv)) {
    const m = T.itemMenu(item, g, world);
    assert.equal(m.count, g.inv[item]);
    assert.ok(m.title && m.info.includes(String(m.count)) && m.actions.length, item);
    for (const a of m.actions) { assert.ok(a.label && a.hint, a.label); assert.ok(T.localPlan(a.cmd, world), item + ": " + a.label); }
  }
});

test("itemMenu: food eats that very item, and says why it cannot when you are full", () => {
  const { world, g } = T.fresh(3);
  g.inv.berries = 3; g.inv.cooked = 1; g.hunger = 50;
  const eat = T.itemMenu("berries", g, world).actions[0];
  assert.deepEqual(eat.cmd, { act: "eat", item: "berries" });
  assert.equal(eat.why, "");
  const res = Sv.runPlan(g, world, T.localPlan(eat.cmd, world), () => 0);
  assert.deepEqual([g.inv.berries, g.inv.cooked], [2, 1], "the tapped berries were eaten, not the cooked food");
  assert.ok(res.events.at(-1).ok);
  g.hunger = 100;
  assert.match(T.itemMenu("berries", g, world).actions[0].why, /not hungry/);
});

test("itemMenu: raw food warns about illness; cooking needs a burning fire", () => {
  const { world, g } = T.fresh(3);
  g.inv.fish = 2;
  assert.doesNotMatch(T.itemMenu("fish", g, world).actions[0].hint, /in 10/, "a castaway who does not know cannot quote odds");
  g.lessons.cook = 1; // learned the hard way
  const [raw, cook] = T.itemMenu("fish", g, world).actions;
  assert.match(raw.hint, /4 in 10/);
  assert.equal(cook.why, "No fire is burning");
  g.fires = [{ x: g.x, y: g.y, until: g.time + 5 }];
  assert.equal(T.itemMenu("fish", g, world).actions[1].why, "");
  g.fires = [{ x: g.x, y: g.y, until: g.time }];
  assert.equal(T.itemMenu("fish", g, world).actions[1].why, "No fire is burning", "a burnt-out fire does not count");
  assert.match(T.itemMenu("fish", g, world).info, /Cooked at a fire it is safe/);
});

test("itemMenu: wood explains what is missing for each build", () => {
  const { world, g } = T.fresh(3);
  const why = () => T.itemMenu("wood", g, world).actions.filter(a => a.cmd !== "chop" && a.cmd !== "stoke").map(a => a.why);
  g.inv.wood = 1;
  assert.deepEqual(why().map(w => /^Needs \d+ wood \(you have 1(, planks count)?\)$/.test(w)), [true, true, true, true, true, true, true, true, true, false, false, false]); // fire, shelter, rack, hut, storage, lookout, garden, workbench, signal; the spear needs only the 1 wood he has; traps want leaves too
  g.inv.wood = 10;
  assert.deepEqual(why(), ["", "", "", "Needs 4 leaves (you have 0)", "Needs 2 stones (you have 0, bricks count)", "Needs 2 leaves (you have 0)", "Needs 3 leaves (you have 0)", "Needs 2 stones (you have 0, bricks count)", "", "Needs 2 wood and 2 leaves", "Needs 3 wood and 3 leaves", ""]); // hut, storage, lookout, garden and workbench also want leaves or stones
  g.signalDays = [Sv.dayNum(g.time)];
  assert.match(why()[8], /already lit a signal today/);
  g.fires = [{ x: g.x, y: g.y, until: g.time + 9 }];
  assert.match(why()[0], /already burning/);
  g.shelters = [g.x + "," + g.y];
  assert.match(why()[1], /already have a shelter/);
  g.racks = [[g.x, g.y]];
  assert.match(why()[2], /already have a rack/);
});

test("itemMenu: herbs need an injury or illness", () => {
  const { world, g } = T.fresh(3);
  g.inv.herbs = 2;
  assert.match(T.itemMenu("herbs", g, world).actions[0].why, /not hurt or ill/);
  g.illness = 1;
  assert.equal(T.itemMenu("herbs", g, world).actions[0].why, "");
});

test("timeline: walk, work and say steps with clock and vitals", () => {
  const v = n => ({ hp: 10, hunger: n, thirst: n, warmth: n, energy: n });
  const trail = [[0, 0], [1, 0], [2, 0]];
  const steps = T.timeline([
    { act: "goto", ok: true, msg: "You arrive.", notes: [], t: 2, at: 2, v: v(90) },
    { act: "chop", ok: true, msg: "You gather 2 wood.", notes: [], t: 5, at: 2, v: v(80) },
    { act: "eat", ok: false, msg: "You have nothing to eat.", notes: [], t: 5, at: 2, v: v(80) }
  ], trail, { t: 0, v: v(100) });
  assert.deepEqual(steps.map(s => s.kind), ["walk", "say", "work", "say", "say"]);
  assert.deepEqual(steps[0].trail, trail);
  assert.deepEqual([steps[2].act, steps[2].t0, steps[2].t1, steps[2].v0.hunger, steps[2].v1.hunger], ["chop", 2, 5, 90, 80]);
  assert.deepEqual(steps[4].lines, [["dice no", "You have nothing to eat."]]);
});

test("timeline: a long plan is squeezed under the time cap", () => {
  const events = Array.from({ length: 6 }, (_, i) => ({ act: "sleep", ok: true, msg: "z", notes: [], t: (i + 1) * 8, at: 0 }));
  const total = T.timeline(events, [[0, 0]], { t: 0, v: {} }).reduce((n, s) => n + (s.ms || 0), 0);
  assert.ok(total > 0 && total <= T.PLAY_MAX_MS + 6);
});

test("pacing: a work step carries the walking pace per tick, so companions walk at walking pace while the hero works", () => {
  const ev = [{ act: "sleep", ok: true, msg: "", notes: [], t: 8, at: 0, v: {} }];
  const step = pace => T.timeline(ev, [[0, 0]], { t: 0, v: {} }, 1, pace)[0];
  const n = step("normal");
  assert.equal(n.kind, "work");
  assert.equal(n.tickMs, T.STEP_MS, "one game tick per walked tile");
  assert.ok(n.ms / n.tickMs >= n.t1 - n.t0, "companions finish their moves before the step ends");
  assert.ok(step("slow").tickMs > n.tickMs && n.tickMs > step("fast").tickMs, "the Pace setting scales it");
  // A long plan squeezed under the cap keeps the same ratio of tick pace to step length.
  const long = T.timeline(Array.from({ length: 40 }, (_, i) => ({ act: "sleep", ok: true, msg: "", notes: [], t: (i + 1) * 8, at: 0, v: {} })), [[0, 0]], { t: 0, v: {} });
  assert.ok(long[0].tickMs < n.tickMs && long[0].ms / long[0].tickMs >= 8, "squeezed: " + long[0].tickMs);
});

test("item menu: every item offers a way to get more, even with an empty pack", () => {
  const { world, g } = T.fresh(7);
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  const want = { wood: "chop", berries: "forage", fish: "fish", meat: "hunt", herbs: "forage" };
  for (const [item, act] of Object.entries(want)) {
    const a = T.itemMenu(item, g, world).actions.at(-1);
    assert.equal(a.cmd, act);
    assert.equal(a.why, "");
    assert.ok(T.localPlan(a.cmd, world));
  }
  for (const item of Object.keys(T.ITEM_NAMES))
    for (const a of T.itemMenu(item, g, world).actions) if (a.cmd.act === "eat" || a.cmd === "treat" || a.cmd === "cook") assert.ok(a.why);
});

test("pacing: a walk takes real time, a campfire about twelve seconds, a long plan stays under the cap", () => {
  const v = n => ({ hp: 10, hunger: n, thirst: n, warmth: n, energy: n });
  const trail = Array.from({ length: 6 }, (_, i) => [i, 0]);
  const walk = T.timeline([{ act: "goto", ok: true, msg: "", notes: [], t: 5, at: 5, v: v(90) }], trail, { t: 0, v: v(100) })[0];
  assert.equal(walk.kind, "walk");
  assert.ok(walk.ms >= 5000, "5 tiles must not flash by: " + walk.ms);
  const fire = T.timeline([{ act: "fire", ok: true, msg: "", notes: [], t: 3, at: 0, v: v(90) }], [[0, 0]], { t: 0, v: v(100) })[0];
  assert.ok(fire.kind == "work" && fire.ms >= 11000 && fire.ms <= 14000, "fire " + fire.ms);
  const sleep = T.timeline([{ act: "sleep", ok: true, msg: "", notes: [], t: 8, at: 0, v: v(90) }], [[0, 0]], { t: 0, v: v(100) })[0];
  assert.ok(sleep.ms > fire.ms && sleep.ms <= 26000);
  assert.ok(T.PLAY_MAX_MS >= 240000);
});

test("pacing: ten ordinary jobs take well over a minute, and the Pace setting scales them", () => {
  const ev = Array.from({ length: 10 }, (_, i) => ({ act: "chop", ok: true, msg: "", notes: [], t: (i + 1) * 3, at: 0, v: {} }));
  const total = pace => T.timeline(ev, [[0, 0]], { t: 0, v: {} }, 1, pace).reduce((n, s) => n + (s.ms || 0), 0);
  assert.ok(total("normal") >= 110000, "normal " + total("normal"));
  // Log lines get a beat too, scaled by pace, instead of flashing past.
  const say = pace => T.timeline([{ act: "eat", ok: true, msg: "You eat.", notes: [], t: 0, at: 0, v: {} }], [[0, 0]], { t: 0, v: {} }, 1, pace)[0];
  assert.ok(say("normal").kind == "say" && say("normal").ms >= 700, "say beat " + say("normal").ms);
  assert.ok(say("slow").ms > say("normal").ms && say("normal").ms > say("fast").ms);
  assert.ok(total("slow") > total("normal") && total("normal") > total("fast"));
  assert.equal(total("nonsense"), total("normal"));
});

test("pacing: easing is monotonic from 0 to 1, and reduce-motion no longer skips playback", () => {
  assert.equal(T.ease(0), 0); assert.equal(T.ease(1), 1);
  let last = -1;
  for (let i = 0; i <= 20; i++) { const e = T.ease(i / 20); assert.ok(e >= last); last = e; }
  assert.ok(T.ease(0.1) < 0.1 && T.ease(0.9) > 0.9, "slow at both ends");
  assert.equal(T.instantPlayback({ frames: true, hidden: false }), false, "plays by default");
  assert.equal(T.instantPlayback({ fast: true, frames: true }), true);
  assert.equal(T.instantPlayback({ frames: false }), true);
  assert.equal(T.instantPlayback({ frames: true, hidden: true }), true);
});

test("animations setting: reduce-motion rules only apply without motion-on, and the setting is wired", () => {
  const rd = f => readFileSync(new URL("../../../" + f, import.meta.url), "utf8"), css = rd("view/style.css"), js = rd("app/settings.js"), html = rd("index.html");
  assert.ok(!/prefers-reduced-motion/.test(js), "app/settings.js must not read the reduce-motion setting");
  for (const m of css.matchAll(/@media \(prefers-reduced-motion:reduce\)\{([^}]*)/g)) assert.match(m[1], /body:not\(\.motion-on\)/);
  assert.match(html, /id="motion"/);
  assert.match(js, /classList\.toggle\("motion-on"/);
  // Default is Always on: only an explicit "phone" choice follows the
  // phone. Unset and the legacy stored "auto" (written on every settings
  // save, chosen or not) both get the default, so ambient life, weather
  // overlay and fades play like walking and work already did.
  assert.match(js, /motionMode = cfg => cfg\?\.motion == "phone" \? "phone" : "on"/);
  assert.match(html, /<option value="on">Always on<\/option><option value="phone">Auto/);
});
