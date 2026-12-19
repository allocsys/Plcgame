// Nudge-driven balance targets (roadmap P8-3), on a reduced seed set so
// CI stays fast; the full run is `node --experimental-strip-types
// tools/balance-nudge-run.ts`. The hero stays on his own autonomy and
// only gets thoughts on a schedule (tools/balance-nudge.ts).
//   - A light voice (one thought every 6 game hours) never wakes him
//     and never strains him past a headache.
//   - Overdoing it (a thought every 7.5 seconds) does reach Aware inside
//     the week, and the setting moves the pace: gentle is slower than harsh.
//   - Nobody dies of the voice: the host survives every run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_HEADACHE } from "../../src/rules/mind.ts";
import { runNudgeBot, summarizeNudge } from "../../tools/balance-nudge.ts";

const SEEDS = [1, 2, 3];

test("balance (nudge): a light voice never wakes him or gives him a headache", () => {
  const runs = SEEDS.map((seed) => runNudgeBot(seed, "light", "normal"));
  const summary = summarizeNudge(runs);
  assert.equal(summary.survived, runs.length, "host survives a light voice");
  assert.equal(summary.awareShare, 0, "never Aware");
  for (const r of runs) {
    assert.ok(r.stageDay[2] === null, `seed ${r.seed} never Uneasy`);
    assert.ok(r.peakStrain < STRAIN_HEADACHE, `seed ${r.seed} strain ${r.peakStrain}`);
  }
});

test("balance (nudge): overdoing it reaches Aware, sooner on harsh than on gentle", () => {
  const gentle = summarizeNudge(SEEDS.map((seed) => runNudgeBot(seed, "spam", "gentle")));
  const harsh = summarizeNudge(SEEDS.map((seed) => runNudgeBot(seed, "spam", "harsh")));
  assert.equal(harsh.awareShare, 1, "harsh spam reaches Aware on every seed");
  assert.equal(harsh.survived, SEEDS.length, "and the host lives");
  assert.ok(harsh.medianAwareDay !== null && harsh.medianAwareDay <= 4,
    `harsh median day ${harsh.medianAwareDay}`);
  assert.ok(gentle.medianAwareDay === null ||
    (harsh.medianAwareDay !== null && gentle.medianAwareDay > harsh.medianAwareDay),
    `gentle (${gentle.medianAwareDay}) is slower than harsh (${harsh.medianAwareDay})`);
});
