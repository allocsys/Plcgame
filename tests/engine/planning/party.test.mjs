import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Hud from "../../../engine/story/hud.js";
import Intent from "../../../engine/planning/intent.js";

// Forest north, grass camp, water south. Start (2,2) on grass by the trees.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = (mara = {}, ivo = null) => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "fisher", ...mara }, ...(ivo ? [{ name: "Ivo", bg: "hunter", ...ivo }] : [])]);
const run = (g, steps, rng = S.seeded(5)) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const msgs = r => r.events.flatMap(e => [e.msg, ...e.notes]).join("\n");

test("stances: dialogue proposals set stance and orders on accept", () => {
  const g = party();
  const parsed = Intent.parseProposal("Mara, guard the camp", ["Mara"]);
  assert.deepEqual(parsed.proposal, { kind: "stance", stance: "guard", risk: 0.1 });
  const answer = S.persuade(g, g.actors[1], S.makeProposal("stance", { stance: "guard" }), () => 0);
  assert.equal(answer.outcome, "accept");
  assert.equal(g.actors[1].stance, "guard", "accept applies the stance");
  S.persuade(g, g.actors[1], S.makeProposal("do", { act: "fish" }), () => 0);
  assert.equal(g.actors[1].order.act, "fish", "an accepted order waits for the planner");
  S.persuade(g, g.actors[1], S.makeProposal("rest"), () => 0);
  assert.equal(g.actors[1].stance, "guard");
  assert.equal(g.actors[1].order.kind, "rest");
  S.persuade(g, g.actors[1], S.makeProposal("split"), () => 0);
  assert.equal(g.actors[1].stance, "work", "split up means work on their own");
});

test("follow: stays near the hero and mirrors the hero's plan on another tile", () => {
  const g = party();
  g.actors[1].stance = "follow";
  g.actors[1].x = 8; g.actors[1].y = 2; // left behind: she walks back
  const r = run(g, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }]);
  assert.ok(Math.abs(g.actors[1].x - g.x) + Math.abs(g.actors[1].y - g.y) <= 3,
    "follow closes the gap: " + g.actors[1].x + "," + g.actors[1].y);
  assert.match(msgs(r), /Mara: walking — following Hero/);
  const h = party();
  h.actors[1].stance = "follow";
  run(h, [{ act: "chop" }]);
  assert.ok(h.actors[1].inv.wood > 0 || h.actors[1].task?.act === "chop",
    "mirroring: Mara chops too, claimed on her own tile");
  assert.notEqual(h.actors[1].task?.claim, "chop:" + h.x + "," + h.y, "never the hero's claimed tile");
});

test("work: own planner tasks, reports in the log, visible task in HUD data", () => {
  const g = party();
  g.actors[1].stance = "work";
  g.actors[1].hunger = 30; // hungry fisher fishes
  const r = run(g, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }]);
  assert.match(msgs(r), /Mara: fishing — hungry/, "name-prefixed task + reason");
  const hud = Hud.party(g);
  assert.equal(hud.actors[1].stance, "work");
  assert.ok(hud.actors[1].task?.label.includes("—"), "HUD data carries task and reason: " + JSON.stringify(hud.actors[1].task));
  assert.ok(hud.actors[0].task, "the hero's current task is exposed too");
});

test("guard/rest: keeps camp, stokes the fire, sleeps to heal", () => {
  const g = party();
  g.actors[1].stance = "guard";
  g.shelters = ["2,2"]; g.fires = [{ x: 2, y: 2, until: 4 }]; // burning low
  g.actors[1].inv.wood = 3;
  const r = run(g, [{ act: "wait" }, { act: "wait" }]);
  assert.match(msgs(r), /Mara: tending the fire/);
  assert.ok(g.fires[0].until > 4, "the guard stoked the camp fire");
  assert.ok(Math.abs(g.actors[1].x - 2) + Math.abs(g.actors[1].y - 2) <= 3, "and stayed at camp");
  const hurt = party();
  hurt.actors[1].stance = "guard"; hurt.actors[1].injury = 1; hurt.actors[1].energy = 50;
  hurt.shelters = ["2,2"]; hurt.fires = [{ x: 2, y: 2, until: 99 }];
  const energy0 = hurt.actors[1].energy;
  run(hurt, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }]);
  assert.ok(hurt.actors[1].energy > energy0, "guard/rest sleeps in sleep mode, not the hero's mode");
});

