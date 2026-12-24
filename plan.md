# Telchines: rework plan

Status: 2026-12-24. Owner: user. **Plan only, nothing below is built.**

The previous plan (nudging a hero who runs himself, roadmap P0-P9, the village and the eras) is in git: `git show a1db018:plan.md`. Older code comments that cite "plan.md" section numbers refer to that version.

Marks: **[D]** decided by the user. **[P]** proposal, change freely. Numbers are first guesses for tuning.

## 1. Premise

- **[D]** You play the hero directly, as in Don't Starve and similar games.
- **[D]** The twist: daimones live in your head. Sometimes they take over some of your actions, thoughts and feelings.
- **[D]** Companions stay, with their thoughts and flows.
- **[P]** The daimon is an ally with its own agenda, not a plain tempter. Saying yes should be tempting.
- Setting stays: the early medieval village, daimones from the deep, eras instead of an ending.

Why: in the old design the hero did not need the player, and the game read as a simulation.

## 2. Pillars

1. **Your hands.** Every ordinary action is yours and answers at once.
2. **A head that is not only yours.** Help from the daimon is real, and so is its price.
3. **Fair loss of control.** You see it coming, you can fight it, and it is short.
4. **People remember.** Companions react to what your body did, whoever was steering.

## 3. Core loop [P]

- **Minute to minute:** move, gather, fight or flee, build, cook. The daimon comments and offers.
- **Day:** prepare in daylight, hold out at night, sleep and dream.
- **Season:** grow the household, get ready for winter, unlock a rung of technology.
- **Life:** the hero dies or is worn out; the daimon moves to a new host; years pass.

## 4. Controls [D: proper controls; details P]

### Touch (primary)

| Control | Does |
|---|---|
| Left thumb stick | Walk; push fully to run |
| Main button | The obvious action on the highlighted thing (chop, pick, talk, open); hold to repeat |
| Attack button | Strike or shoot the target; hold for a heavy strike |
| Dodge button | Short step away from danger |
| Daimon button | Accept the offer on screen; hold to push the daimon back |
| Tap a thing or person | Target it; a long press lists all its actions |
| Hotbar (5 slots) | Tap to eat or equip; long press to drop or give |
| Bag / Craft / People | Panels along the edge |
| Pinch | Zoom; the camera follows the hero |

### Keyboard and mouse

WASD move, Shift run, Space action, J or left click attack, K dodge, Q accept, hold R resist, 1-5 hotbar, I bag, C craft, P people, Esc close.

### Rules

- The highlight always shows what the main button will do, with its name.
- A button press shows a result within 0.1 s, even if the action takes longer.
- Moving cancels the current action.
- Targets at least 44 px; playable with two thumbs in portrait.
- Left-handed swap, and vibration and screen shake can be turned off.

## 5. Actions [P]

| Group | Actions |
|---|---|
| Move | walk, run, sneak, dodge |
| Gather | pick, forage, chop, mine, dig, fill water |
| Food | hunt, fish, trap, cook, boil, eat, drink, share |
| Fight | strike, heavy strike, shoot, block, flee |
| Make | craft, build, upgrade, repair, place |
| Care | light and feed fire, sleep, treat wounds, wear |
| People | talk, ask to follow or stay, give, assign a job, invite, dismiss |
| Animals | feed the dog, command the dog |
| Travel | the barge to the forge village |

Most exist already as sim actions. New work is mostly direct movement, the targeted-action picker, combat (strike, dodge, block) and placement of buildings. RW-0 confirms which exist.

## 6. Survival [P]

- Needs as built: health, food, water, warmth, energy. You now manage them yourself.
- Night, cold and predators are the pressure. Fire is safety.
- Skills grow by doing. Recipes past the basics need the daimon or long practice.
- Death: the run goes on in a new host (section 10).

## 7. The daimon

### Two gauges

- **Hold** (0-100): how much of you it has. Saying yes raises it. Calm sleep, food with friends and resisting lower it.
- **Strain** (0-100): the toll of fighting it or using it.

### Offers [P]

Short, timed, never pausing the game. Ignoring one is a no.

| Offer | You get | It costs |
|---|---|---|
| Strength | a heavy blow, a sprint, lift what you could not | hold, strain |
| Sight | see prey, danger or a path in the dark | hold |
| Knowing | a recipe or skill leap | hold, much strain |
| Tongue | the right words to a companion | hold, and they may notice |

### Its own wants [P]

At times it asks for something: go to the cave, keep a relic, turn on a neighbour. Doing it pays well; refusing makes it louder for a while.

### Takeover [D: actions, thoughts, feelings]

| Kind | What the player sees | How to fight it |
|---|---|---|
| Feeling | colours and sounds shift; a friend looks suspicious, the dark looks kind | talk to someone trusted, go to fire |
| Thought | a choice or label is rewritten in its voice; your own line shows faintly under it | hold resist to read the true one |
| Action | your hand takes the knife when you reach for bread; the stick drifts | hold resist, or a short struggle |

