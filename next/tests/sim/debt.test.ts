// Debt (P7e-3b, plan.md 8c): a host who knows the voice asks it for
// answers when hurt or low; a thought he takes then is a favor (no
// strain, builds debt); we can collect (guaranteed accept, costs debt,
// suspicion and mood); collecting too often turns him Hostile.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASK_MOOD, ASK_WINDOW_STEPS, COLLECT_COST, COLLECT_MOOD, DEBT_CAP, DEBT_DECAY_DAY, FAVOR_DEBT,
  SOUR_HOSTILE, askNeeded, cleanAsk, cleanDebt, cleanSour, collectRefusal, collectable,
  debtAfterCollect, debtAfterDay, debtAfterFavor, knowsVoice, sourAfterDay, turnsHostile,
} from "../../src/rules/debt.ts";
import { HOSTILE_SUSPICION } from "../../src/rules/discovery.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { ASK_LINE, isAsking, updateDebt } from "../../src/sim/debt.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parasiteDaily } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function fresh(seed = 71): { state: SimState; host: ActorState } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  host.mind.path = "ally";
  host.mood = 70;
  host.needs.hunger = 100;
  host.needs.thirst = 100;
  host.needs.warmth = 100;
  host.needs.energy = 100;
  host.needs.hp = host.needs.maxHp;
  return { state, host };
}
const rejected = (events: SimEvent[]): string | null => {
  const found = events.find((e) => e.type === "commandRejected");
  return found && found.type === "commandRejected" ? found.reason : null;
};
const go = (host: ActorState) =>
  ({ kind: "nudge", actor: host.id, nudge: "go", x: host.x + 2, y: host.y }) as const;
const collect = (host: ActorState) => ({ kind: "collect", actor: host.id, nudge: go(host) }) as const;
const atHour = (hours: number): number => 2 * STEPS_PER_DAY + hours * STEPS_PER_OLD_TICK;

test("rules: favors build debt, days fade it, collecting spends it, all within 0..100", () => {
  assert.equal(debtAfterFavor(0), FAVOR_DEBT);
  assert.equal(debtAfterFavor(DEBT_CAP - 1), DEBT_CAP);
  assert.equal(debtAfterDay(50), 50 - DEBT_DECAY_DAY);
  assert.equal(debtAfterDay(1), 0);
  assert.equal(debtAfterCollect(COLLECT_COST + 5), 5);
  assert.equal(debtAfterCollect(3), 0);
  assert.equal(debtAfterFavor(Number.NaN), FAVOR_DEBT, "junk counts as nothing owed");
  assert.equal(sourAfterDay(0), 0);
});

test("rules: who can ask, who can be collected from, and when he turns", () => {
  assert.equal(knowsVoice("ally"), true);
  assert.equal(knowsVoice("partner"), true);
  for (const path of ["none", "cowed", "hostile", "constructor"]) assert.equal(knowsVoice(path), false);
  assert.equal(askNeeded(0.3, 80), true, "hurt");
  assert.equal(askNeeded(1, ASK_MOOD - 1), true, "low");
  assert.equal(askNeeded(1, ASK_MOOD), false);
  assert.equal(askNeeded(Number.NaN, Number.NaN), false, "junk reads as fine");
  assert.equal(collectable("go"), true);
  assert.equal(collectable("insight"), false);
  assert.equal(collectable("sleep"), false);
  const ok = { path: "ally", debt: COLLECT_COST, asleep: false, kind: "go" };
  assert.equal(collectRefusal(ok), null);
  assert.ok(collectRefusal({ ...ok, path: "cowed" }));
  assert.ok(collectRefusal({ ...ok, debt: COLLECT_COST - 1 }));
  assert.ok(collectRefusal({ ...ok, debt: Number.NaN }));
  assert.ok(collectRefusal({ ...ok, asleep: true }));
  assert.ok(collectRefusal({ ...ok, kind: "gift" }));
  assert.equal(turnsHostile(SOUR_HOSTILE, "partner"), true);
  assert.equal(turnsHostile(SOUR_HOSTILE - 1, "ally"), false);
  assert.equal(turnsHostile(SOUR_HOSTILE, "cowed"), false);
});

test("he asks once a day when hurt, the ask closes after a while, a new day asks again", () => {
  const { state, host } = fresh();
  const events: SimEvent[] = [];
  state.step = atHour(5);
  updateDebt(state, events);
  assert.equal(state.parasite.ask, null, "a well host does not ask");
  host.needs.hp = host.needs.maxHp * 0.3;
  updateDebt(state, events);
  assert.equal(state.parasite.ask, state.step);
  assert.ok(events.some((e) => e.type === "note" && e.text === ASK_LINE));
  assert.equal(isAsking(state, host), true);
  const first = state.parasite.ask;
  state.step += STEPS_PER_OLD_TICK;
  updateDebt(state, events);
  assert.equal(state.parasite.ask, first, "still the same ask");
  state.step += ASK_WINDOW_STEPS;
  updateDebt(state, events);
  assert.equal(state.parasite.ask, null, "closed, and not asked again the same day");
  state.step += STEPS_PER_DAY;
  updateDebt(state, events);
  assert.equal(state.parasite.ask, state.step, "a new day asks again");
});

