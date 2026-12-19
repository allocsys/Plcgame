// Wants come and go in the sim (FLOW-6b): a dream is lived out and replaced,
// an unfed dream turns him restless, a companion who keeps taking his work
// earns a grudge that fades. updateWantLife reads one step's events, so each
// test hands it the events it wants. Deterministic, no RNG.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasEffect } from "../../src/rules/mood.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { GRUDGE_DAYS, GRUDGE_FIT, IGNORE_DAYS, RENEW_DAYS } from "../../src/rules/want-life.ts";
import type { Want } from "../../src/rules/wants.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { updateWantLife } from "../../src/sim/want-life.ts";
import { wantFit } from "../../src/sim/wants.ts";
import { notes, party } from "./purger-helpers.ts";

const craft: Want = { kind: "dream", id: "craft" };
const others: Want = { kind: "dream", id: "others" };
const lookout: Want = { kind: "dream", id: "lookout" };
const water: Want = { kind: "fear", id: "water" };

function run(state: SimState, ...events: SimEvent[]): SimEvent[] {
  const out = [...events];
  updateWantLife(state, out);
  return out;
}
const done = (actor: ActorState, action: string, target: number | null): SimEvent =>
  ({ type: "actionCompleted", actor: actor.id, action, target } as SimEvent);
const textOf = (events: SimEvent[]): string[] => notes(events as never);

test("want-life: nothing happens before his wants are drawn", () => {
  const { state, host } = party(7);
  host.skillXp.crafting = 1e6;
  assert.deepEqual(run(state), []);
  assert.deepEqual(host.mind.wants, []);
});

test("want-life: a lived-out dream goes, he is glad, and a new one comes after a few days", () => {
  const { state, host } = party(7);
  host.mind.wants = [craft, water];
  host.skillXp.crafting = 1e6;
  state.step = 100;
  const events = run(state);
  assert.deepEqual(host.mind.wants, [water], "the fear stays");
  assert.deepEqual(host.mind.wantLife.done, ["craft"]);
  assert.equal(host.mind.wantLife.renewAt, 100 + RENEW_DAYS * STEPS_PER_DAY);
  assert.ok(textOf(events).some((t) => t.includes("done what he dreamed of")));
  assert.ok(hasEffect(host.effects, state.step, "inspired"));
  state.step = 100 + RENEW_DAYS * STEPS_PER_DAY - 1;
  assert.deepEqual(run(state), [], "not yet");
  state.step += 1;
  const later = run(state);
  const dream = host.mind.wants.find((w) => w.kind === "dream");
  assert.ok(dream && dream.id !== "craft", "a different dream");
  assert.ok(host.mind.wants.some((w) => w.kind === "fear"));
  assert.ok(textOf(later).some((t) => t.includes("new thing is on his mind")));
  assert.equal(host.mind.wantLife.renewAt, null);
  assert.equal(host.mind.wantLife.fed, state.step, "the new dream starts fed");
});

test("want-life: finding a site finishes the others dream; a lookout in camp finishes lookout", () => {
  const { state, host } = party(7);
  host.mind.wants = [others, water];
  const site = makeEntity(allocateId(state), "site", host.x, host.y);
  state.entities.push(site);
  run(state, done(host, "search", site.id));
  assert.deepEqual(host.mind.wants, [water]);
  const b = party(7);
  b.host.mind.wants = [lookout, water];
  run(b.state);
  assert.deepEqual(b.host.mind.wants, [lookout, water], "no lookout yet");
  b.state.entities.push(makeEntity(allocateId(b.state), "lookout", b.host.x, b.host.y));
  run(b.state);
  assert.deepEqual(b.host.mind.wants, [water]);
});

test("want-life: once every dream is lived out no new one is drawn", () => {
  const { state, host } = party(7);
  host.mind.wants = [lookout, water];
  host.mind.wantLife.done = ["craft", "others"];
  state.entities.push(makeEntity(allocateId(state), "lookout", host.x, host.y));
  run(state);
  assert.equal(host.mind.wantLife.renewAt !== null, true);
  state.step = host.mind.wantLife.renewAt as number;
  run(state);
  assert.deepEqual(host.mind.wants, [water]);
});

