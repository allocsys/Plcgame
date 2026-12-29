# Telchines: Wakefolk-style colony pivot (plan)

Status: 2026-12-29. Owner: user. C-0–C-6 built; colony is the
game (flip landed, guard off). Direct deletion is C-7 (trim list §10).
Base: main `f9f288f` (direct control, RW-0–RW-9 done, PWA live).

Decision taken by user 2026-12-29: delete the joystick, lean Wakefolk.
This plan is the full version of that: indirect colony control, not
tap-to-move with the stick removed.

## 1. What changes, in one paragraph

You stop being the hero's hands. You are the daimon over a household:
you set the work (task list + stock targets), pin direct orders when it
matters, and watch people self-serve food, water, sleep and warmth.
The camera is free (drag to pan, pinch to zoom); nobody is followed.
The daimon twist survives by moving down a level: one colonist is your
host, takeovers steal *their* hands from the task list, and the village
notices. Death moves you to a carrier or a stranger, as built.

## 2. Pillars, revised

1. **The list is the game.** Work is declared, not performed: priorities
   and stock targets, one status glyph per row.
2. **People, not units.** Needs, moods, relations and refusals stay;
   a colonist can say no and say why.
3. **A head not only theirs.** The host is yours sometimes; fair loss of
   control still applies, now visible to the whole household.
4. **Alerts explain.** Every failure names who, what job, what's missing.

Dropped pillar: "your hands" (direct control). Combat, dodge, sneak and
the stick go with it; night defence becomes roster + walls + noise.

## 3. Controls (phone first, portrait)

| Input | Does |
|---|---|
| Drag | Pan camera. Pinch zooms. Double-tap a person: centre on them |
| Tap a thing/person | Selection inspector (bottom sheet, replaces, never stacks) |
| Inspector verbs | Pin a direct order ("Chop this oak") as an override row |
| Task list (left edge tab) | Rows: priority, icon, current/target, one glyph (✓ / waiting / blocked!) |
| Stock targets | +/- per good; surplus piles up visibly and alerts |
| Person cards (bottom) | Colour name, status glyph, mood chip; tap = inspector |
| Speed | Pause / 1x / 3x top centre with the clock; danger locks to 1x |
| Alerts (top left) | Explanatory cards, tap jumps camera to the problem |

No joystick, no main/attack/dodge buttons, no slot bar for a hero.
Inventory becomes stores + per-person carry shown in the inspector.

## 4. The daimon in a colony

- **Host:** one colonist carries you. Their card is marked; their
  thoughts are the daimon lines, offers and false landmarks as built.
- **Takeover:** the host drops their task and does the daimon's thing
  (eat the stores, open the gate, walk to the well at night). Hold
  resist on their card to fight it; comfort settings still apply.
- **Signs:** anyone who sees it gets a sign, as built. Three signs and
  they ask the host about it — you answer through them.
- **Carriers/rival/purger/dog/Overshadow:** kept as built; Overshadow
  becomes "borrow a carrier for one order".
- **Death of host:** leap to carrier/stranger as built; the household,
  stores and eras persist. No host in reach: dormancy, as built.

## 5. Systems: keep, rework, delete

