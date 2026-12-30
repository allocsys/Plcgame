// Validate round 2: audited colony/dormancy/recruitment bugs.
// Each test names the failure it pins. No UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_WINDOW_STEPS } from "../../src/rules/adrift.ts";
import { mature, seed } from "../../src/rules/infection.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { applyLeap } from "../../src/sim/adrift.ts";
import {
  addColonyTask, cleanColony, colonyRows, pinColonyOrder,
  startColony, stockOf,
} from "../../src/sim/colony.ts";
import { partyFoodOf, recruitmentOutlook } from "../../src/sim/colony-roster.ts";
import { ensureColony, newColonyGame } from "../../src/sim/colony-start.ts";
import { recruitCandidate, rollArrival } from "../../src/sim/companions.ts";
import {
  DORMANT_WAKE_STEPS, enterDormant, surfaceSites, updateDormant,
} from "../../src/sim/dormant.ts";
import { updateEchoBank } from "../../src/sim/echo-bank.ts";
import { passYears } from "../../src/sim/era.ts";
import { leapIntoCarrier } from "../../src/sim/infection.ts";
import { updateCompanions } from "../../src/sim/party-decide.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import {
  allocateId, createState, livingParty, makeActor, makeEntity,
} from "../../src/sim/state.ts";

// Begun colony: hero (host) + Mara, day one, empty stores.
function fresh() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  startColony(state);
  return { state, hero, mate };
}
function grow(state: SimState, hero: ActorState, n: number): ActorState[] {
  const out: ActorState[] = [];
  for (let i = 0; i < n; i++) {
    const a = makeActor(allocateId(state), null, "companion",
      hero.x + i, hero.y + 2, 1.9, `P${state.actors.length}`);
    a.stance = "work";
    state.actors.push(a);
    out.push(a);
  }
  return out;
}
function beds(state: SimState, hero: ActorState, n: number): void {
  for (let i = 0; i < n; i++) {
    state.entities.push(makeEntity(allocateId(state), "bed", hero.x + i, hero.y + 5));
  }
}
const taskOf = (act: string, colonyRow?: number) => ({
  act, reason: "test", claim: null, target: null, x: null, y: null,
  phase: "work" as const, ordered: false, atStep: 0,
  ...(colonyRow !== undefined ? { colonyRow } : {}),
});

test("dormancy: visitor near a surfacing site wakes it, no stranger", () => {
  const { state, hero, mate } = fresh();
  const [far] = grow(state, hero, 1) as [ActorState];
  const site = surfaceSites(state)[0];
  assert.ok(site);
  mate.x = site.x + 1; mate.y = site.y;
  far.x = site.x + 30; far.y = site.y + 30;
  hero.dead = true;
  const before = state.actors.length;
  enterDormant(state, []);
  state.step += DORMANT_WAKE_STEPS;
  updateDormant(state, []);
  assert.equal(state.parasite.adrift, null);
  assert.equal(state.actors.length, before, "no stranger spawned");
  assert.equal(state.colony.hostId, mate.id, "the near visitor, not the far one");
});

test("dormancy: nobody lives and no site: stranger at world start", () => {
  const { state, hero, mate } = fresh();
  hero.dead = mate.dead = true;
  state.entities = state.entities.filter((e) =>
    !["site", "campfire", "shelter"].includes(e.kind));
  enterDormant(state, []);
  state.step += DORMANT_WAKE_STEPS;
  updateDormant(state, []);
  assert.equal(state.parasite.adrift, null, "not a dead end");
  const host = state.actors[0] as ActorState;
  assert.equal(host.dead, false);
  assert.ok(Math.hypot(host.x - (state.world.start[0] + 0.5),
    host.y - (state.world.start[1] + 0.5)) < 5, "surfaced at the start");
  assert.ok(host.age <= 60, "stranger not aged by the slept years");
});

test("chest contents count in stock and food value", () => {
  const { state, hero } = fresh();
  const chest = makeEntity(allocateId(state), "chest", hero.x, hero.y);
  chest.stored = [
    { item: "wood", count: 5, stockedStep: 0, storedStep: 0 },
    { item: "fish", count: 2, stockedStep: 0, storedStep: 0 },
  ];
  state.entities.push(chest);
  assert.equal(stockOf(state, "wood"), 5);
  assert.equal(partyFoodOf(state), 28, "2 fish at gain 14");
});

test("claim invalid when claimant is on another job; stamped job stands", () => {
  const { state, mate } = fresh();
  const row = addColonyTask(state, "chop", 5);
  row.claimedBy = mate.id;
  mate.task = taskOf("fish"); // busy, but not on this row
  colonyRows(state);
  assert.equal(row.claimedBy, null, "claim cleared");
  // A pulled job may transform (fire -> stoke): the row stamp stands.
  const fire = addColonyTask(state, "fire", 9);
  fire.claimedBy = mate.id;
  mate.task = taskOf("stoke", fire.id);
  colonyRows(state);
  assert.equal(fire.claimedBy, mate.id);
  mate.task = taskOf("stoke", row.id); // stamped for another row
  colonyRows(state);
  assert.equal(fire.claimedBy, null);
});

