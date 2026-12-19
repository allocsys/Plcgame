// Nudge-driven balance harness (plan.md section 14.5, roadmap P8-3).
// tools/balance.ts drives the hero with direct commands. This one
// leaves him on his own autonomy and only plants thoughts, on a fixed
// schedule, so the pace of suspicion, strain and parasite growth can be
// measured per policy and per difficulty. The bot is the yardstick:
// tuning changes game constants, never these.
//
// Policies: light (one thought every 6 game hours), steady (one an
// hour), spam (one every 7.5 seconds) and pushy (one every 15 seconds,
// every third a skill leap). A run ends at the horizon, at the host's
// death, or the first time he reaches Aware (stage 4): the Discovery
// branch itself is covered by tests/sim/discovery.test.ts.

import { cleanDifficulty } from "../src/rules/difficulty.ts";
import type { Difficulty } from "../src/rules/difficulty.ts";
import { stageOf } from "../src/rules/mind.ts";
import { STEPS_PER_DAY, dayAtStep, ticksToSteps } from "../src/rules/time-scale.ts";
import { startHeroAutonomy } from "../src/sim/party-decide.ts";
import { createState } from "../src/sim/state.ts";
import type { ActorState } from "../src/sim/state.ts";
import { step } from "../src/sim/step.ts";

export const NUDGE_SEEDS: readonly number[] = Array.from({ length: 24 }, (_, i) => i + 1);
export const NUDGE_HORIZON_DAYS = 7;
const HOUR = ticksToSteps(1); // one game hour, 750 steps

export type Policy = "light" | "steady" | "spam" | "pushy";
export const POLICIES: readonly Policy[] = ["light", "steady", "spam", "pushy"];
// Skills the pushy bot tries to leap, in turn.
const PUSHY_SKILLS: readonly string[] = ["fishing", "hunting", "foraging", "woodcutting", "cooking"];
export const POLICY_STEPS: Readonly<Record<Policy, number>> = {
  light: HOUR * 6,
  steady: HOUR,
  spam: 150,
  pushy: 300,
};

export interface NudgeRun {
  seed: number;
  policy: Policy;
  difficulty: Difficulty;
  survived: boolean;
  deathDay: number | null;
  // Day (1-based) he first reached each stage, null if never.
  stageDay: Record<2 | 3 | 4, number | null>;
  peakSuspicion: number;
  peakStrain: number;
  sent: number;
  refused: number; // commandRejected
  level: number;
  xp: number;
}

export function runNudgeBot(
  seed: number, policy: Policy, difficulty: Difficulty, days: number = NUDGE_HORIZON_DAYS,
): NudgeRun {
  const state = createState(seed);
  startHeroAutonomy(state);
  step(state, [{ kind: "difficulty", level: cleanDifficulty(difficulty) } as never]);
  const hero = state.actors[0] as ActorState;
  const every = POLICY_STEPS[policy];
  const horizon = days * STEPS_PER_DAY;
  const run: NudgeRun = {
    seed, policy, difficulty, survived: true, deathDay: null,
    stageDay: { 2: null, 3: null, 4: null },
    peakSuspicion: 0, peakStrain: 0, sent: 0, refused: 0, level: 1, xp: 0,
  };
  let n = 0;
  while (state.step < horizon) {
    const cmds = [];
    if (state.step > 0 && state.step % every === 0 && !hero.asleep) {
      // A short hop in a rotating direction: always a Go thought he can
      // weigh against what he is already doing.
      const a = (n++ * 2.4) % (Math.PI * 2);
      // Pushy mixes in a skill leap every third thought: the revelations
      // are what really wake him up (plan.md 6).
      if (policy === "pushy" && n % 3 === 0) {
        const skill = PUSHY_SKILLS[(n / 3) % PUSHY_SKILLS.length] as string;
        cmds.push({ kind: "nudge" as const, actor: hero.id, nudge: "insight" as const, skill });
      } else {
        cmds.push({ kind: "nudge" as const, actor: hero.id, nudge: "go" as const,
          x: hero.x + Math.cos(a) * 4, y: hero.y + Math.sin(a) * 4 });
      }
      run.sent += 1;
    }
    const events = step(state, cmds);
    run.refused += events.filter((e) => e.type === "commandRejected").length;
    if (hero.dead) {
      run.survived = false;
      run.deathDay = dayAtStep(state.step);
      break;
    }
    const stage = stageOf(hero.mind.suspicion);
    const day = dayAtStep(state.step);
    for (const s of [2, 3, 4] as const) {
      if (stage >= s && run.stageDay[s] === null) run.stageDay[s] = day;
    }
    run.peakSuspicion = Math.max(run.peakSuspicion, hero.mind.suspicion);
    run.peakStrain = Math.max(run.peakStrain, hero.mind.strain);
    if (stage >= 4) break;
  }
  run.level = state.parasite.level;
  run.xp = state.parasite.xp;
  return run;
}

export interface PolicySummary {
  policy: Policy;
  difficulty: Difficulty;
  runs: number;
  survived: number;
  // Share of seeds that reached Aware inside the horizon.
  awareShare: number;
  // Median day he first reached Aware among those that did, else null.
  medianAwareDay: number | null;
  meanPeakSuspicion: number;
  meanPeakStrain: number;
  meanLevel: number;
  meanSent: number;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? null;
};
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function summarizeNudge(runs: NudgeRun[]): PolicySummary {
  const first = runs[0] as NudgeRun;
  const aware = runs.filter((r) => r.stageDay[4] !== null);
  return {
    policy: first.policy,
    difficulty: first.difficulty,
    runs: runs.length,
    survived: runs.filter((r) => r.survived).length,
    awareShare: runs.length ? aware.length / runs.length : 0,
    medianAwareDay: median(aware.map((r) => r.stageDay[4] as number)),
    meanPeakSuspicion: mean(runs.map((r) => r.peakSuspicion)),
    meanPeakStrain: mean(runs.map((r) => r.peakStrain)),
    meanLevel: mean(runs.map((r) => r.level)),
    meanSent: mean(runs.map((r) => r.sent)),
  };
}

export function runNudgeBalance(
  seeds: readonly number[] = NUDGE_SEEDS,
  difficulties: readonly Difficulty[] = ["gentle", "normal", "harsh"],
): { runs: NudgeRun[]; summaries: PolicySummary[] } {
  const runs: NudgeRun[] = [];
  const summaries: PolicySummary[] = [];
  for (const difficulty of difficulties) {
    for (const policy of POLICIES) {
      const batch = seeds.map((seed) => runNudgeBot(seed, policy, difficulty));
      runs.push(...batch);
      summaries.push(summarizeNudge(batch));
    }
  }
  return { runs, summaries };
}
