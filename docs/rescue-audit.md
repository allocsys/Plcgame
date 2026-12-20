# Rescue audit (read-only)

Date: 2026-12-20. Against main at f808b25. Nothing is changed by this file. It maps what has to change when rescue is removed (plan.md section 15). Method: file lists and exports from grep over `next/src`, `next/tests`, `next/tools`. Files that only mention the word "rescue" (companions, bonds, conduct, relations, needs, sleep, rival, infection, overshadow, events) were listed by name only and not read: each needs a check in its removal PR.

## 1. Main finding

Rescue is not one module. The escape files also hold things that stay. Deleting them as they are would remove rack drying, salt curing, character creation and the dream milestones and omens.

## 2. What is in each escape file

| File | Rescue (goes) | Stays, must move first |
|---|---|---|
| `rules/escape.ts` (214) | `ESCAPE_SIGNALS`, `SHIP_ODDS`, `SAIL_NOTE`, `shipDay`, `nextShipIn`, `shipHint`, `mirrorSky`, `mirrorOdds`, `RESCUE`, `RAFT_GATHER`, `EndingVia`, `EndingState`, `cleanEnding`, `endingText` | `DRY_TICKS`, `SMOKE_TICKS`, `RACK_BATCH_MAX`, `SALT_YIELD`, `CURE_PER_SALT`, `cureSaltNeeded`, `dryRate` (drying and salting) |
| `rules/escape.ts`, raft part | `RAFT_PARTS`, `RAFT_ENLARGE`, `RAFT_MEND`, `RAFT_CAPACITY`, `raftCapacity`, `RAFT_SEA`, `packSupplies`, `raftOdds`, `raftLostOdds` | none, but cut or keep depends on decision B below |
| `sim/escape.ts` (252) | `raftEntity`, `endingFacts`, `finishGame`, `markBoarded`, `dogBoardsAt`, `seenSignal`, `rescueCandidates`, `raftCandidates`, `boardRescue`, `dismissRescue`, the rescue boat expiry and the ship day note inside `updateEscape` | the rack drying loop inside `updateEscape` |
| `sim/escape-commands.ts` (77) | `applyLaunch`, `applyBoardRescue`, `applyDismissRescue` | `applyCreateCharacter` |
| `sim/escape-state.ts` (38) | `signalDays`, `mirrorDay`, `rescue`, `raftNo`, `ending` | `milestones`, `omens` (dreams system), and `over` needs a decision (see 4) |
| `sim/effects-escape.ts` (212), `sim/validate-escape.ts` (173) | actions `signal`, `flash`, `raft`, `enlarge`, `launch` | actions `bed`, `dry`, `collect`, `salt`, `cure` |
| `sim/voyage.ts` (252) | `planLaunch`, `resolveLaunch`, `raftLoad` (the raft voyage) | none |
| `ui/escape-model.ts` (127), `ui/hud-escape.ts` (262) | rescue boat panel, raft launch panel, end screen (`endModel`, `escapeModel`) | character creation sheet (`sheetModel`, the sheet renderer) |

## 3. Everything else that touches rescue

- Commands: `launchRaft`, `boardRescue`, `dismissRescue` in `sim/commands.ts`, `sim/apply-command.ts`.
- Mood: `sim/mood.ts` (`nextShipIn`, ship dreams, signals count), `rules/mood.ts` (the `hopeful` effect says "hope of rescue", context fields `signals` and `raft`).
- Dreams: `rules/dreams.ts` has milestones `signal`, `raftpart`, `raft` and a `ship` dream topic and `sail` omen.
- Render: `render/weather.ts` draws a sail from `shipDay`. `render/buildings.ts`, `render/entities.ts` draw the raft.
- Director: `shipSighting` beat (`director/fallback.ts`, `prompt.ts`, `controller.ts` trigger `ship`, `summary.ts` `shipSightings`, `director/types.ts`), prompt text "never promise rescue", `sim/step.ts` accepts the `ship` trigger.
- Save: `sim/save.ts` calls `cleanEnding` and sets `over` from `ending`.
- App: `app/main.ts` (raft scenario, `escape` debug hook, `ending`), `app/scenario.ts` (raft scenario).
- Items and crafting: `rules/items.ts` (`raftpart`), `rules/actions.ts`, `rules/entities.ts`, `rules/lore.ts`, `rules/want-life.ts`, `ui/craft-model.ts`, `craft-icons.ts`, `craft-sections.ts`, `hud-craft.ts`.
- Cues and HUD: `ui/hud-cues.ts`, `ui/hud-director.ts` (signals), `ui/hud-adrift.ts`, `ui/hud-discovery.ts`, `ui/hud.ts` import `hud-escape`.
- Tests to delete or rewrite: `tests/sim/endings.test.ts`, `tests/rules/adrift-ending.test.ts`, `tests/rules/ending-voice.test.ts`, `tests/rules/mood-escape.test.ts`, `tests/sim/stores-mood.test.ts`, `tests/sim/adrift.test.ts` (ending part), `tests/parity.test.ts`, `tests/ui/craft-groups.test.ts`, `craft-sections.test.ts`, `craft-inspire.test.ts`, `tests/ui/wheel-model.test.ts`, `tests/rules/want-life.test.ts`, `tests/platform/audio.test.ts` (raft sound).

