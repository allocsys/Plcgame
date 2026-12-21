// The Rival voice (P7g-1, plan.md 8c): off by default, arrives on day 4
// once allowed, contested nudges, and the four answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { XP_AT } from "../../src/rules/parasite.ts";
import {
  ABSORB_CORRUPTION, ABSORB_FOCUS, COOPERATE_FOCUS, EXPEL_FOCUS, LOST_STRAIN, OUTCOMPETE_EDGE, RIVAL_DAY,
  RIVAL_HOLD, RIVAL_START_LEVEL, RIVAL_WINDOW_STEPS, absorbChance, absorbXp, arrivalLevel, canAbsorb, cleanRival,
  contest, expelChance, rivalFit, startRival,
} from "../../src/rules/rival.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { hashState } from "../../src/sim/hash.ts";
import { contestLost, updateRival } from "../../src/sim/rival.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const rejected = (events: ReturnType<typeof step>): string[] =>
  events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);

function levelTo(state: SimState, level: number): void {
  state.parasite.xp = XP_AT[level - 1] ?? 0;
  state.parasite.level = level;
}

function party(seed: number): { state: SimState; host: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  return { state, host, crew };
}
const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};
const dayStart = (day: number): number => (day - 1) * STEPS_PER_DAY;

// A rival the player knows about, speaking through `crew`, whispering right now.
function known(state: SimState, who: ActorState, level = 3): void {
  const rival = state.parasite.rival;
  rival.on = true;
  rival.known = true;
  rival.host = who.id;
  rival.level = level;
  rival.hold = RIVAL_HOLD;
  rival.lastWhisper = state.step;
}

test("rules: off by default, junk drops, old saves start without one", () => {
  const r = startRival();
  assert.equal(r.on, false);
  assert.equal(r.host, null);
  assert.equal(r.known, false);
  assert.deepEqual(cleanRival(undefined), r);
  assert.deepEqual(cleanRival("rival"), r);
  assert.deepEqual(cleanRival({ on: false, host: 3, known: true, gone: true }), r, "off wipes the rest");
  const messy = cleanRival({ on: true, host: 4, level: 99, hold: -3, stance: "loud", lastWhisper: "x", driven: [1, "a", -2, 2.5, 7] });
  assert.equal(messy.host, 4);
  assert.equal(messy.level, 10);
  assert.equal(messy.hold, 0);
  assert.equal(messy.stance, "none");
  assert.equal(messy.lastWhisper, null);
  assert.deepEqual(messy.driven, [1, 7]);
});

test("rules: the better fit wins, a tie is ours, cooperating always lets us through", () => {
  assert.ok(rivalFit(5) > rivalFit(2));
  assert.ok(rivalFit(1) >= 0.3 && rivalFit(99) <= 0.95);
  assert.equal(contest(rivalFit(4), 4, "none"), "ours", "a tie goes to us");
  assert.equal(contest(rivalFit(4) - 0.01, 4, "none"), "rival");
  assert.equal(contest(rivalFit(4) - 0.01, 4, "outcompete"), "ours", "outcompeting adds an edge");
  assert.equal(contest(rivalFit(4) - OUTCOMPETE_EDGE - 0.01, 4, "outcompete"), "rival");
  assert.equal(contest(0, 10, "cooperate"), "ours");
  assert.equal(contest(Number.NaN, 4, "none"), "rival", "junk fit loses");
});

test("rules: expel and absorb odds follow level and focus, and stay in bounds", () => {
  assert.ok(expelChance(5, 60, 2) > expelChance(2, 60, 5));
  assert.ok(expelChance(3, 80, 3) > expelChance(3, 20, 3), "more focus, better odds");
  for (const [a, f, b] of [[1, 0, 10], [10, 100, 1], [Number.NaN, Number.NaN, Number.NaN]] as const) {
    const c = expelChance(a, f, b);
    assert.ok(c >= 0.1 && c <= 0.9, `${c}`);
  }
  assert.equal(canAbsorb(3, 3), true);
  assert.equal(canAbsorb(3, 4), false);
  assert.ok(absorbChance(6, 2) > absorbChance(2, 2));
  assert.ok(absorbXp(5) > absorbXp(2));
  assert.equal(arrivalLevel(1), RIVAL_START_LEVEL, "never under the start level");
  assert.equal(arrivalLevel(6), 5, "a step behind the voice");
});

test("off by default: nothing arrives, however late", () => {
  const { state } = party(11);
  state.step = dayStart(RIVAL_DAY + 3);
  updateRival(state, []);
  assert.equal(state.parasite.rival.host, null);
  assert.equal(state.parasite.rival.on, false);
});

