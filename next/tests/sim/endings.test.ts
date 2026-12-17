// Drying/curing, mood/dreams, raft/rescue endings, bed,
// character creation and mutiny in the sim (S6-T1 part B).
// Deterministic: seeds/steps are searched in-test where a
// weather or ship day is needed, never assumed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { shipDay } from "../../src/rules/escape.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { weatherCodeAtStep } from "../../src/rules/weather.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { countOf } from "../../src/sim/inventory.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { endModel, escapeModel, moodModel } from "../../src/ui/escape-model.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0] as ActorState;
  actor.needs.hunger = 95; actor.needs.thirst = 95;
  actor.needs.warmth = 95; actor.needs.energy = 95;
  return actor;
}
function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) {
    if (i % 2000 === 1999) hero(state);
    events.push(...step(state, []));
  }
  return events;
}
function command(state: SimState, cmd: Command): SimEvent[] {
  const events = step(state, [cmd]);
  const actor = state.actors[0] as ActorState;
  let guard = 0;
  while (actor.action && guard++ < 8000) events.push(...step(state, []));
  return events;
}
const craft = (state: SimState, recipe: string): SimEvent[] =>
  command(state, { kind: "craft", actor: (state.actors[0] as ActorState).id, recipe });
function stand(state: SimState, kind: string, dx = 0, dy = 0): EntityState {
  const actor = hero(state);
  const entity = makeEntity(allocateId(state), kind, actor.x + dx, actor.y + dy);
  state.entities.push(entity);
  return entity;
}
function placeOn(state: SimState, code: string, nearWater = false): void {
  const actor = hero(state);
  for (let y = 1; y < state.world.height - 1; y++) {
    for (let x = 1; x < state.world.width - 1; x++) {
      if (state.world.tiles[y]?.[x] !== code) continue;
      if (nearWater && ![[0, 1], [0, -1], [1, 0], [-1, 0]].some(([a, b]) =>
        state.world.tiles[y + (b ?? 0)]?.[x + (a ?? 0)] === "W")) continue;
      actor.x = x + 0.5; actor.y = y + 0.5;
      return;
    }
  }
  throw new Error(`no ${code} tile`);
}
// A step (daytime) with the wanted weather for this seed.
function stepWithWeather(seed: number, codes: string[], fromDay = 3): number {
  for (let d = fromDay; d < fromDay + 90; d++) {
    for (let tick = 6; tick < 14; tick++) {
      const s = (d - 1) * STEPS_PER_DAY + tick * STEPS_PER_OLD_TICK;
      if (codes.includes(weatherCodeAtStep(seed, s))) return s;
    }
  }
  throw new Error("no such weather");
}
function shipStep(seed: number, codes: string[] = []): number {
  for (let d = 3; d < 120; d++) {
    if (!shipDay(seed, d)) continue;
    for (let tick = 6; tick < 14; tick++) {
      const s = (d - 1) * STEPS_PER_DAY + tick * STEPS_PER_OLD_TICK;
      if (!codes.length || codes.includes(weatherCodeAtStep(seed, s))) return s;
    }
  }
  throw new Error("no ship day");
}
function crew(state: SimState, n = 2): ActorState[] {
  const h = hero(state);
  for (let i = 0; i < n; i++) {
    step(state, [{ kind: "recruit", actor: h.id, candidate: i }]);
  }
  for (const a of state.actors) { a.x = h.x; a.y = h.y; }
  return state.actors.slice(1);
}

test("signal: unseen without a ship, seen on a ship day, lone rescue ends", () => {
  const state = createState(15);
  const actor = hero(state);
  placeOn(state, "R");
  actor.inv.wood = 40;
  // A dry, shipless day first.
  state.step = stepWithWeather(state.seed, ["clear", "calm", "overcast", "heat", "cold", "fog"]);
  while (shipDay(state.seed, Math.floor(state.step / STEPS_PER_DAY) + 1)) {
    state.step += STEPS_PER_DAY;
  }
  craft(state, "signal");
  assert.equal(state.escape.signalDays.length, 0, "no ship, not seen");
  assert.ok(actor.effects.some((e) => e.kind === "hopeful"));
  state.escape.signalDays = [1, 2];
  state.step = shipStep(state.seed, ["clear", "calm", "overcast", "heat", "cold", "fog"]);
  for (const e of state.entities) if (e.kind === "campfire") e.lit = false;
  actor.inv.wood = 40;
  const events = craft(state, "signal");
  assert.ok(state.escape.over, "third seen signal rescues a lone hero");
  assert.equal(state.escape.ending?.via, "signal");
  assert.ok(events.some((e) => e.type === "gameOver"));
  assert.ok(endModel(state));
  const frozen = hashState(state);
  run(state, 100);
  assert.equal(hashState(state), frozen, "world freezes after ending");
});