test("failed assignment clears the pulled claim", () => {
  const { state, hero, mate } = fresh();
  const tree = makeEntity(allocateId(state), "tree", mate.x + 3, mate.y);
  state.entities.push(tree);
  state.world.walls = {};
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    state.world.walls[`${Math.floor(tree.x) + dx},${Math.floor(tree.y) + dy}`] = "wall";
  }
  const row = pinColonyOrder(state, mate.id, "chop", tree.id);
  mate.decideStep = 0;
  hero.asleep = true; // only Mara decides
  updateCompanions(state, []);
  assert.equal(row.claimedBy, null, "unreachable target: claim released");
});

test("recruitCandidate obeys outlook in a real game; fixtures exempt", () => {
  // startColony manager/test fixture: free pick on empty stores.
  const fixture = fresh();
  assert.ok("actor" in recruitCandidate(fixture.state, 0, []),
    "unguarded fixture recruits");
  const { state, hero } = fresh();
  state.colony.realGame = true;
  const refused = recruitCandidate(state, 0, []);
  assert.ok("reason" in refused && /stores too thin|no bed/.test(refused.reason),
    JSON.stringify(refused));
  hero.inv.fish = 20;
  beds(state, hero, 3);
  assert.ok("actor" in recruitCandidate(state, 0, []), "fed and bedded: joins");
  // The new household still seeds its 3rd member on thin stores,
  // but the day-one pool beyond that is guarded in a real game.
  const game = newColonyGame(7);
  assert.equal(livingParty(game).length, 3);
  const blocked = recruitCandidate(game, 1, []);
  assert.ok("reason" in blocked && /stores too thin|no bed/.test(blocked.reason),
    JSON.stringify(blocked));
  assert.equal(livingParty(game).length, 3);
});

test("rollArrival: no spawn at cap 6 or when unrecruitable, no rng draw", () => {
  const { state, hero } = fresh();
  state.colony.realGame = true; // guard scope: real games only
  let rng = state.rng;
  assert.equal(rollArrival(state, "neighbour", []), false, "thin stores");
  assert.equal(state.newcomer, null);
  assert.equal(state.rng, rng, "blocked roll draws nothing");
  grow(state, hero, 4); // 6 living: cap
  hero.inv.fish = 99;
  beds(state, hero, 9);
  rng = state.rng;
  assert.equal(rollArrival(state, "neighbour", []), false, "at cap");
  assert.equal(state.newcomer, null);
  assert.equal(state.rng, rng);
});

test("applyLeap past the window: dormancy before any roll", () => {
  const { state, hero, mate } = fresh();
  hero.dead = true;
  state.parasite.adrift = { sinceStep: 0 };
  state.step = ADRIFT_WINDOW_STEPS;
  const hosts = state.parasite.hosts;
  const why = applyLeap(state, mate.id, []);
  assert.match(why ?? "", /thinned/);
  assert.ok(state.parasite.adrift?.dormant, "dormant before any leap roll");
  assert.equal(state.parasite.hosts, hosts, "nobody was leapt into");
  // Same-step spam stays refused.
  assert.equal(applyLeap(state, mate.id, []), "the voice sleeps in the ground");
});

test("hostId authoritative: echo bank and recruit anchor on host", () => {
  const { state, hero, mate } = fresh();
  state.actors = [mate, hero]; // host no longer at the front
  state.step = STEPS_PER_OLD_TICK;
  updateEchoBank(state);
  assert.equal(state.parasite.echo.host, hero.id, "not actors[0]");
  state.step = 0;
  mate.x = hero.x + 25; mate.y = hero.y + 25;
  hero.inv.fish = 20;
  beds(state, hero, 3);
  const joined = recruitCandidate(state, 0, []);
  assert.ok("actor" in joined);
  if ("actor" in joined) {
    assert.ok(Math.hypot(joined.actor.x - hero.x, joined.actor.y - hero.y) <= 2.5,
      "joins beside the host, not actors[0]");
  }
});

test("migrated disabled colony with firstDay seeds and skips asks", () => {
  const { state } = fresh();
  state.colony.tasks = [];
  delete state.colony.roster;
  state.colony.firstDay = { ask: 1, said: 0, spoke: false, wood: 0, food: 0 };
  state.colony.migratedStep = 5000;
  state.step = 5000;
  assert.equal(ensureColony(state), true);
  assert.ok(state.colony.tasks.length > 0, "starter list seeded");
  assert.ok(Object.keys(state.colony.roster ?? {}).length > 0, "roster seeded");
  assert.equal(state.colony.firstDay?.ask, 4, "asks skipped");
  assert.equal(state.colony.migratedStep, undefined, "stamp cleared");
  assert.equal(ensureColony(state), false, "boot seeding runs once");
});