test("only a host who knows the voice, awake, with a living voice, asks", () => {
  const { state, host } = fresh();
  host.needs.hp = host.needs.maxHp * 0.3;
  state.step = atHour(5);
  host.mind.path = "cowed";
  updateDebt(state, []);
  assert.equal(state.parasite.ask, null, "a Cowed host does not ask");
  host.mind.path = "partner";
  host.asleep = true;
  updateDebt(state, []);
  assert.equal(state.parasite.ask, null, "asleep");
  host.asleep = false;
  state.parasite.adrift = { sinceStep: 0 };
  updateDebt(state, []);
  assert.equal(state.parasite.ask, null, "no host");
  state.parasite.adrift = null;
  state.step += 1; // not on the hour
  updateDebt(state, []);
  assert.equal(state.parasite.ask, null, "only once an hour");
  state.step = atHour(6);
  updateDebt(state, []);
  assert.equal(state.parasite.ask, state.step, "Partner asks too");
  assert.equal(isAsking(state, state.actors[1] ?? host), state.actors[1] === host, "only the host asks");
});

test("a thought taken while he asks is a favor: no strain, debt builds, the ask closes", () => {
  let favors = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, host } = fresh(seed);
    state.parasite.ask = state.step;
    const events = step(state, [go(host)]);
    assert.equal(rejected(events), null);
    assert.equal(host.mind.strain, 0, `seed ${seed}: an answer to his ask costs no strain`);
    if (state.parasite.debt === FAVOR_DEBT) {
      favors += 1;
      assert.equal(state.parasite.ask, null);
      assert.ok(host.mind.pending, "he will act on it");
    } else {
      assert.equal(state.parasite.debt, 0, "refused or put off: no debt");
      assert.notEqual(state.parasite.ask, null, "the ask stays open");
    }
  }
  assert.ok(favors > 0, "some thoughts are taken");
});

test("without an ask a nudge builds no debt", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { state, host } = fresh(seed);
    step(state, [go(host)]);
    assert.equal(state.parasite.debt, 0);
  }
});

test("collect: a guaranteed accept that costs debt, suspicion and mood", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { state, host } = fresh(seed);
    state.parasite.debt = 60;
    const moodBefore = host.mood;
    const susBefore = host.mind.suspicion;
    const events = step(state, [collect(host)]);
    assert.equal(rejected(events), null, `seed ${seed}`);
    assert.equal(state.parasite.debt, 60 - COLLECT_COST);
    assert.equal(state.parasite.sour, 1);
    assert.equal(host.mood, moodBefore - COLLECT_MOOD);
    assert.ok(host.mind.suspicion > susBefore);
    assert.ok(host.mind.pending, "he took it, every time");
    assert.equal(host.mind.pending?.kind, "go");
    assert.equal(host.mind.path, "ally");
  }
});

test("collect is refused with too little debt, no knowing, a wrong kind or a stranger's nudge", () => {
  const { state, host } = fresh();
  state.parasite.debt = COLLECT_COST - 1;
  assert.ok(rejected(step(state, [collect(host)])), "owes too little");
  state.parasite.debt = 80;
  host.mind.path = "cowed";
  assert.ok(rejected(step(state, [collect(host)])), "does not know the voice");
  host.mind.path = "ally";
  const gift = { kind: "collect", actor: host.id, nudge: { kind: "nudge", actor: host.id, nudge: "gift", stat: "will" } } as const;
  assert.ok(rejected(step(state, [gift])), "revelations cannot be collected");
  const other = { kind: "collect", actor: host.id, nudge: { kind: "moveTo", actor: host.id, x: 1, y: 1 } } as const;
  assert.ok(rejected(step(state, [other])), "only a nudge");
  assert.equal(state.parasite.debt, 80, "nothing was spent");
  assert.equal(state.parasite.sour, 0);
});

test("collecting too often turns him Hostile", () => {
  const { state, host } = fresh();
  state.parasite.debt = DEBT_CAP;
  state.parasite.sour = SOUR_HOSTILE - 1;
  const events = step(state, [collect(host)]);
  assert.equal(rejected(events), null);
  assert.equal(host.mind.path, "hostile");
  assert.ok(host.mind.suspicion >= HOSTILE_SUSPICION);
  assert.equal(isAsking(state, host), false);
  updateDebt(state, []);
  state.step = atHour(5);
  host.needs.hp = 1;
  updateDebt(state, []);
  assert.equal(state.parasite.ask, null, "a Hostile host no longer asks");
});

test("a day fades debt and souring", () => {
  const { state, host } = fresh();
  state.parasite.debt = 50;
  state.parasite.sour = 2;
  parasiteDaily(state, host, []);
  assert.equal(state.parasite.debt, 50 - DEBT_DECAY_DAY);
  assert.equal(state.parasite.sour, 1);
});

test("debt, souring and the ask survive save and load and the hash; junk drops", () => {
  const { state } = fresh();
  state.parasite.debt = 42;
  state.parasite.sour = 2;
  state.parasite.ask = 900;
  state.parasite.askDay = 3;
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.debt, 42);
  assert.equal(loaded.state.parasite.sour, 2);
  assert.equal(loaded.state.parasite.ask, 900);
  assert.equal(loaded.state.parasite.askDay, 3);
  assert.equal(hashState(loaded.state), hashState(state));
  const before = hashState(state);
  state.parasite.debt = 43;
  assert.notEqual(hashState(state), before, "debt is part of the hash");
  const junk = cleanParasite({ debt: "x", sour: -4, ask: "now", askDay: "x" });
  assert.equal(junk.debt, 0);
  assert.equal(junk.sour, 0);
  assert.equal(junk.ask, null);
  assert.equal(junk.askDay, -1);
  const fresher = cleanParasite({});
  assert.equal(fresher.debt, 0, "older saves backfill");
  assert.equal(fresher.askDay, -1);
  assert.equal(cleanDebt(1e9), DEBT_CAP);
  assert.equal(cleanSour(1e9), 9);
  assert.equal(cleanAsk(-1), null);
});
