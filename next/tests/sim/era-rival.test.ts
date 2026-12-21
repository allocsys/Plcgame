// ERA-R (plan.md 17): the world brings one rival daimon, with an agenda.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGENDA_EDGE, AGENDA_FIGHTS, LEECH_DRAIN, RIVAL_AGENDAS, RIVAL_GENERATION, agendaEdge, cleanRival, contest,
  rivalFit, rollAgenda, startRival, worldStartsRival,
} from "../../src/rules/rival.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { applyRival, contestLost, updateRival } from "../../src/sim/rival.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(seed = 7) {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  return { state, hero, other: state.actors[1] as ActorState };
}

test("the world starts it only in the first era, after two lost hosts", () => {
  const r = startRival();
  assert.equal(worldStartsRival({ index: 0, generation: RIVAL_GENERATION - 1 }, r), false);
  assert.equal(worldStartsRival({ index: 0, generation: RIVAL_GENERATION }, r), true);
  assert.equal(worldStartsRival({ index: 1, generation: 3 }, r), false);
  assert.equal(worldStartsRival({ index: 0, generation: 3 }, { ...r, declined: true }), false);
  assert.equal(worldStartsRival({ index: 0, generation: 3 }, { ...r, on: true }), false);
  assert.equal(worldStartsRival({ index: 0, generation: 3 }, { ...r, gone: true }), false);
});

test("the agenda is seeded and one of the four", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 60; seed++) {
    const a = rollAgenda(seed, 2);
    assert.ok(RIVAL_AGENDAS.includes(a));
    assert.equal(a, rollAgenda(seed, 2));
    seen.add(a);
  }
  assert.equal(seen.size, 4, "all four turn up");
});

test("an agenda fights its own kinds harder in a contest", () => {
  assert.equal(agendaEdge("zealot", "hunch"), AGENDA_EDGE);
  assert.equal(agendaEdge("zealot", "go"), 0);
  assert.equal(agendaEdge("leech", "hunch"), 0);
  assert.equal(agendaEdge(null, "hunch"), 0);
  for (const a of RIVAL_AGENDAS) for (const kind of AGENDA_FIGHTS[a]) assert.equal(agendaEdge(a, kind), AGENDA_EDGE);
  const fit = rivalFit(3) + 0.05;
  assert.equal(contest(fit, 3, "none"), "ours");
  assert.equal(contest(fit, 3, "none", AGENDA_EDGE), "rival");
});

test("saves: agenda and declined are cleaned, an agenda needs the rival on", () => {
  assert.deepEqual(cleanRival(undefined), startRival());
  assert.equal(cleanRival({ on: true, agenda: "leech" }).agenda, "leech");
  assert.equal(cleanRival({ on: true, agenda: "bogus" }).agenda, null);
  assert.equal(cleanRival({ on: false, agenda: "leech" }).agenda, null);
  assert.equal(cleanRival({ declined: true }).declined, true);
});

function ready(agenda?: "leech" | "zealot") {
  const { state, hero, other } = party(11);
  state.parasite.era.generation = RIVAL_GENERATION;
  state.step = 5 * STEPS_PER_DAY; // an hour mark, past the arrival day
  state.step -= state.step % STEPS_PER_OLD_TICK;
  return { state, hero, other, agenda };
}

test("two hosts lost: the rival comes by itself, with an agenda, unseen", () => {
  const { state } = ready();
  updateRival(state, []);
  const rival = state.parasite.rival;
  assert.equal(rival.on, true);
  assert.ok(rival.agenda !== null);
  assert.notEqual(rival.host, null);
  assert.equal(rival.known, false);
});

test("sending it away is final", () => {
  const { state } = ready();
  updateRival(state, []);
  assert.equal(applyRival(state, "off", []), null);
  updateRival(state, []);
  assert.equal(state.parasite.rival.on, false, "not started again");
});

test("a leech drains focus each hour, unless the voice cooperates", () => {
  const { state } = ready();
  updateRival(state, []);
  const rival = state.parasite.rival;
  rival.agenda = "leech";
  state.parasite.focus = 10;
  state.step += STEPS_PER_OLD_TICK;
  updateRival(state, []);
  assert.equal(state.parasite.focus, 10 - LEECH_DRAIN);
  rival.stance = "cooperate";
  const before = state.parasite.focus;
  state.step += STEPS_PER_OLD_TICK;
  updateRival(state, []);
  assert.ok(state.parasite.focus >= before);
});

test("the first lost contest names what it wants", () => {
  const { state } = ready();
  updateRival(state, []);
  const rival = state.parasite.rival;
  rival.agenda = "zealot";
  const host = state.actors.find((a) => a.id === rival.host) as ActorState;
  rival.lastWhisper = state.step;
  const events: Parameters<typeof contestLost>[3] = [];
  contestLost(state, host, 0.1, events, "hunch");
  const notes = events.filter((e) => e.type === "note").map((e) => (e as { text: string }).text);
  assert.ok(notes.some((t) => /zealot/.test(t)), notes.join(" | "));
  assert.equal(rival.known, true);
});
