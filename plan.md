# Plan

State (2026-12-16): main at `8f657ab` (#147). All planned work (phases 1-6, expansion A-H, brainstorm 1-6, HUD density) is done. Details are in the README and git history.

## Rules
- One branch and PR per chunk; merge when CI is green.
- `engine/` stays DOM-free; chance rolls use the passed `rng` or the world seed. No new LLM calls.
- New saved fields: default in `newGame`, validated in `cleanState`, covered by an old-save test. Bump `SAVE_V` and add a `MIGRATIONS` step in `turn.js` only if a field changes shape.
- New item: entry in `items.js`, icon in `view/icons.js`. New action: entry in `actions.js`, a `WORK` label in `turn.js`, stages in `steps.js`, commands in `intent.js`, craft entry in `craft.js` if built by hand.
- Keep `tests/coverage.test.mjs` passing with empty `GAPS`.
- Update README, run `scripts/check.mjs`, the tests and, for UI changes, `scripts/smoke.mjs`.

## Restructure (decided 2026-12-16, do before Companion)
Why: the code is flat and monolithic. `engine/survival.js` is 2,216 lines (196 KB, 155 functions in about 20 sections), `view/isoview.js` 1,456, `engine/actions.js` 1,414, `engine/turn.js` 514, `engine/planner.js` 387, `game.js` 341; `engine/` and `tests/` have no subfolders; `index.html` lists 30 classic `<script>` tags whose order is load-bearing, and every file repeats a UMD wrapper (browser global or CommonJS). Companion work (actors, planner per actor, save migration) would land in these giant files, so structure comes first.

### Rules for every R chunk
- Behavior does not change: no new features, no number changes. Each chunk keeps all tests and the R0 golden test green with no edits to expected values.
- One branch and PR per chunk; each stays small enough to review; moves and edits are separate commits (moves keep history readable).
- Target: no source file over about 400 lines; one domain per file; names say what is inside.
- `engine/` stays DOM-free. No import cycles (a check in `scripts/check.mjs` fails CI on one). Dependencies point one way: `data` and `core` at the bottom, `run` and `narrate` above, `app` on top.
- README and this plan.md updated on landing; `scripts/check.mjs`, tests and (UI chunks) `scripts/smoke.mjs` run.

### Target layout
- `engine/core/`: clock and seasons, weather, rng and `chance`, needs.
- `engine/world/`: `genWorld`, tiles, sites, animals, depletion and stocks.
- `engine/character/`: character, conditions, mood, dreams, skills.
- `engine/items/`: items, craft, buildings, tools, clothing, spoilage and batches, water.
- `engine/actors/`: dog, predators now; `gen`, `bond`, `talk`, `conduct` for the companion work later.
- `engine/planning/`: planner, intent, router, steps.
- `engine/run/`: executing an act, plans, tick and advance, prerequisites.
- `engine/story/`: turn prompt and reply, story, journal, memory, HUD text, narration policy.
- `engine/save/`: state, `cleanState`, `SAVE_V` and `MIGRATIONS`, permadeath legacy, named games.
- `engine/data/`: tuning tables only (ACTS, items, weather, seasons, stocks, buildings, tools), so balance is one place.
- `engine/index.js`: facade that re-exports the old `Survival` API, so callers and tests change little.
- `view/`: `iso/` (isoview split into terrain, objects, overlays and weather, water and footprints), `ui/` (hud, panels, dialogs, feed, map, playback), `icons.js`, `sfx.js`, `style.css`.
- `app/`: `game.js` split into bootstrap, input, render loop, settings and storage.
- `tests/` mirrors the source folders; `scripts/` stays.

### Chunks (in order)
- R0 safety net: a seeded golden test that replays fixed commands on fixed seeds (hero background, weather, hunt, build, sleep, ship day) and compares a hash of the state and log. It must pass unchanged through every later chunk. Also add the import-cycle check.
- R1 ES modules: drop the UMD wrappers, `export`/`import` in every file, `index.html` loads one `<script type="module" src="app/game.js">`, tests use `import`. `scripts/check.mjs` already checks modules. The site already needs http (no `file://`), so nothing is lost. Layer by layer inside one PR if it stays reviewable, else split engine and view.
- R2 move into folders: pure moves and import-path updates, the split below not yet started.
- R3 split `survival.js` along its own section markers (clock and seasons, weather, world, animals, depletion, targets, clothing, tools, buildings, state, legacy, water and food, traps, conditions, predators, dog, dreams, time, executing an act, plans, prerequisites, text) behind the `engine/index.js` facade.
- R4 split `actions.js` (tables go to `data/`), `turn.js` (prompt, reply, item menu, narration policy, saves, legacy, named games), `planner.js` and `isoview.js`.
- R5 split `game.js` into `app/`.
- R6 tests grouped into folders mirroring the source, CI glob updated (`node --test "tests/**/*.test.mjs"`), README layout section and file references updated, plan.md rules updated for the new paths.
- Companion C1 starts only after R3 (actor model needs `state`, `run`, `planning` apart); new files go in the layout above.

### Risks
- A silent behavior change in a move: the golden test and the existing seeded balance tests (`odds`, `variance`, `predators`) are the guard; do not weaken them.
- Load order and shared state disappear with the UMD globals: R1 must find any file that relied on a global set by another; the smoke script catches a page that fails to boot.
- Merge pain: no other branch may edit the big files during R3 to R5; docs-only branches are fine.
- README is long and names `survival.js` functions throughout; the facade keeps those names valid, and R6 fixes file paths.

## Companion (decided 2026-12-16)
Starts after the Restructure above (C1 after R3); file paths below are shown flat and live in the layout folders (`engine/actors/` for `gen`, `bond`, `talk`, `conduct`).
Why: a lone hero cannot survive. Add a companion who is a full individual, and make the decision engine work for several actors.

### Decisions
- Control: the player controls only the hero. The companion is never steered directly; it runs on the same planner as the hero.
- The hero talks and plans with the companion. Whether the companion goes along is decided by the engine from leading, logic, charisma and their relation (below). No LLM call decides it.
- A companion is a full actor: same stats, traits, background, skills, needs, health, pack, gear and position as the hero. The player does not create companions; they are generated (see Recruitment).
- Shared: world, camp fire and shelter, structures, tile stocks (depletion), traps, ship day and rescue. Personal: needs, pack, gear, injuries, mood. Both draw on the shared stocks, so balance is retuned after the split.
- Death: companions can die and stay dead. If the hero dies while a companion lives, the player takes over that companion as the new hero (their sheet, needs and bond with the rest); game over only when no actor is left. Any actor can build and light the signal. (Default, confirm by play.)
- Story and memory: one LLM call per normal turn narrates the whole party. The engine decides actions, outcomes and relation changes; the AI only words them.

### Recruitment (generated companions)
- `engine/gen.js` generates a character from the world seed or `rng`, using the same stat budget, trait list and background rules as the hero. Engine only, no LLM for stats or traits; the AI may only word the introduction.
- Start: the game offers a small pool of generated candidates (about 4, tune). The player views each sheet and selects a few to start with (default pick up to 2, party cap 3, tune). Candidates are derived from the seed, so reloads show the same pool.
- In game: some events have a chance of a new character arriving (survivor from the wreck, hermit in the cave, castaway washed ashore; tie to exploration sites and storms). Chance is engine-rolled and seeded, rarer when the party is at the cap.
- A newcomer joins only if both sides agree: the hero offers, and the newcomer answers with the persuasion roll below (starting bond from traits; wary or proud types may refuse or leave later). A refused or ignored newcomer may move on.
- New actors start with their own needs, pack and gear, and add to shared stock draw, so arrivals are a risk as well as help.
- Party size is `actors.length - 1` companions; coordination, UI and story must handle 1 to cap, not only one.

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
- C1 actor model: `actors[]`, per-actor functions, old-save migration, tests. Engine only. Handles N actors from the start.
- C2 shared/personal split: move fields, shared stocks, balance tests.
- C3 relation and persuasion: `engine/bond.js`, `engine/talk.js`, intent hooks, seeded tests.
- C3b generation and recruitment: `engine/gen.js`, starting candidate pool, arrival events with chance and cap, join/refuse rolls, seeded tests (same seed gives same pool and same character).
- C4 planner per actor and coordination: stances, task claims, roles, tests.
- C5 UI: candidate picker at game start (sheets, select a few), arrival prompt (accept or refuse), actor switcher on the sheet, HUD for the whole party, dialogue panel, icons, smoke script.
- C6 story, memory and rules: whole party in the turn call, predators, death, rescue, tuning notes.

### Risks to handle (found in review)
- Balance scaling (in C2): depletion, regrowth, food and water needs are tuned for one person. Scale stock draw, regrowth and haul by party size, and add balance tests for 1, 2 and 3 actors so the game is neither impossible nor trivial.
- Visible AI: each actor shows its current task and reason (for example "fishing, hungry") in the HUD and log, so failures look explainable, not random.
- Task deadlocks: claims expire, ties break by skill then need then id, an actor never waits on a claim older than a turn; tests cover two actors wanting one job and each waiting on the other.
- Turn order: fixed actor order per tick, interrupts handled per actor, all rolls from the seeded rng in that order, so tests stay deterministic when actors are in different places.
- Hero dies, companion lives: control moves to a living companion (see Death above) instead of an instant game over.
- Leaving someone behind: rescue has limited room or time (ship window, raft capacity); the hero may leave someone, which costs relation with the rest and shapes the ending.
- Prompt cost: the single turn call gets a capped summary per actor (needs, task, mood, bond, one memory line); older party memory is trimmed by the existing story/journal rules.

### Core mechanic upgrades (each its own branch and PR; engine only first, UI after)
- M1 morale/mood (do first, pairs with C3): per-actor mood 0-100 from needs, weather, rest, shared meals, injuries, losses, bond and traits. Effects: work speed, refusal chance, willingness to follow, fights at the low end, small bonus at the high end. Shown in HUD. Tests for drivers and effects.
- M2 raft/boat ending: an active escape besides waiting for the ship. Built in stages (`steps.js`) from wood, rope/vines and tools; capacity depends on size and sets who can leave; weather and sea risk on departure; second ending with its own text hooks. New action in `actions.js`, `WORK` label, `intent.js`, craft entry.
- M3 injury and illness: infection, fever, broken limb, poisoning from bad food or water, with herbs and nursing (a companion can tend a patient, skill and bond matter). Seeded rolls; heals over days; ties to spoilage and water.
- M4 skills grow by use and hidden traits: skills rise with repeated use and cap by stats; some traits are hidden at generation and revealed by events or time, which makes recruits risky. Stored per actor, old saves default to none revealed.
- M5 rationing policy: the hero sets how food and water are shared (equal, by need, hero first) and it feeds relation and mood; companions may object or ignore it by bond.
- M6 discovery: recipes found by experimenting (combining items, trying plants) instead of all known at start; fog of war on the map revealed by walking and by exploration sites.
- Order: balance scaling in C2, M1 with C3 and L1, M5 with L1, M2 after C6, L3 after C6, then M3, M4, M6 by playtest need. New saved fields follow the save rules above.

### Leadership conduct (selfish vs selfless hero)
Leadership has a cost and a payoff. Selfish play pays early and erodes the party; selfless play costs early and compounds into teamwork. Feeds M1 (morale), M5 (rationing) and the persuasion model.
- Party conduct score: one saved value, moves slowly, driven by what the hero does, not what is said. Inputs: rationing choices, who takes risky jobs, who rests, who is healed or fed first, promises kept or broken, leaving people behind, sharing finds and loot.
- Lagging effects: selfish choices give the hero an immediate edge (food, rest, safety) while mood and bond drift down over days. Selfless choices cost the hero early, then raise mood, cut refusals, speed teamwork and give loyalty in a crisis (storm, night predators, raft departure).
- Per-companion grievance: a small saved value per companion, raised by actions that hurt that companion, decayed by amends. Each companion judges by its own traits: fair-minded hates favoritism, pragmatic forgives selfishness that works, proud resents orders, loyal forgives longer.
- Necessity is not selfishness: the engine checks why a choice was made. Eating first because only the hero can fish, signal or fight, or because the hero is the sickest, is justified and costs nothing or little. Tests cover justified versus unjustified versions of the same action.
- Charisma can mask conduct for a while: good words hide selfish actions until a logic check or an event exposes them, then bond drops sharply. Uses the charisma stat as a delay, never a permanent cover.
- Visible feedback: companions react in dialogue, the HUD shows mood and a simple conduct read (not a raw number), the journal records turning points.
- Consequences at the extremes: very low conduct leads to desertion, theft of supplies or mutiny (a companion takes over as leader or leaves); very high conduct means the party backs the hero in crises and accepts risky orders.
- New saved fields (conduct, grievance) default in `newGame`, validated in `cleanState`, covered by an old-save test; all rolls seeded, no LLM calls.
- Chunks: L1 conduct and grievance engine (`engine/conduct.js`) with tests, lands with M1 and M5; L2 dialogue reactions, HUD read and journal hooks; L3 extreme outcomes (desertion, theft, mutiny) after C6.

### Checks for every chunk
- Tests added, `tests/boundary.test.mjs` and `tests/coverage.test.mjs` pass, README and checkpoint updated, `scripts/smoke.mjs` for UI chunks.
- No new LLM calls; all chance rolls are seeded.

## Open
- Restructure: R0 to R6 not started. Next is R0.
- Companion: see above. Numbers (pool size, pick limit, party cap, arrival chance, persuasion weights, relation deltas, shared stock draw, mood weights, raft capacity and risk, conduct weights, grievance decay, desertion and mutiny thresholds) are untuned.
- Playtest and tune: all numbers are starting values.
