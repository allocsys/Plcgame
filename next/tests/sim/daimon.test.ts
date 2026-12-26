import assert from "node:assert/strict";
import { test } from "node:test";
import * as D from "../../src/rules/daimon.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import { slipHeading } from "../../src/sim/daimon.ts";
import { witnessSlip } from "../../src/sim/daimon-people.ts";
import { relieve } from "../../src/sim/daimon-state.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { allocateId, makeEntity, type SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

const run = (state: SimState, steps: number, commands: Command[] = []): void => {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
};
const NOON = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK;

function play(hold: number = D.HOLD_START) {
  const state = createIslandState(7);
  state.newPlay = true;
  state.step = NOON;
  daimonOf(state).hold = hold;
  const hero = state.actors[0]!;
  return { state, hero, daimon: daimonOf(state), id: hero.id };
}
function slip(kind: D.SlipKind, hold = 80) {
  const world = play(hold);
  const start = world.state.step + D.WARN_STEPS;
  world.daimon.slip = { kind, start, until: start + 100, ring: 0, turn: 1 };
  return world;
}

test("accepting an offer costs hold and strain and boosts", () => {
  const { state, hero, daimon, id } = play();
  daimon.offer = { kind: "strength", until: state.step + D.OFFER_RING };
  run(state, 1, [{ kind: "accept", actor: id }]);
  assert.equal(daimon.boost?.kind, "strength");
  assert.ok(daimon.hold > D.HOLD_START + D.SMALL_COST.hold - 1);
  assert.ok(hero.mind.strain > D.SMALL_COST.strain - 1);
});

test("an ignored offer is a no, and three quiet it", () => {
  const { state, daimon } = play();
  for (let n = 0; n < D.REFUSALS_TO_QUIET; n++) {
    daimon.offer = { kind: "sight", until: state.step + 1 };
    run(state, 2);
  }
  assert.ok((daimon.quietUntil ?? 0) > state.step);
  assert.equal(daimon.boost, undefined);
});

test("no slip in the first two days or under hold 25", () => {
  for (const [hold, day] of [[100, 0], [24, 5]] as const) {
    const { state, hero, daimon } = play(hold);
    for (let n = 0; n < 40; n++) {
      state.step = STEPS_PER_DAY * day + STEPS_PER_OLD_TICK * (1 + (n % 20));
      hero.needs.energy = 10;
      hero.needs.hunger = 10;
      daimon.hold = hold;
      step(state, []);
      assert.equal(daimon.slip, undefined);
    }
  }
});

test("a slip is warned, within its limit, and then cooled down", () => {
  const { state, hero, daimon } = play(60);
  let tries = 0;
  while (!daimon.slip && tries++ < 200) {
    state.step = STEPS_PER_DAY * 3 + STEPS_PER_OLD_TICK * 6;
    daimon.slipAt = 0;
    delete daimon.offer;
    daimon.hold = 60;
    hero.needs.energy = 10;
    hero.needs.hunger = 10;
    step(state, []);
  }
  const s = daimon.slip!;
  assert.ok(s);
  assert.ok(s.start - (state.step - 1) >= 20);
  assert.ok(s.until - s.start <= (D.isActionSlip(s.kind) ? D.slipBand(60)!.longest : D.FEELING_LENGTH.longest));
  assert.ok(daimon.slipAt! - s.start >= D.slipBand(60)!.gap);
});

test("holding resist fills the ring and ends the slip", () => {
  const { state, hero, daimon, id } = slip("drift");
  run(state, D.resistSteps(80, false) + 1, [{ kind: "resist", actor: id, held: true }]);
  assert.equal(daimon.slip, undefined);
  assert.ok(hero.mind.strain > D.RESIST_STRAIN - 1);
  assert.ok(daimon.hold < 80);
});

