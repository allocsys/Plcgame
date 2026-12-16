import test from "node:test";
import assert from "node:assert/strict";
import I from "../../../engine/planning/intent.js";
import Sv from "../../../engine/index.js";

const short = p => p && p.steps.map(s => s.to ? "goto:" + s.to : s.act).join(" ");

test("plain commands become plans", () => {
  const table = {
    "fish": "fish", "Let's fish!": "fish", "go fishing": "fish", "drink water": "drink", "eat": "eat", "cook the fish": "cook",
    "chop wood": "chop", "get some firewood": "chop", "gather berries": "forage", "forage": "forage", "hunt": "hunt",
    "light a fire": "fire", "make a campfire": "fire", "build a shelter": "shelter", "go to sleep": "sleep", "rest": "sleep",
    "wait": "wait", "treat my wound": "treat", "use herbs": "treat", "signal for rescue": "signal", "light a signal fire": "signal",
    "go to the lake": "goto:water", "head to the woods": "goto:forest", "walk to the rocks": "goto:rocks", "go back to camp": "goto:shelter"
  };
  for (const [text, want] of Object.entries(table)) assert.equal(short(I.parse(text)), want, text);
});

test("compound commands split on and, then and commas", () => {
  assert.equal(short(I.parse("chop wood, then light a fire and cook")), "chop fire cook");
  assert.equal(short(I.parse("go to the forest and then chop")), "goto:forest chop");
});

test("anything unclear goes to the AI", () => {
  for (const t of ["", "can I fish?", "where am I", "talk to Mara", "don't fish", "fish and chips", "find shelter before dark",
    "gather berries and herbs", "[OPENING] I wake up on the shore.", "sing a song", Array(Sv.MAX_STEPS + 1).fill("wait").join(", ")])
    assert.equal(I.parse(t), null, t);
});

test("plans survive the engine's sanitizer unchanged", () => {
  const world = Sv.genWorld(3), p = I.parse("go to the lake and fish");
  assert.deepEqual(Sv.sanitizePlan(p, world), p);
});

const state = o => { const w = Sv.genWorld(3); return [{ ...Sv.newGame(w), ...o }, w]; };

test("suggest: critical needs come first, worst first", () => {
  assert.equal(I.suggest(...state({ thirst: 5 }))[0], "drink");
  assert.equal(I.suggest(...state({ hunger: 5 }))[0], "forage");
  assert.equal(I.suggest(...state({ hunger: 5, inv: { ...Sv.newGame(Sv.genWorld(3)).inv, berries: 2 } }))[0], "eat");
  assert.equal(I.suggest(...state({ energy: 5 }))[0], "sleep");
  assert.equal(I.suggest(...state({ warmth: 5 }))[0], "chop wood");
  assert.deepEqual(I.suggest(...state({ thirst: 10, energy: 2 })).slice(0, 2), ["sleep", "drink"]);
});

test("suggest: injury with herbs, night, raw food", () => {
  const inv = o => ({ ...Sv.newGame(Sv.genWorld(3)).inv, ...o });
  assert.equal(I.suggest(...state({ injury: 2, inv: inv({ herbs: 1 }) }))[0], "treat myself");
  assert.equal(I.suggest(...state({ time: Sv.NIGHT_FROM, inv: inv({ wood: 2 }) }))[0], "light a fire");
  assert.equal(I.suggest(...state({ inv: inv({ fish: 1, wood: 2 }) }))[0], "light a fire");
});

test("suggest: at most 3, each one a plain command, none when over", () => {
  const got = I.suggest(...state({}));
  assert.equal(got.length, 3);
  for (const c of got) assert.ok(I.parse(c), c);
  assert.deepEqual(I.suggest(...state({ over: true })), []);
});

test("choices: AI ones only when they add something", () => {
  const local = ["drink", "forage", "fish"];
  assert.deepEqual(I.choices(local, ["chop wood"]), local);
  assert.deepEqual(I.choices(local, ["follow the smoke"]), ["drink", "forage", "follow the smoke"]);
});