test("the setting: on once, off resets, and the answers need a rival you know of", () => {
  const { state } = party(12);
  assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "on" }])), []);
  assert.equal(state.parasite.rival.on, true);
  assert.equal(rejected(step(state, [{ kind: "rival", action: "on" }])).length, 1, "already allowed");
  for (const action of ["cooperate", "outcompete", "expel", "absorb"] as const) {
    assert.match(rejected(step(state, [{ kind: "rival", action }]))[0] ?? "", /no other voice/, action);
  }
  assert.equal(rejected(step(state, [{ kind: "rival", action: "dance" as never }])).length, 1);
  assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "off" }])), []);
  assert.deepEqual(state.parasite.rival, { ...startRival(), declined: true }, "sent away for good");
});

test("once on, it arrives unseen on day 4, in one of our carriers if there is one", () => {
  const { state, crew } = party(13);
  state.parasite.rival.on = true;
  state.step = dayStart(RIVAL_DAY - 1) + 750 * 5;
  updateRival(state, []);
  assert.equal(state.parasite.rival.host, null, "too early");
  makeCarrier(crew[1]);
  levelTo(state, 6);
  state.step = dayStart(RIVAL_DAY);
  const events: ReturnType<typeof step> = [];
  updateRival(state, events);
  assert.equal(state.parasite.rival.host, crew[1].id);
  assert.equal(state.parasite.rival.level, 5);
  assert.equal(state.parasite.rival.known, false, "it comes unseen");
  assert.equal(events.length, 0, "no word of it");
});

test("with no carrier it takes the first companion, and with no companion it waits", () => {
  const solo = createState(14);
  solo.parasite.rival.on = true;
  solo.step = dayStart(RIVAL_DAY);
  updateRival(solo, []);
  assert.equal(solo.parasite.rival.host, null);
  const { state, crew } = party(14);
  state.parasite.rival.on = true;
  state.step = dayStart(RIVAL_DAY);
  updateRival(state, []);
  assert.equal(state.parasite.rival.host, crew[0].id);
});

test("it whispers to its host every few game hours", () => {
  const { state, crew } = party(15);
  state.parasite.rival.on = true;
  state.parasite.rival.host = crew[0].id;
  state.step = dayStart(RIVAL_DAY);
  updateRival(state, []);
  assert.equal(state.parasite.rival.lastWhisper, state.step);
  state.step += 750;
  updateRival(state, []);
  assert.equal(state.parasite.rival.lastWhisper, state.step - 750, "not every hour");
});

test("a contested nudge: the better fit wins, and either way the player learns of the second voice", () => {
  const { state, crew } = party(16);
  known(state, crew[0], 5);
  state.parasite.rival.known = false;
  const lost: ReturnType<typeof step> = [];
  const strain = crew[0].mind.strain;
  assert.equal(contestLost(state, crew[0], 0.2, lost), true);
  assert.equal(crew[0].mind.strain, strain + LOST_STRAIN);
  assert.equal(state.parasite.rival.known, true);
  assert.ok(lost.some((e) => e.type === "note" && /Someone else is whispering/.test(e.text)));
  assert.equal(contestLost(state, crew[0], 0.95, []), false, "a fitting thought wins");
});

test("no contest outside the window, on another man, or with the rival off", () => {
  const { state, crew } = party(17);
  known(state, crew[0], 5);
  assert.equal(contestLost(state, crew[1], 0.1, []), false, "another man");
  state.step += RIVAL_WINDOW_STEPS;
  assert.equal(contestLost(state, crew[0], 0.1, []), false, "the whisper has faded");
  state.step -= RIVAL_WINDOW_STEPS;
  state.parasite.rival.lastWhisper = null;
  assert.equal(contestLost(state, crew[0], 0.1, []), false, "it has not whispered");
  state.parasite.rival.lastWhisper = state.step;
  state.parasite.rival.on = false;
  assert.equal(contestLost(state, crew[0], 0.1, []), false, "off");
  state.parasite.rival.on = true;
  state.parasite.rival.gone = true;
  assert.equal(contestLost(state, crew[0], 0.1, []), false, "gone");
});

test("a nudge to a carrier the rival holds runs the contest through the real command", () => {
  const { state, crew } = party(18);
  makeCarrier(crew[0]);
  known(state, crew[0], 10);
  state.parasite.rival.known = false;
  step(state, [{ kind: "nudge", actor: crew[0].id, nudge: "go", x: crew[0].x + 2, y: crew[0].y }]);
  assert.equal(state.parasite.rival.known, true);
});

test("cooperate: ours always gets through and the rival shares focus each hour", () => {
  const { state, crew } = party(19);
  known(state, crew[0], 10);
  assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "cooperate" }])), []);
  assert.equal(state.parasite.rival.stance, "cooperate");
  assert.equal(rejected(step(state, [{ kind: "rival", action: "cooperate" }])).length, 1, "already so");
  assert.equal(contestLost(state, crew[0], 0, []), false);
  state.parasite.focus = 10;
  state.step = dayStart(RIVAL_DAY);
  updateRival(state, []);
  assert.equal(state.parasite.focus, 10 + COOPERATE_FOCUS);
});