test("mirror: flash counts on a ship day in clear daylight", () => {
  const state = createState(16);
  const actor = hero(state);
  placeOn(state, "R");
  actor.inv.mirror = 1;
  let seen = false;
  for (let tries = 0; tries < 12 && !seen; tries++) {
    state.step = shipStep(state.seed, ["clear", "calm", "heat"]) +
      tries * STEPS_PER_DAY * 7;
    // Keep searching forward for ship+clear if the jump broke it.
    let guard = 0;
    while ((!shipDay(state.seed, Math.floor(state.step / STEPS_PER_DAY) + 1) ||
      !["clear", "calm", "heat"].includes(weatherCodeAtStep(state.seed, state.step))) &&
      guard++ < 400) state.step += STEPS_PER_OLD_TICK;
    state.escape.mirrorDay = 0;
    craft(state, "flash");
    seen = state.escape.signalDays.length > 0;
  }
  assert.ok(seen, "a flash is eventually seen");
});

test("rescue boat: party window, hero boards and leaves one behind", () => {
  const state = createState(17);
  const actor = hero(state);
  const [a, b] = crew(state) as [ActorState, ActorState];
  placeOn(state, "R");
  for (const p of state.actors) { p.x = actor.x; p.y = actor.y; }
  actor.inv.wood = 20;
  state.escape.signalDays = [1, 2];
  state.step = shipStep(state.seed, ["clear", "calm", "overcast", "heat", "cold", "fog"]);
  craft(state, "signal");
  assert.ok(state.escape.rescue, "boat window opens for a party");
  assert.ok(!state.escape.over);
  const room = state.escape.rescue?.room ?? 0;
  assert.ok(room >= 2 && room <= 3);
  const model = escapeModel(state);
  assert.equal(model.boat?.candidates.length, 3);
  const boarded = room >= 3 ? [actor.id, a.id, b.id] : [actor.id, a.id];
  step(state, [{ kind: "boardRescue", actor: actor.id, boarded }]);
  assert.ok(state.escape.over, "hero aboard ends the tale");
  assert.equal(state.escape.ending?.boarded.length, boarded.length);
  if (room < 3) assert.ok(state.escape.ending?.left.includes(b.name));
});

test("rescue boat: hero stays, companions rescued, wave-off resets", () => {
  const state = createState(18);
  const actor = hero(state);
  const [a] = crew(state, 1) as [ActorState];
  placeOn(state, "R");
  a.x = actor.x; a.y = actor.y;
  state.escape.signalDays = [1, 2];
  state.escape.rescue = { untilStep: state.step + 9000, room: 1,
    x: actor.x, y: actor.y, via: "signal" };
  step(state, [{ kind: "boardRescue", actor: actor.id, boarded: [a.id] }]);
  assert.equal(a.fate, "rescued");
  assert.ok(!state.escape.over, "hero stays, tale continues");
  assert.equal(state.escape.signalDays.length, 2);
  state.escape.rescue = { untilStep: state.step + 9000, room: 1,
    x: actor.x, y: actor.y, via: "flash" };
  step(state, [{ kind: "dismissRescue", actor: actor.id }]);
  assert.equal(state.escape.rescue, null);
  assert.equal(state.escape.signalDays.length, 2);
});

test("raft: assemble, enlarge, mend", () => {
  const state = createState(19);
  const actor = hero(state);
  placeOn(state, "S", true);
  actor.inv.raftpart = 6; actor.inv.rope = 2;
  craft(state, "raft");
  const raft = state.entities.find((e) => e.kind === "raft");
  assert.ok(raft && raft.size === 1 && raft.hull === 100);
  craft(state, "enlarge");
  assert.equal(raft.size, 2);
  raft.hull = 55;
  craft(state, "raft");
  assert.equal(raft.hull, 100, "mend restores hull");
});

function raftReady(seed: number): { state: SimState; actor: ActorState; raft: EntityState } {
  const state = createState(seed);
  const actor = hero(state);
  placeOn(state, "S", true);
  const raft = stand(state, "raft", 1, 0);
  raft.hull = 100; raft.size = 2;
  actor.inv.dried = 4; actor.water.clean = 4;
  state.step = stepWithWeather(seed, ["calm", "clear"]);
  return { state, actor, raft };
}

