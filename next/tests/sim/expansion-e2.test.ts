// E-2 new mechanics: Mundane vs Uncanny belief + gossip, host
// residue after leap, days-of-cover stock forecast. Balance
// numbers are asserted here, not just described: belief ask net
// 3 / settled -2 / cap 12, gossip net>=2 within 6 tiles once a
// day, residue strength 6-16 decaying 2/day over 3-4 days with
// mood -2/day and leap-back odds x(1-strength/100), food cover
// at 34 hunger/head/day with warn <2d and danger <1d.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BELIEF_CAP, addMundane, addUncanny, beliefOf, willGossip,
} from "../../src/rules/belief.ts";
import {
  residueDays, residueLeapFactor, residueStrength,
} from "../../src/rules/residue.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { isNightAtStep } from "../../src/rules/weather.ts";
import { leapOdds } from "../../src/sim/adrift.ts";
import { startColony } from "../../src/sim/colony.ts";
import { colonyAlerts } from "../../src/sim/colony-night.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import {
  answerDaimon, updateWitnesses, witnessSlip,
} from "../../src/sim/daimon-people.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { enterHost } from "../../src/sim/host-change.ts";
import { updateHostResidue } from "../../src/sim/host-residue.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import {
  allocateId, createState, makeActor,
} from "../../src/sim/state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import {
  HUNGER_PER_HEAD_DAY, coverLine, foodCover, itemCoverDays,
} from "../../src/sim/stock-forecast.ts";
import { stockRows } from "../../src/ui/colony-tasks-model.ts";

function fresh(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  enterNewPlay(state);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  return { state, hero, mate };
}
const addMate = (state: SimState, hero: ActorState, name: string, dx: number): ActorState => {
  const a = makeActor(allocateId(state), null, "companion",
    hero.x + dx, hero.y, 1.9, name);
  a.stance = "work";
  state.actors.push(a);
  return a;
};

test("belief: old witnesses read signs as uncanny; thresholds and cap", () => {
  assert.deepEqual(beliefOf({ signs: 2 }),
    { mundane: 0, uncanny: 2, net: 2, stance: "torn" });
  assert.equal(beliefOf({ signs: 0, uncanny: 3 }).stance, "uncanny");
  assert.equal(beliefOf({ signs: 0, mundane: 2 }).stance, "mundane");
  const w: { signs: number; mundane?: number; uncanny?: number } = { signs: 0 };
  addUncanny(w, 99);
  assert.equal(w.uncanny, BELIEF_CAP);
  addMundane(w, 99);
  assert.equal(beliefOf(w).net, 0);
  assert.equal(willGossip({ signs: 2, uncanny: 2 }, 5), true);
  assert.equal(willGossip({ signs: 2, uncanny: 2, gossipDay: 5 }, 5), false);
  assert.equal(willGossip({ signs: 2, uncanny: 2, told: true }, 5), false);
});

test("belief: a witnessed slip is uncanny; a believed lie is mundane", () => {
  const { state, hero, mate } = fresh();
  const events: SimEvent[] = [];
  witnessSlip(state, hero, events);
  const seen = daimonOf(state).seen?.[mate.id];
  assert.equal(seen?.signs, 1);
  assert.equal(seen?.uncanny, 1);
  daimonOf(state).asking = { who: mate.id, until: state.step + 100 };
  mate.stats.int = 0; // the lie always lands
  assert.equal(answerDaimon(state, hero, "lie", events), null);
  assert.equal(seen?.mundane, 2);
  assert.equal(beliefOf(seen).stance, "torn"); // 1 uncanny - 2 mundane
  assert.ok(events.some((e) => e.type === "note" && e.text.includes("lets it go")));
});

test("belief: environmental sign by day is mundane, at night uncanny", () => {
  const { state, hero, mate } = fresh();
  const bush = allocateId(state);
  state.entities.push(makeEntity(bush, "bush", hero.x + 2, hero.y));
  while (isNightAtStep(state.step)) state.step += 20;
  step(state, [{ kind: "sign", target: bush }]);
  assert.equal(daimonOf(state).seen?.[mate.id]?.mundane, 1);
  assert.equal(daimonOf(state).seen?.[mate.id]?.uncanny ?? 0, 0);
  // Night: clear the cooldown/pending, stir again after dark.
  state.parasite.lastSign = null;
  hero.mind.pending = null;
  while (!isNightAtStep(state.step)) state.step += 20;
  mate.x = hero.x + 1; mate.y = hero.y; mate.asleep = false;
  step(state, [{ kind: "sign", target: bush }]);
  assert.equal(daimonOf(state).seen?.[mate.id]?.uncanny, 1);
});

test("gossip: spreads once a day, snapshot only, deterministic", () => {
  const run = (): { state: SimState; notes: string[] } => {
    const { state, hero, mate } = fresh();
    const heard = addMate(state, hero, "Ivo", 5);
    const far = addMate(state, hero, "Ana", 10);
    daimonOf(state).seen = {
      [mate.id]: { signs: 3, uncanny: 3, mundane: 0 },
      [heard.id]: { signs: 1, uncanny: 1, mundane: 0 },
    };
    daimonOf(state).seenDay = 1;
    state.step = STEPS_PER_DAY; // day 2
    const events: SimEvent[] = [];
    updateWitnesses(state, hero, events);
    // Mara -> Ivo (+1 uncanny/sign); Ivo was net 1 at snapshot, so
    // no chain to Ana the same day despite ending net 2.
    assert.equal(daimonOf(state).seen?.[heard.id]?.uncanny, 2);
    assert.equal(daimonOf(state).seen?.[far.id], undefined);
    const again: SimEvent[] = [];
    updateWitnesses(state, hero, again);
    assert.equal(daimonOf(state).seen?.[heard.id]?.uncanny, 2, "once a day");
    return { state, notes: events.flatMap((e) => e.type === "note" ? [e.text] : []) };
  };
  const a = run();
  const b = run();
  assert.equal(hashState(a.state), hashState(b.state), "same morning, same spread");
  assert.ok(a.notes.some((t) => t.includes("telling Ivo") && t.includes("uncanny 2")));
});