test("cleanColony: dedupe stock rows, rebuild targets, validate item", () => {
  const { hero } = fresh();
  const junk = cleanColony({
    cap: 2, hostId: hero.id, nextTaskId: 9,
    targets: { wood: 111, ghost: 5 },
    tasks: [
      { id: 1, act: "chop", priority: 5, claimedBy: null, refusals: [],
        stockItem: "wood", stockTarget: 5.9 },
      { id: 2, act: "chop", priority: 5, claimedBy: null, refusals: [],
        stockItem: "wood", stockTarget: 50 },
      { id: 3, act: "fish", priority: 5, claimedBy: null, refusals: [],
        stockItem: "fish", stockTarget: 99999 },
      { id: 4, act: "gather", priority: 5, claimedBy: null, refusals: [],
        stockItem: "unobtainium", stockTarget: 3 },
    ],
  }, hero.id, [hero.id]);
  assert.equal(junk.cap, 6, "cap forced to 6, not kept at 2");
  assert.equal(junk.tasks.filter((t) => t.stockItem === "wood").length, 1,
    "duplicate stock row dropped");
  assert.deepEqual(junk.targets, { wood: 5, fish: 9999 },
    "targets from rows: floored, clamped, ghosts gone");
  const odd = junk.tasks.find((t) => t.id === 4);
  assert.equal(odd?.stockItem, undefined, "unknown stock item stripped");
  assert.equal(odd?.stockTarget, undefined);
});

test("clean: entity cap and stored stacks are whole and non-negative", () => {
  const { state, hero } = fresh();
  const shelter = makeEntity(allocateId(state), "shelter", hero.x, hero.y);
  shelter.cap = -3.7;
  shelter.stored = [
    { item: "wood", count: -2, stockedStep: 0, storedStep: 0 },
    { item: "wood", count: 2.9, stockedStep: 0, storedStep: 0 },
    { item: "fish", count: 0, stockedStep: 0, storedStep: 0 },
  ];
  state.entities.push(shelter);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (!loaded.ok) return;
  const cleaned = loaded.state.entities.find((e) => e.id === shelter.id);
  assert.equal(cleaned?.cap, 0);
  assert.deepEqual(cleaned?.stored.map((s) => s.count), [2]);
});

test("recruitment food guard counts gain: tea fails, stew passes", () => {
  const { state, hero } = fresh();
  beds(state, hero, 3);
  hero.inv.tea = 20; // 20 pieces, gain 2 each = 40 < 42*3
  let out = recruitmentOutlook(state);
  assert.equal(out.canRecruit, false);
  assert.match(out.reason, /~2\.9 fish/, "reason shows the equivalent");
  hero.inv = { stew: 5 }; // 5 pieces, gain 28 each = 140 >= 126
  out = recruitmentOutlook(state);
  assert.equal(out.food, 140);
  assert.equal(out.canRecruit, true);
});

test("era: stored halving floors; newcomer not aged by passYears", () => {
  const { state, hero, mate } = fresh();
  const pit = makeEntity(allocateId(state), "storage", hero.x, hero.y);
  pit.stored = [
    { item: "wood", count: 1, stockedStep: 0, storedStep: 0 },
    { item: "fish", count: 5, stockedStep: 0, storedStep: 0 },
  ];
  state.entities.push(pit);
  const heroAge = hero.age;
  const mateAge = mate.age;
  passYears(state, 3, [], mate.id);
  assert.deepEqual(pit.stored.map((s) => s.count), [2], "1 -> 0 gone, 5 -> 2");
  assert.equal(hero.age, heroAge + 3);
  assert.equal(mate.age, mateAge, "newcomer exempt");
});

test("carrier leap: hunter and rival excluded, reach is leap range", () => {
  const carrier = (a: ActorState): void => {
    seed(a.mind.infection, 0);
    mature(a.mind.infection, 0);
  };
  { // Hunter carrier skipped for the other carrier.
    const { state, hero, mate } = fresh();
    const [other] = grow(state, hero, 1) as [ActorState];
    carrier(mate); carrier(other);
    mate.rel.bond = 99;
    state.parasite.purger.hunter = mate.id;
    hero.dead = true;
    assert.equal(leapIntoCarrier(state, hero, false, []), true);
    assert.equal(state.colony.hostId, other.id);
  }
  { // Only a rival-host carrier: no leap.
    const { state, hero, mate } = fresh();
    carrier(mate);
    state.parasite.rival.host = mate.id;
    hero.dead = true;
    assert.equal(leapIntoCarrier(state, hero, false, []), false);
  }
  { // Carrier beyond ordinary leap range (6 at level 1): no leap.
    const { state, hero, mate } = fresh();
    carrier(mate);
    mate.x = hero.x + 20;
    hero.dead = true;
    assert.equal(leapIntoCarrier(state, hero, false, []), false);
    mate.x = hero.x + 2;
    assert.equal(leapIntoCarrier(state, hero, false, []), true);
  }
});
