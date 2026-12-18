// Expulsion (plan.md 8a, "Other ways to change host", P7b-4b): the
// rules stay in bounds, a ritual day may throw the voice into a
// companion in reach, the purged host stays sore, and a loss never
// drops a level.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SHOCK_SHARE, shockXp } from "../../src/rules/adrift.ts";
import {
  EXPEL_BOND, EXPEL_GRIEVANCE, EXPEL_MAX, EXPEL_MIN, EXPEL_SHARE, expelChance, expelXp,
} from "../../src/rules/expel.ts";
import { LEVEL_CAP, XP_AT, levelAt } from "../../src/rules/parasite.ts";
import type { Command } from "../../src/sim/commands.ts";
import { discoveryDaily } from "../../src/sim/discovery-costs.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { expelTarget, tryExpel } from "../../src/sim/expel.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
// A Hostile host with two companions beside him and a rich voice.
function hostileParty(seed = 7): { state: SimState; host: ActorState; crew: ActorState[] } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  assert.equal(crew.length, 2);
  state.parasite.xp = (XP_AT[3] ?? 0) + 25;
  state.parasite.level = levelAt(state.parasite.xp);
  host.mind.path = "hostile";
  return { state, host, crew };
}
const stats = { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 };

test("expulsion odds stay in bounds, and a strong will helps while a high level resists", () => {
  const plain = expelChance(stats, 1);
  assert.ok(plain >= EXPEL_MIN && plain <= EXPEL_MAX);
  assert.ok(expelChance({ ...stats, will: 5 }, 1) > plain);
  assert.ok(expelChance({ ...stats, intuition: 5 }, 1) > plain);
  assert.ok(expelChance(stats, LEVEL_CAP) < plain);
  assert.equal(expelChance({ ...stats, will: 1, intuition: 1 }, LEVEL_CAP), EXPEL_MIN);
  assert.equal(expelChance({ ...stats, will: 5, intuition: 5 }, 1), EXPEL_MAX);
});

test("the purge costs more than a death but never a level", () => {
  assert.ok(EXPEL_SHARE > SHOCK_SHARE);
  for (let level = 1; level <= LEVEL_CAP; level++) {
    const floor = XP_AT[level - 1] ?? 0;
    assert.equal(expelXp(floor, level), floor, `level ${level} at its floor stays put`);
    const after = expelXp(floor + 20, level);
    assert.ok(after >= floor && after <= floor + 20);
    assert.equal(levelAt(after), levelAt(floor));
  }
  assert.ok(expelXp(1000, 8) < shockXp(1000, 8), "a rich voice loses more than from a death");
});

test("the voice goes to the companion in reach with the best odds", () => {
  const { state, host, crew } = hostileParty();
  const [a, b] = crew as [ActorState, ActorState];
  a.x = host.x + 1;
  a.y = host.y;
  b.x = host.x + 80;
  b.y = host.y;
  assert.equal(expelTarget(state, host)?.id, a.id);
  a.x = host.x + 80;
  assert.equal(expelTarget(state, host), null, "nobody is in reach");
});

test("with nobody in reach there is no roll and nothing changes", () => {
  const { state, host, crew } = hostileParty();
  for (const mate of crew) {
    mate.x = host.x + 80;
    mate.y = host.y;
  }
  const before = JSON.stringify(state);
  const events: SimEvent[] = [];
  for (let n = 0; n < 20; n++) assert.equal(tryExpel(state, host, events), false);
  assert.equal(JSON.stringify(state), before);
  assert.equal(events.length, 0);
});

test("a ritual day that works throws the voice out, with the purged host left sore", () => {
  const { state, host, crew } = hostileParty();
  for (const mate of crew) {
    mate.x = host.x + 1;
    mate.y = host.y;
    mate.rel.bond = 80;
    mate.rel.grievance = 0;
  }
  host.rel.bond = 90;
  host.rel.grievance = 0;
  const xpBefore = state.parasite.xp;
  const levelBefore = state.parasite.level;
  const hostsBefore = state.parasite.hosts;
  const events: SimEvent[] = [];
  let thrown = false;
  for (let tries = 0; tries < 400 && !thrown; tries++) thrown = tryExpel(state, host, events);
  assert.ok(thrown, "a patient host gets there");
  const next = state.actors[0] as ActorState;
  assert.notEqual(next.id, host.id);
  assert.equal(next.kind, "hero");
  assert.ok(crew.some((c) => c.id === next.id));
  assert.equal(state.players[0]?.actorId, next.id);
  assert.ok(state.players[0]?.companionIds.includes(host.id), "the purged host stays in the party");
  assert.equal(host.dead, false);
  assert.equal(host.kind, "companion");
  assert.equal(host.mind.path, "none", "he is clean of the voice");
  assert.ok(host.rel.bond <= EXPEL_BOND);
  assert.ok(host.rel.grievance >= EXPEL_GRIEVANCE);
  assert.equal(state.parasite.adrift, null, "no window: the leap is forced");
  assert.equal(state.parasite.hosts, hostsBefore + 1);
  assert.ok(state.parasite.xp < xpBefore, "the purge cost xp");
  assert.equal(state.parasite.level, levelBefore, "and no level");
  assert.ok(events.some((e) => e.type === "tookOver"));
  assert.equal(next.mind.path, "none", "the new host starts fresh");
});

test("the Hostile daily upkeep fasts and may expel, the others never do", () => {
  const { state, host, crew } = hostileParty();
  for (const mate of crew) {
    mate.x = host.x + 1;
    mate.y = host.y;
  }
  const events: SimEvent[] = [];
  let hungerSeen = 0;
  for (let day = 0; day < 400 && state.actors[0]?.id === host.id; day++) {
    host.needs.hunger = 90;
    hungerSeen = host.needs.hunger;
    discoveryDaily(state, host, events);
  }
  assert.notEqual(state.actors[0]?.id, host.id, "the ritual days add up to an expulsion");
  assert.ok(hungerSeen > 0);
  const calm = hostileParty();
  calm.host.mind.path = "none";
  for (const mate of calm.crew) {
    mate.x = calm.host.x + 1;
    mate.y = calm.host.y;
  }
  for (let day = 0; day < 100; day++) discoveryDaily(calm.state, calm.host, []);
  assert.equal(calm.state.actors[0]?.id, calm.host.id, "only a Hostile host purges");
});

test("an empty hunger store means no ritual and no roll", () => {
  const { state, host, crew } = hostileParty();
  for (const mate of crew) {
    mate.x = host.x + 1;
    mate.y = host.y;
  }
  host.needs.hunger = 0;
  const before = JSON.stringify(state);
  for (let day = 0; day < 50; day++) discoveryDaily(state, host, []);
  assert.equal(JSON.stringify(state), before);
});

test("expulsion replays deterministically and shows in the hash", () => {
  const { state, host, crew } = hostileParty();
  for (const mate of crew) {
    mate.x = host.x + 1;
    mate.y = host.y;
  }
  const copy = JSON.parse(JSON.stringify(state)) as SimState;
  const copyHost = copy.actors[0] as ActorState;
  const before = hashState(state);
  let thrown = false;
  for (let n = 0; n < 400 && !thrown; n++) {
    thrown = tryExpel(state, host, []);
    assert.equal(tryExpel(copy, copyHost, []), thrown);
  }
  assert.ok(thrown);
  assert.equal(hashState(copy), hashState(state));
  assert.deepEqual(copy, state);
  assert.notEqual(hashState(state), before);
});
