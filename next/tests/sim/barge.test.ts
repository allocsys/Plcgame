import assert from "node:assert/strict";
import { test } from "node:test";
import { BARGE_HULL_FLOOR, crossBarge } from "../../src/sim/barge.ts";
import type { SimState } from "../../src/sim/state.ts";
import { allocateId, createState, livingParty, makeEntity } from "../../src/sim/state.ts";
import { atForge, sail } from "../../src/sim/trip.ts";

function moored(seed: number): SimState {
  const state = createState(seed);
  const hero = livingParty(state)[0]!;
  const barge = makeEntity(allocateId(state), "raft", hero.x + 1, hero.y);
  barge.hull = 100;
  barge.size = 1;
  state.entities.push(barge);
  return state;
}
const barges = (s: SimState) => s.entities.filter((e) => e.kind === "raft");

test("barge: it sails with the party and returns to its home berth", () => {
  const state = moored(3);
  const { x, y } = barges(state)[0]!;
  sail(state);
  assert.equal(barges(state).length, 1);
  assert.equal(state.trip?.other.entities.some((e) => e.kind === "raft"), false);
  sail(state);
  assert.equal(atForge(state), false);
  assert.deepEqual([barges(state)[0]!.x, barges(state)[0]!.y], [x, y]);
  assert.deepEqual([livingParty(state)[0]!.x, livingParty(state)[0]!.y], [x, y]);
});

test("barge: bad crossings cost cargo and hull, never a life", () => {
  let failed = 0;
  let made = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const state = moored(seed);
    const hero = livingParty(state)[0]!;
    hero.inv.ore = 4;
    const party = livingParty(state).length;
    if (crossBarge(state, [])) {
      made++;
      assert.equal(atForge(state), true);
      assert.equal(hero.inv.ore, 4);
    } else {
      failed++;
      assert.equal(atForge(state), false);
      assert.equal(hero.inv.ore, 2);
      assert.ok(barges(state)[0]!.hull >= BARGE_HULL_FLOOR);
    }
    assert.equal(livingParty(state).length, party);
  }
  assert.ok(made > 0 && failed > 0);
});

test("barge: no barge, no crossing", () => {
  const state = createState(3);
  assert.equal(crossBarge(state, []), false);
  assert.equal(atForge(state), false);
});
