# Telchines: rework plan

Status: 2026-12-30. Owner: user. Colony is the default and only way to play (Joe verdict 2026-12-29); C-6 flip + C-7 trim landed, direct code deleted. Sections 1-3 below are the colony premise; sections 4-19 are the direct-play record, kept for history and superseded where they conflict with colony-plan.md. Live work is section 20.

The previous plan (nudging a hero who runs himself, roadmap P0-P9, the village and the eras) is in git: `git show a1db018:plan.md`. Older code comments that cite "plan.md" section numbers refer to that version.

Marks: **[D]** decided by the user. **[P]** proposal, taken as the default unless the user changes it. Numbers are first guesses for tuning.

## 1. Premise (colony, current)

- **[D]** You are the daimon over a household, not a hero's hands. You set the work (task list + stock targets), pin direct orders when it matters, and watch people self-serve food, water, sleep and warmth.
- **[D]** One colonist is your host. Daimones live in their head; takeovers steal *their* hands from the task list, and the village notices (signs, belief, gossip, host residue).
- **[D]** Companions/colonists stay, with their thoughts, flows, needs, moods, relations and refusals. A colonist can say no and say why.
- **[P]** The daimon is an ally with its own agenda, not a plain tempter. Saying yes should be tempting.
- Setting stays: the early medieval village, daimones from the deep, eras instead of an ending. Household cap 6.

Why: in the old design the hero did not need the player, and the game read as a simulation; direct control then made it one person's game. Colony makes the list, the people and the host the game.

## 2. Pillars (colony, current)

1. **The list is the game.** Work is declared, not performed: priorities and stock targets, one status glyph per row.
2. **People, not units.** Needs, moods, relations and refusals stay.
3. **A head that is not only theirs.** The host is yours sometimes; fair loss of control still applies, now visible to the whole household.
4. **Alerts explain.** Every failure names who, what job, what's missing.

Dropped pillar: "your hands" (direct control). Combat, dodge, sneak and the stick are deleted; night defence is roster + walls + gate + noise.

## 3. Core loop (colony, current)

- **Minute to minute:** read the list and alerts, reprioritise, pin an order, answer the daimon's offers through the host.
- **Day:** stock targets pull gathering/crafting/building; people self-serve needs between jobs.
- **Night:** roster/wake presets, gate and watch, noise draws danger; alarm wakes by threshold.
- **Season:** grow the household toward cap 6, get ready for winter, unlock a rung of technology.
- **Life:** the host dies or is worn out; the daimon leaps to a carrier or stranger, or sleeps dormant; years pass and eras advance.

## 4. Controls [D: proper controls; details P]

### Touch (primary)

| Control | Does |
|---|---|
| Left thumb stick | Appears where the left thumb lands in the lower left. Under 15% is dead, 15-85% walks, over 85% runs |
| Main button | The action on the highlighted thing; hold to repeat on the same or the next one of its kind |
| Attack button | Tap: strike or shoot. Hold 0.5 s and release: heavy strike |
| Dodge button | Short step in the stick direction, or away from the threat |
| Daimon button | Only shown with an offer or a takeover. Tap accepts an offer; holding resists |
| Sneak toggle | Walk slowly and quietly |
| Tap a thing or person | Walk there and do its main action; long press lists all its actions |
| Inventory bar | Tap to use or equip; drag to move, split, give or drop (section 18) |
| Craft / People | Craft tabs and the companion sheet; the bag opens from its own slot |
| Pinch | Zoom; the camera follows the hero |

### Keyboard and mouse

WASD move, Shift run, Ctrl sneak, Space main action, J or left click attack, K dodge, Q accept, hold R resist, Tab next target, 1-9 inventory slots, I bag, C craft, P people, Esc close or pause.

### Choosing the target

