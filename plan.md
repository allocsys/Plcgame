# Plan: Inspiration (the parasite rework)

Status: draft, 2026-12-18. Owner: user. Nothing here is built yet.
Note: older code comments cite "plan.md 12.x" sections of an earlier plan that is not in this repo. This file is new and does not renumber them.

## 1. Premise

We are an unseen mind living in the hero's head. We hold knowledge that can raise his stats and teach him things. We cannot act; we can only inspire. Every nudge costs the hero. Overdo it and he starts to notice us. Being noticed does not end the game, it branches it.

Pillars:

1. **Less control, more influence.** Tapping a thing, the ground or a menu row plants a thought. The hero decides.
2. **Every nudge has a price.** The price is paid by him (strain) and by us (suspicion).
3. **He is a person.** Stats, traits, background and mood decide what lands, what is refused, and how he reacts when he finds out.
4. **Discovery is a branch.** Seduce, scare, soften or make him forget. What is offered depends on who he is.

## 2. The core loop

1. The player taps a target or picks a menu row. The game creates a **nudge**: `{kind, target, step}`.
2. The nudge enters the hero's own decision as a weighted candidate. It does not replace his decision.
3. The hero resolves it, deterministically from `state.rng`:
   - **Accept**: after a short lag he does it. Cost is paid.
   - **Defer**: "later". He finishes what he is doing, then maybe does it. Half cost.
   - **Resist**: he does something else or nothing. Full strain, a suspicion bump.
   - **Override**: a pressing need (hunger, cold, danger, exhaustion) beats the nudge. No cost, no suspicion.
4. The feed shows the hero's own thought ("Maybe I should check those bushes"), never a command. Refusals read as his mood, not as a rejected order.
5. The world never pauses (existing rule).

