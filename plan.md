# Plan

State (2026-12-16): main at `8f657ab` (#147). All planned work (phases 1-6, expansion A-H, brainstorm 1-6, HUD density) is done. Details are in the README and git history.

## Rules
- One branch and PR per chunk; merge when CI is green.
- `engine/` stays DOM-free; chance rolls use the passed `rng` or the world seed. No new LLM calls.
- New saved fields: default in `newGame`, validated in `cleanState`, covered by an old-save test. Bump `SAVE_V` and add a `MIGRATIONS` step in `turn.js` only if a field changes shape.
- New item: entry in `items.js`, icon in `view/icons.js`. New action: entry in `actions.js`, a `WORK` label in `turn.js`, stages in `steps.js`, commands in `intent.js`, craft entry in `craft.js` if built by hand.
- Keep `tests/coverage.test.mjs` passing with empty `GAPS`.
- Update README, run `scripts/check.mjs`, the tests and, for UI changes, `scripts/smoke.mjs`.

## Companion (decided 2026-12-16)
Why: a lone hero cannot survive. Add a companion who is a full individual, and make the decision engine work for several actors.

### Decisions
- Control: the player controls only the hero. The companion is never steered directly; it runs on the same planner as the hero.
- The hero talks and plans with the companion. Whether the companion goes along is decided by the engine from leading, logic, charisma and their relation (below). No LLM call decides it.
- The companion is a full actor: same stats, traits, background, skills, needs, health, pack, gear and position as the hero. Same creator (tabs, points), with a random option.
- Shared: world, camp fire and shelter, structures, tile stocks (depletion), traps, ship day and rescue. Personal: needs, pack, gear, injuries, mood. Both draw on the shared stocks, so balance is retuned after the split.
- Death: the companion can die and stays dead; the hero's death ends the game. Either actor can build and light the signal. (Default, confirm by play.)
- Story and memory: one LLM call per normal turn narrates both actors. The engine decides actions, outcomes and relation changes; the AI only words them.

### Persuasion (hero proposes, companion answers)
- Hero proposals: go to X, do Y, split up, rest, change stance, share food. Intent parsing stays in `intent.js`.
- Pull of the hero = leading (lead trait/skill, background) + logic (int, when the plan fits the companion's visible needs) + charisma (cha, tone) + relation (bond).
- Resistance of the companion = its own caution, stubborn or proud traits, and urgency of its own needs (hungry or hurt companions refuse risk).
- Seeded roll (passed `rng` or world seed) gives accept, counter-offer or refuse. A refusal costs relation; a good plan that works adds to it.
- Relation: two values, bond (trust, likes) and respect (hero's lead is credible). Both start from traits and background. Changes: shared meals, rescues, injuries caused, broken promises, fights, time together.
- Effects of relation: willingness to take orders, sharing last food, helping when the hero is worst off, refusing to leave, and fights that end teamwork when it is very low.

### Stances (set by dialogue)
- Follow: stays near the hero and mirrors the hero's plan.
- Work: takes tasks on its own from the planner (water, fire, food, gear) and reports back.
- Guard/rest: keeps camp, tends the fire, heals.

### Decision engine
- `state.actors[]`, each with its own character and needs. Old saves migrate to one actor (save version bump with a `MIGRATIONS` step in `turn.js`).
- Planner runs per actor from that actor's needs, traits (caution, skills) and stance.
- Coordination layer: task claims (no duplicated work), roles by skill, help for whoever is worst off, shared stock checks so two actors do not strip one spot.
- Playback shows both actors; interrupts and needs reactions work per actor.

### PR chunks (one branch and PR each; C1 first)
- C1 actor model: `actors[]`, per-actor functions, old-save migration, tests. Engine only.
- C2 shared/personal split: move fields, shared stocks, balance tests.
- C3 relation and persuasion: `engine/bond.js`, `engine/talk.js`, intent hooks, seeded tests.
- C4 planner per actor and coordination: stances, task claims, roles, tests.
- C5 creation and UI: companion in the creator, sheet switcher, HUD for both, dialogue panel, icons, smoke script.
- C6 story, memory and rules: both actors in the turn call, predators, death, rescue, tuning notes.

### Checks for every chunk
- Tests added, `tests/boundary.test.mjs` and `tests/coverage.test.mjs` pass, README and checkpoint updated, `scripts/smoke.mjs` for UI chunks.
- No new LLM calls; all chance rolls are seeded.

## Open
- Companion: see above. Numbers (persuasion weights, relation deltas, shared stock draw) are untuned.
- Playtest and tune: all numbers are starting values.
