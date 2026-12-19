// Wants come and go in the sim (FLOW-6b): a dream is lived out and replaced,
// an unfed dream turns him restless. updateWantLife reads one step's events,
// so each test hands it the events it wants. Deterministic, no RNG.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasEffect } from "../../src/rules/mood.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { IGNORE_DAYS, RENEW_DAYS } from "../../src/rules/want-life.ts";
import type { Want } from "../../src/rules/wants.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { updateWantLife } from "../../src/sim/want-life.ts";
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
