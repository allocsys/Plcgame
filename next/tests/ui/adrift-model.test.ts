// Host-pick model (plan.md 8a, P7b-3b): null unless adrift, options
// carry odds tags (never numbers), out-of-reach hosts are greyed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adriftModel } from "../../src/ui/adrift-model.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []): void {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
}

function adriftParty(): { state: SimState; crew: ActorState[] } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  return { state, crew: state.actors.slice(1) };
}

test("no model while the hero lives", () => {
  assert.equal(adriftModel(createState(7)), null);
});

test("adrift lists every companion with a tag or a grey-out", () => {
  const { state, crew } = adriftParty();
  const [a, b] = crew as [ActorState, ActorState];
  const hero = state.actors[0] as ActorState;
  a.x = hero.x + 1;
  a.y = hero.y;
  b.x = hero.x + 80;
  b.y = hero.y;
  const model = adriftModel(state);
  assert.ok(model);
  assert.equal(model.options.length, 2);
  const near = model.options.find((o) => o.id === a.id);
  const far = model.options.find((o) => o.id === b.id);
  assert.ok(near?.ok && near.odds !== null && !/\d%|\d\.\d/.test(near.odds));
  assert.equal(far?.ok, false);
  assert.equal(far?.odds, null);
  assert.equal(model.options[0]?.id, a.id, "reachable hosts come first");
  assert.ok((model.hoursLeft ?? 0) > 0);
});

test("no model once the tale is over", () => {
  const { state } = adriftParty();
  state.escape.over = true;
  assert.equal(adriftModel(state), null);
});

test("a dormant voice shows the waiting line, no options and no countdown", () => {
  const { state } = adriftParty();
  const adrift = state.parasite.adrift;
  assert.ok(adrift);
  adrift.dormant = { strangerAt: state.step + 1000 };
  const model = adriftModel(state);
  assert.ok(model);
  assert.equal(model.hoursLeft, null);
  assert.equal(model.options.length, 0);
  assert.match(model.title, /sleeps in the ground/);
});