test("suggestions put a shelter first when the weather turns, and never suggest a fire a storm would snuff out", () => {
  const world = { start: [2, 2], seed: 1, rows: ["WWGFFF", "WSGFFF", "GGGGGG", "GGGGGG", "GGGGGR"] };
  const day = kind => { for (let d = 2; d < 500; d++) if (Sv.weatherOfDay(1, d) === kind) return d; };
  const at = (kind, o = {}) => ({ ...Sv.newGame(world), time: (day(kind) - 1) * Sv.DAY_LEN + 4, ...o, inv: { ...Sv.newGame(world).inv, ...(o.inv || {}) } });
  // Plenty of wood in a storm: shelter, not a fire.
  const stormy = I.suggest(at("storm", { inv: { wood: 8 } }), world);
  assert.ok(stormy.includes("build a shelter"), stormy.join());
  assert.ok(!stormy.includes("light a fire"), stormy.join());
  // Cold and wet with the wood for it: the shelter is still offered.
  assert.ok(I.suggest(at("rain", { inv: { wood: 8 } }), world).includes("build a shelter"));
  assert.ok(I.suggest(at("cold", { inv: { wood: 8 } }), world).includes("build a shelter"));
  // Too little wood: go and get some.
  assert.ok(I.suggest(at("storm"), world).includes("chop wood"));
  // Under a shelter, or in clear weather, no weather advice.
  const shelter = at("storm", { inv: { wood: 8 }, shelters: ["2,2"] });
  assert.ok(!I.suggest(shelter, world).includes("build a shelter"));
  assert.ok(I.suggest(at("storm", { warmth: 10, inv: { wood: 8 }, shelters: ["2,2"] }), world).includes("light a fire"), "in a shelter a fire can be lit in a storm");
});

const full = t => I.parse(t)?.steps.map(s => [s.act, s.item || s.to, s.want && s.want.item + (s.want.total ? "=" : "+") + s.want.n, s.fight && "fight", s.flee && "flee", s.sneak && "sneak", s.boil && "boil"].filter(Boolean).join(":")).join(" ") ?? null;

test("phrase table: new actions, synonyms, typos, quantities, conditions and Hinglish", () => {
  const table = {
    "make a spear": "spear", "boil water": "drink:boil", "build a bed": "bed", "make a bed of leaves": "bed",
    "wear the jacket": "wear:jacket", "put on my hide coat": "wear:hidecoat", "put the hat on": "wear:hidecap", "take off my clothes": "strip:body",
    "take off the oilskin": "strip:oilskin", "sew a leaf cloak": "make:leafcloak", "make a hide cap": "make:hidecap",
    "fight the boar": "hunt:fight", "stalk a deer": "hunt:sneak", "hunt quietly": "hunt:sneak", "track a deer": "hunt", "run to the shelter": "goto:shelter", "sneak to the woods": "goto:forest",
    "roast the meat": "cook", "heal myself": "treat", "gather leaves": "forage",
    "fsh": null, "fihs": "fish", "chpo wood": "chop", "biuld a shelter": "shelter", "drnik water": "drink",
    "gather 6 wood": "chop:wood+6", "catch three more fish": "fish:fish+3", "collect 8 leaves": "forage:leaves+8", "get 2 hides": "hunt:hides+2",
    "fish until i have 3": "fish:fish=3", "chop wood till i have 10 wood": "chop:wood=10", "forage until i have 4 herbs": "forage:herbs=4",
    "gahter 6 wood": "chop:wood+6", "colect berries": "forage", "catch some fsih": "fish", "gather firewod": "chop", "go to the forset": "goto:forest",
    "fish untill i have 3": "fish:fish=3", "hunt quietyl": "hunt:sneak", "sleeep": "sleep", "wear the jakcet": "wear:jacket", "light a campfrie": "fire",
    "hunt, run if it charges": "hunt:flee", "hunt and fight if it charges": "hunt:fight", "hunt quietly, run if it charges then cook": "hunt:flee:sneak cook",
    "hunt, flee if the boar attacks": "hunt:flee", "run if it charges": null, "fish, run if it charges": null, "hunt, fight if it charges, run if it charges": null,
    "jungle jao": "goto:forest", "pani jao": "goto:water", "pahad chalo": "goto:hills", "chalo jungle tak": "goto:forest", "chupke shikar karo": "hunt:sneak",
    "get some sleep": "sleep", "turn in": "sleep", "stay put": "wait", "grab a bite": "eat", "cast a line": "fish", "scavenge for food": "forage",
    "tish": null, "good wood": null, "make fine": null, "gather fod": null,
    "machli pakdo aur khana pakao": "fish cook", "aag jalao phir so jao": "fire sleep", "pani ubalo": "drink:boil"
  };
  for (const [text, want] of Object.entries(table)) assert.equal(full(text), want, text);
});

