// Menu cleanup (MENU-1..5): the mind chip says what it means, the host's
// wheel holds only what the bar and the action strip do not, and the Party
// tab raises no alert for an empty party. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { gaugeHelp, gaugeText } from "../../src/ui/hud-mind.ts";
import { partyAlert } from "../../src/ui/hud-party.ts";
import { selfWheel } from "../../src/ui/wheel-model.ts";

test("mind chip text: empty while quiet, strain and unease in words otherwise", () => {
  assert.equal(gaugeText("clear", 1), "");
  assert.equal(gaugeText("headache", 1), "Headache");
  assert.equal(gaugeText("clear", 3), "Suspicious");
  assert.equal(gaugeText("pounding", 4), "Pounding head \u00b7 Knows");
  assert.equal(gaugeText("refusing", 2), "Can't listen \u00b7 Uneasy");
});

test("host wheel: no Bag, Craft, Stop or Wake; those have one home each", () => {
  const state = createState(11);
  const hero = state.actors[0] as ActorState;
  hero.water.clean = 2;
  hero.order = { kind: "moveTo", x: 3, y: 3 } as ActorState["order"];
  const ids = selfWheel(hero, true).items.map((i) => i.id);
  for (const gone of ["bag", "craft", "stop", "wake"]) {
    assert.ok(!ids.includes(gone), `${gone} is not on the host's wheel`);
  }
  assert.deepEqual(ids, ["whisper"], "Sleep and Drink are gone too: he sleeps on his own, Drink is in the Bag");
  // Without a voice (tests, scenarios) the old wheel is unchanged.
  const plain = selfWheel(hero).items.map((i) => i.id);
  assert.deepEqual(plain, ["sleep", "stop", "drink", "bag", "craft"]);
});

test("party tab: no alert while there are no companions", () => {
  assert.equal(partyAlert(createState(11)), false);
});

test("gauge help names strain, suspicion and focus", () => {
  assert.equal(gaugeHelp("clear", 1, false), "Strain: clear. Suspicion: he is unaware.");
  assert.match(gaugeHelp("headache", 4, true), /a headache.*he knows.*Focus:/);
});
