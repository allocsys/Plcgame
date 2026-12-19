// Hero wants in the sim (FLOW-6a): the fit a nudge gets, the lean of an idle
// hero, and the draw being kept on the first nudge.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DREAM_FIT, DREAM_LEAN, FEAR_FIT, FEAR_LEAN } from "../../src/rules/wants.ts";
import type { Want } from "../../src/rules/wants.ts";
import type { NudgeAct } from "../../src/rules/mind.ts";
import type { Job } from "../../src/sim/party-ai.ts";
import { ensureWants, wantFit, wantsOf, wantsPass } from "../../src/sim/wants.ts";
import { party } from "./purger-helpers.ts";

const craft: Want = { kind: "dream", id: "craft" };
const water: Want = { kind: "fear", id: "water" };
const make: NudgeAct = { t: "make", recipe: "spear" };
const fish: NudgeAct = { t: "do", target: -1, action: "fish" };

test("wants-nudge: reading wants never changes state, and the draw is kept on the first nudge", () => {
  const { host } = party(7);
  assert.deepEqual(host.mind.wants, []);
  const drawn = wantsOf(host);
  assert.equal(drawn.length, 2);
  assert.deepEqual(host.mind.wants, [], "a read draws on the fly and stores nothing");
  ensureWants(host);
  assert.deepEqual(host.mind.wants, drawn);
  host.stats.int = 1; // a later Gift or loss changes who he is...
  host.stats.dex = 1;
  assert.deepEqual(wantsOf(host), drawn, "...but not what he wants");
});

test("wants-nudge: a thought that feeds his dream fits better, one against his fear fits worse", () => {
  const { state, host } = party(7);
  host.mind.wants = [craft, water];
  assert.equal(wantFit(state, host, make, 0.5), 0.5 + DREAM_FIT);
  assert.equal(wantFit(state, host, fish, 0.5), 0.5 + FEAR_FIT);
  assert.equal(wantFit(state, host, { t: "sleep" }, 0.5), 0.5);
});

test("wants-nudge: the same thought is a better bet when it is his dream", () => {
  const { state, host } = party(7);
  host.mind.wants = [{ kind: "dream", id: "others" }, water];
  const plain = wantFit(state, host, make, 0.5);
  host.mind.wants = [craft, water];
  assert.ok(wantFit(state, host, make, 0.5) > plain);
});

test("wants-nudge: only the host has wants; a companion's fit is untouched", () => {
  const { state, crew } = party(7);
  crew[0].mind.wants = [craft, water];
  assert.equal(wantFit(state, crew[0], make, 0.5), 0.5);
  assert.equal(wantFit(state, crew[0], fish, 0.5), 0.5);
});

test("wants-nudge: left alone the hero leans toward his dream and away from his fear", () => {
  const { state, host, crew } = party(7);
  host.mind.wants = [craft, water];
  const jobs: Job[] = [
    { act: "make", item: "spear", score: 60, reason: "a spear" },
    { act: "fish", score: 60, reason: "food" },
    { act: "chop", score: 60, reason: "wood" },
  ];
  const out = wantsPass(state, host, jobs, true);
  assert.deepEqual(out.map((j) => j.score), [60 + DREAM_LEAN, 60 + FEAR_LEAN, 60]);
  assert.deepEqual(jobs.map((j) => j.score), [60, 60, 60], "the input list is not changed");
  assert.deepEqual(wantsPass(state, crew[0], jobs, false), jobs, "a companion is not moved");
});

test("wants-nudge: needs, urgent work and orders are never leaned on", () => {
  const { state, host } = party(7);
  host.mind.wants = [craft, water];
  const jobs: Job[] = [
    { act: "make", item: "spear", score: 95, reason: "urgent" },
    { act: "fish", score: 60, reason: "ordered", ordered: true },
  ];
  assert.deepEqual(wantsPass(state, host, jobs, true), jobs);
});

test("wants-nudge: the same state gives the same answer", () => {
  const { state, host } = party(11);
  host.mind.wants = [craft, water];
  const jobs: Job[] = [{ act: "make", item: "bow", score: 50, reason: "a bow" }];
  assert.deepEqual(wantsPass(state, host, jobs, true), wantsPass(state, host, jobs, true));
});
