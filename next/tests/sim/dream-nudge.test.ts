// Whispered dreams (P7e-1, plan.md 8c): a nudge to a sleeping host is
// cheaper in strain and suspicion, lands more easily, waits for him to
// wake, fades after a few hours, and is limited to one a night.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DREAM_FADE_PER_DAY, DREAM_GAP_STEPS, DREAM_TELL_AT, DREAM_WINDOW_STEPS, dreamRefusal, dreamable,
  dreamsOdd, fadeDreams,
} from "../../src/rules/dream-nudge.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import { hashState } from "../../src/sim/hash.ts";
import { updateMind } from "../../src/sim/mind.ts";
import { parasiteDaily } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const reasons = (events: ReturnType<typeof step>): string[] =>
  events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);

function sleeper(seed: number): { state: SimState; id: number } {
  const state = createState(seed);
  const host = state.actors[0];
  assert.ok(host);
  host.asleep = true;
  host.needs.energy = 20; // tired, so nothing about him needs seeing to first
  return { state, id: host.id };
}

const go = (id: number, state: SimState) => ({
  kind: "nudge" as const, actor: id, nudge: "go" as const,
  x: (state.actors[0]?.x ?? 0) + 3, y: state.actors[0]?.y ?? 0,
});

test("rules: only act-thoughts can be dreamed, one a night, odd after a run", () => {
  for (const kind of ["go", "do", "make", "use"]) assert.equal(dreamable(kind), true);
  for (const kind of ["sleep", "suggest", "invite", "hunch", "insight", "gift", "hush"]) {
    assert.equal(dreamable(kind), false);
    assert.equal(dreamRefusal(kind, null), "he is asleep");
  }
  assert.equal(dreamRefusal("go", null), null);
  assert.ok(dreamRefusal("go", DREAM_GAP_STEPS - 1));
  assert.equal(dreamRefusal("go", DREAM_GAP_STEPS), null);
  assert.equal(dreamsOdd(DREAM_TELL_AT - 1), false);
  assert.equal(dreamsOdd(DREAM_TELL_AT), true);
  assert.equal(fadeDreams(2), 2 - DREAM_FADE_PER_DAY);
  assert.equal(fadeDreams(0), 0);
});

test("a dream to a sleeper is heard, costs strain, and waits as a dream", () => {
  const { state, id } = sleeper(51);
  const host = state.actors[0];
  assert.ok(host);
  const events = step(state, [go(id, state)]);
  assert.deepEqual(reasons(events), []);
  assert.ok(host.mind.strain > 0, "it still costs him");
  assert.equal(state.parasite.lastDream, 0);
  assert.equal(state.parasite.dreams, 1);
  const pending = host.mind.pending;
  if (pending) { // accepted or put off: either way it waits as a dream
    assert.equal(pending.dream, true);
    assert.equal(pending.waitIdle, true);
  }
});

test("a dream costs half the strain of the same thought awake", () => {
  const awake = createState(52);
  const ha = awake.actors[0];
  assert.ok(ha);
  ha.needs.energy = 20;
  const asleep = sleeper(52);
  const hb = asleep.state.actors[0];
  assert.ok(hb);
  step(awake, [go(ha.id, awake)]);
  step(asleep.state, [go(hb.id, asleep.state)]);
  assert.ok(ha.mind.strain > 0 && hb.mind.strain > 0);
  assert.ok(hb.mind.strain < ha.mind.strain, "half price in sleep");
});

test("one dream a night: the second is refused and costs nothing", () => {
  const { state, id } = sleeper(53);
  const host = state.actors[0];
  assert.ok(host);
  step(state, [go(id, state)]);
  const strain = host.mind.strain;
  host.mind.pending = null;
  assert.equal(reasons(step(state, [go(id, state)])).length, 1);
  assert.equal(host.mind.strain <= strain, true);
  assert.equal(state.parasite.dreams, 1);
});

test("a thought that cannot be dreamed is still refused, and carriers are not dreamed", () => {
  const { state, id } = sleeper(54);
  assert.deepEqual(reasons(step(state, [{ kind: "nudge", actor: id, nudge: "invite" }])), ["he is asleep"]);
  assert.deepEqual(reasons(step(state, [{ kind: "nudge", actor: id, nudge: "sleep" }])), ["he is asleep"]);
  const mate = state.actors[1];
  if (mate) {
    mate.asleep = true;
    mate.mind.infection.stage = "carrier";
    assert.deepEqual(reasons(step(state, [{ kind: "nudge", actor: mate.id, nudge: "go", x: mate.x, y: mate.y }])),
      ["he is asleep"]);
  }
});

test("the dream waits while he sleeps, lands on waking, and fades if he never gets to it", () => {
  const { state } = sleeper(55);
  const host = state.actors[0];
  assert.ok(host);
  host.mind.pending = {
    kind: "go", act: { t: "go", x: host.x + 2, y: host.y }, due: 0, waitIdle: true,
    until: DREAM_WINDOW_STEPS, dream: true,
  };
  state.step = 10;
  assert.deepEqual(updateMind(state), [], "asleep: nothing happens");
  assert.equal(host.mind.pending?.until, 10 + DREAM_WINDOW_STEPS, "the window starts at waking");
  state.step = 5000;
  assert.deepEqual(updateMind(state), []);
  assert.ok(host.mind.pending, "still there after a long sleep");
  host.asleep = false;
  host.action = null;
  host.order = null;
  host.task = null;
  const due = updateMind(state);
  assert.equal(due.length, 1, "he wakes with the urge");
  assert.equal(due[0]?.kind, "moveTo");
  assert.equal(host.mind.pending, null);

  // Awake and busy past the window: it fades.
  host.mind.pending = {
    kind: "go", act: { t: "go", x: host.x, y: host.y }, due: 0, waitIdle: true, until: 100, dream: true,
  };
  host.order = { kind: "moveTo" } as never;
  state.step = 200;
  assert.deepEqual(updateMind(state), []);
  assert.equal(host.mind.pending, null, "the urge faded");
});

test("too many dreams look odd, and the count fades by day", () => {
  const { state } = sleeper(56);
  const host = state.actors[0];
  assert.ok(host);
  state.parasite.dreams = 2;
  state.parasite.lastDream = null;
  const before = host.mind.suspicion;
  step(state, [go(host.id, state)]);
  assert.equal(state.parasite.dreams, 3);
  assert.ok(host.mind.suspicion > before, "the third dream in a run looks odd");
  parasiteDaily(state, host, []);
  assert.equal(state.parasite.dreams, 2);
});

test("dream state is saved, backfilled, in the hash, and replays", () => {
  assert.equal(cleanParasite({ xp: 0 }).lastDream, null);
  assert.equal(cleanParasite({ xp: 0 }).dreams, 0);
  assert.equal(cleanParasite({ xp: 0, dreams: -4, lastDream: "x" }).dreams, 0);
  assert.equal(cleanParasite({ xp: 0, dreams: 9999 }).dreams, 99);

  const a = sleeper(57).state;
  const b = sleeper(57).state;
  step(a, [go(a.actors[0]?.id ?? 0, a)]);
  step(b, []);
  assert.notEqual(hashState(a), hashState(b));
  for (let n = 0; n < 100; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.dreams, a.parasite.dreams);
  assert.equal(loaded.state.parasite.lastDream, a.parasite.lastDream);
  for (let n = 0; n < 100; n++) {
    step(a, []);
    step(loaded.state, []);
  }
  assert.equal(hashState(loaded.state), hashState(a));
});
