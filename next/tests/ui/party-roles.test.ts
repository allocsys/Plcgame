// Party sheet shows role, trait chips and why (FLOW-2).
import assert from "node:assert/strict";
import { test } from "node:test";
import { companionSheetModel, partyModel } from "../../src/ui/party-model.ts";
import { party } from "../sim/purger-helpers.ts";

test("party model: role word on the strip, role, chips and why on the sheet", () => {
  const { state, crew } = party(7);
  const first = crew[0];
  first.skillXp.fishing = 400;
  first.traits = ["stubborn", "loyal"];
  const strip = partyModel(state).find((row) => row.id === first.id);
  assert.ok(strip);
  assert.ok(strip.role.length > 0, "role word on the strip");
  const sheet = companionSheetModel(state).find((row) => row.id === first.id);
  assert.ok(sheet);
  assert.equal(sheet.role, "Fisher");
  assert.deepEqual(sheet.traits, ["stubborn", "loyal"]);
  assert.match(sheet.why, /^Fisher:/);
  assert.match(sheet.why, /trade/);
});
