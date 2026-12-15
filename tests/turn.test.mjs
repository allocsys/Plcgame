import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const T = require("../turn.js"), Sv = require("../survival.js"), Mem = require("../memory.js");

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
  s.g.hp = 9999; s.g.hunger = "a lot"; s.g.inv.wood = -4;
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
  assert.deepEqual(c.mem, { bible: "b", npcs: [], facts: ["f"], summary: "" });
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
  assert.ok(p.includes('"to":"water|forest|rocks|sand|grass|swamp|hills|fire|shelter"'));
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
  assert.match(T.system(world, mem), /STATE names the day's weather/);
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