1. A tapped thing wins while it is within 6 tiles.
2. Else the best thing within 1.5 tiles, preferring what is in front.
3. Order of preference: threat, hurt person, person talking to you, item on the ground, resource, building.
4. The highlight shows the name and the verb ("Chop: oak"). Greyed with a reason when a tool or material is missing.

### Input rules

- A press answers within 0.1 s (swing, sound or "why not"), even if the work takes longer.
- One press while an action is ending is queued; only one.
- Moving cancels the current action. Actions that keep progress resume later (`keepProgress`).
- A hit interrupts work, eating and building.
- A tap on a button never also taps the world. Targets at least 44 px.
- Two thumbs, portrait. Left-handed swap. Vibration and screen shake can be turned off.
- Opening Bag, Craft or People does not pause; Esc or the menu button does.

## 5. Actions [P]

Today's action times are built for a hero you watch (chop 26 s, forage 20 s, fire 26 s, hut 72 s, well-house 96 s). Direct play needs them far shorter. Yields per finished job stay as built, so the economy changes only through time.

| Action (sim id) | Input | New time | Needs | Result |
|---|---|---|---|---|
| chop | main, hold | 5 swings, 4 s | axe helps (fewer swings) | wood |
| gather, dig | main, hold | 4 swings, 3 s | pick or hoe helps | stones, clay, ore |
| forage, pickup | main | 1.5 s / instant | none | food, items |
| fill, drink, boil | main | 1 s / 1 s / 5 s | container; boil needs fire | water |
| fish | main, then press on the bite | 5-12 s | rod or line | fish |
| hunt | attack | real combat (below) | spear or bow | meat, hide |
| settrap, checktrap | main | 4 s / 2 s | trap | small game |
| fire, stoke, light | main | 3 s / 1 s / 2 s | wood | warmth, safety |
| cook, dry, salt, cure | main, pick a recipe | 3-6 s, may walk away | fire or rack | food |
| eat, wear, treat | inventory | 1 s / 1 s / 3 s | the item | needs, injury |
| make, repair | Craft sheet | 3 s | materials, bench for some | tool |
| buildings | Craft sheet, then place | 10-30 s of work, keeps progress | materials | building |
| plant, harvest | main | 1.5 s | seed, garden | crops |
| sleep | main on bed or ground | fast-forward | safe place | energy |
| talk, give, share | main on a person | instant | | see section 8 |
| feeddog, dogstay, dogfollow | main on the dog | 1 s | food | trust |
| stash, retrieve | main on storage | instant | | store |
| launch | main on the barge | as built | barge | trip |

### Movement

- Walk 2.0 tiles/s (as `HERO_SPEED`), run 3.0, sneak at the built sneak share.
- Running drains energy 2x and is not possible under 10 energy.
- Ground speed multipliers from `rules/terrain.ts` apply. You slide along walls.
- New command `steer {actor, dx, dy, run}`: the sim moves the actor each step until it changes. Path finding stays for companions and tap-to-walk.

### Combat (new: today a predator meeting is rolled automatically in `resolveAttack`)

| Thing | Value |
|---|---|
| Hero health | 20, as built |
| Fists / knife / spear / bow damage | 1 / 2 / 4 / 3 |
| Strike | 0.2 s wind-up, 0.6 s between strikes, reach 1 tile |
| Heavy strike | 2x damage, 1.2 s, staggers |
| Bow | range as `bowRangeOf`, one arrow per shot, moving spoils aim |
| Dodge | 1.2 tiles, 0.25 s safe, 1 s cooldown, 8 energy |
| Wolf (predator) | 8 health, 2.4 tiles/s, 0.7 s visible wind-up, 3 damage and a chance of injury |
| Boar | 12 health, charges in a line, 5 damage |

- Running home, a lit fire (3 tiles keep-out) and company still protect, as built.
- The fighting skill adds 5% damage per level. Spear and bow wear out as built.
- No automatic fight or flee roll for the hero. Companions keep the current roll until RW-6.

## 6. Survival [P]

