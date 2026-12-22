import assert from "node:assert/strict";
import { test } from "node:test";
import { createState, heroOf } from "../../src/sim/state.ts";
import { gainLine, gainWatch } from "../../src/ui/gain-model.ts";

test("gain: names what a taken thought added, once he is free", () => {
  const state = createState(1);
  const hero = heroOf(state);
  assert.ok(hero);
  const watch = gainWatch(state);
  state.parasite.log.push({ step: 1, kind: "do", detail: null, outcome: "taken", text: "ok" });
  hero.order = {} as NonNullable<typeof hero.order>;
  assert.equal(gainLine(watch, state), null);
  hero.inv.wood = (hero.inv.wood ?? 0) + 3;
  hero.order = null;
  assert.match(gainLine(watch, state) ?? "", /^From that thought: \+3 /);
  assert.equal(gainLine(watch, state), null);
});

test("gain: a refused thought is not watched", () => {
  const state = createState(1);
  const hero = heroOf(state);
  assert.ok(hero);
  const watch = gainWatch(state);
  state.parasite.log.push({ step: 1, kind: "do", detail: null, outcome: "refused", text: "no" });
  hero.inv.wood = (hero.inv.wood ?? 0) + 3;
  assert.equal(gainLine(watch, state), null);
});
