import test from "node:test";
import assert from "node:assert/strict";
import type { SimEvent } from "../../src/sim/events.ts";
import { addCompanion } from "../../src/sim/companions.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { addItem } from "../../src/sim/inventory.ts";
import { generateCandidate } from "../../src/rules/companions.ts";
import { answerSecondVoice, updateSecondVoice } from "../../src/sim/second-voice.ts";
import { createState } from "../../src/sim/state.ts";

function setup() {
  const state = createState(1);
  enterNewPlay(state);
  state.parasite.hosts = 2;
  const hero = state.actors[0]!;
  const events: SimEvent[] = [];
  const mate = addCompanion(state, generateCandidate(() => 0.5, [hero.name]), hero.x + 1, hero.y, "follow", events)!;
  updateSecondVoice(state, events);
  return { state, hero, mate, events };
}

function known() {
  const s = setup();
  for (const day of [0, 1]) {
    s.state.step = day * 18000 + 20;
    updateSecondVoice(s.state, s.events);
  }
  return s;
}

test("the rival waits for a second host and arrives unseen", () => {
  const { state, mate } = setup();
  assert.equal(state.parasite.rival.host, mate.id);
  assert.equal(state.parasite.rival.known, false);
});

test("two clues make it known; asking comes before feeding", () => {
  const { state, events } = known();
  assert.equal(state.parasite.rival.known, true);
  assert.ok(answerSecondVoice(state, "feed", events));
  assert.equal(answerSecondVoice(state, "ask", events), null);
  const level = state.parasite.level;
  assert.equal(answerSecondVoice(state, "feed", events), null);
  assert.equal(state.parasite.rival.gone, true);
  assert.equal(state.parasite.level, level + 1);
});

test("the rite drives it out, at the well, with trust and food", () => {
  const { state, hero, mate, events } = known();
  answerSecondVoice(state, "ask", events);
  const well = state.entities.find((e) => e.species === "well")!;
  for (const a of [hero, mate]) { a.x = well.x; a.y = well.y; }
  mate.rel.bond = 90;
  for (const k of Object.keys(hero.inv)) delete hero.inv[k];
  hero.stacks = [];
  assert.ok(answerSecondVoice(state, "rite", events));
  addItem(state, hero, "berries", 2, events);
  assert.equal(answerSecondVoice(state, "rite", events), null);
  assert.equal(state.parasite.rival.host, null);
  assert.deepEqual(state.parasite.rival.driven, [mate.id]);
});