test("raft launch: success ends rescued, supplies spent", () => {
  for (let seed = 20; seed < 60; seed++) {
    const { state, actor } = raftReady(seed);
    const events = command(state,
      { kind: "launchRaft", actor: actor.id, boarded: [actor.id], supplies: 4 });
    if (!state.escape.over) continue;
    assert.equal(state.escape.ending?.via, "raft");
    assert.equal(countOf(actor, "dried"), 0, "supplies spent");
    assert.ok(events.some((e) => e.type === "gameOver"));
    return;
  }
  assert.fail("no successful voyage in seed range");
});

test("raft launch: failure washes back hurt or loses at sea", () => {
  for (let seed = 20; seed < 80; seed++) {
    const { state, actor, raft } = raftReady(seed);
    state.step = stepWithWeather(seed, ["storm", "thunder", "rain"]);
    raft.hull = 40;
    command(state, { kind: "launchRaft", actor: actor.id, boarded: [actor.id] });
    if (state.escape.over && state.escape.ending?.via === "raft") continue;
    if (actor.dead) {
      assert.equal(actor.deathCause, "lost at sea");
      assert.ok(state.escape.over);
    } else {
      assert.ok(actor.wet > 90, `washed back soaked (${actor.wet})`);
      assert.ok(actor.injury >= 1);
    }
    return;
  }
  assert.fail("no failed voyage in seed range");
});

test("raft launch: ambiguous boarding and consent refusal cost nothing", () => {
  const state = createState(21);
  const actor = hero(state);
  const [a, b] = crew(state) as [ActorState, ActorState];
  placeOn(state, "S", true);
  const raft = stand(state, "raft", 1, 0);
  raft.size = 1; // room for two of three
  for (const p of state.actors) { p.x = actor.x; p.y = actor.y; }
  const refused = step(state, [{ kind: "launchRaft", actor: actor.id }]);
  assert.ok(refused.some((e) => e.type === "commandRejected" &&
    /room for 2 of 3/.test(e.reason)), "must choose who boards");
  // A devoted-but-aggrieved companion in a storm refuses.
  state.step = stepWithWeather(state.seed, ["storm", "thunder"]);
  a.rel.grievance = 90; a.rel.bond = 5; a.mood = 5;
  a.traits = ["cautious", "stubborn", "proud"];
  actor.inv.dried = 2;
  const before = countOf(actor, "dried");
  let sawRefusal = false;
  for (let i = 0; i < 6 && !sawRefusal; i++) {
    const events = step(state, [{ kind: "launchRaft", actor: actor.id,
      boarded: [actor.id, a.id] }]);
    sawRefusal = events.some((e) => e.type === "commandRejected" &&
      /refuses to sail/.test(e.reason));
    if (!sawRefusal) { state.step += 1; actor.action = null; actor.order = null; }
  }
  assert.ok(sawRefusal, "consent can refuse a foul sea");
  assert.equal(countOf(actor, "dried"), before, "refusal spends no supplies");
  void b;
});

test("death ending when nobody is left; promotion when a companion remains", () => {
  const lone = createState(22);
  const actor = hero(lone);
  actor.needs.hp = 0.001;
  actor.needs.thirst = 0; actor.needs.hunger = 0; actor.needs.warmth = 0;
  run(lone, 4000);
  assert.ok(actor.dead);
  assert.ok(lone.escape.over);
  assert.equal(lone.escape.ending?.via, "death");

  const state = createState(23);
  const h = hero(state);
  const [a] = crew(state, 1) as [ActorState];
  h.needs.hp = 0.001;
  h.needs.thirst = 0; h.needs.hunger = 0; h.needs.warmth = 0;
  a.needs.hunger = 95; a.needs.thirst = 95; a.needs.warmth = 95;
  run(state, 4000);
  assert.ok(h.dead);
  assert.ok(!state.escape.over, "companion carries on");
  assert.equal(state.actors[0]?.id, a.id, "promoted to hero");
});

test("character creation applies at new game and refuses late/overspent", () => {
  const sheet = {
    name: "Jo", age: 41, background: "hunter", traits: ["loyal"],
    stats: { int: 3, intuition: 4, strength: 3, endurance: 4, dex: 3, will: 3 },
  };
  // loyal + two stat steps up = overspent.
  const badState = createState(24);
  const badActor = hero(badState);
  const bad = step(badState, [{ kind: "createCharacter", actor: badActor.id, sheet }]);
  assert.ok(bad.some((e) => e.type === "commandRejected"));
  const state = createState(24);
  const actor = hero(state);
  step(state, [{ kind: "createCharacter", actor: actor.id,
    sheet: { ...sheet, traits: [] } }]);
  assert.equal(actor.name, "Jo");
  assert.equal(actor.background, "hunter");
  assert.ok((actor.skillXp.hunting ?? 0) > 0, "background XP");
  assert.ok(actor.needs.maxHp > 20, "endurance raises max HP");
  run(state, 5);
  const late = step(state, [{ kind: "createCharacter", actor: actor.id,
    sheet: { ...sheet, traits: [], name: "Late" } }]);
  assert.ok(late.some((e) => e.type === "commandRejected"));
  assert.equal(actor.name, "Jo");
});