A day is 15 minutes (`DAY_SECONDS` 900), so a game hour is 37.5 s.

| Need | Built drain per game hour | For the player |
|---|---|---|
| Food | 1.7 | about 40 a day |
| Water | 2.1 | about 50 a day; a drink gives 28 |
| Energy | 1.25, sleep restores 4 | one sleep a day; moving 1.2x |
| Warmth | day +1, night -3, fire +4 | the night is the pressure |
| Health | returns slowly when fed and unhurt | |

- At 20 a need warns (`LOW`). At 0 it costs health, as built (`DMG`).
- Energy 0: you collapse and sleep where you stand.
- Injury 0-3 slows work and movement; treat with herbs or medicine.
- Skills (10 kinds, up to level 10) grow by doing and shorten work by 5% a level.
- Seasons, weather, wetness, clothing and food spoiling stay as built.
- Recipes past the basics are learned at research stations (section 18); the daimon can grant one early.
- **Death:** at 0 health. No reload; the daimon moves on (section 10).
- **Difficulty:** gentle, normal, hard, scaling drain, damage and hold gain (0.7, 1, 1.3).
- **Saving:** autosave as built.

## 7. The daimon

### Who it is [P]

One daimon, with a name the player gives. It speaks in short lines in its own colour. It is old, curious about people, wants to stay alive and to push the village forward. It is not evil and not safe.

### Two gauges

| Change | Hold (0-100) | Strain (0-100) |
|---|---|---|
| Accept a small / large offer | +6 / +12 | +8 / +20 |
| Fulfil its want | +10 | 0 |
| Resist a takeover | -4 | +15 |
| Night of safe sleep | -8 | -40 |
| Meal or talk with a trusted friend | -2 (at most 3 a day) | -5 |
| Rite at the well (once a week, costs food) | -20 | +10 |
| Idle, per game hour | -0.25 | -3 |

A new host starts at hold 10, strain 0. Hold never drops below 5.

### Offers [P]

- Shown as one line with a 6 s ring. Never pauses. Ignoring is a no.
- At most one at a time, 3 game hours apart; urgent ones (low health, predator) may break this once a day.
- Refusing three in a row makes it quiet for a day, then louder.

| Offer | When | You get | Cost |
|---|---|---|---|
| Strength | fight, heavy work | 30 s of double damage and speed of work | small |
| Flight | chased | 10 s run at 4 tiles/s, no energy cost | small |
| Sight | night, hunting, lost | 60 s: see prey, threats and paths | small |
| Endure | a need at 0 | that need does no harm for 2 game hours | large |
| Knowing | near a craft or problem | one recipe or a skill level | large |
| Tongue | talking | the companion says yes; may be noticed | large |

The same rules run through the built knowledge gates and level perks; levels make offers cheaper.

### Level

The daimon keeps the built level and xp (`rules/parasite.ts`): xp from accepted offers, fulfilled wants and days survived. Levels unlock offers: Strength and Sight at 1, Flight and Endure at 2, Knowing at 3, Tongue at 4.

### Its own wants [P]

One at a time, every 3-5 days, with 2 days to answer. Examples: go to the cave at night, keep a relic, refuse to share meat, build the kiln before winter, shun a neighbour. Doing it: xp and a free offer. Refusing: offers cost more strain for a day.

### Takeover [D: actions, thoughts, feelings]

| Kind | Examples | How to fight it |
|---|---|---|
| Feeling (20-40 s) | a friend looks sly; the dark looks warm; food smells wrong; music shifts | go to a fire or a friend, or hold resist |
| Thought | a button label or talk choice is rewritten in its voice, your own line faint underneath; a false landmark | hold resist 1 s to read the true one |
| Action (2-8 s) | the stick drifts; knife instead of bread; it walks you to the well; it shouts at a friend | hold resist until the ring fills |

