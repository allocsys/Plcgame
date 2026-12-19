// Threat reactions (FLOW-5): one test per reaction, all deterministic.
// threatPass is pure, so each test hands it a candidate list and reads
// what comes back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STORM_NOTE, stormAt, stormWarningStarts } from "../../src/rules/threats.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { daylightAtStep, seasonAtStep } from "../../src/rules/weather.ts";
import type { Job } from "../../src/sim/party-ai.ts";
import { campCentre } from "../../src/sim/party-ai.ts";
import type { SimState } from "../../src/sim/state.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { tendDone, threatNotes, threatPass } from "../../src/sim/threats.ts";
import { party } from "./purger-helpers.ts";

type Crew = ReturnType<typeof party>;

const routine = (): Job[] => [
  { act: "forage", score: 70, reason: "the party is short of food" },
  { act: "chop", score: 60, reason: "the party is short of wood" },
];
const work = (p: Crew): void => {
  for (const c of p.crew) { c.stance = "work"; c.inv = {}; c.mind.known.push("shelter", "bench"); }
};
const place = (a: { x: number; y: number }, x: number, y: number): void => { a.x = x; a.y = y; };

// A fresh party at a step where `want(step)` holds, searched over seeds
// and days (weather is derived from the seed, so this is repeatable).
function partyAt(want: (seed: number, step: number) => boolean): Crew {
  for (let seed = 1; seed < 60; seed++) {
    for (let s = STEPS_PER_OLD_TICK * 6; s < 90 * STEPS_PER_DAY; s += STEPS_PER_DAY) {
      if (want(seed, s)) {
        const p = party(seed);
        p.state.step = s;
        work(p);
        return p;
      }
    }
  }
  throw new Error("no matching step found");
}
const stormyDay = (): Crew =>
  partyAt((seed, s) => stormAt(seed, s) === "now" && daylightAtStep(s) >= 0.7);

function lightFire(state: SimState, x: number, y: number): void {
  const fire = makeEntity(allocateId(state), "campfire", x, y, "");
  fire.lit = true;
  fire.fuelSteps = 100000;
  state.entities.push(fire);
}
function predatorAt(state: SimState, x: number, y: number): void {
  const hunter = makeEntity(allocateId(state), "predator", x, y, "");
  hunter.animalMode = "chase";
  hunter.modeSteps = 1;
  state.entities.push(hunter);
}

test("storm now: gatherers far from camp are pulled back, needs and orders stay", () => {
  const p = stormyDay();
  const [one] = p.crew;
  const centre = campCentre(p.state, one);
  place(one, centre.x + 20, centre.y);
  const out = threatPass(p.state, one, [...routine(),
    { act: "forage", score: 100, reason: "ill, looking for herbs" },
    { act: "fish", score: 50, reason: "as you asked", ordered: true }], false);
  assert.ok(!out.some((j) => j.act === "forage" && j.score === 70), "routine forage dropped");
  assert.ok(out.some((j) => j.act === "forage" && j.score === 100), "urgent forage kept");
  assert.ok(out.some((j) => j.act === "fish" && j.ordered), "ordered fish kept");
  assert.ok(out.some((j) => j.act === "chop" && j.score === 60), "chop kept");
  assert.ok(out.some((j) => j.act === "goto" && j.reason === "storm: back to camp"), "sent home");
});

test("storm: with wood in the pack and no roof, the roof goes up first", () => {
  const p = stormyDay();
  const [one] = p.crew;
  const centre = campCentre(p.state, one);
  place(one, centre.x, centre.y);
  one.inv.wood = 40;
  const roof = threatPass(p.state, one, routine(), false).find((j) => /raising a roof/.test(j.reason));
  assert.ok(roof, "a roof job");
  assert.equal(roof?.act, "shelter");
  assert.equal(roof?.claim, "goal:shelter");
});

test("storm: short of wood, the roof starts with chopping", () => {
  const p = stormyDay();
  const [one] = p.crew;
  const centre = campCentre(p.state, one);
  place(one, centre.x, centre.y);
  one.inv.wood = 0;
  const jobs = threatPass(p.state, one, routine(), false);
  assert.ok(jobs.some((j) => j.act === "chop" && /wood for a roof/.test(j.reason)));
});

test("predator near camp: the best fighter guards, the rest keep to the fire", () => {
  const p = partyAt((seed, s) => stormAt(seed, s) === null);
  const [one, two] = p.crew;
  const centre = campCentre(p.state, one);
  lightFire(p.state, centre.x, centre.y);
  predatorAt(p.state, centre.x + 4, centre.y);
  place(one, centre.x, centre.y + 1);
  place(two, centre.x + 1, centre.y);
  one.tools.spear = 3;
  const guard = threatPass(p.state, one, routine(), false);
  assert.ok(guard.some((j) => j.act === "wait" && /guarding the camp/.test(j.reason)), "spear-bearer guards");
  assert.ok(!guard.some((j) => j.act === "forage"), "no gathering with a predator about");
  const rest = threatPass(p.state, two, routine(), false);
  assert.ok(rest.some((j) => j.act === "wait" && j.reason === "keeping to the fire"), "other sits by the fire");
  assert.ok(!rest.some((j) => /guarding/.test(j.reason)));
  place(two, centre.x + 9, centre.y);
  const far = threatPass(p.state, two, routine(), false);
  assert.ok(far.some((j) => j.act === "goto" && /to the fire/.test(j.reason)), "called to the fire");
});