test("mutiny: threshold, let-go with supporters, takeover", () => {
  const state = createState(25);
  const actor = hero(state);
  const [a, b] = crew(state) as [ActorState, ActorState];
  state.conduct.score = 5;
  for (const c of [a, b]) {
    c.rel.grievance = 80; c.rel.bond = 10; c.mood = 5;
    c.needs.hunger = 5; c.needs.thirst = 5; c.needs.warmth = 5;
  }
  state.step = STEPS_PER_DAY;
  run(state, 1);
  assert.equal(state.crisis?.kind, "mutiny", "warning starts");
  step(state, [{ kind: "crisis", actor: actor.id, choice: "letGo" }]);
  assert.equal(a.fate === "deserted" || b.fate === "deserted", true);
  assert.ok(state.actors.filter((x) => x.fate === "deserted").length >= 2,
    "mutineer and supporter go together");
});

test("mutiny: an ignored warning with supporters hands the party to the mutineer", () => {
  const state = createState(25);
  const actor = hero(state);
  const [a, b] = crew(state) as [ActorState, ActorState];
  state.conduct.score = 5;
  for (const c of [a, b]) {
    c.rel.grievance = 80; c.rel.bond = 10; c.mood = 5;
    c.needs.hunger = 5; c.needs.thirst = 5; c.needs.warmth = 5;
  }
  state.step = STEPS_PER_DAY;
  run(state, 1);
  assert.ok(state.crisis && state.crisis.kind === "mutiny", "warning starts");
  const mutineerId = state.crisis.actorId;
  state.crisis.untilStep = state.step;
  const events = step(state, []);
  assert.ok(events.some((e) => e.type === "tookOver"));
  assert.equal(state.actors[0]?.id, mutineerId, "mutineer is now the hero");
  assert.equal(state.actors[0]?.kind, "hero");
  assert.equal(actor.kind, "companion", "old hero is demoted");
  assert.equal(state.conduct.score, 50, "conduct resets");
  assert.equal(state.ration, "equal");
});

test("save round-trip keeps escape, effects, drying and raft; old save backfills", () => {
  const { state, actor, raft } = raftReady(26);
  const rack = stand(state, "rack", -1, 0);
  rack.drying.push({ kind: "meat", count: 2, doneStep: state.step + 5000 });
  actor.effects = [{ kind: "hopeful", untilStep: state.step + 5000 }];
  state.escape.signalDays = [3];
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.escape.signalDays[0], 3);
    assert.ok(loaded.state.entities.some((e) => e.kind === "raft" && e.size === 2));
    assert.ok(loaded.state.entities.some((e) => e.kind === "rack" && e.drying.length === 1));
    assert.ok(loaded.state.actors[0]?.effects.some((e) => e.kind === "hopeful"));
    assert.equal(hashState(loaded.state), hashState(state));
  }
  void raft;
  // Old save: strip the new fields, standing hut backfills silently.
  const old = JSON.parse(serializeSave(state)) as { state: Record<string, unknown> };
  delete old.state.escape;
  const actors = old.state.actors as Record<string, unknown>[];
  for (const a of actors) { delete a.effects; delete a.meals; delete a.lastRest; }
  const back = parseSave(JSON.stringify(old));
  assert.ok(back.ok);
  if (back.ok) {
    assert.ok(back.state.escape.milestones.some((m) => m.kind === "raft"),
      "standing raft milestone backfilled");
    run(back.state, STEPS_PER_OLD_TICK + 2);
  }
});

test("determinism: same seed and commands, same hash through an ending", () => {
  const play = (): number => {
    const { state, actor } = raftReady(27);
    command(state, { kind: "launchRaft", actor: actor.id, boarded: [actor.id] });
    run(state, 500);
    return hashState(state);
  };
  assert.equal(play(), play());
});

test("craft model lists the new work with refusals", () => {
  const state = createState(28);
  const actor = hero(state);
  const rows = craftModel(state, actor);
  for (const recipe of ["bed", "dry", "collect", "salt", "cure",
    "signal", "flash", "raft", "enlarge"]) {
    assert.ok(rows.some((r) => r.recipe === recipe), recipe);
  }
});