| Hold | What can happen | How often at most |
|---|---|---|
| under 25 | offers and comments only | |
| 25-49 | feelings | one per half day |
| 50-74 | feelings, thoughts, slips up to 3 s | one per quarter day |
| 75 and over | takeovers up to 8 s | one per 3 game hours |

**Resist ring:** fills while held; needs 1 s at hold 25, up to 4 s at hold 100, 30% faster beside a trusted friend or a fire. Letting go drains it.

**What triggers one:** high hold, plus low sleep, fear, hunger, night, being alone, or a want you refused. A seeded roll each game hour; never in the first two days, in menus or while saving.

Fairness rules (requirements):

1. Announced at least 1 s ahead (sound, edge glow, vibration).
2. None lasts longer than its limit, with the cooldown above.
3. It never kills a companion, destroys a building or throws away items. An attack on a person always stops short unless the player lets the ring run empty, and then only wounds.
4. It never walks you into a fire, water or a predator to die: a takeover ends at 25% health.
5. About one in three helps (dodges for you, spots a snare).
6. All rolls use `state.rng`.
7. A comfort setting replaces distortion with a plain label.

### Breaking point

Hold 100: it takes the night. You wake elsewhere, with something done (food eaten, a relic fetched, a harsh word said), then hold falls to 70. Strain 100: collapse and sleep, as built (`sim/strain-collapse.ts`).

## 8. Companions [D: keep thoughts and flows]

- Unchanged: their decisions, needs, moods, relations, jobs, roles, dialogue, proposals, party size (cap 3).
- What changes: the hero no longer decides for himself; the player is the hero in every flow.

| Talk menu | Built command |
|---|---|
| Ask to do a job (go, chop, cook) | `delegate`, `queueJob` |
| Follow, work, guard | `stance` |
| Share food | `shareFood` |
| Ask, bargain, accept a counter | `propose`, `acceptCounter` |
| Invite, send away | `invite`, `recruit`, `dismiss` |

- An ask can be refused or countered, as now.
- **Noticing:** a companion within 5 tiles who sees a takeover gets a "sign". 1 sign: a remark. 3: asks you about it (choose truth, lie or silence). 5: trust drops and they keep distance. Signs fade by 1 a day.
- **Telling them:** a friend told the truth can talk you down (resist 50% faster) but worries.
- A frightened or pious one can become a purger (RW-8).

## 9. Screen and feedback [P]

| Place | Shows |
|---|---|
| Top left | five need bars; a bar pulses under 20 |
| Top right | day, season, weather; Bag, Craft, People, menu |
| Screen edge | hold as a creeping frame; strain as a pulse |
| Above the buttons | daimon line, offer ring, resist ring |
| Over heads | short speech, companion mood |
| Bottom | stick, inventory and equip slots, buttons |

- No numbers for hold and strain.
- Every action has a sound, a small motion and, on phones, a vibration. Strong effects only for hits, takeovers and deaths.
- **Removed:** the thought wheel, Whisper brain, Voice sheet, pace control (sleep still fast-forwards).
- **Log:** kept as a journal inside the menu.
- **First day:** a companion walks you through move, chop, fire, eat and sleep by asking for help. The daimon speaks first at dusk, when you are cold. No long form at the start: name, then play; role and traits are rolled.

## 10. Life after death, eras and travel [P]

- On death, time skips as built (2-6 years), and you pick a new host from those in reach; you play as that person with their skills and traits.
- Nobody in reach: the daimon sleeps (built dormancy) and wakes in a stranger.
- Kept: daimon level, known recipes, buildings, stores, journal, map. Fresh: hold, strain, trust, signs.
- Eras advance after 3-4 hosts, as built, with the era card.
- Old age (20-30 play days) stays.
- The barge and the forge village stay; you play the trip and home runs on the companions.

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

"Flag" = a "new play" switch in the menu, off by default until RW-7.

- [x] **RW-9** Balance, difficulty, comfort settings.