test("want-life: a dream unfed for days makes him restless, once, and feeding it resets the count", () => {
  const { state, host } = party(7);
  host.mind.wants = [craft, water];
  state.step = 0;
  run(state); // first seen: the count starts
  assert.equal(host.mind.wantLife.fed, 0);
  state.step = (IGNORE_DAYS - 1) * STEPS_PER_DAY;
  assert.ok(!textOf(run(state)).some((t) => t.includes("restless")));
  state.step = IGNORE_DAYS * STEPS_PER_DAY;
  assert.ok(textOf(run(state)).some((t) => t.includes("restless")));
  assert.ok(hasEffect(host.effects, state.step, "restless"));
  assert.ok(!textOf(run(state)).some((t) => t.includes("restless")), "not again while it lasts");

  const fresh = party(7);
  fresh.host.mind.wants = [craft, water];
  fresh.state.step = 0;
  run(fresh.state);
  fresh.state.step = (IGNORE_DAYS - 1) * STEPS_PER_DAY + 5;
  run(fresh.state, done(fresh.host, "make", null)); // he made something
  fresh.state.step = IGNORE_DAYS * STEPS_PER_DAY;
  assert.ok(!textOf(run(fresh.state)).some((t) => t.includes("restless")));
  assert.ok(!hasEffect(fresh.host.effects, fresh.state.step, "restless"));
});

function chasing(state: SimState, host: ActorState): number {
  const tree = makeEntity(allocateId(state), "tree", host.x + 2, host.y);
  state.entities.push(tree);
  host.task = { act: "chop", reason: "wood", claim: null, target: tree.id, x: null, y: null, phase: "travel", ordered: false, atStep: state.step };
  return tree.id;
}

test("want-life: a companion who twice takes what he was after earns a grudge, then it fades", () => {
  const { state, host, crew } = party(7);
  host.mind.wants = [craft, water];
  state.step = STEPS_PER_DAY;
  const target = chasing(state, host);
  const first = run(state, done(crew[0], "chop", target));
  assert.equal(host.mind.wantLife.grudge, null, "one steal is only a bad day");
  assert.ok(!textOf(first).some((t) => t.includes("sore at")));
  state.step += 100;
  const second = run(state, done(crew[0], "chop", target));
  assert.deepEqual(host.mind.wantLife.grudge, { who: crew[0].id, until: state.step + GRUDGE_DAYS * STEPS_PER_DAY });
  assert.ok(textOf(second).some((t) => t.includes(`sore at ${crew[0].name}`)));
  // He asks less well of the one he is sore at, and of nobody else.
  const act = { t: "suggest", who: crew[0].id, action: "chop", target: null, queue: false } as const;
  assert.ok(Math.abs(wantFit(state, host, act, 0.6) - (0.6 + GRUDGE_FIT)) < 1e-9);
  assert.equal(wantFit(state, host, { ...act, who: crew[1].id }, 0.6), 0.6);
  // It fades at the first dawn after it runs out.
  const until = (host.mind.wantLife.grudge as { until: number }).until;
  state.step = Math.ceil(until / STEPS_PER_DAY) * STEPS_PER_DAY;
  const faded = run(state);
  assert.equal(host.mind.wantLife.grudge, null);
  assert.ok(textOf(faded).some((t) => t.includes("let go of his grudge")));
});

test("want-life: lending a hand is not stealing, and a thief who is gone costs him nothing", () => {
  const { state, host, crew } = party(7);
  host.mind.wants = [craft, water];
  state.step = STEPS_PER_DAY;
  const target = chasing(state, host);
  run(state, done(crew[0], "hut", target), done(crew[0], "hut", target));
  assert.equal(host.mind.wantLife.steals, null, "building is not a taking act");
  run(state, done(crew[0], "chop", target + 99));
  assert.equal(host.mind.wantLife.steals, null, "a different target is not his");
  run(state, done(crew[0], "chop", target));
  run(state, done(crew[0], "chop", target));
  assert.ok(host.mind.wantLife.grudge);
  crew[0].dead = true;
  state.step = 2 * STEPS_PER_DAY;
  assert.equal(textOf(run(state)).some((t) => t.includes("let go")), false, "no line for the dead");
  assert.equal(host.mind.wantLife.grudge, null);
});
