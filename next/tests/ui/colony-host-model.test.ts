// Colony C-4 host model: colony.hostId (not actors[0]) drives
// card star, inspector title, daimon line/offer/slip, witness
// sign chips and the ask-host prompt state.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startColony } from "../../src/sim/colony.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";
import { hostIdOf, hostModel, signChip } from "../../src/ui/colony-host-model.ts";
import { personCards, personInspector } from "../../src/ui/colony-model.ts";

function fresh(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  state.actors.push(mate);
  startColony(state, mate.id); // host is NOT actors[0]
  state.daimonName = "Vess";
  state.daimon = { hold: 60 };
  return { state, hero, mate };
}

test("hostId: card star and inspector follow colony.hostId", () => {
  const { state, hero, mate } = fresh();
  assert.equal(hostIdOf(state), mate.id);
  const cards = personCards(state);
  assert.equal(cards.find((c) => c.id === mate.id)?.host, true);
  assert.equal(cards.find((c) => c.id === hero.id)?.host, false);
  assert.match(personInspector(state, mate.id)?.title ?? "", /Mara ★ host/);
  assert.doesNotMatch(personInspector(state, hero.id)?.title ?? "", /host/);
  const model = hostModel(state);
  assert.equal(model?.hostId, mate.id);
  assert.match(model?.line ?? "", /Vess rides quiet in Mara/);
  assert.equal(model?.commandsLive, false,
    "stub contract: sim commands reject a non-hero host until Charlie lands");
});

test("offer: line, label and ring share on the host model/card", () => {
  const { state, mate } = fresh();
  (state.daimon as NonNullable<SimState["daimon"]>).offer =
    { kind: "flight", until: state.step + 60 };
  const model = hostModel(state);
  assert.match(model?.line ?? "", /Vess offers: take its legs/);
  assert.equal(model?.offer?.label, "Take its legs");
  assert.ok((model?.offer?.share ?? 0) > 0);
  assert.equal(personCards(state).find((c) => c.id === mate.id)?.offer, true);
});

test("takeover: slip state, witness chips, ask prompt", () => {
  const { state, hero, mate } = fresh();
  const daimon = state.daimon as NonNullable<SimState["daimon"]>;
  daimon.slip = { kind: "well", start: state.step,
    until: state.step + 100, ring: 0.4, turn: 1 };
  daimon.seen = { [hero.id]: { signs: 3 }, [mate.id]: { signs: 1, told: true } };
  daimon.asking = { who: hero.id, until: state.step + 100 };
  const model = hostModel(state);
  assert.match(model?.slip?.label ?? "", /well/);
  assert.equal(model?.slip?.ring, 0.4);
  assert.equal(model?.offer, null, "slip hides any offer");
  assert.equal(model?.witnesses[0]?.willAsk, true);
  assert.equal(model?.asking?.name, hero.name);
  assert.equal(signChip(model), "◉ 3/3");
  const card = personCards(state).find((c) => c.id === mate.id);
  assert.equal(card?.taken, true);
  assert.equal(card?.glyph, "◉");
  assert.equal(card?.signs, "◉ 3/3");
});
