// Carrier nudges (plan.md 8b, P7c-3): a carrier is nudged by actor id,
// resolves the thought on his own mind, heals on his own, costs more
// per carrier held, and loses the voice when there is no host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_RECOVER_AWAKE } from "../../src/rules/mind.ts";
import { nudgeUpkeep } from "../../src/rules/infection.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(seed: number): { state: SimState; hero: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  for (const mate of crew) {
    mate.x = hero.x + 1;
    mate.y = hero.y;
    mate.rel.bond = 80;
    mate.needs.hunger = 100;
    mate.needs.thirst = 100;
    mate.needs.warmth = 100;
    mate.needs.energy = 100;
  }
  return { state, hero, crew };
}
// Something that marks a thought turned into a real order.
const APPLIED = new Set(["orderSet", "pathFailed", "arrived"]);
const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};
const goNudge = (mate: ActorState) =>
  ({ kind: "nudge", actor: mate.id, nudge: "go", x: mate.x + 2, y: mate.y } as const);
const rejected = (events: SimEvent[]): string | null => {
  const hit = events.find((e) => e.type === "commandRejected");
  return hit && hit.type === "commandRejected" ? hit.reason : null;
};

test("only a carrier can be nudged besides the host", () => {
  const { state, crew } = party(7);
  const [plain] = crew;
  assert.match(rejected(step(state, [goNudge(plain)])) ?? "", /only the host or a carrier/);
  makeCarrier(plain);
  assert.equal(rejected(step(state, [goNudge(plain)])), null);
});

test("a carrier takes no revelations and cannot lead", () => {
  const { state, crew } = party(7);
  const [carrier] = crew;
  makeCarrier(carrier);
  const kinds = [
    { nudge: "insight", skill: "fishing" }, { nudge: "gift", stat: "will" },
    { nudge: "hunch", recipe: "spear" }, { nudge: "suggest", action: "chop" },
    { nudge: "invite" },
  ] as const;
  for (const extra of kinds) {
    const reason = rejected(step(state, [{ kind: "nudge", actor: carrier.id, ...extra }]));
    assert.ok(reason, `${extra.nudge} should be refused`);
  }
});

test("an accepted carrier thought becomes his own order after the lag", () => {
  let seen = false;
  for (let seed = 1; seed <= 60 && !seen; seed++) {
    const { state, crew } = party(seed);
    const [carrier] = crew;
    makeCarrier(carrier);
    step(state, [goNudge(carrier)]);
    const pending = carrier.mind.pending;
    if (!pending || pending.waitIdle) continue;
    assert.equal(state.actors[0]?.mind.pending, null, "the host was not nudged");
    let ordered = false;
    for (let n = 0; n < 400 && !ordered; n++) {
      ordered = step(state, []).some((e) => APPLIED.has(e.type) && "actor" in e && e.actor === carrier.id);
    }
    assert.ok(ordered, "his thought turned into an order");
    assert.equal(carrier.mind.pending, null);
    seen = true;
  }
  assert.ok(seen, "some seed accepts the thought");
});

test("a carrier's strain and suspicion heal on their own", () => {
  const { state, crew } = party(7);
  const [carrier] = crew;
  makeCarrier(carrier);
  carrier.mind.strain = 40;
  carrier.mind.suspicion = 30;
  for (let n = 0; n < STEPS_PER_OLD_TICK * 2; n++) step(state, []);
  assert.ok(carrier.mind.strain < 40 - STRAIN_RECOVER_AWAKE, "strain eased");
  assert.ok(carrier.mind.suspicion < 30, "suspicion faded");
});

test("each carrier held makes a nudge cost more", () => {
  const cost = (carriers: number): number => {
    const { state, hero, crew } = party(11);
    crew.slice(0, carriers).forEach(makeCarrier);
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: hero.x + 2, y: hero.y }]);
    return hero.mind.strain;
  };
  const none = cost(0);
  const two = cost(2);
  assert.ok(none > 0, "the nudge cost him something");
  assert.ok(Math.abs(two / none - nudgeUpkeep(2)) < 0.05, `ratio ${two / none}`);
});

test("with no living host a carrier's thought is dropped", () => {
  const { state, hero, crew } = party(7);
  const [carrier] = crew;
  makeCarrier(carrier);
  carrier.mind.pending = {
    kind: "go", act: { t: "go", x: carrier.x + 2, y: carrier.y }, due: state.step + 5,
    waitIdle: false, until: state.step + 5,
  };
  state.parasite.adrift = { sinceStep: state.step };
  hero.dead = true;
  step(state, []);
  assert.equal(carrier.mind.pending, null);
});
