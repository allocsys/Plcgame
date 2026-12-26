// Balance targets (plan.md 12.3, S3-T6), checked on a reduced seed
// set so CI stays fast: the full check is 50 fixed seeds, 7 days each
// (126k steps a seed), run with `npm run balance` and recorded in
// tools/balance-report.md. Here idle runs 8 seeds and the reference
// bot 3, with the same assertions scaled: idle death day in 2..4,
// reference survival at the 70% target (2 of 3 at this size), and
// mean survival share of waking time in 40%..70%.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runIdleBot, runReferenceBot, runScriptedPlayer, summarize } from "../../tools/balance.ts";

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

test("balance: the scripted player plays new play by stick (reduced seeds)", () => {
  const runs = [1, 2, 3].map((seed) => runScriptedPlayer(seed));
  // Measured 2026-12-26: 3 of seeds 1-6 last all 7 days, the rest die on day 4.
  for (const r of runs) assert.ok(r.survived || (r.deathDay ?? 0) >= 3, `seed ${r.seed} died on day ${r.deathDay}`);
});
