// P1 mind state: formulas, bands, save backfill (plan.md sections 3-6).
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import {
  BASE_STRAIN, RECENT_MAX, acceptChance, addStrain, addSuspicion, cleanMind, nudgeCost,
  nudgeLagSteps, nudgedRecently, openness, raiseResidue, recordNudge, stageOf, startMind,
  strainBand, strainRecoverPerStep, strainWorkFactor, suspicionDecayPerStep,
} from "../../src/rules/mind.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("stages follow suspicion thresholds", () => {
  assert.equal(stageOf(0), 1);
  assert.equal(stageOf(24.9), 1);
  assert.equal(stageOf(25), 2);
  assert.equal(stageOf(50), 3);
  assert.equal(stageOf(79), 3);
  assert.equal(stageOf(80), 4);
});

test("strain bands", () => {
  assert.equal(strainBand(10), "clear");
  assert.equal(strainBand(30), "headache");
  assert.equal(strainBand(60), "pounding");
  assert.equal(strainBand(85), "refusing");
  assert.equal(strainWorkFactor(10), 1);
  assert.equal(strainWorkFactor(40), 0.9);
  assert.equal(strainWorkFactor(70), 0.8);
});

test("a fitting nudge is cheap, a clashing one dear, strain raises both", () => {
  const fit = nudgeCost("do", 1, 0);
  const clash = nudgeCost("do", 0, 0);
  assert.equal(fit, BASE_STRAIN.do);
  assert.equal(clash, BASE_STRAIN.do * 2);
  assert.ok(nudgeCost("do", 1, 60) > fit);
  assert.equal(nudgeCost("hush", 0, 50), 0);
});

test("acceptance rises with fit and openness, falls with strain and stage", () => {
  const open = openness(defaultStats(), []);
  assert.equal(open, 0);
  assert.ok(acceptChance(1, open, 0, 1) > acceptChance(0, open, 0, 1));
  assert.ok(acceptChance(0.5, 0.1, 0, 1) > acceptChance(0.5, 0, 0, 1));
  assert.ok(acceptChance(0.5, 0, 70, 1) < acceptChance(0.5, 0, 0, 1));
  assert.ok(acceptChance(0.5, 0, 0, 3) < acceptChance(0.5, 0, 0, 1));
  assert.equal(acceptChance(1, 0.25, 90, 1), 0);
  for (const fit of [0, 0.5, 1]) {
    const chance = acceptChance(fit, 0, 0, 1);
    assert.ok(chance >= 0.05 && chance <= 0.95);
  }
});

test("openness: low will and high intuition help, stubborn hurts", () => {
  const base = defaultStats();
  const weak = { ...base, will: 1, intuition: 5 };
  const strong = { ...base, will: 5, intuition: 1 };
  assert.ok(openness(weak, []) > openness(base, []));
  assert.ok(openness(strong, []) < openness(base, []));
  assert.ok(openness(base, ["stubborn"]) < openness(base, []));
});

test("lag is 1-3 seconds, longer when strained or uneasy", () => {
  assert.equal(nudgeLagSteps(0, 1), 20);
  assert.ok(nudgeLagSteps(100, 1) <= 60);
  assert.equal(nudgeLagSteps(0, 2), 40);
});

test("recovery: faster asleep, halved within an hour of a nudge", () => {
  assert.ok(strainRecoverPerStep(true, false) > strainRecoverPerStep(false, false));
  assert.equal(strainRecoverPerStep(false, true) * 2, strainRecoverPerStep(false, false));
  assert.ok(suspicionDecayPerStep() > 0);
  const mind = startMind();
  recordNudge(mind, { kind: "do", target: 3, step: 1000 });
  assert.ok(nudgedRecently(mind, 1500));
  assert.ok(!nudgedRecently(mind, 1000 + 750));
});

test("suspicion never falls below the residue floor", () => {
  const mind = startMind();
  addStrain(mind, 150);
  assert.equal(mind.strain, 100);
  raiseResidue(mind, 20);
  assert.equal(mind.suspicion, 20);
  addSuspicion(mind, -50);
  assert.equal(mind.suspicion, 20);
  addSuspicion(mind, 200);
  assert.equal(mind.suspicion, 100);
});

test("recent nudges keep only the newest few", () => {
  const mind = startMind();
  for (let n = 0; n < RECENT_MAX + 5; n++) recordNudge(mind, { kind: "go", target: null, step: n });
  assert.equal(mind.recent.length, RECENT_MAX);
  assert.equal(mind.recent[0]?.step, 5);
});

test("cleanMind repairs junk and keeps good data", () => {
  assert.deepEqual(cleanMind(undefined), startMind());
  assert.deepEqual(cleanMind("x"), startMind());
  const mind = cleanMind({
    strain: 400, suspicion: -3, residue: 10, path: "bogus",
    recent: [{ kind: "do", target: 2, step: 5 }, { kind: "nope", step: 1 }, 7],
  });
  assert.equal(mind.strain, 100);
  assert.equal(mind.suspicion, 10);
  assert.equal(mind.path, "none");
  assert.deepEqual(mind.recent, [{ kind: "do", target: 2, step: 5 }]);
});

test("new actors start unaware and the mind is idle in play", () => {
  const state = createState(77);
  for (const actor of state.actors) assert.deepEqual(actor.mind, startMind());
  for (let n = 0; n < 200; n++) step(state, []);
  // Idle but for the harmonise watch counting his calm steps.
  const idle = startMind();
  idle.strainWatch.calmSteps = 200;
  assert.deepEqual(state.actors[0]?.mind, idle);
});

test("saves round-trip the mind, and an older save loads unaware", () => {
  const state = createState(78);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.mind.strain = 42;
  hero.mind.suspicion = 31;
  recordNudge(hero.mind, { kind: "use", target: 9, step: 4 });
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(hashState(loaded.state), hashState(state));
  const old = JSON.parse(serializeSave(createState(79))) as { state: { actors: Record<string, unknown>[] } };
  for (const actor of old.state.actors) delete actor.mind;
  const back = parseSave(JSON.stringify(old));
  assert.ok(back.ok);
  assert.deepEqual(back.state.actors[0]?.mind, startMind());
});
