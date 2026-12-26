import assert from "node:assert/strict";
import { test } from "node:test";
import { sheetProblem } from "../../src/rules/character.ts";
import { rolledSheet } from "../../src/rules/rolled-sheet.ts";
import { isNightAtStep } from "../../src/rules/weather.ts";
import { FIRST_ASKS, FIRST_WORDS, firstDayText, updateFirstDay } from "../../src/sim/first-day.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState, type SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function begin(seed: number): SimState {
  const state = createState(seed);
  state.newPlay = true;
  step(state, [{ kind: "createCharacter", actor: state.actors[0]!.id, sheet: rolledSheet(seed, "Ansa") }]);
  return state;
}

test("first day: a name is enough, and the roll is valid and repeatable", () => {
  for (let seed = 1; seed < 60; seed++) {
    const sheet = rolledSheet(seed, "  Ansa ");
    assert.equal(sheet.name, "Ansa");
    assert.equal(sheetProblem(sheet), null, `seed ${seed}`);
    assert.deepEqual(rolledSheet(seed, "  Ansa "), sheet);
  }
});

test("first day: the kin asks one thing at a time, in order", () => {
  const state = begin(5);
  const hero = state.actors[0]!;
  const kin = state.actors[1]!.name;
  const asked = () => firstDayText(state);
  assert.ok(asked().startsWith(`${kin}: Come out`));
  const tick = () => updateFirstDay(state, []);
  hero.x += 4;
  tick();
  assert.match(asked(), /Fell us some/);
  hero.inv.wood = (hero.inv.wood ?? 0) + 2;
  tick();
  assert.match(asked(), /hearth/);
  state.entities.find((e) => e.kind === "campfire")!.lit = true;
  tick();
  assert.match(asked(), /Eat something/);
  hero.needs.hunger += 20;
  tick();
  assert.match(asked(), /rest/);
  hero.asleep = true;
  tick();
  assert.equal(state.firstDay?.ask, FIRST_ASKS.length);
  assert.equal(asked(), "");
});

test("first day: the daimon speaks first at night, and only once", () => {
  const state = begin(5);
  assert.equal(state.firstDay?.spoke, false);
  while (!isNightAtStep(state.step)) state.step += 1;
  const events: SimEvent[] = [];
  updateFirstDay(state, events);
  updateFirstDay(state, events);
  assert.equal(events.filter((e) => e.type === "note" && e.text === FIRST_WORDS).length, 1);
});

test("first day: kept through a save; none without direct control", () => {
  const loaded = parseSave(serializeSave(begin(5)));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.firstDay?.ask, 0);
  const old = createState(5);
  step(old, [{ kind: "createCharacter", actor: old.actors[0]!.id, sheet: rolledSheet(5, "Ansa") }]);
  assert.equal(old.firstDay, undefined);
});

test("first day: every ask can be met with the commands a player sends", () => {
  for (const seed of [2, 5, 11]) {
    const state = begin(seed);
    const hero = state.actors[0]!;
    const run = (until: () => boolean, ...first: Parameters<typeof step>[1]) => {
      const events = step(state, first);
      // A chop can come up empty, so the command is sent again once he is idle.
      for (let n = 0; n < 6000 && !until(); n++) {
        events.push(...step(state, !hero.order && !hero.action && !hero.asleep ? first : []));
      }
      const why = events.filter((e) => e.type === "commandRejected");
      assert.ok(until(), `seed ${seed}, ask ${state.firstDay?.ask}: ${JSON.stringify(why)}`);
    };
    const near = (kind: string) => state.entities.filter((e) => e.kind === kind)
      .sort((a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y))[0]!;
    const ask = () => state.firstDay!.ask;
    const tree = near("tree");
    run(() => ask() >= 1, { kind: "moveTo", actor: hero.id, x: Math.floor(tree.x), y: Math.floor(tree.y) });
    run(() => ask() >= 2, { kind: "interact", actor: hero.id, target: tree.id });
    run(() => ask() >= 3, { kind: "interact", actor: hero.id, target: near("campfire").id });
    hero.needs.hunger = 50;
    step(state, []);
    run(() => ask() >= 4, { kind: "use", actor: hero.id, item: "dried" });
    run(() => ask() >= 5, { kind: "sleep", actor: hero.id });
  }
});
