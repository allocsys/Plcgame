import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../../src/rules/combat.ts";
import * as D from "../../src/rules/daimon.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { updateAllies } from "../../src/sim/allies.ts";
import { wantedOffer } from "../../src/sim/daimon-offers.ts";
import { confide } from "../../src/sim/daimon-people.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import { rollProposal } from "../../src/sim/party-orders.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { createIslandState } from "../helpers/island-state.ts";

function play() {
  const state = createIslandState(7);
  state.newPlay = true;
  state.step = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK;
  const hero = state.actors[0]!;
  const mate = { ...structuredClone(hero), id: allocateId(state), name: "Ana", stance: "guard" as "guard" | "work" };
  state.actors.push(mate);
  return { state, hero, mate, daimon: daimonOf(state) };
}

test("a guard strikes the wolf that is after him", () => {
  const { state, hero, mate } = play();
  const wolf = makeEntity(allocateId(state), "predator", hero.x + 0.5, hero.y, "");
  wolf.animalMode = "chase";
  state.entities.push(wolf);
  updateAllies(state, []);
  assert.ok((wolf.hp ?? C.WOLF_HEALTH) < C.WOLF_HEALTH);
  mate.stance = "work";
  const hp = wolf.hp;
  state.step += C.ALLY_GAP;
  updateAllies(state, []);
  assert.equal(wolf.hp, hp);
});

test("only a friend can be told unasked", () => {
  const { state, hero, mate, daimon } = play();
  mate.rel.bond = 10;
  assert.ok(confide(state, hero, mate.id, []));
  mate.rel.bond = D.FRIEND_BOND;
  assert.equal(confide(state, hero, mate.id, []), null);
  assert.equal(daimon.seen?.[mate.id]?.told, true);
});

test("Tongue follows a rebuff at level 4 and wins the next ask", () => {
  const { state, hero, mate, daimon } = play();
  mate.askWaitStep = state.step + 100;
  state.parasite.level = 4;
  assert.equal(wantedOffer(state, hero), "tongue");
  daimon.boost = { kind: "tongue", until: state.step + 10 };
  mate.rel.grievance = 90;
  const proposal = { kind: "do", act: "chop", risk: 1 } as Parameters<typeof rollProposal>[2];
  assert.equal(rollProposal(state, mate, proposal, []), "accept");
  assert.equal(daimon.boost, undefined);
});
