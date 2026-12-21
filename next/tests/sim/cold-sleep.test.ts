import assert from "node:assert/strict";
import { test } from "node:test";
import { updateNeeds } from "../../src/sim/needs.ts";
import { candidates } from "../../src/sim/party-decide.ts";
import { COLD_WAKE, WARMED } from "../../src/sim/sleep.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import type { SimEvent } from "../../src/sim/events.ts";

function sleeper(warmth: number, fire: boolean): { state: SimState; hero: ActorState } {
  const state = createState(3);
  state.entities = state.entities.filter((e) => e.kind !== "campfire");
  const hero = state.actors[0] as ActorState;
  if (fire) {
    const camp = makeEntity(allocateId(state), "campfire", hero.x, hero.y);
    camp.lit = true;
    camp.fuelSteps = 10_000;
    state.entities.push(camp);
  }
  hero.needs.warmth = warmth;
  hero.needs.energy = 20;
  return { state, hero };
}

test("a cold sleeper with no fire wakes before warmth is empty", () => {
  const { state, hero } = sleeper(COLD_WAKE - 1, false);
  hero.asleep = true;
  hero.order = { kind: "sleep" };
  const events: SimEvent[] = [];
  updateNeeds(state, events);
  assert.equal(hero.asleep, false);
  assert.ok(events.some((e) => e.type === "woke" && e.reason === "critical"));
});

test("a cold sleeper by a lit fire sleeps on", () => {
  const { state, hero } = sleeper(COLD_WAKE - 1, true);
  hero.asleep = true;
  hero.order = { kind: "sleep" };
  updateNeeds(state, []);
  assert.equal(hero.asleep, true);
});

test("someone still cold stays by the fire instead of walking off", () => {
  const { state, hero } = sleeper(WARMED - 10, true);
  hero.needs.energy = 90;
  const best = candidates(state, hero)[0];
  assert.equal(best?.reason, "warming by the fire");
});
