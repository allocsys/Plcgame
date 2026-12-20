# Plan: Inspiration (the parasite rework)

Status: 2026-12-19. Owner: user. Roadmap P0-P9 is built and merged (see section 10). Still owed: the UI for several P7 systems (listed under section 10), strain collapse at 100, and a full 24-seed balance pass.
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

Status 2026-12-19: every item below is merged. UI debt (sim and rules are done, no player-facing UI yet): tone picker and start choice, sign picker, focus gauge, dream and overshadow controls, debt ask and collect, dog errand picker, branch (path) picker, rival and purger answers, difficulty setting, tutorial prompt beyond hint notes. Balance debt: strain collapse at 100 with a suspicion spike (plan 5) is not built, steady 1 thought an hour drives strain to about 93 in a week, and the full 24-seed run (`tools/balance-nudge-run.ts --difficulty=x`) has not been done.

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

## 15. Rescue is scratched (decided 2026-12-20)

The game no longer ends in rescue. Ships, signals and rescue are not the goal and will be removed once the replacement story is chosen. Until then nothing is deleted.

**What goes (when the story is fixed):** the rescue endings (`signal`, `flash`, `raft` in `rules/escape.ts` `EndingVia`), ship days and `shipHint`, signal fires and the mirror, the rescue boat window (`RESCUE`), the "he asks the voice" rescue prompts (`launchRaft`, `boardRescue`, `dismissRescue`, 14.6 decision 1), the escape HUD (`ui/escape-model.ts`, `ui/hud-escape.ts`) and the "rescued" end text. The raft and the lookout may stay as buildings if the new story uses them.

**What stays:** death and fade endings, the voice's own run summary (level, hosts, days), Adrift and succession (section 8a), and the camp goal ladder (FLOW-1).

**Decided 2026-12-20: option A (design in 15a, awaiting approval).** The options that were on the table:

- **A. The island is the voice's origin.** The voice belongs to the island. Late game he learns what it is. Endings: leave and spread (a carrier takes the voice to the wider world), stay as the island's mind, or fade.
- **B. Outsiders are hunters.** Ships are not help, they are the Order that hunts voices. Contact is a threat, and the goal is to stay hidden or to take a ship (and spread).
- **C. The island is the whole world.** No outside. The story is what the voice becomes: Ascend (the island's mind), Merge (Ally host, one mind), Dissolve (dies with the host). A settlement ending (stay and build) is first class.

The choice also decides what the late game asks of the player, so it comes before building (see 16, Goals).

## 15a. Story A: the island is the voice's origin (PROPOSED 2026-12-20, awaiting approval)

**Premise.** The voice did not drift in. It is the island's: a thread of something old that lives in the ground, and castaways are the wrecks it draws in. Hosts are how it moves. The hero never learns this at the start. The player learns it by finding the island's memory.

**The Root.** A fourth site kind, `root`, placed from the seed far from the start (`rules/sites.ts`). It is not on the map until the voice knows it. Its location is revealed by island memory (below), never by search alone. It is where the island speaks.

**Island memory.** The voice recalls fragments of what it was. Five fragments, each unlocked by a different act, one line each from the director with a template fallback:
- voice level 3, 6 and 9 (one each);
- the first time a host sleeps in the cave;
- the first time a host drinks at the spring after a Hunch.
The fifth fragment names the Root and marks it on the map. Fragments are saved on `ParasiteState.memory` (clean default for old saves) and survive host death.

**No tether (decided 2026-12-20).** The voice is not weaker at sea or away from the island. Its strength never depends on where it is. Leaving the island costs the host what a voyage costs him (supplies, weather, the raft), and nothing extra to the voice.

**Entities and evolution (decided 2026-12-20).** A parasite is an entity. It evolves (levels, branches and perks are its forms, not a leash) and it can talk to other entities, not only act through hosts. Candidates, to be fixed in STORY-5: the rival voice (talk, so Cooperate, Outcompete, Expel and Absorb become a conversation with its own will), the Root (the island's own older entity, which the voice can speak to), and voices met on the mainland after Spread. How it talks (a dialogue sheet with choices, or thoughts and lines) is an open question below.

**Endings (voice-run, all through the host).**
- **Spread**: the raft reaches the mainland with a host or carrier aboard. The voice goes ashore. Needs a raft and the voyage; ships do not matter.
- **Rooted**: at level 9, with the Root known, a host who is Ally or Partner (or a carrier) is brought to the Root and joins it. The voice becomes the island's mind and the run ends as "The island wakes".
- **Fade**: no host in time, or the voice is purged (unchanged, 8a).
- Death of the hero while others live is not an ending, it is a leap (unchanged).

**The hero's side (the conflict source from 16).** The hero still wants to go home. A new dream `home` (leave the island) joins `craft`, `others` and `lookout` in `rules/wants.ts`. Nudges that feed it fit better, but a nudge toward the Root or against leaving fits worse. His want and the island's pull are the story's tension. Ally and Partner paths change how much he lets the voice steer him toward Rooted; Scare and Forget can push him toward Spread by driving him off the island.

**Goals the hero plans toward.** Raft goes into `BUILDINGS` so the camp goal ladder (FLOW-1) continues past the lookout. A hero with the `home` dream plans the raft on his own. The Root is a goal only the voice can point at (Hunch and signs).

**What changes in code.**
- Remove: ships, signal fires, mirror, rescue boat window, rescue prompts (`launchRaft` stays as a voyage start, `boardRescue` and `dismissRescue` go), ship hints, rescue end text, `signal` and `flash` endings, escape HUD pieces that only serve rescue.
- Keep: raft, voyage, supplies and sea odds (`raftOdds`, `raftLostOdds`), because the voyage now ends in Spread.
- Add: `root` site, `ParasiteState.memory`, entity dialogue, endings `spread` and `rooted`, `home` dream, new end-screen text.

**Series (one PR each, design first for each).**
- STORY-1: this plan text, user approval.
- STORY-2: remove rescue (ships, signals, mirror, boat, rescue prompts, `signal` and `flash` endings, old end text). Raft and voyage stay, a landed voyage is a temporary placeholder ending.
- STORY-3: raft into `BUILDINGS`, goal ladder continues to raft; `home` dream.
- STORY-4: `root` site and island memory fragments.
- STORY-5: entities. The voice talks to other entities (rival voice, the Root), with dialogue outcomes feeding evolution.
- STORY-6: endings `spread` and `rooted`, end screen, director lines.
- STORY-7: balance pass (24-seed run) on the new late game.

**Open questions.**
1. Does the voice speak to the player about the island directly (a narrator voice), or only through fragments and director lines?
2. Rooted needs level 9: is that too long a game, or should a lower level plus the Root be enough?
3. Can the hero die at the Root and still count as Rooted (the voice takes the body)?
4. Which entities can the voice talk to, what does each want, and what interface carries it (a dialogue sheet with choices, or lines and thoughts only)?

## 16. Gap backlog (2026-12-20)

Found by reading this plan and `rules/` (escape, buildings, sites, animals, needs). Not built, not scheduled. Each item is its own design-first PR series.

**World and exploration**
- Only three sites per island (one wreck, one cave, one spring, `rules/sites.ts`). Add more site kinds and more than one of each, so exploring stays worth it past the first days.
- No other islands, ruins or other survivor groups. Outside pressure is only the rival voice and the purger. Needs the story (15).

**Goals and endgame**
- With rescue gone, the game needs its own end states (15). Add a second ending axis beyond death.
- No late-game for the voice. Branches stop at level 9 and the level cap is open (12, Q7). Define what a mature voice does.
- The camp goal ladder stops at the lookout (raft is not in `BUILDINGS`). Give the chosen story a goal the hero plans toward on his own.

**Survival depth**
- Only 8 buildings and none defends. Add defences (wall, fence, trap line) against predators.
- 8 animal species, only the dog is tamed. Add taming or herding, and hunting tiers.
- Needs are hunger, thirst, warmth, energy, injury, illness. Add longer health (scars, disability) and a medicine chain.

**Social**
- The grudge was dropped (14.6 item 6), so companions have no real source of conflict. Build one from a real cause: a refused suggestion, shared food, a jealous bond, a disputed claim.
- Open questions in 12 that may be decided in code but are not written back: grief on host death (Q8), leaving a living host on purpose (Q9), carriers infecting each other (Q4), branch picks across hosts (Q13), Hostile host dying from his own expulsion (Q3).

**Balance**
- Steady 1 thought an hour drives strain to about 93 in a week. Re-check once the new late game exists.
- Full 24-seed run (`tools/balance-nudge-run.ts --difficulty=x`) still not done.