test("outcompete: each win loosens its hold, at none it leaves, weaker, for the next man, then it is gone", () => {
  const { state, crew } = party(20);
  known(state, crew[0], 3);
  assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "outcompete" }])), []);
  const rival = state.parasite.rival;
  for (let n = 0; n < RIVAL_HOLD; n++) assert.equal(contestLost(state, crew[0], 0.9, []), false);
  assert.equal(rival.host, crew[1].id, "on to the other companion");
  assert.equal(rival.level, 2);
  assert.equal(rival.hold, RIVAL_HOLD);
  assert.deepEqual(rival.driven, [crew[0].id]);
  rival.lastWhisper = state.step;
  for (let n = 0; n < RIVAL_HOLD; n++) contestLost(state, crew[1], 0.9, []);
  assert.equal(rival.level, 1);
  assert.equal(rival.host, null, "nobody left to take: it ends");
  assert.equal(rival.gone, true);
  assert.equal(rival.stance, "none");
  state.step = dayStart(RIVAL_DAY + 2);
  updateRival(state, []);
  assert.equal(rival.host, null, "it does not come back");
});

test("a rival whose host died moves on or ends", () => {
  const { state, crew } = party(21);
  known(state, crew[0], 4);
  crew[0].dead = true;
  state.step = dayStart(RIVAL_DAY);
  updateRival(state, []);
  assert.equal(state.parasite.rival.host, crew[1].id);
  assert.equal(state.parasite.rival.level, 3);
});

test("expel: costs focus, may fail, and a win sends it off weaker", () => {
  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { state, host, crew } = party(seed);
    levelTo(state, 4);
    known(state, crew[0], 3);
    state.parasite.focus = 40;
    const sus = host.mind.suspicion;
    assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "expel" }])), [], `seed ${seed}`);
    assert.ok(state.parasite.focus <= 40 - EXPEL_FOCUS + 1, "focus is spent");
    const rival = state.parasite.rival;
    if (rival.level < 3) {
      won += 1;
      assert.ok(rival.host !== crew[0].id, "it left that man");
    } else {
      lost += 1;
      assert.equal(rival.host, crew[0].id);
      assert.ok(host.mind.suspicion > sus, "a failed push makes him wonder");
    }
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("expel and absorb need focus and a living host", () => {
  const { state, host, crew } = party(22);
  levelTo(state, 5);
  known(state, crew[0], 2);
  state.parasite.focus = EXPEL_FOCUS - 1;
  assert.match(rejected(step(state, [{ kind: "rival", action: "expel" }]))[0] ?? "", /focus/);
  state.parasite.focus = ABSORB_FOCUS - 1;
  assert.match(rejected(step(state, [{ kind: "rival", action: "absorb" }]))[0] ?? "", /focus/);
  assert.ok(state.parasite.focus >= ABSORB_FOCUS - 1 - 1, "nothing was spent");
  state.parasite.adrift = { sinceStep: state.step };
  assert.match(rejected(step(state, [{ kind: "rival", action: "expel" }]))[0] ?? "", /no host/);
  state.parasite.adrift = null;
  host.dead = true;
  assert.match(rejected(step(state, [{ kind: "rival", action: "absorb" }]))[0] ?? "", /no host|dead/);
});

test("absorb: only if as strong, a win is big xp and taint, a loss makes it stronger", () => {
  const weak = party(23);
  levelTo(weak.state, 2);
  known(weak.state, weak.crew[0], 5);
  weak.state.parasite.focus = 80;
  assert.match(rejected(step(weak.state, [{ kind: "rival", action: "absorb" }]))[0] ?? "", /stronger/);
  assert.equal(weak.state.parasite.focus >= 79, true, "refused before any cost");

  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { state, host, crew } = party(seed);
    levelTo(state, 5);
    known(state, crew[0], 4);
    state.parasite.focus = 80;
    const xp = state.parasite.xp;
    const sus = host.mind.suspicion;
    assert.deepEqual(rejected(step(state, [{ kind: "rival", action: "absorb" }])), [], `seed ${seed}`);
    const rival = state.parasite.rival;
    if (rival.gone) {
      won += 1;
      assert.ok(state.parasite.xp > xp, "xp for the swallowed voice");
      assert.equal(state.parasite.taint.corruption, ABSORB_CORRUPTION);
      assert.equal(rival.host, null);
    } else {
      lost += 1;
      assert.equal(rival.level, 5, "it comes away stronger");
      assert.ok(host.mind.suspicion > sus);
    }
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("the rival survives a save and is in the hash", () => {
  const a = createState(55);
  step(a, [{ kind: "rival", action: "on" }]);
  for (let n = 0; n < 100; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.parasite.rival, a.parasite.rival);
  assert.equal(hashState(loaded.state), hashState(a));
  const b = createState(55);
  for (let n = 0; n < 101; n++) step(b, []);
  assert.notEqual(hashState(b), hashState(a), "the setting is in the hash");
});