| Part | Plan |
|---|---|
| World, village, eras, weather, needs, items, craft, build, animals, save | Keep |
| Companion autonomy, relations, roles, dialogue, proposals | Keep — becomes everyone's brain, host included |
| Delegate/queueJob/stance commands | Keep — becomes the order system under the task list |
| Task list + stock targets + alerts | **New** (the Wakefolk steal, ranked 1–3) |
| Night roster / wake presets, noise | **New** (steal 6; sleep scheduling was Wakefolk's mid-game boss) |
| Daimon hold/strain/offers/takeover/false landmarks | Rework: target the host's queue, not the player's hands |
| Stick, main/attack/dodge/sneak buttons, slot bar, hero inventory | Delete |
| Direct combat | Delete; defence = roster, walls, gate, watch threshold |
| Difficulty/comfort, PWA, balance harness | Keep; balance bot becomes a scripted manager |

Party cap 3 was for a hero's party. Colony cap is a decision (see §8):
Wakefolk runs a village; our sim, perf budget and phone screen were
built for ~4 people. Start cap 6, measure, then decide.

## 6. Roadmap (one PR per step, playable after each)

Flag-gated until C-6; the flip removed the flag-off entry (no menu
switch, no `?colony=`/storage key): boot migrates direct saves
(hero = host), new games are colony households. Direct exceptions
that remain are listed in §10 and deleted in C-7.

- [x] **C-0 Audit:** hero-autonomy gaps (host must self-serve like a
  companion), order-system coverage, perf at 6–10 people. Report only.
- **C-1 Camera + inspector:** free pan/zoom, selection inspector,
  person cards. No stick in colony mode.
- [x] **C-2 Task list:** priorities, stock targets, glyphs, pinned orders.
  Colonists pull work from the list; refusals explain themselves.
  (Sim only; list UI is Beta's, contracts in the C-2 report.)
- [x] **C-3 Alerts + roster:** explanatory alert cards, night roster and
  wake presets, danger speed-lock.
  (Sim only; cards/roster UI is Beta's, contracts in the C-3 report.
  Recruitment cap toward 6 with guardrails landed here too.)
- [x] **C-4 Daimon host:** host marking, takeover steals queue, resist on
  card, signs from witnesses, leap/dormancy wired to colony.
  (Sim only; host card/ask UI is Beta's, contracts in the C-4 report.
  Task-list add/remove/reorder/stock commands landed here too.)
- [x] **C-5 Night defence:** walls/gate/watch, noise verb, dark attacks
  target the household, not one hero. Balance pass with manager bot.
  (Sim only; defence/noise/gate/alarm cards are Beta's, contracts in
  the C-5 report. Nudge/discovery/landmark host leftovers landed too.)
- [x] **C-6 Flip:** colony always on; boot migrates direct saves,
  new games via `newColonyGame`, attrition guard off, flag-off
  entry removed. Phone verdict gate still the user's call.
  - [x] C-6 prep (sim only, no flip): first-day flow (name
    household/host/voice, starter list + stock seeded, kin asks),
    direct-save migration (hero = host, village/stores/eras
    persist), new colony household of 3, size-3 attrition-guard
    option with manager numbers. Contracts in the C-6 prep report.
- **C-7 Delete direct:** stick, buttons, slot bar, hero-only code,
  dead CSS. Plan.md rewritten around this file.

## 7. Risks

- **It's the third grammar.** Parasite → direct → colony. Each pivot
  cost weeks; this one deletes the pillar the last plan was built on.
  Mitigation: flag-gated, direct mode alive until C-6 phone verdict.
- **Phone density.** Wakefolk's HUD is desktop-dense; players complain.
  Steal zones/glyphs/colours, not sizes. Sheets replace, cap ~55dvh.
- **Perf.** More autonomous people, pathing and alerts on a phone.
  Perf gate p95 ≤ 16.7 ms stays; cap is a perf decision first.
- **The twist dilutes.** Takeover of a queue is weaker than takeover
  of your hands. C-4 must make it hurt (gate opened at night) or the
  game is a generic colony sim with a voice.
- **Balance.** Action times were tuned for direct play; colony time
  is Wakefolk-like (long days, milestone pacing). Re-tune in C-5;
  survival chances may drop, that's accepted.

## 8. Decisions (taken 2026-12-29)

1. Colony cap: start 6.
2. Host: chosen at start.
3. Win/era shape: eras as built.
4. Direct mode after flip: delete in C-7.

## 9. Rules for the work

- Deterministic sim; files under 400 lines; `npm run check` green.
- Old saves load or fail safely; a direct-mode save enters colony
  mode with the hero as host and the same village.
- Each step: tests + phone-viewport screenshots checked before
  presenting; real-phone verdict gates C-6.
- Branches and PRs; merge only on user's word.

## 10. C-7 trim list (direct exceptions left after the flip)

Listed, not deleted, in C-6 — only the flag-off entry went
(menu toggle wiring, `colonyEnabled`/`colonyToggle`, `?colony=`).

Sim branches on `colonyOn` / `colony.enabled` (pre-boot raw states
and scenarios still reach them):
- `sim/colony*.ts` guards (tasks, roster, night, defence, host,
  start naming/begin/guard refuse pre-migration)
- `sim/companions.ts` party cap 3 / arrival / recruitment direct arms
- `sim/daimon.ts` direct takeover kinds and asleep-host arm
- `sim/dark.ts` direct dark, `sim/predators.ts` hero-only targeting
- `sim/party-decide.ts` hero-autonomy/leash/night direct arms,
  `sim/threats.ts` `colony?.enabled` leash
- `sim/first-day.ts` direct kin asks, `sim/onboarding.ts` guided
  lesson + `startGuided`, `sim/enter-play.ts` `newPlay`
- `sim/state.ts` `ColonyState.enabled`, `sim/save.ts` cleaning a
  disabled colony, `createState` as the direct constructor
- Direct commands: `sim/direct-command.ts`, steer/interact/fight/
  sneak/sleep arms in `sim/commands.ts` + `sim/apply-command.ts`,
  `rules/action-times.ts` `directAction`, `heroAuto` overload

App/UI (unreachable in a real game, gated `!colony` in `app/main.ts`):
- Stick/keys, action/fight/sneak buttons, daimon/chest/pot/talk/
  perk panels, slot bar, hotkeys, tap-to-act + wheels
- `ui/hud-menu.ts` colony toggle row + `colony`/`onColony`
  callbacks in `ui/hud.ts` (no longer wired)
- Scenarios/perf (`app/scenario.ts`, `?scenario=`) stay direct
- Dead direct CSS, creation-sheet direct wording