**RW-8 carriers (design):** the thread spreads by itself from level 3, by company and bond, as built (`rules/infection.ts`). A carrier is where the daimon goes when you die: no leap panel, half the shock. Cost: xp comes slower and each gift strains 15% more per carrier. Tells are a quarter as frequent as before and count as signs, up to the two that start a hunt. The hunter and the rival's host are never seeded. The People sheet marks a carrier. No nudging of carriers in new play; the hive stays parked.

**RW-8 dog host (design):** the dog takes the thread as built. A carrier dog is the lifeboat on death, and can be sent on errands from the People sheet (focus cost as built). He only reports what he finds; he does not move the player.

**RW-8 Overshadow (design):** as built (focus, cooldown, strain, a memory gap), from a carrier's row in the People sheet: come to me, or feed the fire. Companions within 5 tiles who see it get a sign; there is no suspicion meter in new play. The player is never taken this way.

## 13. Rules for the work

- Sim changes are deterministic; steps never get longer.
- Source files stay under 400 lines; `npm run check` and the perf jobs pass.
- Old saves load or fail safely: new fields are filled in on load; an old save enters new play with hold from its suspicion and the same village.
- Each step has tests; controls are also checked on a real phone.
- One branch and PR per step, merged when `check` is green.
- Balance run (`tests/sim/balance.test.ts`) gains a scripted player before RW-7.

## 14. Risks

- **Controls on a small screen.** Test RW-1 on a phone before building on it.
- **Takeover feels unfair.** The fairness rules in section 7 are requirements.
- **Test churn.** Keep the old path behind the flag until RW-7.
- **Scope.** Stop at the gate if the slice is not fun.

## 15. Defaults taken (change any before the step that needs it)

| Question | Default | Needed by |
|---|---|---|
| Orientation | portrait; desktop fills the window | RW-1 |
| Character creation | name only, rest rolled | RW-7 |
| How many daimones | one; rivals later | RW-4 |
| Can it be expelled | not for good; the rite only lowers hold | RW-5 |
| Can a takeover kill a companion | no | RW-4 |
| Easy mode | yes, "gentle" | RW-9 |
| Multiplayer | no | |
| Art style and engine | unchanged, canvas | |

## 16. Done means

- You can live several days using only direct controls.
- The daimon is tempting: players say yes sometimes and regret it sometimes.
- Takeovers are seen coming, can be fought, and companions react.
- Companions behave at least as well as today.

## 17. RW-0 audit (2026-12-24)

- **Commands already there:** `moveTo`, `interact`, `doAction`, `use`, `craft`, `sleep`, `stop`, and the companion set in section 8. Missing: `steer`, `attack`, `dodge`, `place`, `accept`, `resist`.
- **Actions** (`ACTION_DEFS` in `rules/actions.ts`): drink, eat, stoke, fill, forage, gather, dig, boil, cook, chop, fish, fire, hunt, shelter, make, pickup, light, treat, settrap, checktrap, wear, feeddog, dogstay, dogfollow, repair, search, hut, expand, insulate, storage, stash, retrieve, firepit, hearth, lookout, climb, garden, bench, kiln, wellhouse, mill, rack, plant, harvest, inspect, bed, dry, collect, salt, cure, raft, enlarge, launch.
- **Combat:** no player combat. `sim/predators.ts` `resolveAttack` rolls fight or flee. Hunting is a timed action with stalk and bow range (`sim/stalk.ts`, `sim/ranged.ts`).
- **Hero autonomy:** `state.heroAuto` and `heroAutonomous` in `sim/party-decide.ts`, also used by `sim/party-turn.ts`, `sim/goal.ts`, `sim/hunch.ts`, `sim/lore.ts`, `app/main.ts`, `ui/hud-party.ts`. With `heroAuto` false the hero already obeys direct commands.
- **Movement:** path based only (`sim/movement.ts`); `HERO_SPEED` 2.0.
- **Not yet checked:** how buildings pick their spot, which UI tests depend on the removed panes. Do both at the start of RW-2 and RW-7.

