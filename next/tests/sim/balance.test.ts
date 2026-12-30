// Balance targets (plan.md 12.3, S3-T6), checked on a reduced seed
// set so CI stays fast: the full check is 50 fixed seeds, 7 days each
// (126k steps a seed), run with `npm run balance` and recorded in
// tools/balance-report.md. Here idle runs 8 seeds and the reference
// bot 3, with the same assertions scaled: idle death day in 2..4,
// reference survival at the 70% target (2 of 3 at this size), and
// mean survival share of waking time in 40%..70%.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runIdleBot, runManagerBot, runReferenceBot, runScriptedPlayer, summarize } from "../../tools/balance.ts";

test("balance: idle bot dies on day 2 to 4 (reduced seeds)", () => {
  const idle = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => runIdleBot(seed));
  for (const r of idle) {
    assert.ok(r.deathDay !== null && r.deathDay >= 2 && r.deathDay <= 4,
      `seed ${r.seed} idle death day ${r.deathDay}`);
  }
  const summary = summarize(idle, []);
  assert.ok(summary.idleMedianDeathDay !== null &&
    summary.idleMedianDeathDay >= 2 && summary.idleMedianDeathDay <= 4,
    `median idle death day ${summary.idleMedianDeathDay}`);
});

test("balance: reference bot survives 7 days, 40-70% of waking keeping alive", () => {
  const reference = [1, 2, 3].map((seed) => runReferenceBot(seed));
  const summary = summarize([], reference);
  assert.ok(summary.referenceSurvived >= 2,
    `survived ${summary.referenceSurvived}/3 (full 50-seed target: >=70%)`);
  assert.ok(summary.meanSurvivalShare >= 0.4 && summary.meanSurvivalShare <= 0.7,
    `mean survival share ${(summary.meanSurvivalShare * 100).toFixed(1)}%`);
  for (const r of reference) {
    assert.ok(r.wakingSteps > 0 && r.sleepSteps > 0, `seed ${r.seed} slept and woke`);
  }
});

test("balance: the scripted player drives a begun colony by commands (reduced seeds)", () => {
  const runs = [1, 2, 3, 4, 5, 6].map((seed) => runScriptedPlayer(seed));
  // C-7: stick gone, commands pathfind; seed 5 now dies to the
  // dark on day 4 (measured 2026-12-29). Manager numbers are
  // the colony yardstick and are unchanged (report).
  assert.equal(runs.filter((r) => r.survived).length, 5,
    runs.map((r) => `${r.seed}:${r.survived ? "ok" : r.deathCause}`).join(" "));
  assert.ok(runScriptedPlayer(7, 7, "gentle").survived, "gentle seed 7 lasts");
  assert.ok(!runScriptedPlayer(7, 7, "harsh").survived, "harsh seed 7 does not");
});

test("balance: colony manager bot household lasts the first nights (C-5)", () => {
  // Full 7-day manager numbers are in the C-5 report (seeds 1-6,
  // sizes 3 and 6); CI keeps one short run so the suite stays fast.
  const run = runManagerBot(1, 3, 2);
  assert.equal(run.hostAlive, true, `host died day ${run.hostDeathDay} (${run.deathCause})`);
  assert.ok(run.alive >= 1, `household alive ${run.alive}/3 after 2 days`); // attrition quantified in report
});

test("balance: seed 6 household 6 completes in bounded time (C-5 perf)", () => {
  // Regression for the C-5 flag: this run timed out at 300 s in
  // the manager sweep. Bounded at 3 days (54k steps) so CI can
  // never hang on it; the wall bound is ~5x the measured run and
  // only trips on a pathology-class regression, not CI noise.
  const started = performance.now();
  const run = runManagerBot(6, 6, 3);
  const elapsedMs = performance.now() - started;
  // Validate-2 claim fix (a claim stands only while its holder
  // is on that row; a failed assignment releases it): list work
  // is no longer blocked by stale claims, so the host now
  // survives the 3 days and 5/6 live (was: dark, day 3, 4/6).
  // Reverting that fix alone restores the old numbers exactly.
  assert.equal(run.hostAlive, true);
  assert.equal(run.hostDeathDay, null);
  assert.equal(run.deathCause, null);
  assert.equal(run.alive, 5, `household alive ${run.alive}/6 after 3 days`);
  assert.ok(elapsedMs < 15_000, `seed 6 H6 3d took ${Math.round(elapsedMs)} ms`);
});