| Hold | What can happen |
|---|---|
| under 25 | offers and comments only |
| 25-49 | feelings |
| 50-74 | feelings and thoughts, short action slips |
| 75 and over | longer takeovers of up to 8 s |

Fairness rules:

1. Every takeover is announced at least 1 s ahead (sound, edge glow).
2. None lasts longer than 8 s, with a cooldown of at least one game hour.
3. Nothing permanent (killing a companion, destroying a building or item) happens without a chance to stop it.
4. Some takeovers help, such as saving you in a fight.
5. All rolls use `state.rng`.
6. A comfort setting softens visual distortion.

### Pushing back

Resisting costs strain and lowers hold. At 100 strain the hero collapses. Friends, fire, sleep and a few rites help.

## 8. Companions [D: keep thoughts and flows]

- They keep their own decisions, needs, moods, relations, jobs and dialogue.
- You give orders directly, as a person would; they may refuse or bargain (`propose`, `acceptCounter`).
- They notice takeovers: odd speech, a raised knife, lost time. Trust drops; a trusted friend can talk you down.
- A wary one can become a purger. Carriers and rival daimones come back later (RW-8).

## 9. Screen [P]

- Top: need bars, day, season and weather.
- Hold shows as a creeping frame at the screen edge, strain as a headache pulse. No numbers.
- Bottom: stick, hotbar, action buttons.
- Daimon offers appear as one line above the buttons.
- Feedback for every action: sound, small motion, vibration. Strong effects only for big moments.

## 10. Life after death and eras [P]

- On death the daimon picks a companion or neighbour, and you play as that person.
- Level, known recipes, buildings and the journal carry over; hold and trust start fresh.
- Eras, the second village and the barge stay as built.

## 11. What happens to the current code

| Part | Plan |
|---|---|
| World, village, eras, weather, needs, items, crafting, building, animals, save | **Keep** |
| Companions: `sim/party-*`, relations, companions, roles | **Keep** |
| Direct commands (`moveTo`, `interact`, `doAction`, `use`, `craft`, `sleep`) | **Keep**, now used by the player |
| `app/nudge-input.ts` (turns taps into thoughts), hero autonomy | **Remove** for the hero |
| `rules/mind.ts`, `sim/mind.ts`, `sim/nudge.ts` | **Rework** into hold, strain, offers and takeover |
| Discovery, debt, tone, signs, dreams, revelations | **Rework** as daimon content, in later steps |
| Host pane, Powers pane, Whisper brain, thought wheel | **Remove or redesign** |
| Carriers, hive, Overshadow, dog host, rival, purger | **Park**: off behind a flag until RW-8 |

## 12. Roadmap (one PR per step, game playable after each)

- [ ] **RW-0** Audit: which actions exist, what hero autonomy touches, which tests rely on it. Write the findings here.
- [ ] **RW-1** Direct control behind a "new play" flag: stick and keyboard movement, main button, highlight.
- [ ] **RW-2** Hotbar, bag, craft and placing buildings by hand.
- [ ] **RW-3** Combat: strike, dodge, predators that attack you.
- [ ] **RW-4** First daimon slice: hold gauge, two offers (Strength, Sight), one action takeover with resist.
- [ ] **Gate: the user plays RW-1 to RW-4 and decides whether to go on.**
- [ ] **RW-5** Feeling and thought takeovers; Knowing and Tongue offers; daimon wants.
- [ ] **RW-6** Companions react to takeovers; orders from the hero.
- [ ] **RW-7** New play becomes the default; old panes and nudge input removed; save migration.
- [ ] **RW-8** Death and new host; then parked features, one at a time.
- [ ] **RW-9** Balance, onboarding, comfort settings.

## 13. Rules for the work

- Sim changes are deterministic; steps never get longer.
- Source files stay under 400 lines; `npm run check` and the perf jobs pass.
- Old saves load or fail safely.
- Each step has tests; controls are also checked on a real phone.

## 14. Risks

- **Controls on a small screen.** Test RW-1 on a phone before building on it.
- **Takeover feels unfair.** The fairness rules in section 7 are requirements.
- **Test churn.** Keep the old path behind the flag until RW-7.
- **Scope.** Stop at the gate if the slice is not fun.

## 15. Open questions

1. Portrait only, or landscape too?
2. One daimon, or several with different agendas fighting over you?
3. Can the daimon be expelled for good, and what happens then?
4. How hard should survival be, and is there an easy mode?
5. Does a companion's death by your hand, during a takeover, ever happen?

## 16. Done means

- You can live several days using only direct controls.
- The daimon is tempting: players say yes sometimes and regret it sometimes.
- Takeovers are seen coming, can be fought, and companions react.
- Companions behave at least as well as today.
