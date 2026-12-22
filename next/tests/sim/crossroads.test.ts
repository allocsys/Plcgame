import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanCrossroads } from "../../src/rules/crossroads.ts";
import { stormWarningStarts } from "../../src/rules/threats.ts";
import { LEAN_NOTE, updateCrossroads } from "../../src/sim/crossroads.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { createState } from "../../src/sim/state.ts";

test("crossroads: old saves start with none", () => {
  assert.deepEqual(cleanCrossroads(undefined), { day: -1, live: false });
});

test("crossroads: opens on a storm warning with little wood", () => {
  const state = createState(2);
  const host = state.actors[0];
  assert.ok(host);
  delete host.inv.wood;
  host.asleep = false;
  let step = 1;
  while (!stormWarningStarts(state.seed, step)) step += 1;
  state.step = step;
  const events: SimEvent[] = [];
  updateCrossroads(state, events);
  assert.equal(state.parasite.crossroads.live, true);
  assert.equal(events[0]?.type === "note" && events[0].text, LEAN_NOTE);
});