## 18. Items, crafting, building and levels [D: play like Don't Starve; numbers P]

Our own names, art and story. Where this section differs from an earlier one, this one wins. The daimon and companions stay.

### Actions
- Tap a thing: the hero walks to it and works until it is done, the tool breaks or you move. Holding the main button does the same for the nearest thing.
- The equipped hand tool decides what is possible: axe chops, pick mines, spade digs, rod fishes. Bare hands pick and gather. Tools are not required: chop, dig, fish, hunt and building work bare-handed, only much slower (decided 2026-12-24).

### Items and bags
- 9 inventory slots; equip slots for hand, body and head.
- Materials stack to 20, food to 10; tools and clothes do not stack.
- Backpack: worn in the body slot, +6 slots, so it competes with clothing. Chest: 12 slots.
- Tools, weapons and clothes have durability and break. Food goes fresh, stale, spoiled.
- Items lie on the ground when dropped. On death they stay where you fell.

### Creations
| Tab | First recipes |
|---|---|
| Tools | axe, pick, spade, hammer, rod |
| Light | torch, campfire, firepit |
| Survival | backpack, poultice, trap, warm and rain clothing |
| Food | drying rack, cooking pot, garden plot |
| War | spear, bow, arrows, hide armour |
| Science | work bench, then forge |
| Structures | lean-to, hut, chest, wall, gate, well |

- A card shows what you have and what is missing.
- Standing by a station once learns a recipe for good: bench is tier 1, forge tier 2.
- Cooking pot: 3 ingredients; the mix decides the dish.

### Building
- Pick a recipe, move the ghost (green or red), confirm. Free placement on open ground.
- Built work keeps its progress. A hammer takes it down and returns half.
- Companions use what you build and can be asked to help.

### Night and danger
- Night is dark: only light shows the ground. Without it you are attacked after a 5 s warning.
- Seasons bite as built (cold, rain); predators come more often as days pass.

### Levels
- Character xp from crafting something new, surviving a day, fights and finished builds. Cap 10.
- Each level: pick 1 of 2 small perks (faster chopping, one more slot, warmer, quieter).
- Perks are lost with the host; learned recipes stay. The daimon keeps its own level (section 7).

### To check before RW-2a
How stock, tools and buildings are stored today, how a save migrates to slots, and how buildings pick their spot.

## 19. Todos (from the checkpoint, 2026-12-29)

- [x] RW-9 balance tuning (difficulty and comfort settings are merged)
- [x] Phone test (Menu > New play): death, difficulty and comfort toggles, fire burning out at night, leap panel, placement, chest, pot and talk panels, RW-5 screen effects. Nothing since RW-7 is browser-checked.
- [x] Check sleeping on bare ground: no main-button path
- [x] False landmarks (not built)
- [x] Taking down a built well
- [x] Remove dead CSS rules in `ui/hud-voice.css`

## 20. Expansion programme (Joe, 2026-12-29) [D]

Joe: "expand the game; new mechanics; validate the logic of the
game's mechanics and fix them; improved, extended and new graphics
and animations; search and find new ideas and designs that relate
to our game and add them as u see fit." Continue autonomously by
delegation and waley, based on this plan. Colony is the default and
only way to play (Joe verdict 2026-12-29); C-6 flip then C-7 trim
(colony-plan.md) land first, expansion builds on colony only.

Order: flip -> trim -> validate -> expand. One PR per step, game
playable after each, merge on green for this programme, report each
landing to Joe. Phone verdict still gates feel/visual calls.

- [x] **E-0 Flip + trim:** colony-plan C-6/C-7 complete; direct
  code deleted; plan.md premise/pillars rewritten for colony.
