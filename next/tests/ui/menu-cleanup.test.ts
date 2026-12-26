// Menu cleanup (MENU-1..5): the mind chip says what it means, and the Party
// tab raises no alert for an empty party. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import { gaugeHelp, gaugeText } from "../../src/ui/hud-mind.ts";
import { partyAlert } from "../../src/ui/hud-party.ts";

test("mind chip text: empty while quiet, strain and unease in words otherwise", () => {
  assert.equal(gaugeText("clear", 1), "");
  assert.equal(gaugeText("headache", 1), "Headache");
  assert.equal(gaugeText("clear", 3), "Suspicious");
  assert.equal(gaugeText("pounding", 4), "Pounding head \u00b7 Knows");
  assert.equal(gaugeText("refusing", 2), "Can't listen \u00b7 Uneasy");
});

test("party tab: no alert while there are no companions", () => {
  assert.equal(partyAlert(createState(11)), false);
});

test("gauge help names strain, suspicion and focus", () => {
  assert.equal(gaugeHelp("clear", 1, false), "Strain: clear. Suspicion: he is unaware.");
  assert.match(gaugeHelp("headache", 4, true), /a headache.*he knows.*Focus:/);
});