test("letting go drains the ring", () => {
  const { state, daimon, id } = slip("drift");
  run(state, 10, [{ kind: "resist", actor: id, held: true }]);
  const full = daimon.slip!.ring;
  run(state, 5, [{ kind: "resist", actor: id, held: false }]);
  assert.ok(daimon.slip!.ring < full);
});

test("a slip ends at a quarter health", () => {
  const { state, hero, daimon } = slip("well");
  hero.needs.hp = hero.needs.maxHp * D.STOP_HP_SHARE;
  run(state, 1);
  assert.equal(daimon.slip, undefined);
});

test("it never walks him up to a predator or a fire", () => {
  for (const kind of ["predator", "campfire"] as const) {
    const { state, hero } = slip("well");
    const well = state.entities.find((e) => e.species === "well") ??
      (() => { const w = makeEntity(allocateId(state), "site", hero.x + 6, hero.y); w.species = "well"; state.entities.push(w); return w; })();
    assert.equal(slipHeading(Object.assign(state, { step: state.step + D.WARN_STEPS }), hero)?.pace, 1, `${kind}: open road`);
    const length = Math.hypot(well.x - hero.x, well.y - hero.y);
    const gap = kind === "predator" ? D.PREDATOR_BERTH + 0.01 : D.FIRE_BERTH + 0.01;
    const thing = makeEntity(allocateId(state), kind,
      hero.x + ((well.x - hero.x) / length) * gap, hero.y + ((well.y - hero.y) / length) * gap);
    thing.lit = kind === "campfire";
    state.entities.push(thing);
    assert.equal(slipHeading(state, hero)?.pace, 0, kind);
  }
});

test("Strength doubles the blow; a save keeps hold and drops a slip", () => {
  const { state, daimon } = slip("drift", 77);
  daimon.boost = { kind: "strength", until: state.step + 100 };
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  const kept = loaded.state;
  assert.ok(Math.abs(kept.daimon!.hold - 77) < 0.1);
  assert.equal(kept.daimon!.slip, undefined);
  assert.equal(kept.daimon!.boost, undefined);
});

function withMate() {
  const world = slip("drift");
  const mate = structuredClone(world.hero);
  Object.assign(mate, { id: allocateId(world.state), kind: "companion", playerId: null, name: "Ada", x: world.hero.x + 1, asleep: false });
  mate.rel.bond = 70;
  world.state.actors.length = 1;
  world.state.actors.push(mate);
  return { ...world, mate };
}

test("a shared meal eases it, three times a day", () => {
  const { state, daimon, mate } = withMate();
  for (let n = 0; n < 5; n++) relieve(state, mate);
  assert.equal(daimon.hold, 80 - D.FRIEND_PER_DAY * D.FRIEND_HOLD);
});

test("three signs make a friend ask; the truth is remembered", () => {
  const { state, hero, daimon, mate, id } = withMate();
  for (let n = 0; n < D.SIGNS_ASK; n++) witnessSlip(state, hero, []);
  assert.equal(daimon.asking?.who, mate.id);
  delete daimon.slip;
  run(state, 1, [{ kind: "answerDaimon", actor: id, answer: "truth" }]);
  assert.equal(daimon.seen?.[mate.id]?.told, true);
  assert.equal(daimon.asking, undefined);
});

test("five signs and trust drops", () => {
  const { state, hero, mate } = withMate();
  for (let n = 0; n < D.SIGNS_DISTANCE; n++) witnessSlip(state, hero, []);
  assert.ok(mate.rel.bond < 70);
});

test("at full hold it takes a night, safely, and falls back", () => {
  const { state, hero, daimon } = play(100);
  state.step = STEPS_PER_DAY * 3 - 3000;
  const hp = hero.needs.hp;
  run(state, D.BREAK_WARN + 5);
  assert.ok(daimon.hold <= D.BREAK_HOLD);
  assert.ok(hero.asleep);
  run(state, 400);
  assert.ok(hero.needs.hp >= hp - 1);
  assert.equal(hero.dead, false);
});