test("predator already driven off is no threat", () => {
  const p = partyAt((seed, s) => stormAt(seed, s) === null);
  const [one] = p.crew;
  const centre = campCentre(p.state, one);
  lightFire(p.state, centre.x, centre.y);
  predatorAt(p.state, centre.x + 4, centre.y);
  const hunter = p.state.entities.find((e) => e.kind === "predator");
  assert.ok(hunter);
  if (hunter) hunter.animalMode = "flee";
  const jobs = routine();
  assert.deepEqual(threatPass(p.state, one, jobs, false), jobs);
});

test("hurt companion: the healer fetches herbs, carries them over and hands them on", () => {
  const p = partyAt((seed, s) => stormAt(seed, s) === null);
  const [healer, patient] = p.crew;
  patient.injury = 1;
  place(healer, 10, 10);
  place(patient, 10, 10);
  const search = threatPass(p.state, healer, routine(), false);
  assert.ok(search.some((j) => j.act === "forage" && /herbs for/.test(j.reason)), "forages herbs");
  healer.inv.herbs = 2;
  place(healer, 22, 10);
  const far = threatPass(p.state, healer, routine(), false);
  const carry = far.find((j) => j.reason.startsWith("bringing a remedy to"));
  assert.equal(carry?.act, "goto");
  place(healer, 11, 10);
  const near = threatPass(p.state, healer, routine(), false).find((j) => j.reason.startsWith("bringing a remedy to"));
  assert.equal(near?.act, "wait");
  const events: SimEvent[] = [];
  tendDone(p.state, healer, { reason: near?.reason ?? "" }, events);
  assert.equal(patient.inv.herbs, 1, "the patient has a remedy");
  assert.equal(healer.inv.herbs, 1);
  assert.ok(events.some((e) => e.type === "note" && /hands/.test(e.text)));
});

test("hurt companion with a remedy already: nobody fetches more", () => {
  const p = partyAt((seed, s) => stormAt(seed, s) === null);
  const [healer, patient] = p.crew;
  patient.injury = 1;
  patient.inv.herbs = 1;
  const jobs = routine();
  assert.deepEqual(threatPass(p.state, healer, jobs, false), jobs);
});

test("autumn and winter: more wood and food are laid in; spring asks for no more", () => {
  const cold = partyAt((seed, s) => stormAt(seed, s) === null && seasonAtStep(s) === "autumn");
  for (const a of cold.state.actors) a.inv = {};
  const [one] = cold.crew;
  const jobs = threatPass(cold.state, one, [], false);
  assert.ok(jobs.some((j) => /laying in food for winter/.test(j.reason)), "food laid in");
  assert.ok(jobs.some((j) => /laying in wood for winter/.test(j.reason)), "wood laid in");
  const mild = partyAt((seed, s) => stormAt(seed, s) === null && seasonAtStep(s) === "spring");
  assert.deepEqual(threatPass(mild.state, mild.crew[0], [], false), []);
});

test("a calm day with nobody hurt leaves the list exactly as it was", () => {
  const p = partyAt((seed, s) => stormAt(seed, s) === null && seasonAtStep(s) === "summer");
  const jobs = routine();
  assert.deepEqual(threatPass(p.state, p.crew[0], jobs, false), jobs);
});

test("followers and guards keep their stance: the pass leaves them alone", () => {
  const p = stormyDay();
  const [one] = p.crew;
  one.stance = "follow";
  const jobs = routine();
  assert.deepEqual(threatPass(p.state, one, jobs, false), jobs);
});

test("same state gives the same list", () => {
  const p = stormyDay();
  const [one] = p.crew;
  assert.deepEqual(threatPass(p.state, one, routine(), false), threatPass(p.state, one, routine(), false));
});

test("the storm warning is one camp line, once", () => {
  const p = partyAt(() => true);
  const seed = p.state.seed;
  const COARSE = 100;
  let start = -1;
  for (let s = COARSE; s < 90 * STEPS_PER_DAY && start < 0; s += COARSE) {
    if (stormAt(seed, s - COARSE) !== null || stormAt(seed, s) === null) continue;
    for (let t = s - COARSE + 1; t <= s && start < 0; t++) if (stormWarningStarts(seed, t)) start = t;
  }
  assert.ok(start > 0, "a warning starts somewhere in the first season");
  const said = (step: number): string[] => {
    p.state.step = step;
    const events: SimEvent[] = [];
    threatNotes(p.state, events);
    return events.flatMap((e) => e.type === "note" ? [e.text] : []);
  };
  assert.deepEqual(said(start - 1), []);
  assert.deepEqual(said(start), [STORM_NOTE]);
  assert.deepEqual(said(start + 1), []);
});

test("a hunter turning on the camp says so once", () => {
  const p = partyAt(() => true);
  const [one] = p.crew;
  const centre = campCentre(p.state, one);
  predatorAt(p.state, centre.x + 4, centre.y);
  const events: SimEvent[] = [];
  threatNotes(p.state, events);
  assert.ok(events.some((e) => e.type === "note" && /predator at the camp/.test(e.text)));
  const hunter = p.state.entities.find((e) => e.kind === "predator");
  if (hunter) hunter.modeSteps = 2;
  const later: SimEvent[] = [];
  threatNotes(p.state, later);
  assert.ok(!later.some((e) => e.type === "note" && /predator at the camp/.test(e.text)));
});
