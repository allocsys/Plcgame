// Colony C-2 sim: task list priorities, stock targets,
// glyphs, pinned overrides, refusals, old saves. No UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addColonyTask, colonyRows, pinColonyOrder, pullColonyJob,
  setStockTarget, startColony,
} from "../../src/sim/colony.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function fresh(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  return { state, hero, mate };
}

test("pre-boot raw state: unbegun colony, no pull", () => {
  const { state, hero } = fresh();
  assert.equal(state.colony.cap, 6);
  assert.equal(state.colony.firstDay, undefined);
  assert.equal(pullColonyJob(state, hero), null);
  assert.deepEqual(colonyRows(state), []);
  for (let n = 0; n < 300; n++) step(state, []);
  assert.equal(hero.task, null, "unbegun host never self-assigns");
});

test("colonists pull by priority; reordering changes the pull", () => {
  const { state, mate } = fresh();
  startColony(state);
  addColonyTask(state, "chop", 1);
  const gather = addColonyTask(state, "gather", 5);
  assert.equal(pullColonyJob(state, mate)?.act, "gather");
  gather.priority = 0;
  mate.task = null;
  assert.equal(pullColonyJob(state, mate)?.act, "chop");
});

test("stock target met: glyph done, nobody pulls it", () => {
  const { state, hero, mate } = fresh();
  startColony(state);
  const row = setStockTarget(state, "chop", "wood", 2);
  hero.inv.wood = 3;
  assert.equal(colonyRows(state)[0]?.glyph, "✓");
  assert.equal(pullColonyJob(state, mate), null);
  hero.inv.wood = 0;
  assert.equal(colonyRows(state)[0]?.glyph, "…");
  assert.equal(pullColonyJob(state, mate)?.act, "chop");
  assert.equal(row.claimedBy, mate.id);
});

test("blocked row: glyph ! with a reason", () => {
  const { state } = fresh();
  startColony(state);
  addColonyTask(state, "stoke", 5); // no lit fire, no wood
  const row = colonyRows(state)[0];
  assert.equal(row?.glyph, "!");
  assert.ok(row && row.reason.length > 0);
});

test("pinned override beats the list, only for its person", () => {
  const { state, hero, mate } = fresh();
  startColony(state);
  addColonyTask(state, "gather", 9);
  pinColonyOrder(state, mate.id, "chop");
  assert.equal(pullColonyJob(state, mate)?.act, "chop");
  assert.equal(pullColonyJob(state, hero)?.act, "gather");
});

test("refusal recorded with reason; next colonist still pulls", () => {
  const { state, hero, mate } = fresh();
  startColony(state);
  const row = addColonyTask(state, "chop", 5);
  mate.mood = 10;
  assert.equal(pullColonyJob(state, mate), null);
  assert.equal(row.refusals[0]?.actor, mate.id);
  assert.match(row.refusals[0]?.reason ?? "", /spirits/);
  assert.equal(pullColonyJob(state, hero)?.act, "chop");
});

test("colony on: host self-serves and pulls list work in step", () => {
  const { state, hero } = fresh();
  startColony(state);
  addColonyTask(state, "chop", 5);
  hero.decideStep = 0;
  for (let n = 0; n < 400 && hero.task?.act !== "chop"; n++) step(state, []);
  assert.equal(hero.task?.act, "chop");
  assert.equal(hero.task?.reason, "from the task list");
});

test("cap 6: the seventh person never pulls", () => {
  const { state, hero } = fresh();
  startColony(state);
  addColonyTask(state, "chop", 5);
  let seventh = hero;
  for (let i = 0; i < 5; i++) {
    seventh = makeActor(allocateId(state), null, "companion",
      hero.x + i, hero.y + 2, 1.9, `P${i}`);
    seventh.stance = "work";
    state.actors.push(seventh);
  }
  assert.equal(state.actors.length, 7);
  assert.equal(pullColonyJob(state, seventh), null);
});

test("old save without colony migrates; colony round-trips", () => {
  const { state } = fresh();
  const raw = JSON.parse(serializeSave(state)) as { state: Record<string, unknown> };
  delete raw.state.colony;
  const old = parseSave(JSON.stringify(raw));
  assert.ok(old.ok);
  if (old.ok) assert.equal(old.state.colony.hostId, old.state.actors[0]?.id);
  startColony(state);
  setStockTarget(state, "chop", "wood", 8);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.colony.targets.wood, 8);
    assert.equal(loaded.state.colony.tasks[0]?.stockTarget, 8);
  }
});