test("companions act in the world: eat, drink, build, sleep by their own needs", () => {
  const g = party();
  g.actors[1].stance = "work";
  g.actors[1].hunger = 25; g.actors[1].inv.cooked = 1;
  g.actors[1].thirst = 25;
  run(g, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }]);
  assert.ok(g.actors[1].hunger > 25, "she ate from her own pack");
  assert.ok(g.actors[1].thirst > 25, "and drank");
  const builder = party({ bg: "survivalist" });
  builder.actors[1].stance = "work";
  builder.time = 13; // dusk coming, no shelter, wood in hand
  builder.actors[1].inv.wood = 8;
  run(builder, Array.from({ length: 6 }, () => ({ act: "wait" })), S.seeded(9));
  assert.ok(builder.shelters.length >= 1, "a work companion builds the camp shelter: " + builder.shelters);
});

test("coordination: two actors wanting one job — skill, then need, then id", () => {
  const job = (skill, need) => [{ act: "fish", claim: "fish:1,3", skill, need },
    { act: "forage", claim: "forage:2,2", skill: 0, need }];
  // Skill wins even against greater need.
  let got = S.resolveClaims([{ actor: { id: 1 }, candidates: job(4, 60) },
    { actor: { id: 2 }, candidates: job(1, 20) }]);
  assert.equal(got.get(1).act, "fish"); assert.equal(got.get(2).act, "forage", "loser takes the next job, never waits");
  // Equal skill: the worse-off need wins.
  got = S.resolveClaims([{ actor: { id: 1 }, candidates: job(2, 60) },
    { actor: { id: 2 }, candidates: job(2, 20) }]);
  assert.equal(got.get(2).act, "fish");
  // Equal skill and need: lower id.
  got = S.resolveClaims([{ actor: { id: 2 }, candidates: job(2, 40) },
    { actor: { id: 1 }, candidates: job(2, 40) }]);
  assert.equal(got.get(1).act, "fish");
});

test("coordination: mutual-wait deadlock cannot happen; claims expire", () => {
  // Each wants the other's claimed job first: both fall through to their own.
  const got = S.resolveClaims([
    { actor: { id: 1 }, candidates: [{ act: "fish", claim: "fish:1,3", skill: 1, need: 50 },
      { act: "chop", claim: "chop:2,1", skill: 1, need: 50 }] },
    { actor: { id: 2 }, candidates: [{ act: "chop", claim: "chop:2,1", skill: 1, need: 50 },
      { act: "fish", claim: "fish:1,3", skill: 1, need: 50 }] }]);
  assert.equal(got.size, 2, "both assigned, nobody waits on the other");
  assert.notEqual(got.get(1).claim, got.get(2).claim);
  // A claim older than a turn blocks nobody.
  const g = party({}, {});
  g.time = 100;
  g.actors[1].task = { act: "fish", claim: "fish:1,3", at: 100 - S.CLAIM_TTL - 1, until: 200 };
  assert.equal(S.freshClaims(g).has("fish:1,3"), false, "stale claim ignored");
  g.actors[1].task.at = 99;
  assert.equal(S.freshClaims(g).get("fish:1,3"), 1, "fresh claim honoured");
});

test("coordination in play: two workers never strip one spot", () => {
  const g = party({}, {});
  g.actors[1].stance = "work"; g.actors[2].stance = "work";
  g.actors[1].hunger = 30; g.actors[2].hunger = 30;
  run(g, [{ act: "wait" }]);
  const claims = g.actors.slice(1).map(a => a.task?.claim).filter(Boolean);
  assert.equal(new Set(claims).size, claims.length, "distinct claims: " + claims.join(", "));
});

test("interrupts: a pressing need drops labour; deterministic apart", () => {
  const make = () => {
    const g = party();
    g.actors[1].stance = "work"; g.actors[1].x = 9; g.actors[1].y = 1; // apart, in the forest
    g.actors[1].task = { act: "chop", reason: "wood", claim: "chop:9,1", x: 9, y: 1, phase: "work",
      left: 3, wait: 0, at: 0, until: 24, ordered: false, helpId: null, item: null };
    g.actors[1].thirst = 20;
    return g;
  };
  const a = make(), b = make();
  const ra = run(a, [{ act: "wait" }, { act: "wait" }], S.seeded(11));
  run(b, [{ act: "wait" }, { act: "wait" }], S.seeded(11));
  assert.match(msgs(ra), /Mara: drinking — thirsty/, "thirst interrupts chopping");
  assert.deepEqual(JSON.parse(JSON.stringify(a.actors)), JSON.parse(JSON.stringify(b.actors)),
    "same seed, same party, wherever they stand");
  assert.equal(a.time, b.time);
});

