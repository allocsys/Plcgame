// Full 50-seed balance run (plan.md 12.3): prints the summary and
// per-seed rows, and with --write records tools/balance-report.json.
// Usage: node --experimental-strip-types tools/balance-run.ts [--write] [seedCount]
import { writeFileSync } from "node:fs";
import { BALANCE_SEEDS, runBalance } from "./balance.ts";

const args = process.argv.slice(2);
const write = args.includes("--write");
const count = Number(args.find((a) => /^\d+$/.test(a)) ?? BALANCE_SEEDS.length);
const seeds = BALANCE_SEEDS.slice(0, count);

const started = Date.now();
const { idle, reference, summary } = runBalance(seeds);
const runtimeMs = Date.now() - started;

const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
console.log(`seeds ${summary.seeds}  runtime ${(runtimeMs / 1000).toFixed(1)}s`);
console.log(
  `idle death day: median ${summary.idleMedianDeathDay} ` +
  `range ${summary.idleMinDeathDay}-${summary.idleMaxDeathDay} ` +
  `days [${summary.idleDeathDays.join(",")}]`,
);
console.log(
  `reference survived ${summary.referenceSurvived}/${summary.seeds} ` +
  `(${pct(summary.referenceSurvivalShare)})`,
);
console.log(
  `survival share of waking: mean ${pct(summary.meanSurvivalShare)} ` +
  `range ${pct(summary.minSurvivalShare)}-${pct(summary.maxSurvivalShare)}`,
);
console.log(
  `categories: need ${pct(summary.categoryShares.need)} ` +
  `gather ${pct(summary.categoryShares.gather)} ` +
  `fire ${pct(summary.categoryShares.fire)} ` +
  `other ${pct(summary.categoryShares.other)}`,
);
for (let i = 0; i < seeds.length; i++) {
  const r = reference[i] as (typeof reference)[number];
  const d = idle[i] as (typeof idle)[number];
  console.log(
    `seed ${r.seed}: idle dies day ${d.deathDay ?? "-"}; reference ` +
    `${r.survived ? "survived" : `died day ${r.deathDay}`} ` +
    `share ${pct(r.survivalShare)} hp ${r.finalNeeds.hp.toFixed(1)} ` +
    `hunger ${r.finalNeeds.hunger.toFixed(0)} thirst ${r.finalNeeds.thirst.toFixed(0)} ` +
    `warmth ${r.finalNeeds.warmth.toFixed(0)} energy ${r.finalNeeds.energy.toFixed(0)}`,
  );
}

if (write) {
  const report = { generatedFrom: "tools/balance-run.ts --write", runtimeMs, summary, idle, reference };
  writeFileSync(new URL("./balance-report.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log("wrote tools/balance-report.json");
}
