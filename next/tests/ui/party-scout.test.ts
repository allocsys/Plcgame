// Party sheet scout orders (FLOW-4).
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { siteEntities } from "../../src/sim/sites.ts";
import { companionSheetModel } from "../../src/ui/party-model.ts";
import { createIslandState } from "../helpers/island-state.ts";
import { party } from "../sim/purger-helpers.ts";

test("party model: known sites to scout, and a call-back while out", () => {
  const { state, crew } = party(7, createIslandState);
  const mate = crew[0];
  for (const site of siteEntities(state)) site.seen = false;
  const row = (): ReturnType<typeof companionSheetModel>[number] =>
    companionSheetModel(state).find((r) => r.id === mate.id) as ReturnType<typeof companionSheetModel>[number];
  assert.deepEqual(row().scout.sites, [], "nothing known, nothing to scout");
  const wreck = siteEntities(state).find((s) => s.species === "wreck");
  assert.ok(wreck);
  wreck.seen = true;
  wreck.looted = false;
  assert.deepEqual(row().scout.sites.map((s) => s.label), ["Scout the wreck"]);
  assert.equal(row().scout.out, false);
  mate.task = {
    act: "search", reason: "scouting the wreck", claim: null, target: wreck.id, x: null, y: null,
    phase: "work", ordered: false, atStep: 2 * 24 * STEPS_PER_OLD_TICK,
  };
  assert.equal(row().scout.out, true);
});