## 4. Traps

1. **`escape.over` freezes the world.** `sim/step.ts` returns early when it is set, and it is read in `mood.ts`, `adrift-model.ts`, `discovery-model.ts`, `validate-escape.ts`, `voyage.ts`. Today it is set by every ending, including the hero dying with nobody left (`updateEscape` calls `finishGame` with `death`) and the voice fading with no host. With no endings, something has to replace it.
2. **Rack drying lives in `updateEscape`.** Removing the function removes drying.
3. **Character creation lives in `escape-commands.ts` and `hud-escape.ts`.**
4. **Milestones and omens live in `EscapeState`** and feed the dream system.
5. **Saves.** Old saves hold `ending`, `over`, `rescue`, `signalDays`, `mirrorDay`. Loading must ignore removed fields and keep working with no version bump (plan.md section 14.4 rule).
6. **State hash.** Not checked in this audit: confirm which escape fields are in `sim/hash.ts` before removing them.
7. **Repo guards** still apply: files under 400 lines, no `busy` or `lock` in `src`, no import cycles.

## 5. Proposed removal order (proposal, one PR each)

- **RESCUE-1, no behaviour change:** move drying and salting out of the escape files (`rules/drying.ts`, `sim/drying.ts`), move character creation (command and sheet) out, move milestones and omens to their own state file. Tests stay green.
- **RESCUE-2, split in four (user, 2026-12-20), each leaves the game working:**
  - **2a (done):** the rescue boat, the `boardRescue` and `dismissRescue` commands, and the signal and flash endings. A seen signal is only counted and noted.
  - **2b (done):** signal fires and the mirror: actions `signal` and `flash`, `ESCAPE_SIGNALS`, `mirrorSky`, `mirrorOdds`, `signalDays`, `mirrorDay`, the signal milestone, the mirror glint, craft rows.
  - **2c (done):** ships: `SHIP_ODDS`, `shipDay`, `nextShipIn`, `shipHint`, `SAIL_NOTE`, the sail in the weather, ship dreams and the sail omen, the mood and escape-model ship reading, the director `shipSighting` beat and the `ship` trigger.
  - **2d (done):** leftover wording: "hope of rescue" in the `hopeful` effect, the director prompt's "never promise rescue", signal and raft milestone lines.
- **RESCUE-3a (done):** the death and fade endings are replaced by the dormant state (decision A): `rules/dormant.ts`, `sim/dormant.ts`, `adrift.dormant`. `finishGame` now only serves the raft voyage.
- **RESCUE-3b (with RESCUE-4):** remove `EndingVia`, `endingText`, the end screen and `cleanEnding`, and `escape.over`, once the voyage no longer ends the tale.
- **RESCUE-4:** raft and voyage (decision B).

## 6. Decisions needed before RESCUE-3 and RESCUE-4

- **A. What happens when the hero dies and no host is found?** Today the run ends. With no endings: does the daimon fade into the next era, restart the era, or something else? Deferred: the user decides later. RESCUE-3 waits for it.
- **B. Raft and voyage: decided, keep as travel.** RESCUE-4 reworks them from a rescue voyage into travel. What the raft links to in a village is not decided.

## 7. Decisions (2026-12-20)

- **A (no host found): dormant.** The daimon waits in the ground and wakes when someone comes near the well, mine or cave. RESCUE-3 replaces `escape.over` (and the death and fade endings) with this state.
- **B (raft): river barge to a neighbour village.** RESCUE-4 reworks the voyage into travel to a second village.