test("residue: numbers, leap hook, daily decay, leap-back penalty", () => {
  assert.equal(residueStrength(0), 6);
  assert.equal(residueStrength(99), 16);
  assert.equal(residueDays(6), 3);
  assert.equal(residueDays(16), 4);
  assert.equal(residueLeapFactor(10), 0.9);
  const { state, hero, mate } = fresh();
  const events: SimEvent[] = [];
  enterHost(state, mate, hero, false, events); // living former host
  assert.ok(hero.hostResidue);
  assert.equal(hero.hostResidue?.strength, 6); // no taint yet
  assert.equal(daimonOf(state).seen?.[hero.id]?.uncanny, 3);
  assert.ok(events.some((e) => e.type === "note" && e.text.includes("residue")));
  const oddsWith = leapOdds(state, mate, hero, false);
  const strength = hero.hostResidue?.strength ?? 0;
  delete hero.hostResidue;
  const oddsWithout = leapOdds(state, mate, hero, false);
  assert.ok(Math.abs(oddsWith - oddsWithout * residueLeapFactor(strength)) < 1e-9);
  // Decay: mood -2 and strength -2 a day, gone inside 3 days.
  hero.hostResidue = { until: state.step + 3 * STEPS_PER_DAY, strength: 6, day: 1 };
  const mood = hero.mood;
  state.step = STEPS_PER_DAY;
  updateHostResidue(state, events);
  assert.equal(hero.hostResidue?.strength, 4);
  assert.equal(hero.mood, mood - 2);
  state.step = 3 * STEPS_PER_DAY;
  updateHostResidue(state, events);
  assert.equal(hero.hostResidue, undefined);
  assert.ok(events.some((e) => e.type === "note" && e.text.includes("himself again")));
});

test("forecast: 34 hunger/head/day, packs + chests, bands, UI rows", () => {
  assert.equal(HUNGER_PER_HEAD_DAY, 34);
  const { state, hero, mate } = fresh();
  startColony(state);
  hero.inv = { bread: 2 }; // 68 gain
  mate.inv = { berries: 2 }; // 10 gain
  const chest = makeEntity(allocateId(state), "chest", hero.x + 1, hero.y);
  chest.stored = [{ item: "stew", count: 2, stockedStep: 0, storedStep: 0 }]; // 56
  state.entities.push(chest);
  const cover = foodCover(state); // 134 gain / 68 a day, 2 heads
  assert.equal(cover.heads, 2);
  assert.equal(cover.portions, 6);
  assert.equal(cover.gain, 134);
  assert.ok(Math.abs(cover.days - 134 / 68) < 1e-9);
  assert.equal(cover.band, "warn"); // 1.97d < 2
  assert.ok(coverLine(cover).includes("covers 2.0 day(s) for 2"));
  assert.equal(itemCoverDays(state, "wood"), null, "not food, no day count");
  assert.ok(Math.abs((itemCoverDays(state, "bread") ?? 0) - 1) < 1e-9);
  const berries = stockRows(state).find((r) => r.item === "berries");
  assert.ok(Math.abs((berries?.coverDays ?? 0) - 10 / 68) < 1e-9);
  hero.inv = {};
  mate.inv = {};
  chest.stored = [];
  assert.equal(foodCover(state).band, "danger");
  const card = colonyAlerts(state).alerts.find((a) => a.kind === "cover");
  assert.equal(card?.severity, "danger");
  assert.ok(card?.message.includes("0.0 day(s)"));
});

test("alerts explain belief and residue; old saves load clean", () => {
  const { state, hero, mate } = fresh();
  startColony(state);
  hero.inv = { bread: 9 }; // keep the cover card out of the way
  daimonOf(state).seen = { [mate.id]: { signs: 3, uncanny: 4, mundane: 1 } };
  mate.hostResidue = { until: state.step + STEPS_PER_DAY, strength: 8, day: 1 };
  const kinds = colonyAlerts(state).alerts.map((a) => a.kind);
  assert.ok(kinds.includes("belief") && kinds.includes("residue"));
  // Round-trip keeps the new fields.
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.daimon?.seen?.[mate.id]?.uncanny, 4);
    assert.equal(loaded.state.actors[1]?.hostResidue?.strength, 8);
  }
  // An old save (fields stripped) loads with sane defaults.
  const raw = JSON.parse(serializeSave(state)) as { state: SimState };
  delete raw.state.daimon?.seen?.[mate.id]?.mundane;
  delete raw.state.daimon?.seen?.[mate.id]?.uncanny;
  delete raw.state.actors[1]?.hostResidue;
  const old = parseSave(JSON.stringify(raw));
  assert.ok(old.ok);
  if (old.ok) {
    assert.equal(beliefOf(old.state.daimon?.seen?.[mate.id]).uncanny, 3);
    assert.equal(old.state.actors[1]?.hostResidue, undefined);
  }
});
