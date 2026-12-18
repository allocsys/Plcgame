// P7: the Discovery rules: odds and greyed reasons by character,
// path effects on acceptance, trust counting and save backfill.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import {
  APPROACHES, CHANCE_MAX, CHANCE_MIN, FORGET_WEAKER, HELPED_FIT, HELPED_MAX, HOSTILE_PENALTY,
  SOFTEN_TRUST, assess, cleanDiscovery, helpedAfter, knowsVoice, startDiscovery, triggerChance,
} from "../../src/rules/discovery.ts";
import type { Profile } from "../../src/rules/discovery.ts";
import { acceptChance, cleanMind, effStage, startMind } from "../../src/rules/mind.ts";

function profile(over: Partial<Profile> = {}): Profile {
  return {
    stats: defaultStats(), traits: [], mood: 55, strain: 0, hurt: false, starving: false,
    exhausted: false, alone: false, night: false, bond: 0, helped: 0, forgets: 0, hostile: false,
    ...over,
  };
}

test("Soften is greyed until the voice has clearly helped him", () => {
  const closed = assess("soften", profile({ helped: SOFTEN_TRUST - 1 }));
  assert.equal(closed.ok, false);
  assert.ok(closed.reason);
  const open = assess("soften", profile({ helped: SOFTEN_TRUST }));
  assert.equal(open.ok, true);
  assert.equal(open.reason, null);
});

test("character greys the approach that cannot work on him", () => {
  const strong = { ...defaultStats(), will: 5 };
  assert.equal(assess("seduce", profile({ stats: strong, traits: ["fairMinded"] })).ok, false);
  assert.equal(assess("seduce", profile({ stats: strong })).ok, true);
  assert.equal(assess("scare", profile({ stats: { ...defaultStats(), will: 4 }, traits: ["reckless"] })).ok, false);
  assert.equal(assess("scare", profile({ traits: ["reckless"] })).ok, true);
  assert.equal(assess("forget", profile({ stats: { ...defaultStats(), intuition: 5, will: 4 } })).ok, false);
  assert.equal(assess("forget", profile({ stats: { ...defaultStats(), intuition: 5, will: 3 } })).ok, true);
});

test("odds follow his state: desperate yields, alone and strained is scared", () => {
  const base = assess("seduce", profile()).chance;
  assert.ok(assess("seduce", profile({ hurt: true })).chance > base);
  assert.ok(assess("seduce", profile({ starving: true })).chance > base);
  assert.ok(assess("seduce", profile({ traits: ["proud"] })).chance > base);
  assert.ok(assess("seduce", profile({ traits: ["fairMinded"] })).chance < base);
  const scare = assess("scare", profile()).chance;
  assert.ok(assess("scare", profile({ alone: true })).chance > scare);
  assert.ok(assess("scare", profile({ night: true })).chance > scare);
  assert.ok(assess("scare", profile({ strain: 80 })).chance > scare);
  assert.ok(assess("scare", profile({ bond: 90 })).chance < scare);
  assert.ok(assess("scare", profile({ stats: { ...defaultStats(), will: 1 } })).chance > scare);
});

test("each earlier forget makes the next one weaker", () => {
  const first = assess("forget", profile()).chance;
  const second = assess("forget", profile({ forgets: 1 })).chance;
  const third = assess("forget", profile({ forgets: 2 })).chance;
  assert.ok(Math.abs(first - second - FORGET_WEAKER) < 1e-9);
  assert.ok(third < second);
  assert.ok(assess("forget", profile({ exhausted: true })).chance > first);
});

test("a Hostile host is harder to approach, and odds stay in bounds", () => {
  for (const approach of APPROACHES) {
    const calm = assess(approach, profile({ helped: 6 })).chance;
    const hostile = assess(approach, profile({ helped: 6, hostile: true })).chance;
    assert.ok(hostile < calm);
    assert.ok(calm - hostile <= HOSTILE_PENALTY + 1e-9);
  }
  const extreme = profile({
    stats: { ...defaultStats(), will: 1, intuition: 1, int: 5 }, traits: ["proud", "reckless"],
    hurt: true, starving: true, exhausted: true, alone: true, night: true, strain: 100, mood: 5, helped: 12,
  });
  for (const approach of APPROACHES) {
    const chance = assess(approach, extreme).chance;
    assert.ok(chance >= CHANCE_MIN && chance <= CHANCE_MAX);
  }
});

test("intuition and intelligence make him notice sooner", () => {
  const keen = triggerChance({ ...defaultStats(), intuition: 5, int: 5 });
  const dull = triggerChance({ ...defaultStats(), intuition: 1, int: 1 });
  assert.ok(keen > triggerChance(defaultStats()));
  assert.ok(dull < triggerChance(defaultStats()));
  assert.ok(dull >= 0.1 && keen <= 0.9);
});

test("only a thought that fits well counts as help, and trust is capped", () => {
  assert.equal(helpedAfter(2, HELPED_FIT - 0.01), 2);
  assert.equal(helpedAfter(2, HELPED_FIT), 3);
  assert.equal(helpedAfter(HELPED_MAX, 1), HELPED_MAX);
});

test("how he stands toward the voice shifts what he accepts", () => {
  const at = (path: Parameters<typeof acceptChance>[4]) => acceptChance(0.5, 0, 0, 1, path);
  assert.ok(at("cowed") > at("partner"));
  assert.ok(at("partner") > at("ally"));
  assert.ok(at("ally") > at("none"));
  assert.ok(at("none") > at("hostile"));
  assert.equal(acceptChance(0.5, 0, 0, 1), at("none"));
  assert.equal(acceptChance(1, 0.25, 0, 1, "cowed"), 0.95);
});

test("once he knows he no longer tests thoughts; Hostile stays on guard", () => {
  const mind = startMind();
  mind.suspicion = 90;
  assert.equal(effStage(mind), 4);
  for (const path of ["partner", "cowed", "ally"] as const) {
    mind.path = path;
    assert.equal(effStage(mind), 1);
    assert.equal(knowsVoice(path), true);
  }
  mind.path = "hostile";
  assert.equal(effStage(mind), 4);
  assert.equal(knowsVoice("hostile"), false);
  assert.equal(knowsVoice("none"), false);
});

test("discovery state saves, and junk or old saves load closed", () => {
  const mind = startMind();
  assert.deepEqual(mind.discovery, startDiscovery());
  mind.discovery = { ...startDiscovery(), open: 5, helped: 4, forgets: 2, lastFail: 9, corruption: 40, resentment: 25, fed: 7, demanding: true };
  assert.deepEqual(cleanMind(JSON.parse(JSON.stringify(mind))).discovery, mind.discovery);
  const old = JSON.parse(JSON.stringify(startMind())) as Record<string, unknown>;
  delete old.discovery;
  assert.deepEqual(cleanMind(old).discovery, startDiscovery());
  assert.deepEqual(cleanDiscovery("junk"), startDiscovery());
  assert.deepEqual(cleanDiscovery({ open: "x", helped: 99, forgets: -3, lastFail: NaN }),
    { ...startDiscovery(), helped: HELPED_MAX });
});