test("predator exposure is per actor position", () => {
  const g = party();
  g.time = 5 * 24 + 18; // night, day 6
  g.fires = [{ x: 2, y: 2, until: g.time + 30 }];
  g.actors[1].stance = "work"; g.actors[1].x = 9; g.actors[1].y = 0; // alone in the forest
  g.predators = { sign: 3, met: true, last: null };
  assert.equal(S.predatorRisk(g, world), 0, "hero by the fire is safe");
  assert.ok(S.predatorRisk(S.actorView(g, 1), world) > 0, "companion in the forest is exposed");
  const notes = S.tick(g, "work", () => 0, world);
  assert.ok(notes.some(n => n.startsWith("Mara:") && /predator|eyes|dark/i.test(n)),
    "the encounter finds her, not the hero: " + notes.join(" | "));
});

test("hooks: search arrival, storm-morning arrival, exposure cadence", () => {
  // Searching the wreck may turn up a survivor (seeded roll 0 always lands).
  const g = S.newGame(world, { name: "Hero" });
  const wreck = S.siteOf(world, "wreck");
  g.x = wreck.x; g.y = wreck.y;
  const ev = S.doAct(g, world, "search", () => 0);
  assert.ok(ev.ok, ev.msg);
  assert.ok(g.newcomer && g.newcomer.kind === "wreck", "arrival hook fired on search");
  // Storm morning: find a seed/day where yesterday stormed and the derived
  // morning roll lands, then tick across the boundary.
  let found = null;
  for (let seed = 1; seed < 400 && !found; seed++) for (let day = 2; day < 30; day++)
    if (["storm", "thunder"].includes(S.weatherOfDay(seed, day - 1))
      && S.seeded(((seed * 2654435761 + day * 40503) >>> 0))() < S.ARRIVALS.ashore.chance)
      { found = { seed, day }; break; }
  assert.ok(found, "a storm-morning seed exists");
  const stormWorld = { ...world, seed: found.seed };
  const h = S.newGame(stormWorld, { name: "Hero" });
  h.time = (found.day - 1) * 24 - 1; // tick crosses into the storm morning
  const notes = S.tick(h, "work", () => 0.99, stormWorld);
  assert.ok(h.newcomer?.kind === "ashore", "castaway washed ashore: " + notes.join(" | "));
  // Exposure: masked conduct is checked at the day boundary.
  const p = party();
  p.conduct = { score: 30, masked: 30, exposures: 0 };
  p.time = 23;
  const pnotes = S.tick(p, "work", () => 0, world);
  assert.equal(p.conduct.exposures, 1);
  assert.ok(pnotes.some(n => /mask slips/.test(n)), pnotes.join(" | "));
});

test("relation hooks: ordered plan worked/failed, help, rationed shared meal", () => {
  const g = party();
  const bond0 = g.actors[1].rel.bond;
  S.persuade(g, g.actors[1], S.makeProposal("do", { act: "chop" }), () => 0);
  run(g, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }], S.seeded(3));
  assert.ok(g.actors[1].rel.bond > bond0, "a plan that worked adds bond");
  // Help the worst-off: Mara carries cooked food to a starving hero.
  const h = party();
  h.actors[1].stance = "work"; h.actors[1].inv.cooked = 2; h.hunger = 20;
  const r = run(h, [{ act: "wait" }, { act: "wait" }]);
  assert.match(msgs(r), /Mara: helping — Hero is worst off/);
  assert.ok(h.inv.cooked >= 1, "food actually moved to the hero");
  // Shared meal: ration shareOut moves surplus portions to companions.
  const m = party();
  m.inv.cooked = 3; m.hunger = 60;
  const ev = S.doAct(m, world, "eat", () => 0.99, { item: "cooked" });
  assert.ok(ev.ok, ev.msg);
  assert.ok(m.actors[1].inv.cooked >= 1, "her share of the meal is in her pack");
  assert.ok(ev.notes.some(n => /takes their share/.test(n)), ev.notes.join(" | "));
});

