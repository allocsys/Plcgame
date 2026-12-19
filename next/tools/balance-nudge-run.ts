// Nudge-driven balance run (roadmap P8-3): prints, per difficulty and
// policy, how fast the host grows wary and how hard the toll bites.
// Usage: node --experimental-strip-types tools/balance-nudge-run.ts [seedCount] [--difficulty=gentle|normal|harsh]
// A full 24-seed pass of one difficulty takes a couple of minutes.
import { DIFFICULTIES, difficultyOf } from "../src/rules/difficulty.ts";
import { NUDGE_SEEDS, runNudgeBalance } from "./balance-nudge.ts";

const args = process.argv.slice(2);
const count = Number(args.find((a) => /^\d+$/.test(a)) ?? NUDGE_SEEDS.length);
const only = difficultyOf(args.find((a) => a.startsWith("--difficulty="))?.split("=")[1]);
const seeds = NUDGE_SEEDS.slice(0, count);

const started = Date.now();
const { summaries } = runNudgeBalance(seeds, only ? [only] : DIFFICULTIES);
console.log(`seeds ${seeds.length}  runtime ${((Date.now() - started) / 1000).toFixed(1)}s`);
for (const s of summaries) {
  console.log(
    `${s.difficulty.padEnd(6)} ${s.policy.padEnd(6)} survived ${s.survived}/${s.runs} ` +
    `aware ${(s.awareShare * 100).toFixed(0)}% (median day ${s.medianAwareDay ?? "-"}) ` +
    `peak suspicion ${s.meanPeakSuspicion.toFixed(0)} strain ${s.meanPeakStrain.toFixed(0)} ` +
    `level ${s.meanLevel.toFixed(1)} thoughts ${s.meanSent.toFixed(0)}`,
  );
}
