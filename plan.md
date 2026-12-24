# Plan: Inspiration (the parasite rework)

Status: 2026-12-21. Owner: user. Built and merged: roadmap P0-P9 and its UI (section 10), strain collapse, the Roman village with six tech rungs (section 16), eras 0-1, old age and one rival (section 17). Built since: the second village, the barge and the smith gate for iron. Not built: eras 2-4. The island, rescue and ending in sections 1-14 are replaced by sections 15-17 (the end screen is removed, RESCUE-3b). Lower survival is acceptable: this is a game, not a simulator (user, 2026-12-21).
Note: older code comments cite "plan.md 12.x" sections of an earlier plan that is not in this repo. This file is new and does not renumber them.

## 1. Premise

We are an unseen mind living in the hero's head. We hold knowledge that can raise his stats and teach him things. We cannot act; we can only inspire. Every nudge costs the hero. Overdo it and he starts to notice us. Being noticed does not end the game, it branches it.

Pillars:

1. **Less control, more influence.** Tapping a thing, the ground or a menu row plants a thought. The hero decides.
2. **Every nudge has a price.** The price is paid by him (strain) and by us (suspicion).
3. **He is a person.** Stats, traits, background and mood decide what lands, what is refused, and how he reacts when he finds out.
4. **Discovery is a branch.** Seduce, scare, soften or make him forget. What is offered depends on who he is.
5. **The voice endures.** The parasite levels up, and it can outlive its host and carry on in another (section 8a).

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
`openness` comes from `will`, `intuition` and `int` (the code's key for intelligence), and from trait modifiers. Exact scales are set in P1 from the real stat ranges.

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

The sim already has `tookOver` (you become a companion). Host swaps after death, expulsion or a willing hand-over are designed in section 8a.

## 8a. The parasite grows, and outlives its hosts

The voice has a life of its own, apart from any one hero. Strain, suspicion and residue belong to the host. Level, perks and memory belong to us.

**Growth.** We earn parasite xp from:

- nudges that land and fit (small, scaled by `fit`)
- revelations that land (Hunch, Insight, Gift: larger)
- days survived with the host alive and well
- a stable Discovery outcome (Ally most, Partner and Cowed less, Forget none)
- a successful host leap (small, once per leap)

No xp for refused or overridden nudges, or for nudges while strain is 85 or more.

**What levels give.** Small steps, tuned in `rules/mind.ts`, no single big spike:

- **Gentler toll**: base strain down, the strain level at which he refuses nudges goes up.
- **Quieter**: suspicion gain down, so we can nudge more before he notices. A stronger voice is quieter, never invisible.
- **Reach**: Hunch, Insight and Gift unlock by level. Nudges against his nature cost less.
- **Memory**: ideas we gave before are cheaper to give again, which makes a new host quick to re-teach.
- **Leap**: longer range and better odds when taking a new host.

**Host death.** When the host dies the parasite does not.

1. **Shock**: we lose some xp but never drop a level.
2. **Adrift**: a limited window (starting guess: 6 game hours, 4500 steps). We cannot nudge. We pick a host from the living within leap range: companions and other castaways.
3. **Leap roll** (deterministic, `state.rng`): our level, plus his openness (low will, high intuition), plus bond and proximity, plus his state (asleep, injured, exhausted, grieving make it easier), minus his strain. The player sees each candidate with its odds as tags, not exact numbers.
4. **New host**: starts Unaware, suspicion 0, strain 0. He has his own stats, traits, skills and bonds, so `fit` and acceptance are re-learned from his character. Memory makes the early game faster than the first run.
5. **No host reached** before the window closes: the voice fades and the run ends. The end screen shows level, hosts carried and days lived.

**Other ways to change host.**

- **Expelled**: a Hostile host whose ritual succeeds throws us out. Forced leap, bigger xp loss, shorter window.
- **Willing hand-over**: an Ally host close to death passes the voice to a companion he picks, or lets us choose. No shock, bonus odds.
- **Mutiny**: the voice follows the new leader. A mutiny is a free forced leap into the mutineer, with no shock and no Adrift. If the old host walks out, the voice goes with whoever leads. A carrier mutineer is the safe case.
- **Carrier**: an infected companion (section 8b) is a ready host. Leaping into a carrier needs no roll and no Adrift window, and the shock is smaller.
- **Taint**: Corruption (Partner) and resentment (Cowed) stay with the parasite. New hosts start with a higher residue floor and react to those approaches more strongly.

## 8b. Recruiting: charisma or infection

Two ways to bring others in. One is the hero's, one is ours.

**By charisma (the hero's way).** The hero recruits castaways with his own charisma and leading (`charisma()`, `leading()`, persuasion and willingness in `rules/bonds.ts`). We can nudge him to approach, talk, share food or help, and a fitting nudge improves the odds. This is open and ordinary: no suspicion cost from the recruit, and he joins as a normal companion, loyal to the hero, not to us. Pay-off: a bigger party, more to manage (#15), more people near for infection later.

**By infection (our way).** We seed a thread of ourselves into someone the host is close to.

- **Gate**: carrier cap grows with parasite level (starting guess: none before level 3, then +1 per 3 levels).
- **Contact**: the target must spend time near the host with a bond (shared food, shared camp, sleeping nearby). Infection then incubates for a few game hours. The roll uses the target's openness against his will, plus mood and tiredness.
- **Stages**: *Seeded* (incubating, odd dreams, slight tells), then *Carrier* (we can nudge him directly, with his own strain, suspicion, fit and refusals, exactly like the hero).
- **Reach**: infection works on someone charisma cannot win (low bond, shy, hostile), but a carrier outside the party acts oddly and gets noticed sooner.
- **Upkeep**: each carrier splits our attention. Nudges cost more per carrier, and parasite xp comes slower.
- **Risks**: an Aware carrier can tell others, including the hero, which raises the hero's suspicion. A high-intuition companion may notice the tells. A Hostile hero may try to purge carriers as well.
- **Pay-off**: we act through several people at once, and each carrier is a ready-made safe host if the hero dies (section 8a).

Charisma builds the party in the open. Infection builds our own reach in secret, at a price.

## 8c. Extra mechanics

Optional layers on top of the core loop. Each has a tunable cost in `rules/mind.ts` and is built after the core (see P7d-P7g).

**Focus pool.** The parasite has its own `focus` 0-100, separate from the host's strain. Omens, Overshadow, pooled nudges and branch abilities spend focus. Plain nudges stay strain-only. Regen is slow (starting guess +4 per game hour, double while the host sleeps), and the cap rises with level. At zero focus only plain nudges work.

**Voice tone.** Chosen at the start. It can be changed at a level milestone for a suspicion bump. It also sets the wording of the hero's thought lines.

- **Kind**: safe and helpful nudges fit better, Soften works better, Scare works worse.
- **Cunning**: lower suspicion gain, cheaper Hunches, Seduce works better.
- **Stern**: higher acceptance on low-will or fearful hosts, Scare works better, resentment builds, Soften works worse.

**Echoes.** On a leap the new host gains a share of the dead host's skills (starting guess 25%, capped by parasite level) as dim memories, shown as sudden hunches ("he knows how to hold a spear"). A willing hand-over doubles the share. Taint carries over as well.

**Signs.** The voice moves the world instead of the host: a bird flushes toward a berry bush, a branch falls, a fish splashes, a trail of tracks shows up.

- Costs focus, no strain. Suspicion only grows if repeated or seen at odd moments by companions.
- Only things that really exist, within range of the host, with a cooldown.
- The hero reads an omen as his own discovery, so it enters his decision as a Go or Do candidate with a high `fit` bonus.

**Whispered dreams.** Nudging a sleeping host costs 0.5x strain and 0.5x suspicion, with an acceptance bonus. It lands on waking as an urge ("he wakes thinking of the north shore") and expires after a few game hours. One dream per night. Hunches and Insights are best placed here. Too many dreams cause the odd-dream tell at the Uneasy stage.

**Overshadow.** Emergency control of a carrier for 5-10 seconds (100-200 steps), using the direct command layer and skipping accept or resist.

- Spends a lot of focus, with a cooldown.
- Carriers only. The hero only if he is on the Partner path.
- Suspicion +15. The host remembers a blackout gap and takes +20 strain afterwards.
- Use it to pull a carrier out of a boar's path or grab the fire in time.

**Feeding.** Strong emotions (fear, awe, relief, joy, grief) on real events give bonus parasite xp. We can provoke them, but nudges against his nature cost 1.5x suspicion. Diminishing returns per day, and a calm host gives little.

**Debt.** Once he knows (Ally or Partner), he may ask the voice for answers. Each answer is a favor and builds `debt` 0-100, which decays slowly. We can collect: one guaranteed-accept nudge, no roll. Each collection costs suspicion and mood, and repeated collecting pushes him toward Hostile.

**Branches.** At levels 3, 6 and 9 pick one path per tier. A respec is possible only through a rebirth (host death or leap).

- **Whisperer**: lower suspicion gain and nudge strain, cheaper omens.
- **Puppeteer**: carrier cap +1, longer Overshadow, lower upkeep.
- **Scholar**: cheaper revelations, stronger echoes.
- **Chorus**: stronger hive link and pooled nudges.

**Hive link.** Linked carriers share strain: a share (starting guess 30%) evens out between them, so one carrier can absorb. **Pooled nudge**: when two or more hosts get the same nudge kind in a short window, acceptance rises (+10% per extra host, capped at 3 hosts) and strain is split. Risk: a stressed carrier raises everyone's suspicion, and one Aware carrier exposes the rest faster.

**Animal host.** The dog can be infected as a scout carrier. Only Go and Do nudges (fetch, point, track a trail). No Make or Use, no revelations, no suspicion or discovery. A leap into the dog counts as a lifeboat: no Adrift window, but half xp and limited actions until we reach a human again.

**Rival voice.** Another castaway carries a different parasite. It starts unknown, and the player only notices when nudges clash ("someone else is whispering"). Contested nudges go to whichever fits the host better. Options:

- **Cooperate**: share focus.
- **Outcompete**: win host by host.
- **Expel**: push it out of a carrier with a contest roll on level and focus.
- **Absorb**: take its level and perks for big xp, plus taint.

Triggers on day N or through an infected visitor. Optional, hard mode or by setting.

**Purger.** A pious or high-intuition companion who sees the tells becomes a hunter. He tests carriers (rituals, fasting, praying at the lookout), may expose them to the hero, and a successful purge removes a carrier and costs parasite xp. Counters: Soften (convert him), Scare (silence him), Forget (erase it), or infect him (hard). Spawns by trait and by how many carriers show tells.

**How they fit.** Focus ties omens, Overshadow, pooled nudges and branches together. Suspicion still governs everything. Tone and branches shape the style of play. Carriers are the platform for hive, Overshadow and the Purger. Echoes and animal hosts extend succession (section 8a).

## 9. How it maps onto the code

Design rule: keep the command layer, add an influence layer above it.

- **State**: `hero.mind = { strain, suspicion, residue, stage, path, recent: [last N nudges] }`. Backfilled in `parseSave` at save version 1, with no version bump (the repo's pattern, see section 14). Older saves load as Unaware, zero strain.
- **Parasite state** (run level, survives the host): `state.parasite = { level, xp, focus, tone, branches, perks, taint, hosts, echoes, debt, carriers: [actor ids with stage], adrift: { sinceStep } | null }`. Reuses `tookOver` for the swap. Older saves load at level 1, no taint, not adrift. Formulas in `rules/mind.ts`, flow in `sim/succession.ts`, a hook where the hero dies.
- **Commands**: new `nudge` command. Existing `doAction`, `interact`, `craft`, `use`, `moveTo` stay as the internal layer used by autonomy, companions and tests.
- **Direct-control flag**: reuse the existing `state.heroAuto` (true only in the real app, false in tests and scenarios), so the many sim tests that drive the hero directly keep working.
- **Decision hook**: nudges add a weighted candidate in the hero's decision (`party-decide.ts` Work list / `hero-leads.ts`), so autonomy and inspiration resolve in one place.
- **New files** (each under 400 lines, no use of the banned words in `src`): `rules/mind.ts` (constants and pure formulas), `sim/mind.ts` (per-step decay and effects), `sim/nudge.ts`, `sim/inspire-fit.ts`, `rules/revelations.ts`, `sim/discovery.ts`, `ui/hud-mind.ts`, `ui/hud-discovery.ts`.
- **UI** (the rail menus from #312-#314 carry over, only the verbs change):
  - Craft and Bag rows: "Make" / "Use" become "Inspire". Counts and chips stay.
  - Wheel items and ground taps create nudges. Stop becomes Hush.
  - A mind gauge near the portrait ring: strain as a headache indicator, suspicion as an eye that opens as the stage rises. Exact numbers hidden (open question).
  - Thought bubbles and feed lines in the hero's voice.
  - **Action line** (above the bottom bar, today "Auto: chopping wood — keeping the wood pile up"): drop the "Auto:" prefix. The player no longer controls the hero, so "Auto" has no meaning against a manual mode. Show what he is doing, in his own voice or plainly ("Chopping wood, keeping the wood pile up"). While a nudge is pending, show it as his thought ("Maybe I should head over there"). Stop stays and means Hush. Wording only, in `ui/model.ts` `actionModel` and `ui/hud.ts`.
  - Party sheet: companions are people the hero manages (#15). Orders become nudges to the hero ("suggest he asks Mara to chop"), not commands to companions.

## 10. Roadmap (one PR per item, branches only)

Status 2026-12-21: every item below is merged, including the UI and strain collapse that were still owed on 2026-12-19.

- **P0 Audit**: done, see section 14.
- **P0b Make room** (no behaviour change): extract `applyCommand` from `step.ts` and `candidates()` from `party-decide.ts` into new files, both at the 400-line cap. Add the cap-safe hook points listed in section 14.
- **P1 Mind state**: `hero.mind`, save migration, `rules/mind.ts` formulas, tests. No behaviour change.
- **P2 Nudge command and hook**: accept / defer / resist / override, behind the direct-control flag, tests across stats.
- **P3 Input flip**: taps, wheel, bag and craft create nudges; Hush; thought lines; wording. Autonomy-only baseline test must pass first.
- **P4 Strain effects and recovery**, mind gauge.
- **P5 Suspicion and stages 1-3**, companion reactions.
- **P6 Knowledge**: hunches, insights, gifts, gating pass.
- **P7 Discovery branch**: the four approaches, Hostile, outcomes and ongoing modifiers.
- **P7b Growth and succession** (section 8a): parasite xp and levels, perk effects, host death, Adrift window, leap roll, willing hand-over, expulsion, taint, end screen. Seed tests: leap success by level, no-host fade, save migration, level and taint carry over.
- **P7c Recruiting and infection** (section 8b): `mind` generalises from `hero.mind` to `actor.mind`, nudges get a target host, `rules/infection.ts` and `sim/infection.ts` (contact, incubation, stages, cap, upkeep), carrier leap, charisma-recruit nudges. Seed tests: infection odds by will and bond, cap by level, carrier nudge resolves like the hero's, carrier leap needs no roll.
- **P7d Focus, tone, signs** (section 8c): `focus` pool, voice tone and its thought-line wording, omens with range and cooldown. Seed tests: focus spend and regen, omen fit bonus, tone modifiers.
- **P7e Whispered dreams, overshadow, feeding, debt**: sleep-time nudges, emergency carrier control with blackout cost, emotion xp with diminishing returns, favors and collection. Tests: dream lands on waking, overshadow limits and aftermath, debt decay.
- **P7f Echoes, hive link, animal host, branches**: skill share on leap, shared strain and pooled nudges, dog carrier as a lifeboat, branch picks per tier. Tests: echo share by level, pooled acceptance cap, dog leap limits.
- **P7g Rival voice and Purger**: contested nudges, the four rival options, purger spawn and purge, counters. Tests: contest outcomes by level and focus, purge removes a carrier.
- **P8 Balance and onboarding**: first-day pacing, tutorial nudge, difficulty setting for suspicion rate, balance run.
- **P9 Cleanup** (done): on the app path the host's taps, wheel, bag, craft, sleep and drink are all thoughts (`app/nudge-input.ts` `toNudge`). `ration`, `crisis`, `launchRaft`, `boardRescue` and `dismissRescue` stay as commands, but only as the voice's answers to the "he asks the voice" prompts the HUD shows (decision 1 in 14.6); unanswered, he decides himself. Companion `stance`, `propose`, `dismiss` and `recruit` stay as suggestions. Tests that drive direct commands run with `heroAuto` false.

## 11. Risks

- **Autonomy must be competent.** Reduced control only works if the hero survives and progresses alone. Add a "zero nudges" survival test (multi-seed, several days) before P3.
- **Latency feel.** A fitting nudge must feel nearly instant. Lag and refusals must feel like character, not input lag.
- **Test churn.** Many sim tests use direct commands; the flag prevents a rewrite.
- **Mobile readability.** Thought bubbles and the mind gauge must not crowd the HUD (ring HUD, rail sheets).
- **LLM cost.** No extra calls: discovery and thought flavour batch into the normal turn call.
- **Determinism.** All rolls use `state.rng`; replays and hashes must stay stable.
- **Save compatibility.** Backfill in `parseSave` plus tests (existing "newer, unknown and corrupt saves fail safely" test stays green).

## 12. Open questions

1. Does the player see strain and suspicion as numbers, or only symptoms and an eye icon?
2. Host swap terms in section 8a: right window length, range, and shock size? Can the dog or other animals be hosts?
3. Can a Hostile hero die from his own expulsion attempts, or only be weakened?
4. Companions can be nudged directly once infected (section 8b). Can carriers infect each other? Is there a visible sign (eyes, dreams, speech)? Do Scare, Soften and Forget also work on carriers?
5. Is there a tutorial nudge on day one, or does the player discover nudging by tapping?
6. Is Gift (permanent stat) limited per run or by a cooldown?
7. Is there a level cap? Does a late-game voice become a god or stay a whisper?
8. Does a new host remember the old hero's death as grief, and can he suspect the voice was tied to it?
9. Can the player choose to leave a host on purpose while he is alive?
10. Is focus shown as its own bar next to the mind gauge, or only implied?
11. Can tone be changed, and when? Is the first choice a tutorial moment?
12. Is the Rival voice in every run, or only on a hard setting?
13. Are branch picks kept across hosts, or reset at rebirth?

## 13. Done means

- With zero nudges the hero survives at least as well as the current autonomy baseline.
- Every tap that used to act now plants a thought, and the hero's reply reads as his own.
- Strain and suspicion visibly change play, and both recover or decay.
- Each Discovery approach is reachable, has different outcomes by character, and is covered by seed-based sim tests.
- The parasite levels up, and a host's death does not end the run while a host is reachable. Level, perks and taint carry over.
- Charisma and infection are two working recruit paths with different costs, and a carrier works as a safe host.
- Each extra mechanic in section 8c is optional, covered by seed tests, and has a tunable cost in `rules/mind.ts`.
- All checks green: `check`, perf jobs, balance test.

## 14. P0 audit (2026-12-18, read-only, against main before #312-#314)

The rail PRs change the sheets but not the command flow, so this holds. Counts are from searches and are lower bounds.

### 14.1 Where input becomes a command (the intercept)

Everything reaches the sim as a `Command` through `enqueueCommand`. The UI passes through `hud` `onCommand`, and the map through `main.ts`.

| Source | Today | Becomes |
|---|---|---|
| `main.ts` `onTap`: thing | `interact` (obvious action) | Do nudge. **Changed (RADIAL-TAP):** a tap opens the thing's wheel; no direct act |
| `main.ts` `onTap`: ground | `moveTo` | Go nudge. **Changed (RADIAL-TAP):** removed, the voice does not walk him; a tap on bare ground does nothing |
| `main.ts` `onTap`: actor | opens self or companion wheel | same, items change |
| `onLongPress` thing | entity wheel from `pick.ts`, items are `interact` with an action | Do nudges. **Changed (RADIAL-TAP):** hold and double-tap recenter are gone; a tap opens this wheel |
| Self wheel (`wheel-model.ts`) | `sleep`, `stop`, `doAction` drink, Bag and Craft sheets | Sleep nudge, Hush, Drink nudge (built: a drink is use water / do drink) |
| Companion wheel | `propose` feed and rest, `stance` | suggestions to the hero (#15 manager) |
| Stop button (`hud.ts`) | `stop` | Hush |
| Bag row | `use` | Use nudge |
| Craft row | `craft` | Make nudge |
| Party sheet (`hud-party.ts`) | `delegate`, `delegateAll`, `shareJobs`, `queueJob`, `stance`, `propose`, `recruit`, `invite`, `dismiss`, `shareFood` | suggestions to the hero, resolved by his leading and charisma |
| `ration`, `crisis`, `launchRaft`, `boardRescue`, `dismissRescue` | direct hero-only commands | "he asks the voice" prompts (decision 1, section 14.6); the commands remain as the voice's answers |
| `createCharacter`, menu, New game | direct | stay direct (not game-world actions) |
| Journal `say` | director free text | unchanged for now |

The intercept is one place: a new `nudge` command in `applyCommand`, plus the callers above emitting it when `state.heroAuto` is true.

### 14.2 Order of work inside `step()`

Today: apply commands, `updateParty`, `updateInteract`, `updateMovement`, then the rest, and `promoteNext` near the end.

- Add `updateMind` **between the commands and `updateParty`**, so strain, suspicion, lag timers and nudge resolution happen before this beat's decision. `updateMood` stays after, so strain can drain mood.
- Today **any hero command clears `hero.task` and restarts the idle delay** (`step.ts`), and `setOrder` clears the task. A nudge must do neither. It goes into `hero.mind.pending` and enters `candidates()` in `party-decide.ts` as a weighted candidate.
- Engaged actors are never interrupted by the decision loop. Accept, defer and resist need new "switch mid-job" rules (past half progress he finishes first).
- `heroAutoHold` (menus open) already stops new jobs. Keep it, and decide whether a nudge from an open menu still lands.
- Autonomy deliberately never sleeps on his own, because sleep speeds up time and was the player's call. Under nudges the Sleep nudge needs rules: acceptance, fast-forward while he sleeps, and whispered dreams only while asleep.

### 14.3 Host, hero and leader are the same thing today

`actors[0]` is the hero, the controlled character and the leader, and it is used across about 20 source files. Conduct, ration policy, crisis and relations hang off that leader.

- Host succession can reuse `promoteNext` (splice to the front, reset relations, `tookOver`) and the mutiny swap. Neither lets the player choose who.
- `promoteNext` runs the same step the hero dies. Adrift needs it gated on `state.parasite.adrift` and a host-pick sheet.
- Carriers nudged directly need no change of host. Decided (14.6): the host is always `actors[0]`, swapped on a leap. A carrier is a companion nudged by actor id through the same candidate hook. A separate `state.parasite.hostId` is a fallback only if leadership and host feel wrong in play.
- While Adrift there is no controlled actor: camera (`renderer.ts` follows `actors[0]`), `heroId()` in `main.ts`, the HUD vitals ring and every "actor is dead" rejection need an Adrift mode.
- Companion decision code is shared (`candidates()` takes any actor), so carrier nudges can use the same candidate hook.

### 14.4 Collisions with what exists

- **Dreams and omens already exist** as passive flavour: `rules/dreams.ts` (12 milestones, dream kinds, a prophetic dream, awake omens) and `state.escape.omens`, picked in `sim/mood.ts`. Section 8c extends these (renamed Whispered dreams and Signs), it does not replace them.
- **Saves**: `SAVE_VERSION` and `STATE_VERSION` are 1, and `parseSave` backfills missing fields. Follow that: add `cleanMind` and `cleanParasite` there, no version bump. Keep the "newer, unknown or corrupt saves fail safely" test green.
- **Stat keys** are `int`, `intuition`, `will`, `strength`, `endurance`, `dex` (`rules/bonds.ts`). `charisma()` and `leading()` are derived, not stats.
- **Gift** (+1 stat) is a plain `actor.stats` edit. **Insight** reuses `sim/skill-xp.ts` `trainSkill`.
- `state.heroAuto` already is the real-app-only flag (`startHeroAutonomy` in `main.ts`). Rename it only if cheap.

### 14.5 Other files touched

- **Events and wording**: `sim/events.ts`, `ui/model.ts` `eventMessage`, `platform/sounds.ts` (`playEventSounds`), and about 25 files with second-person text ("You ..."). The hero is named "You", and a new host needs a name and a voice line.
- **Director**: `director/prompt.ts`, `validate.ts`, `fallback.ts`, `summary.ts`, `controller.ts` (maps events to triggers, including `tookOver`). Add thought and discovery fields to the normal call with template fallbacks.
- **Render and HUD**: portrait ring (`hud-vitals.ts`), companion markers (#9), carrier marker, mind gauge (`hud-mind.ts`), host-pick and Discovery sheets, camera for Adrift.
- **Tests**: many `tests/sim/*.test.ts` drive the hero with direct commands. They keep working with `heroAuto` false. `tools/balance.ts` drives `actors[0]` directly, so keep it and add a nudge-driven variant. The zero-nudge survival test builds on `tests/sim/hero-autonomy.test.ts`.
- **Determinism**: all rolls from `state.rng`, and new state must be in `hashState` (`sim/hash.ts`).

### 14.6 Decisions (made 2026-12-18)

1. **Leader decisions become prompts.** `ration`, `crisis`, raft launch and boarding turn into two-or-three-option prompts: "he asks the voice". Our answer is a nudge with no strain. If we do not answer, he decides himself (`expireCrisis` and the default equal ration are the fallback), so the game never waits on us. This feeds Debt and the Hostile path. `createCharacter`, the menu and New game stay direct.
2. **Host is always `actors[0]`, swapped on a leap.** It reuses `promoteNext` and the mutiny swap. Carriers are companions nudged by id. Revisit a separate `hostId` only if play shows a problem.
3. **Sleep and time.** Autonomy keeps its rule of never sleeping unless worn out, and fast-forward stays the player's lever. A Sleep nudge costs 1 strain and is accepted when energy is under about 70 or it is night, otherwise refused as "not tired". Wake is always accepted, with no cost, so a refusal can never trap the player in fast-forward. Whispered dreams work only while he sleeps.
4. **Menu nudges land.** `heroAutoHold` only stops him starting jobs of his own. Nudges from an open sheet or wheel resolve with the normal lag.
5. **Mutiny moves the voice with the leader** (section 8a). Free forced leap into the mutineer, no shock, no Adrift. This keeps host, `actors[0]` and leader the same person.
6. **Hero wants (FLOW-6a, decided 2026-12-19).** The host has up to two wants, one dream and one fear, drawn once from his traits, background and stats (`rules/wants.ts`, seeded by his id) and kept on `MindState.wants`. Old saves load with none and draw on the first nudge. The evolving of wants is FLOW-6b.
   - **Dreams** (each has a way to finish): `craft` (making things with his hands, fed by Make nudges, crafting Insight and Hunch), `others` (finding the others, fed by searching a site), `lookout` (seeing further, fed by the lookout and climbing it). No raft dream: raft is not in `BUILDINGS`.
   - **Fears** (each maps to acts that exist): `dark` (going or doing outdoors at night), `water` (fishing and working the water), `predators` (hunting and searching sites).
   - **Nudges.** A thought that feeds his dream fits better (+0.15) so it lands more often and costs less strain. A thought against a fear fits worse (-0.2), so it costs more and, when the fit falls under the clash line, adds clash suspicion (`clashSuspicion`). The same fit shift applies to Insight and Hunch.
   - **Autonomy.** Left alone he leans toward his dream (+8 on its acts) and away from his fear (-8), routine work only: needs, urgent jobs and orders are untouched.
   - **Whisper brain.** A node that matches a dream shows a chip: "feeds his dream of ...". Fears show no chip in 6a.
   - **Wants come and go (FLOW-6b, decided 2026-12-19).** All numbers live in `rules/want-life.ts`; the state is `MindState.wantLife` (old saves load with the default).
     - *Fulfilled.* Craft: his crafting reaches level 4. Others: he finishes searching a site. Lookout: a lookout stands in camp. The dream is removed, one journal line says so, he is inspired (mood effect), and after 3 days a new dream is drawn from the dreams not yet done (none left: he stays with his fear only).
     - *Ignored.* Fed means he finished an act that matches the dream. After 5 days unfed he turns restless (a mood effect: a little worse odds, slower work, learns slower), checked at dawn, one line when it starts. Feeding it again ends the count.
     - *Grudge: dropped (2026-12-19).* Measured over 6 seeds x 5 days: 1 steal, 0 failed interacts on his target, because task claims stop a companion taking the thing he is after. Companions finishing the same act near him is plain teamwork, so it cannot be the trigger. The code is removed; a grudge can return later from a real conflict (refused suggestion, shared food).
     - *Fears stay.* Fears are not fulfilled and do not fade.
7. **The voice's lore (CRAFT-UNKNOWN, decided 2026-12-20).** The voice starts knowing no item, building or craft, raw materials and food included. The hiding is only from the voice, that is the player's UI and what it can inspire. The hero and companions craft, build and use anything per their own intel, skills and stats, and their behaviour and balance do not change.
   - **States.** Per id: unknown (a silhouette, no name, no button), glimpsed (name only, after the first sighting), known (full row, Inspire button). Lore is `ParasiteState.lore` (`rules/lore.ts`): sightings per id. It belongs to the voice, so it survives host death and swaps. Old saves load with nothing known.
   - **Sightings.** What the host does on his own, read from the step's events like `sim/forage-learn.ts`, no RNG: an item gained or made counts 1, a finished build counts 2, using a tool or a building (tool wear, sleeping in the shelter, tending a fire, using storage) counts 1, camp work (stash, dry, salt, plant, harvest, climb) counts 1.
   - **Pace (slower, chosen).** Known after 3 sightings for raw materials and food, 5 for crafted items, tools, buildings and gear, 3 for camp work. From voice level 3 every id needs one fewer (never under 2).
   - **Gate.** Only the voice's inspiring: no make or use nudge for an id it does not know, no button for it, and in a real game (heroAuto) `toNudge` and validation refuse it too. A Hunch or Insight that names a thing reveals it at once. The hero's own jobs are never gated, and the existing host gate (`mind.known`, `GATED`) stays as it is.
   - **UI.** Craft and Bag rows show the hidden silhouette until glimpsed, then the name, then everything. Nothing is removed from the lists. Becoming known fires a cue (PUI-4) and a line.
   - **Art.** Hidden art is derived from the known art (dark silhouette plus a ? mark), so one icon set keyed by icon id serves both.

### 14.7 Cap-safe changes (P0b)

`step.ts` (400 lines) and `party-decide.ts` (near the 400 cap, `candidates()` is the largest part) cannot take more lines. Extract before adding: `applyCommand` to its own file, and `candidates()` to `party-candidates.ts`. No behaviour change, and the existing tests are the proof. Keep the repo guards: no `busy` or `lock` words in `src`.

## 15. Telchines: the new direction (user decisions, 2026-12-20)

Sections 1 to 14 describe the game as built (a castaway island, a voice, rescue). This section is the direction it moves to. Only decisions the user made are written here. Much of it is now built (sections 16 and 17); the barge to a second village is not.

**Names.** The game is **Telchines**. The parasites are **daimones** (one is a daimon). The daimon is the player. Hosts are the hero and the companions: characters, not entities that talk back.

**Origin.** Daimones are ancient entities that came from the deep tunnels of the earth. They possess humans and control them psychologically (the nudge, strain and suspicion model, sections 2 to 7, is how that works).

**Rescue is removed.** There is no rescue, no ship, no signal and no ending. The game has no end state: it has eras.

**Eras.** The game moves through eras instead of ending.
- An era advances after a few host generations: 3 to 4 (a host dies, the daimon leaps to a new host, years pass; sections 8a).
- The first era is the early medieval era, about AD 500 (changed 2026-12-21). Daimones help humans advance. Eras follow human advancement, so the daimones advance as humans do.
- Later, significant historical events and advancements of humanity are tied to the daimones too.

**Setting.** Full change. The first era is played in an early medieval village (changed 2026-12-21, it was early Roman), replacing the island. The island world, the castaway start and the survival sites (wreck, cave, spring) are replaced.

**Where daimones surface.** In the village, at a well, a mine and a cave. All three.

**Hero (decided).** The hero is a villager with a household and neighbours.

**Open.**
- The era list after the early Roman era, and how far it goes.
- What the village needs in place of the island world generator, the start, and the hero's role (villager, household, neighbours).
- How rescue code is removed: audited in `docs/rescue-audit.md`, removal PRs follow it. Raft and voyage are kept as travel (decided, see below). The no-host case is decided (see below).
- Rival daimones are daimones with a different agenda. Their agendas are not decided.
- How an era change is shown to the player and what carries across it: not decided.

**No host found (decided 2026-12-20, built in RESCUE-3).** When the hero dies and no host is within reach, the daimon goes **dormant**: it waits in the ground. It wakes when a person comes near a place where daimones surface (the well, the mine or the cave). Nothing ends and the world does not freeze.
- *State.* `ParasiteState.adrift.dormant` (a dormant voice is an adrift voice that has stopped counting down), so every "no host" check still holds. Old saves load as before; a plain adrift voice gains nothing. Numbers in `rules/dormant.ts`, flow in `sim/dormant.ts`.
- *When.* The adrift window runs out (the dog's lifeboat window too), or the hero dies with nobody left alive. The old fade and death endings are gone; the raft voyage is the only thing that still sets `escape.over` until RESCUE-4.
- *Waking.* After a sleep of half a game day, the first living person within 3 tiles of a surfacing site takes the voice: no roll, no shock, one more host, a fresh mind with the taint's residue. A leap is refused while it sleeps.
- *Nobody alive.* One seeded roll at the start fixes a stranger who comes to the place 1 to 3 game days after the sleep and takes the voice.
- *Sites for now.* The island's cave and spring stand in for the well and cave; the mine arrives with the village.
- *Open.* Whether years pass while it waits and whether dormancy counts toward an era change; how long it can wait (today: for ever). Old saves that had ended now load and play on (RESCUE-3b).

**The raft (decided 2026-12-20).** In the village the raft becomes a **river barge to a neighbour village**. The voyage reaches a second village (trade, new hosts, events for later eras). Open: the second village's generation and what the voyage risks.

## 16. The village world (written as Roman; early medieval since 2026-12-21) (design, APPROVED 2026-12-20; BUILT, except the barge)

**Decisions (user, 2026-12-20).**
- **Size:** bigger than the proposal: 40x40 (the grid clamps at 48), on the existing seven tile codes. The perf budget (`perf-budget.json`) is checked in VILLAGE-1/2 before it is fixed.
- **Neighbours:** left to me. Recruitable people in the houses first (as proposed); ambient villagers stay a later step.
- **Start: a basic village.** A roof and a few hand tools, nothing more: no granary surplus, no advanced tools, buildings or recipes. The voice is what pushes technology and advancements: better tools, buildings and crafts come from Hunch, Insight and Gift, and the hero's own discoveries are slow without it. So the start stocks are small and the knowledge gates (`mind.known`, `GATED`, the voice's lore) carry the progression (see "Technology push" below).
- **Island: cut.** No `setting` field, no island kept alongside. The village replaces the island generator in `createState`, and the tests that use the island are rewritten in the same series.

Goal: replace the island with a Roman village as the first era's world. Method: change only what makes the world and its start; every system that works (needs, nudges, strain, party, relations, hunting, crafting, the voice) stays. (The earlier plan kept the island as a `setting`; that is dropped, see the order below.)

**Technology push (new, 2026-12-20).** The daimon's purpose in play is to move the village's technology forward. Design for it, in VILLAGE-3/4: a short ladder of village-level advances (for example a better plough or hoe, a kiln, iron tools from the mine, a mill or press, a stone well-house) each gated behind a Hunch or Insight, each fed by the mine, the quarry or the fields, and each making the household better off in a way the player can see. Exact list and numbers are written into this section before they are built.

**The ladder (written 2026-12-20, for VILLAGE-4; autonomous call, adjust freely).** Method: reuse the gate that exists. A rung is a gated recipe in `rules/hunch.ts` `GATED` (`label`, `skill`, `mats`, `base`, `day`), so it already has the Hunch route, the unaided daily check, the Craft sheet's "Not thought of yet" and the lore (voice knowledge) gate. Two village differences: the unaided `day` is late (a rung is reached unaided only after about 10 to 20 days, so the voice is what makes it fast), and later rungs need the one before known (`after`). Rungs only unlock a recipe or building; the hero and household still need the materials and skill to make it. Hunch carries the idea, Insight the craft level the rung needs, Gift the stat that makes a host fit for it (smith work likes strength and endurance).

| # | Rung | Kind | Needs known | Fed by | What the village sees | Unaided day |
|---|------|------|-------------|--------|------------------------|-------------|
| 1 | **Hoe** | tool (wood 2, stones 1) | none | fields | garden plots dig faster, a garden gives +2 | 12 |
| 2 | **Kiln** | building (bricks 6, clay 2) | none | clay, bricks | clay pots and bricks in bulk, fires burn hotter, charcoal | 14 |
| 3 | **Ore and iron** | item `ore` from the mine; smelted in the kiln to `iron` (ore 2, wood 2) | kiln | mine | the mine yields ore (stones as now) | 18 |
| 4 | **Iron tools** | axe, knife, pickaxe in iron (iron 2, wood 1): double the uses of the stone ones, pickaxe digs ore faster | ore and iron | iron | tools last, chop and mine yield more | 22 |
| 5 | **Mill (hand quern)** | building (stones 8, planks 2): grain from the fields to flour; bread as a food | hoe | fields | bread (gain and well-fed above cooked food), granary lasts | 16 |
| 6 | **Well-house** | building at the well (stones 10, planks 4) | none | quarry (stones) | clean water never fouled, a cool store (food ages slower) | 20 |

Each rung gets a Hunch node on the brain card as today (real odds and strain from `brain-model`), and the voice level gates how many rungs it can push at once (one per three voice levels, floor 1). A rung that the host thinks of unaided is a journal line, not a toast. Numbers above are first guesses and go through the balance run.

**What this needs in code (VILLAGE-4a..c).**
- **4a** rungs 1 and 5: `hoe` tool, `grain` from garden harvest, `quern` building, `flour`/`bread`; `GATED` entries with `after` (a new optional field read by `discoversUnaided` and the Hunch node); tests.
- **4b** rungs 2, 3, 4: `kiln` building, `ore` item and mine yield, smelting recipe, iron tools; the mine site gets an `ore` stock.
- **4c** rung 6 and wording/art: well-house, hidden-art glyphs for the new ids (`ui/craft-icons.ts` every-id test), village strings in mood, dreams and director (castaway/island wording out).
- Existing island recipes (spear, bow, mortar) stay gated as today; no change to the hero's own autonomous crafting (the gate is only the voice and the host's knowledge, as built).

**Rung 5 built (2026-12-21, user chose a separate grain crop).** `mill` building (stones 8 + planks 2, gated after the hoe, unaided day 16). Items: `grain` (seed, not food), `flour` (ground at a mill: 2 grain gives 2 flour), `bread` (2 flour baked at a fire: +34 hunger, well-fed 60, keeps about ten days). Once a mill stands, a villager with a hoe in hand and 2 seed grain sows grain in a garden plot instead of berries (about four days to ripen, 80% of the berry yield plus the hoe bonus); without a mill, a hoe or seed the plot takes berries as before. The crop is kept on the plot's `item` field (null = berries), so saves need no new field. The hero's household starts with 2 seed grain. Art: a grain plot draws green rows, then golden stalks when ripe (render/garden-crops.ts); the plant action reads "Plant the garden" because the crop is chosen at sowing.

**Iron needs smithing (DECIDED 2026-12-21, user; not built).** Iron cannot be made without a smith working somewhere. Where is proposed in section 18.

**Open (needs the user):** the open points in section 18.

**What the island world is today (read from the code).** `rules/world-gen.ts` `genWorld(seed, w, h)` makes a 24x24 grid of seven terrain codes (grass, forest, sand, rocks, water, swamp, hills; water is the only wall) and a start tile near the lake. `sim/state.ts` `createState` then fills it: `spawnEntities` (trees, bushes from tile codes), `spawnAnimals`, and `siteSpawns` (`rules/sites.ts`: wreck, cave, spring, placed from the seed, hidden until found). The hero is built as background `castaway`. `rules/companions.ts` arrivals are `wreck`, `cave`, `ashore`. The old-engine map parity test (`tests/rules/world-gen.test.ts`) pins `genWorld`, so the village is a second generator, never an edit of the first.

**Proposed design.**
1. **Same tile grid, same seven codes.** The village is drawn with the existing codes so the renderer, pathing and the static band cache need no change: dirt road and yard = sand `S`, fields and meadow = grass `G`, woods = forest `F`, the river = water `W` with one sand ford, the quarry and mine mouth = rocks `R`, the ridge = hills `H`. A new code (field, paved street) is a later, separate art task.
2. **A second generator, `rules/village-gen.ts`.** `genVillage(seed, w = 32, h = 32)` returns rows, a start tile, and a layout: `houses[]` (tile, size), `well`, `mine`, `cave`, `dock` (river bank tile for the barge), `fields[]`. Own private seeded stream like `genWorld`, so it never moves the sim PRNG. Pure, deterministic, unit-tested for invariants: every house, the well, the mine, the cave and the dock are reachable on foot from the start; the sites are apart from each other; houses sit on walkable ground around the well.
3. **Layout.** The well at the centre of the village on a sand yard; 5 to 7 houses in a loose ring with a road to the ford; fields on the near side of the houses, woods beyond; the river along one edge with the dock; the ridge on the far side holding the mine (rocks at the foot) and the cave (hills, set apart and the furthest, so it feels like a place people avoid). 32x32 first (the grid clamps at 48); the perf budget (`perf-budget.json`) is checked before going larger.
4. **Sites.** `well`, `mine` and `cave` replace `wreck` and `spring` (and the `cave` stays). Same entity kind `site`, same discovery model, but known from the start in the village (people know their own well). Mechanics reuse the old sites: the well is the spring (clean water, never dry); the cave keeps its shelter and loose stones; the mine is a cave variant (stones now, ore later, higher injury chance). These three are exactly `SURFACE_SPECIES` in `rules/dormant.ts`, where the island's cave and spring stand in today.
5. **The hero and the start.** `genVillage` gives the start tile on the road by the hero's own house. Background `villager` (new in `rules/companions.ts` BACKGROUNDS next to `castaway`), with a trade drawn from the seed (farmer, smith's help, shepherd, potter: it sets starting skill xp, as backgrounds do today). The household (1 or 2 companions: a spouse or sibling, a child old enough to work, or a parent) is generated at day 0 with high starting bond and joins the party; the cap and persuasion rules stay.
6. **Neighbours.** First step: the starting candidate pool (`candidatePool`) becomes the neighbours, living in the other houses, recruited by the hero's charisma as today. A neighbour who visits is an arrival of a new kind, `neighbour`, replacing `wreck`, `cave` and `ashore` in `ArrivalKind`. Neighbours that walk about on their own (ambient villagers who do not belong to the party) are a later step, because the sim has no actor that is neither party nor animal.
7. **Survival pressure.** Needs, weather, predators (wolf, boar) stay, but the start is a household with a roof (a pre-built shelter on the hero's house tile), a granary stock and a few tools, so day one is a working day and not a washed-up scramble. Balance is re-run (24 seeds) before the switch.
8. **No rescue words.** The castaway background, the wreck, `ashore` arrivals and the island wording are removed from the village setting; the setting changes the strings the director and the HUD use (`rules/mood.ts`, `rules/dreams.ts`, `director/prompt.ts`), checked per file in the wiring PR.
9. **Barge (RESCUE-4).** The river dock is the barge's start; the second village is another `genVillage` call with a different seed, entered by the voyage. Designed after the first village exists.
10. **Eras.** Out of scope here. The village is the first era's map; an era change (host generations, years) is a separate design.

**No setting switch (island cut).** `createState` builds the village directly once VILLAGE-2 lands. Old saves are island saves and keep loading as far as the world rows are stored in the save; no new world is generated for them. `genWorld` and `tests/rules/world-gen.test.ts` (the old-engine parity) are deleted in VILLAGE-2 together with the test rewrites.

**Order (one PR each, game works after every step).**
- **VILLAGE-1** `rules/village-gen.ts` + tests, 40x40. Not wired.
- **VILLAGE-2** `createState` uses the village, village sites (`well`, `mine`, `cave`) replace `wreck` and `spring`, `SURFACE_SPECIES` is the village sites, island generator and parity test removed, island tests rewritten. Tests run a village for days with the nudge-free baseline.
- **VILLAGE-3** the villager hero, the household, the basic house and small stocks, `neighbour` arrivals and the neighbour candidate pool.
- **VILLAGE-4** the technology push (the ladder above), wording and art pass (mood, dreams, director, HUD strings; terrain look for road and yard if needed).
- **VILLAGE-5** balance run (24 seeds, all difficulties), scenario and tutorial updates.
- **VILLAGE-6** remove the leftovers of the island (wreck, `ashore`, castaway wording).
- Then RESCUE-4 (barge to a second village) and RESCUE-3b (end screen and `escape.over` removed).

**Approved 2026-12-20** (answers to the four questions are in Decisions above). Still open: the exact technology ladder, how many houses fit 40x40, and the second village for the barge.

## 17. Eras (design, partly decided 2026-12-21; eras 0-2 and one rival BUILT)

Section 15 fixes the frame: no ending, only eras; an era lasts 3 to 4 host generations; the first era is the early Roman village. This section proposes the rest. **Decided by the user (2026-12-21):** five eras are fine for now; dormant waits skip a few short years; the rival agendas (Hoarder, Shepherd, Zealot, Leech) are fine; and the time scale must be rethought, because one game year takes days of real play (see 3a). Everything else here is a proposal. Each open choice has a recommendation (marked **Rec**).

**1. What a generation is.** One generation = one host the daimon leaves because he died or was lost (the leap in section 8a). A host who is swapped while alive does not count. Dormancy does not count as a generation. At the start of an era a seeded roll fixes its length at 3 or 4 generations, so the player cannot count on the exact moment. State: `ParasiteState.era { index, generation, length, year }`, clean default so old saves load as era 0 (early Roman), generation 0.

**2. The era list (changed 2026-12-21, user: the game starts in the medieval era).** The daimones help humans advance, and eras follow that advance.
- 0 **Early medieval** (about 500 to 1000): the village and the ladder in section 16. Built.
- 1 **High medieval** (about 1000 to 1400): the iron-share plough, busier roads. Built in part.
- 2 **Renaissance** (about 1400 to 1600): print, the lens, the first clocks. Built (section 20).

The Roman eras are dropped. Older Roman names and dates elsewhere in sections 16 and 17 are history. Each era adds a ladder and a changed look and wording, not a new engine.

**3. Years pass.** When a host dies and the daimon leaps, the era calendar jumps a few years (2 to 6, one seeded roll), enough for the next host to be someone who grew up in the meantime. (The 12 to 25 years first proposed are dropped, see 3a.) During the jump the village ages in a small, pure pass: people get older or die, children of the household and neighbours become adults and fill the candidate pool, buildings stand, stocks and tools persist at reduced amounts, trees and bushes regrow, animals reset to a fresh population. The map does not change inside an era. `era.year` records the date so the journal, the director and the era card can name it.

**3a. Two clocks (SUPERSEDED by 3b: the user said it does not fit).** Read from the code: a game day is 15 real minutes (`DAY_SECONDS` 900), a season is 30 days, so one in-play year is 120 days, about 30 hours of play. A host will not live through many such years in play, so years cannot be the unit of an era. Proposal: two separate clocks.
- **Play clock** (as built): days and seasons, 15 minutes a day. It runs inside a generation and nothing about it changes. The HUD keeps showing the season and the day; it never shows a year.
- **Era clock** (new): `era.year`, which moves only at skips. A leap after a death adds 2 to 6 years, a dormant wake adds 1 to 3, and the era change adds a long jump (a century or more). Years appear only in the Log, the journal and the era card, as dates (for example AD 104).
- **The long sleep.** At an era change the daimon sleeps through the gap between eras. That is the lore: ancient things that wait in the ground. The era card is the moment it wakes, the date jumps (about AD 100 to about AD 500), and the world is the next era's village. So an era is short in years and long in play, and the eras are far apart.
- **Generation length in play** is how long a host survives, not a set count of days. The balance run should report host lifespan in play days, so the era length (3 to 4 generations) can be tuned to a play time the user wants (a few hours per era is a first guess to check, not a decision).

**3b. Pacing instead of a calendar (DECIDED 2026-12-21, user: proceed).** Research: a 15-minute day is normal (Stardew Valley about 14 minutes, Project Zomboid 60 by default), so the day length is probably not the boredom; the quiet stretches inside a day are. Strategy games do not tie time to a calendar: Civilization changes how much time a turn covers by era, and Romancing SaGa 2 skips decades or centuries when a generation ends and carries skills down.

**3c. Old age (BUILT, PACE-AGE, user: proceed).** An unled host lasted tens of play days, so 3-4 generations per era took a day or more of play. Now the voice wears each host out: after a seeded 20 to 30 play days as host (rules/old-age.ts lifespanDays, seed + host id; the clock is EchoBank.since, the step the voice first counted him) he dies through the normal death road with cause "age" (sim/old-age.ts, hourly, before needs). Other deaths still come sooner. An era of 3-4 hosts is then about 60 to 120 play days at most (15 to 30 real hours), less with early deaths. Old saves: `since` defaults to -1, counted from the next hour.

**5a. Era 1 content (BUILT, ERA-5, user: proceed with defaults).** Late Roman (AD 100) adds one rung, one village change and a fade. Rung: the plough (iron 2 + wood 2 at a bench, 40 uses, +3 portions at harvest vs the hoe's +2; sows grain like a hoe). `GatedDef.era` gates a recipe to an era: plantable/Hunch/daily discovery all check `eraReached` (plough: era 1, after iron, day 30). Village change: roads bring people, neighbour arrivals are 1.5x likelier from era 1 (`ERA_ARRIVAL_SHARE`). Fade: at an era change the taint the voice carries is halved (`fadedTaint`), so the new generation meets a less wary voice; level, tone, echoes, lore, log and the village stay whole. One more line on the era card.

**7. The rival daimon (BUILT, ERA-R, user: proceed with defaults).** The existing rival (P7g-1) now comes from the world: in the first era, once two hosts are lost (`RIVAL_GENERATION` 2), it arrives on its own with a seeded agenda (`rollAgenda`), unless the player sent it away (then `RivalState.declined`, final). The agenda: Hoarder fights thoughts that spend or make (use, make), Shepherd those that send him off or bring someone in (go, invite), Zealot new ideas (hunch, insight, gift): +0.15 to its fit against them in a contest (`AGENDA_EDGE`). The Leech has no edge but drains 1 focus an hour unless the voice cooperates. The first lost contest names what it wants (and the Voice sheet shows the line once known). The manual on/off setting stays. Old saves: agenda null, declined false.
- Day length and season length are NOT changed.
- Years are labels only. A small table in `rules/era.ts` gives the year for each era and each leap (2 to 6 years at a leap, 1 to 3 at a dormant wake, a century or more at an era change). Years show only on the era card, in the Log and in the journal. Nothing computes them from play days, and the HUD shows season and day only.
- **Fast-forward comes first (PACE-1).** A speed control (x1, x2, x4, x8) at any time, and an automatic speed-up while the party is idle and nothing threatens (the same mechanism as the sleep speed-up, `SLEEP_TIME_SCALE` 8: more steps per real second, never longer steps, so the sim stays deterministic). It stops at once on a threat, a hurt or starving person, an arrival or a toast that needs an answer.
- The era length (3 to 4 generations) is tuned after the balance run reports host lifespan in play days.
- Order: PACE-1 (fast-forward), then ERA-1 to ERA-4 as in the order below.

**4. Dormancy and years.** Decided: a dormant daimon skips a few short years. **Rec:** it skips 1 to 3 (seeded), applied when it wakes; it does not count as a generation, but it does move `era.year`, so a long wait costs the player time and the world moves on without it. No maximum wait for now (as built). If the era's years reach the next era's start while it sleeps, it wakes into the next era.

**5. What carries across an era change.** Daimon side, kept whole: level, tone, echo bank and food memory, lore (what the voice knows), thought log, the journal. Village side: the map, the sites, the buildings that still stand and every ladder rung already known (knowledge is the village's, so tools are not forgotten). Reset or softened: wariness (suspicion) drops to a floor, because a new generation does not remember the last daimon, and the wants of the new hosts are fresh. The new era adds its own rungs, wording and art, and retires nothing the player earned.

**6. How an era change is shown.** No end screen and no reload. When the generation counter reaches the length, the next leap plays a short card: the era name, the new year line (for example "AD 104"), three or four lines on what changed (who grew up, which rungs the village now has, one historical beat), then play resumes with the new host. The Log pane keeps the card as an entry. The director prompt and mood strings read `era.index` for wording, so era wording lives in `rules/era.ts` and is not scattered.

**7. Rival daimones.** A rival is a daimon holding a neighbour host. Reuse what is built (the rival and purger answers of UI-8, clash suspicion in `rules/mind.ts`): the agenda only changes which nudges the rival sends and what it wants the village to do. Proposed agendas, all flavour on top of the same mechanics: **Hoarder** (wants the mine and its ore for itself, nudges its host against sharing), **Shepherd** (guards the village, nudges against risky advances, so it clashes with the ladder), **Zealot** (pushes a cult at the well or the cave), **Leech** (feeds on its host's strain and wears him down). **Rec:** at most one rival in era 0, from generation 2 on, chosen by a seeded roll; more rivals and the other agendas arrive with later eras.

**8. The barge and the second village.** Open in section 15 and independent of eras. Eras give it a reason: a barge voyage can carry the daimon to a neighbour village in the same era, or the second village can be the next era's map. **Rec:** decide after the era card exists.

**Order (one PR each, game works after every step).**
- **ERA-1** `rules/era.ts` and `sim/era.ts`: `ParasiteState.era`, generation counted at the leap after a death, era length roll, tests, no visible change.
- **ERA-2** the time-skip pass at a leap (years, ageing, candidate pool refill, stock and animal reset), `era.year` shown on the Host pane.
- **ERA-3** dormancy years (section 4 above).
- **ERA-4** the era card and the Log entry; era wording moved into `rules/era.ts`.
- **ERA-5** carry-over rules (wariness floor) and the first era-1 content, designed with the user.
- **ERA-R** one rival with an agenda in era 0.
ERA-1 to ERA-4 are the minimum for the first era change to play.

**Open for the user (old, answered by 3b).** Is the two-clocks rule (3a) right: years only on cards and in the Log, the long sleep between eras? How long should one era take to play: a few hours, a day, longer? Is the Roman start (about 100 BC) the date you want?

## 18. The second village (APPROVED 2026-12-21; BUILT)

**Start (DECIDED 2026-12-21, user).** The game opens in the early medieval era. Daimones help humans advance.

**Proposal: a smithing village up the river.**
- **What it is.** A smaller second `genVillage` map with its own seed: fewer houses, woods and hills, a forge. It has what home lacks: a smith.
- **Iron.** Smelting and iron tools need a smith at a forge. At first that means a barge trip with ore and wood. Later the household gets its own: a smith is recruited from there and a smithy is built at home.
- **Barge.** Rung 7 (planks and rope, after the kiln). It replaces the raft.
- **Voyage risks.** Lost cargo, soaking and cold, injury, a day or more away while home runs without the voice. No sudden death on the water.
- **The daimon.** New hosts there, and a natural home for the rival daimon. A dead or lost host can leave the voice in that village.
- **Eras.** The map stays across eras; in later eras the forge village can grow around a manor or monastery.

**Barge rung (built 2026-12-22).** `raftpart` is gated after the kiln, unaided day 17; saves that already have a barge or parts know it.

**Open.** Whether the household can ever have its own smith, and whether home keeps running while the party is away.

**Order.** Map generator (done, rules/forge-gen.ts), barge voyage, smith gate for iron (together, so iron stays obtainable), then removal of the end screen and `escape.over` (all done).

## 19. High medieval visuals (BUILT: HM-1 #495, HM-2 #496, HM-3)

**Gap.** The home village draws no houses: `layout.houses` is used only by the forge village (`sim/trip.ts`). So an era change has little to change.

**Proposal.** One `look` value from `era.index`, read by the renderer. Scenery only: no new sim state, no new warmth, storage or collision, no change to saves or balance.

| Thing | Era 0, early medieval | Era 1, high medieval |
|---|---|---|
| Houses | low, thatch, wattle walls | taller, timber frame, steep tiled or thatched roof |
| Well | stone ring | stone ring with a small roof |
| Landmark | none | a small stone chapel near the well |
| Fields | plain plots | long ploughed strips |
| Roads | dirt | cobbles around the well only |

**Steps (one PR each).**
1. **HM-1** draw the houses at home for era 0, derived from `genVillage(seed)`.
2. **HM-2** the era 1 house and well look; the static cache key includes the era.
3. **HM-3** chapel, field strips, cobbles.

**Rules.** Canvas shapes as in `render/village-art.ts`, no image files. The perf gate must pass on every step. People behind a house stay visible (`render/occlusion.ts`).

**Open for the user.** Whether scenery houses are enough (**Rec:** yes for now), and whether the chapel fits the setting (**Rec:** yes; no daimon rules attach to it).

## 20. Renaissance, era 2 (APPROVED 2026-12-22; BUILT)

**Scope.** Open era 2 (about AD 1400) after the high medieval era: `LAST_OPEN_ERA` 1 to 2, an era card, three gated rungs, a new look. No new engine; rungs use `GatedDef.era` and `after` as the plough does.

| Rung | Needs known | Effect | Seen in the village |
|---|---|---|---|
| **Spyglass** | kiln (glass from sand, fired) | predator warnings come earlier | a glass at the lookout |
| **Clock** | iron tools | household work 10% faster | a clock face on the chapel tower |
| **Printing press** | clock | a planted idea (Hunch) raises half the suspicion (changed 2026-12-22: halving unaided days did nothing this late) | a press shed by the well |

Numbers are first guesses and go through the balance run.

**Look.** Brick and plaster houses with glazed windows, a tower on the chapel, a paved road from the well to the dock (built in RN-4). Fields and river as in era 1.

**Era change.** As at era 1: taint halved, village and known rungs kept. Arrivals stay at 1.5x.

**Steps (one PR each).** RN-1 era 2 opens (card, wording, tests). RN-2 spyglass and clock. RN-3 press. RN-4 visuals. RN-5 balance run (done: 24 seeds, reference survived 24/24; the run stays in the early eras, so era 2 rungs are untested for balance).

**Decided (user, 2026-12-22: the recommendations).**
1. Are these three rungs right? **Rec:** yes.
2. Should print also make the villagers warier of the voice (books on daimones)? **Rec:** later, not in the first pass.
3. After era 2, do generations just keep counting, as they do now after era 1? **Rec:** yes.

**Unaided ideas (2026-12-22, user).** A rung tied to an era (plough, spyglass, clock, press) counts its unaided day from the day that era opened, not from the start of the game. A skilled host can still work one out sooner from closeness.

## 21. The game does not feel like a game (findings 2026-12-22; proposals NOT APPROVED, nothing built)

User: "The game doesn't feel like a game really." First look only: about a minute of headless play at phone size (seed 7, no taps in the world) plus a read of this plan. Not a full playtest.

### Findings

1. **No goal.** The rescue and end screen were removed, and nothing seen on screen says what the player is working toward.
2. **The player is not needed.** By design (section 2) he must survive and progress with no nudges. He chopped wood and fetched water unprompted.
3. **The player's tools are invisible.** We are a voice in his head, but the screen reads as a village sim. Apart from the tap hint, the only gauge is an unlabelled ring.
4. **Slow and quiet.** At x1, about 50 seconds moved the clock just over an hour, with little happening.
5. **Muddled opening.** A long form (role, stats, traits) comes before anything happens.
6. **Leftover island text.** "Who washes ashore?" and "Wash ashore" (`ui/hud-character.ts`), "Luck at the shore" (`director/fallback.ts`), and a note about old turn-based saves on the start screen.

### Proposals

Findings 1 and 2 are the main problem; more eras or art will not fix them.

1. Always show one clear ambition with a deadline (e.g. get him to build a kiln before winter).
2. Make him stall or choose badly at key moments, so a nudge changes the outcome.
3. Show each nudge's result at once: whether he took it, what it cost, what was gained.

Next step: a short design for user approval, starting with the goal.

## 22. Game-feel todos (added at the user's request 2026-12-24; none built)

Ideas borrowed from other games, to follow up section 21. Each needs a short design or mockup before code.

- [ ] GF-1 Thought impact (first): a wisp flies to his head, he stops and reacts, a big "He listens" / "He refuses" with sound and vibration.
- [ ] GF-2 Dusk recap with a reward: a day-night rhythm with one visible daily goal, paid out at dusk (as in Cult of the Lamb).
- [ ] GF-3 Choice cards: at key moments, pause on a two-choice card about him with a clear cost (as in Reigns).
- [ ] GF-4 Narrator and stress moments: a narrator-like voice, and dramatic moments where he cracks or rises (as in Darkest Dungeon).
- [ ] GF-5 Visible influence: posture, habits and reactions change with how the voice has treated him (as in Black & White).