test("companions start in work stance; a saved stance is kept", () => {
  const g = party();
  assert.equal(g.actors[1].stance, "work");
  g.actors[1].stance = "guard";
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(back.actors[1].stance, "guard");
});

test("old saves default stance, campSense, task and order; junk is cleaned", () => {
  const g = party();
  const raw = JSON.parse(JSON.stringify(g));
  for (const a of raw.actors) { delete a.stance; delete a.campSense; delete a.task; delete a.order; }
  const back = S.cleanState(raw, world);
  assert.equal(back.actors[1].stance, "follow");
  assert.equal(back.actors[1].campSense, 0);
  assert.equal(back.actors[1].task, null);
  assert.equal(back.actors[1].order, null);
  const junk = JSON.parse(JSON.stringify(g));
  junk.actors[1].stance = "mutiny"; junk.actors[1].campSense = 9999;
  junk.actors[1].task = { act: "launch", left: -5 }; junk.actors[1].order = { kind: "steal" };
  const cleaned = S.cleanState(junk, world);
  assert.equal(cleaned.actors[1].stance, "follow");
  assert.equal(cleaned.actors[1].campSense, 100);
  assert.equal(cleaned.actors[1].task, null, "a companion task is never a launch order");
  assert.equal(cleaned.actors[1].order, null);
  // A live task survives a round trip.
  g.actors[1].stance = "work";
  g.actors[1].task = { act: "fish", reason: "hungry", claim: "fish:2,3", x: 2, y: 3, phase: "work",
    left: 2, wait: 0, at: 0, until: 12, ordered: false, helpId: null, item: null };
  const rt = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(rt.actors[1].task.act, "fish");
  assert.equal(rt.actors[1].stance, "work");
});

test("relation hooks: failed plan, rescue, share and go orders; caution acts sooner", () => {
  // A plan that fails costs bond (hunting with no spear).
  const g = party();
  const bond0 = g.actors[1].rel.bond;
  S.persuade(g, g.actors[1], S.makeProposal("do", { act: "hunt" }), () => 0);
  run(g, Array.from({ length: 5 }, () => ({ act: "wait" })), S.seeded(3));
  assert.ok(g.actors[1].rel.bond < bond0, "planFailed landed");
  // Rescue: medicine carried to a badly hurt hero.
  const h = party();
  h.actors[1].stance = "work"; h.actors[1].inv.medicine = 1; h.injury = 2;
  const hb = h.actors[1].rel.bond;
  run(h, [{ act: "wait" }, { act: "wait" }], S.seeded(3));
  assert.equal(h.inv.medicine, 1, "medicine moved to the hero");
  assert.ok(h.actors[1].rel.bond > hb + 5, "rescue is remembered");
  // Share and go orders are carried out by the planner.
  const m = party();
  m.actors[1].inv.cooked = 2;
  S.persuade(m, m.actors[1], S.makeProposal("share", { item: "cooked" }), () => 0);
  run(m, [{ act: "wait" }, { act: "wait" }], S.seeded(3));
  assert.equal(m.inv.cooked, 1); assert.equal(m.actors[1].inv.cooked, 1);
  const v = party();
  v.actors[1].stance = "follow";
  S.persuade(v, v.actors[1], S.makeProposal("go", { to: "forest" }), () => 0);
  run(v, Array.from({ length: 4 }, () => ({ act: "wait" })), S.seeded(3));
  assert.ok(v.actors[1].y <= 1, "she walked to the forest: " + v.actors[1].x + "," + v.actors[1].y);
  // Caution moves the need line: the cautious actor treats thirst as urgent
  // sooner than the reckless one.
  const c = party();
  c.actors[1].stance = "work"; c.actors[1].thirst = 50;
  c.actors[1].char = { ...c.actors[1].char, traits: ["cautious"] };
  const cautious = S.candidatesFor(c, c.actors[1], world).find(x => x.act === "drink").score;
  c.actors[1].char = { ...c.actors[1].char, traits: ["reckless"] };
  const reckless = S.candidatesFor(c, c.actors[1], world).find(x => x.act === "drink").score;
  assert.ok(cautious > reckless, `cautious ${cautious} > reckless ${reckless}`);
});