- [x] **E-1 Validate mechanics:** audit every mechanic's logic
  (needs, work, stock, roster, defence, noise, daimon, eras,
  recruitment, death/leap) against intent; fix contradictions,
  dead ends, silent failures; adversarial edge cases (expiry,
  empty stores, all asleep, host death mid-task, gate/wall gaps).
  Numbers before/after; manager-bot balance re-run.
- [x] **E-2 New mechanics (darius): belief+gossip, host residue, days-of-cover.** add mechanics that deepen the colony
  + daimon twist (candidates from E-4 research; pick by fit,
  cheap to test, phone-readable). Each: sim + UI + alerts explain
  it + tests + balance numbers.
- [x] **E-3 Graphics + animation (beta patch, phone verdict pending):** host lagging shadow + possession grammar (gold host ring, violet daimon ring/motes), noise rings from colonyNoise, night light pools + brightness floor (alpha 0.82), icon thought bubbles, bolder walk bob/lean, roof fade for buildings. Reserved info colours in render/e3-fx.ts; animations always on. Original: improved/extended/new art and
  animation (people, work, night, weather, buildings, daimon
  effects). Bold over polish; reads at phone size; animations
  Always on. Check mocks before presenting; phone verdict gates.
- [x] **E-4 Ideas research (2026-12-30, overnight):** search related games/designs
  (colony sims, indirect control, possession/host twists), steal
  list ranked by fit; add chosen ideas to E-2/E-3 as seen fit,
  record rejected ones with reasons here.

  Steal list ranked by fit (full research in the overnight report):
  1. "Why" line + next intent per person (Wakefolk) — refusal/task-exit reason, tap portrait for job/next/blocker. S.
  2. Anti-thrash commitment + night flee-to-armed/target spreading (Wakefolk). S.
  3. One Omen flag per day: mark a task/stock/stranger/post; non-hosts weigh it, host near-guaranteed at cover/strain cost (Majesty flags, paid in belief not gold). M.
  4. One Drive per person (Greedy/Curious/Devout/Cowardly/Dutiful) modifying Omen/idle/gossip/night-post, never raw skill (Majesty class AI). S-M.
  5. Four-block day Dawn/Day/Dusk/Night chips per person, sleep-debt pips (RimWorld/ONI schedules compressed). S.
  6. One Urgent pin household-wide above the task list, never overriding hunger/terror/night post (ONI two-layer priority). S.
  7. Reserve floor under stock target; breaching it is an explicit gossiped event (DF/ONI stockpiles simplified). S.
  8. Dusk noise forecast card: quiet/heard/hunted + top two sources, edit roster before dark (Wakefolk noise). S.
  9. Vulnerability aura for the leap: frightened/exhausted/alone/believing leappable cheaply, calm+watched costly (Geist possession). M.
  10. Carrier preview + short-reign suspicion after a leap (CK/Wildermyth succession). M.
  11. Era Taboo: one irreversible either/or law per era (Frostpunk Book of Laws at household scale). S-M.
  12. Smart hearth idle utility: stations advertise warmth/gossip/belief/rest, idle people score offers (The Sims). M.
  13. Station cards (Hearth/Stores/Beds/Shrine/Night Post) as control surface, map as view (Fallout Shelter). M, UI.
  Best first slice: 1+2+6+7+8 (legibility/trust, all S), then 3+4 (daimon's active verb).
  Rejected: RimWorld 1-4 work grid (portrait spreadsheet), ONI 24-block/1-9 priorities (illegible), DF tile burrows (thumb painting), Majesty gold bounty economy (no currency; Omen instead), Dungeon Keeper slap/pick-up anyone (breaks one-host cover), Sims eight motives for all behaviour (fights task list; idle only), RimWorld Ideology meme tree (duplicates E-2), Frostpunk global Hope/Discontent bars (averages away per-person gossip).

Rules: branches, never main; deterministic sim; files <400 lines;
npm run check + CI green before merge; crew via crew.py bundles
pinned to base SHA; waley integrates and verifies every patch.