Existing hero autonomy (#8, `sim/hero-leads.ts`, `heroAutonomous` in `party-decide.ts`) is the base. With no nudges at all the hero must survive and make progress. Nudging makes him faster, smarter and luckier, at a price.

## 3. Nudge kinds and base strain

| Kind | Examples | Base strain |
|---|---|---|
| Go | tap ground, "head toward that ridge" | 3 |
| Do | tap a tree, bush, animal, building | 6 |
| Make / Use | craft row, bag row | 5 |
| Hush | stop, calm, do nothing | 0 (and lowers pending nudges) |
| Hunch | a recipe or idea he has not had | 12 |
| Insight | skill leap (big xp in one skill) | 25 |
| Gift | permanent +1 to a stat | 45 |

Constants live in `rules/mind.ts`, all tunable. Time scale: 20 steps per second, 750 per game hour, 18000 per day.

**Cost** = `base x (2 - fit)` clamped to 0.5x-2x, times `(1 + strain/100)`.
A nudge that fits is cheap. A nudge against his nature is expensive. A nudge while he is already strained costs more.

## 4. Fit (does it feel like his own idea?)

`fit` is 0 to 1, from `sim/inspire-fit.ts`:

- **Need relevance**: eating when hungry, drinking when thirsty, fire when cold = high.
- **Plan alignment**: matches his current task or foresight pick (#21-#23) = high.
- **Skill and trait affinity**: a fisher fishing, a cautious hero storing food = medium to high.
- **Novelty**: something he has never done = low. He needs a hunch first.
- **Against nature or safety**: a coward told to charge a boar, going far from camp while freezing = near 0.

**Acceptance** is roughly `clamp(0.10 + 0.55*fit + openness - strainPenalty - stagePenalty, 0.05, 0.95)`.
`openness` comes from will, intuition and intelligence, and from trait modifiers. Exact scales are set in P1 from the real stat ranges.

**Lag**: 1 to 3 seconds (20-60 steps), longer when strained or uneasy. He finishes an action that is past half progress before switching, unless the nudge is urgent.

## 5. Strain (the toll)

State: `strain` 0-100 on the hero.

- **Recovery**: awake and unnudged, about -3 per game hour. Asleep, about -12 per hour. Any nudge in the last hour halves recovery.
- **Effects**:
  - Under 30: clear.
  - 30-60 headache: work speed down about 10%, small mood drain.
  - 60-85 pounding: clumsy (more failed actions), mood drops, occasional misfire (he drifts to another task).
  - 85 and over: nudges are refused, he staggers.
  - 100: he collapses and sleeps where he stands, with a suspicion spike.
- Strain is shown as symptoms (HUD mind gauge, his thought lines), not only as a number.

## 6. Suspicion (the risk)

State: `suspicion` 0-100 on the hero, plus `residue`, a floor that rises after each forget and each full discovery.

- **Raises it**:
  - clashing nudges (+2 to +6, x1.5 while strain is 60 or more)
  - repeating the same nudge in a short window (+1 each)
  - revelations (Hunch +8, Insight +15, Gift +25)
  - nudging while he is collapsing or sleeping
  - insisting after a refusal
- **Decay**: about -0.5 per game hour, never below `residue`.

Awareness stages:

1. **Unaware** (under 25): the thoughts feel like his own.
2. **Uneasy** (25-50): he hesitates (+20 step lag), talks to himself, has odd dreams at night.
3. **Suspicious** (50-80): he tests thoughts (does the opposite once), refuses clashing nudges the first time, companions notice ("you talk to yourself") and their respect drifts.
4. **Aware** (80 and over): crossing 80 can trigger the Discovery branch, with a roll weighted by his intuition and intelligence.

## 7. Knowledge

Revelations are the strongest tool and the biggest risk.

- **Hunch**: unlocks an idea (a recipe, a technique, a place worth checking). Cheaper when he is close to discovering it himself (relevant skill level, relevant experience, a stocked ingredient in the pack).
- **Insight**: a skill leap (large xp in one skill, via `sim/skill-xp.ts`).
- **Gift**: permanent +1 to a stat, rare, with a hard cooldown.
- Some recipes become knowledge-gated (bow, medicine, rope-class items). Which ones needs a balance pass in P6: today nothing is gated, and existing tests assume that.

## 8. Discovery branch

Triggers when suspicion reaches Aware. The hero stops and speaks to the voice. The player picks an approach; each is offered or greyed with a reason, based on his character.

| Approach | Works better on | Works worse on | Outcome if it works | Ongoing cost |
|---|---|---|---|---|
| **Seduce (power)** | greedy, ambitious, desperate, injured, starving | high will, principled, pious | **Partner**: acceptance up, he asks for more | **Corruption** rises, he demands escalating gifts, companions see him as touched |
| **Scare** | low will, fearful, superstitious, alone, strained, night | brave, high will, strong bonds | **Cowed**: acceptance very high | Mood down, resentment up, break risk (panic, refuses to sleep, flight) |
| **Soften** | curious, kind, lonely, pragmatic, high intelligence. Needs trust: several nudges that clearly helped him | hostile history, paranoid | **Ally**: lowest strain, he consults you | He can refuse harmful nudges for good. Slow, no shortcut |
| **Make him forget** | exhausted, low intuition, low will | high will and intuition | Back to **Unaware**, suspicion reset to `residue` | Memory gaps, small bond loss, each repeat is weaker |

Failure leads to **Hostile**: acceptance heavily penalised, suspicion pinned, he tries to expel the voice (rituals, fasting, praying at the lookout), which costs him time and food. A later approach may still work, with a penalty.

Resolution is a deterministic roll from `state.rng` using his stats, traits, background, mood, bonds and current strain. The director writes the flavour lines in the normal turn call (no extra LLM calls); the sim decides the outcome. Template fallbacks when the director is off.

Opportunity: the sim already has `tookOver` (you become a companion). A Hostile or dying host could allow a host swap. Open question (section 12).

## 9. How it maps onto the code

Design rule: keep the command layer, add an influence layer above it.

- **State**: `hero.mind = { strain, suspicion, residue, stage, path, recent: [last N nudges] }`. Save version bump with a migration (older saves load as Unaware, zero strain).
- **Commands**: new `nudge` command. Existing `doAction`, `interact`, `craft`, `use`, `moveTo` stay as the internal layer used by autonomy, companions and tests.
- **Direct-control flag**: a sim flag, `true` in tests (so the many sim tests that drive the hero directly keep working), `false` in the app.
- **Decision hook**: nudges add a weighted candidate in the hero's decision (`party-decide.ts` Work list / `hero-leads.ts`), so autonomy and inspiration resolve in one place.
- **New files** (each under 400 lines, no use of the banned words in `src`): `rules/mind.ts` (constants and pure formulas), `sim/mind.ts` (per-step decay and effects), `sim/nudge.ts`, `sim/inspire-fit.ts`, `rules/revelations.ts`, `sim/discovery.ts`, `ui/hud-mind.ts`, `ui/hud-discovery.ts`.
- **UI** (the rail menus from #312-#314 carry over, only the verbs change):
  - Craft and Bag rows: "Make" / "Use" become "Inspire". Counts and chips stay.
  - Wheel items and ground taps create nudges. Stop becomes Hush.
  - A mind gauge near the portrait ring: strain as a headache indicator, suspicion as an eye that opens as the stage rises. Exact numbers hidden (open question).
  - Thought bubbles and feed lines in the hero's voice.
  - Party sheet: companions are people the hero manages (#15). Orders become nudges to the hero ("suggest he asks Mara to chop"), not commands to companions.

## 10. Roadmap (one PR per item, branches only)

- **P0 Audit** (read-only, short addendum to this file): trace the hero decision pipeline and every place a hero command is issued (`input.ts`, `main.ts`, HUD callbacks, wheel). Decide the exact intercept point.
- **P1 Mind state**: `hero.mind`, save migration, `rules/mind.ts` formulas, tests. No behaviour change.
- **P2 Nudge command and hook**: accept / defer / resist / override, behind the direct-control flag, tests across stats.
- **P3 Input flip**: taps, wheel, bag and craft create nudges; Hush; thought lines; wording. Autonomy-only baseline test must pass first.
- **P4 Strain effects and recovery**, mind gauge.
- **P5 Suspicion and stages 1-3**, companion reactions.
- **P6 Knowledge**: hunches, insights, gifts, gating pass.
- **P7 Discovery branch**: the four approaches, Hostile, outcomes and ongoing modifiers.
- **P8 Balance and onboarding**: first-day pacing, tutorial nudge, difficulty setting for suspicion rate, balance run.
- **P9 Cleanup**: retire direct hero commands from the app path, update docs and tests.

## 11. Risks

- **Autonomy must be competent.** Reduced control only works if the hero survives and progresses alone. Add a "zero nudges" survival test (multi-seed, several days) before P3.
- **Latency feel.** A fitting nudge must feel nearly instant. Lag and refusals must feel like character, not input lag.
- **Test churn.** Many sim tests use direct commands; the flag prevents a rewrite.
- **Mobile readability.** Thought bubbles and the mind gauge must not crowd the HUD (ring HUD, rail sheets).
- **LLM cost.** No extra calls: discovery and thought flavour batch into the normal turn call.
- **Determinism.** All rolls use `state.rng`; replays and hashes must stay stable.
- **Save compatibility.** Migration plus tests (existing "newer, unknown and corrupt saves fail safely" test stays green).

## 12. Open questions

1. Does the player see strain and suspicion as numbers, or only symptoms and an eye icon?
2. Can the parasite change hosts (use `tookOver`), and on what terms?
3. Can a Hostile hero die from his own expulsion attempts, or only be weakened?
4. Do companions ever get nudged directly, or is the hero always the only host?
5. Is there a tutorial nudge on day one, or does the player discover nudging by tapping?
6. Is Gift (permanent stat) limited per run or by a cooldown?

## 13. Done means

- With zero nudges the hero survives at least as well as the current autonomy baseline.
- Every tap that used to act now plants a thought, and the hero's reply reads as his own.
- Strain and suspicion visibly change play, and both recover or decay.
- Each Discovery approach is reachable, has different outcomes by character, and is covered by seed-based sim tests.
- All checks green: `check`, perf jobs, balance test.
