// P2 nudge command: accept, defer, resist, override, refuse, lag,
// recovery (plan.md sections 2-6).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFER_FIT, nudgeCost, nudgeLagSteps } from "../../src/rules/mind.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

function nudgeGo(state: SimState): SimEvent[] {
  const who = hero(state);
  return step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x, y: who.y }]);
}

type Answer = "accept" | "defer" | "resist" | "none";
function answerOf(state: SimState): Answer {
  const mind = hero(state).mind;
  if (mind.pending) return mind.pending.waitIdle ? "defer" : "accept";
  return mind.recent.length > 0 ? "resist" : "none";
}

// A fresh state, set up, nudged once, whose answer is the wanted one.
function withAnswer(want: Answer, setup: (state: SimState) => void = () => {}): SimState {
  for (let seed = 1; seed <= 300; seed++) {
    const state = createState(seed);
    setup(state);
    nudgeGo(state);
    if (answerOf(state) === want) return state;
  }
  throw new Error(`no seed gave ${want}`);
}

const near = (a: number, b: number, eps = 0.05): boolean => Math.abs(a - b) < eps;

// Something that marks a thought turned into a real order.
const APPLIED = new Set(["orderSet", "pathFailed", "arrived"]);
const applied = (events: SimEvent[]): boolean => events.some((e) => APPLIED.has(e.type));

test("a neutral thought is accepted or put off, never shrugged off", () => {
  const tally: Record<Answer, number> = { accept: 0, defer: 0, resist: 0, none: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const state = createState(seed);
    nudgeGo(state);
    tally[answerOf(state)] += 1;
  }
  assert.ok(tally.accept > 0, "some are accepted");
  assert.ok(tally.defer > 0, "some are put off");
  assert.equal(tally.resist, 0);
  assert.equal(tally.none, 0);
});

test("accepting costs the full price, putting off costs half", () => {
  const price = nudgeCost("go", 0.5, 0);
  assert.ok(near(hero(withAnswer("accept")).mind.strain, price));
  assert.ok(near(hero(withAnswer("defer")).mind.strain, price / 2));
});

test("a thought he dislikes is resisted: full strain and a suspicion bump", () => {
  const state = withAnswer("resist", (s) => { hero(s).needs.hunger = 30; });
  const mind = hero(state).mind;
  assert.equal(mind.pending, null);
  assert.ok(near(mind.strain, nudgeCost("go", 0.35, 0), 0.1));
  assert.ok(mind.suspicion > 1.9, `suspicion ${mind.suspicion}`);
});

test("an accepted thought becomes his own order after the lag", () => {
  const state = withAnswer("accept");
  const lag = nudgeLagSteps(0, 1);
  let seen = false;
  for (let n = 0; n < lag - 2; n++) seen = applied(step(state, [])) || seen;
  assert.ok(!seen, "nothing happens before the lag is over");
  assert.ok(hero(state).mind.pending, "still pending");
  for (let n = 0; n < 6; n++) seen = applied(step(state, [])) || seen;
  assert.ok(seen, "the thought was acted on");
  assert.equal(hero(state).mind.pending, null);
});

test("a put-off thought waits for an idle hero, then acts", () => {
  const state = withAnswer("defer");
  const pending = hero(state).mind.pending;
  assert.ok(pending && pending.follow !== undefined && pending.follow >= DEFER_FIT && pending.follow <= 1);
  pending.follow = 1; // the maybe goes his way
  let seen = false;
  for (let n = 0; n < nudgeLagSteps(0, 1) * 3 + 5; n++) seen = applied(step(state, [])) || seen;
  assert.ok(seen, "acted once the longer lag passed");
  assert.equal(hero(state).mind.pending, null);
});

test("a put-off thought fades if he stays engaged", () => {
  const state = withAnswer("defer");
  hero(state).order = { kind: "say", text: "hmm" };
  let seen = false;
  for (let n = 0; n < 700; n++) seen = applied(step(state, [])) || seen;
  assert.ok(!seen, "never acted");
  assert.equal(hero(state).mind.pending, null, "faded");
});

test("a pressing need beats the thought at no cost", () => {
  const state = createState(5);
  hero(state).needs.hunger = 10;
  const events = nudgeGo(state);
  const mind = hero(state).mind;
  assert.equal(answerOf(state), "none");
  assert.equal(mind.pending, null);
  assert.equal(mind.strain, 0);
  assert.equal(mind.suspicion, 0);
  assert.ok(events.some((e) => e.type === "note"));
  assert.ok(!events.some((e) => e.type === "commandRejected"));
});

test("past the refuse band he will not listen, and pays nothing", () => {
  const state = createState(6);
  hero(state).mind.strain = 90;
  nudgeGo(state);
  const mind = hero(state).mind;
  assert.equal(answerOf(state), "none");
  assert.ok(mind.strain <= 90);
  assert.equal(mind.recent.length, 0);
});

test("hush drops a pending thought and costs nothing", () => {
  const state = withAnswer("accept");
  const before = hero(state).mind.strain;
  step(state, [{ kind: "nudge", actor: hero(state).id, nudge: "hush" }]);
  assert.equal(hero(state).mind.pending, null);
  assert.ok(hero(state).mind.strain <= before);
});

test("revelations, bad targets, unknown items and sleepers are rejected", () => {
  const state = createState(7);
  const id = hero(state).id;
  const rejected = (events: SimEvent[]): boolean => events.some((e) => e.type === "commandRejected");
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "gift" }])));
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "do" }])));
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "use", item: "no-such-thing" }])));
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "go" }])));
  hero(state).asleep = true;
  // Thoughts that cannot become a dream are refused (whispered dreams, P7e-1).
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "sleep" }])));
  assert.ok(rejected(step(state, [{ kind: "nudge", actor: id, nudge: "invite" }])));
  assert.equal(hero(state).mind.recent.length, 0);
});

test("strain heals and suspicion fades, never below the residue floor", () => {
  const state = createState(8);
  const mind = hero(state).mind;
  mind.strain = 50;
  mind.residue = 20;
  mind.suspicion = 30;
  for (let n = 0; n < 750; n++) step(state, []); // one game hour
  assert.ok(mind.strain < 49 && mind.strain > 46, `strain ${mind.strain}`);
  assert.ok(mind.suspicion < 30 && mind.suspicion >= 20, `suspicion ${mind.suspicion}`);
  const floor = createState(9);
  const low = hero(floor).mind;
  low.residue = 30;
  low.suspicion = 30;
  for (let n = 0; n < 750; n++) step(floor, []);
  assert.equal(low.suspicion, 30);
});

test("the same seed and the same nudges replay the same", () => {
  const run = (): number => {
    const state = createState(11);
    nudgeGo(state);
    for (let n = 0; n < 150; n++) step(state, []);
    return hashState(state);
  };
  assert.equal(run(), run());
});

test("a put-off thought is only a maybe: when it does not suit him it drops", () => {
  const state = withAnswer("defer");
  const pending = hero(state).mind.pending;
  assert.ok(pending);
  pending.follow = 0; // he does not take it up
  const notes: string[] = [];
  let seen = false;
  for (let n = 0; n < nudgeLagSteps(0, 1) * 3 + 5; n++) {
    const events = step(state, []);
    seen = applied(events) || seen;
    for (const e of events) if (e.type === "note") notes.push(e.text);
  }
  assert.ok(!seen, "never acted");
  assert.equal(hero(state).mind.pending, null, "dropped");
  assert.ok(notes.some((t) => /second thought/.test(t)), "he says so");
});