test("still left to the AI: wrong items, absurd counts, ambiguity and chatter", () => {
  for (const t of ["gather 500 wood", "gather 0 wood", "fish until i have 3 wood", "sleep until i have 3", "make a jacket", "wear the coat", "wish", "run away",
    "sneak past the guard", "take off", "fight the shark", "sing until i have 3 fish"]) assert.equal(I.parse(t), null, t);
});

test("plans with quantities and clothes survive the sanitizer unchanged", () => {
  const world = Sv.genWorld(3);
  for (const t of ["gather 6 wood", "fight the boar", "wear the jacket and take off my clothes"]) assert.deepEqual(Sv.sanitizePlan(I.parse(t), world), I.parse(t), t);
});

test("a quantity repeats the act until the pack holds enough, and says when it falls short", () => {
  const world = Sv.genWorld(3), sure = () => 0.2, run = (t, inv = {}) => { const g = Sv.newGame(world); Object.assign(g.inv, inv); const r = Sv.runPlan(g, world, I.parse(t), sure); return { g, r }; };
  assert.ok(run("gather 6 wood", { wood: 1 }).g.inv.wood >= 7);
  const until = run("chop wood until i have 8", { wood: 3 }).g.inv.wood;
  assert.ok(until >= 8 && until < 10, "wood " + until);
  const done = run("chop wood until i have 2", { wood: 5 });
  assert.equal(done.g.time, 0); assert.match(done.r.events[0].msg, /already have 5 wood/);
  const short = run("catch 30 fish");
  assert.ok(short.g.inv.fish < 30); assert.match(short.r.events.at(-1).msg, /You stop with \d+ of 30 fish/);
});

test("delegation: camp work verbs parse as orders for one companion", () => {
  const names = ["Mara", "Ivo"];
  const act = text => I.parseProposal(text, names)?.proposal?.act;
  assert.equal(act("Mara, build a workbench"), "bench");
  assert.equal(act("ask Ivo to build a drying rack"), "rack");
  assert.equal(act("Mara, gather stones"), "gather");
  assert.equal(act("tell Ivo to gather wood"), "chop");
  assert.equal(act("Mara, dig clay"), "dig");
  assert.equal(act("Ivo, expand the tent"), "expand");
  assert.equal(act("Ivo, build a stone firepit"), "firepit");
  assert.equal(act("Mara, gather"), "forage", "the old plain verb is unchanged");
});

test("delegation: everyone gets the same proposal, shares stay one-to-one", () => {
  const names = ["Mara", "Ivo"];
  for (const text of ["everyone gather stones", "Everyone, gather stones!", "tell everyone to gather stones", "all of you, gather stones"]) {
    const r = I.parseProposal(text, names);
    assert.equal(r?.all, true, text);
    assert.equal(r.who, null);
    assert.deepEqual(r.proposal, { kind: "do", act: "gather", risk: 0.2, together: true }, text);
  }
  assert.equal(I.parseProposal("everyone follow me", names).proposal.stance, "follow");
  assert.equal(I.parseProposal("everyone give me food", names), null, "sharing is asked of one person");
  assert.equal(I.parseProposal("everyone sing", names), null, "not plain: the AI sorts it out");
  assert.equal(I.parseProposal("all fish are gone", names), null);
});
