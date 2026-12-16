# Plan

State (2026-12-16): restructure R0-R6 complete; engine/index.js facade, domain folders, app/ entry, tests mirror source. Companion C1+C2 done (folded, #163): actor model, shared/personal split, balance scaling, SAVE_V 8. C3+C3b+M1+L1+M5 done (#164): relation/persuasion, generation/recruitment, morale party drivers, conduct/grievance, rationing — engine only, no UI. C4+M7 done (#165): planner per actor, stances, task claims, camp sense — engine only. C5 UI done (#166): candidate picker, arrival prompt, party strip/sheet, dialogue, map figures. C6+L2 done (#180): party prompt/memory, predators, death/takeover, rescue boat choice, dialogue reactions. Branch 6 (M2 raft capacity/departure + L3 conduct extremes) done locally on `feat/raft-conduct-extremes`, not pushed/merged. Companion program complete except M3/M4/M6, parked for playtest and tuning.

## Rules
- One branch and PR per chunk; merge when CI is green.
- `engine/` stays DOM-free; chance rolls use the passed `rng` or the world seed. No new LLM calls.
- New saved fields: default in `newGame`, validated in `cleanState`, covered by an old-save test. Bump `SAVE_V` and add a `MIGRATIONS` step in `turn.js` only if a field changes shape.
- New item: entry in `engine/items/items.js`, icon in `view/icons.js`. New action: entry in `engine/data/acts-*.js` + logic in `engine/run/acts-*.js`, a `WORK` label in `engine/story/events.js`, stages in `engine/planning/steps.js`, commands in `engine/planning/intent-*.js`, craft entry in `engine/items/craft.js` if built by hand.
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

### Chunks (strict order; do not start a chunk before the one above is merged)
Each chunk: branch `refactor/<name>`, one PR, CI green, merge, then tick it here and update the checkpoint. A step is ticked only after its work is pushed. If a step turns out wrong or too big, stop and change this plan first; do not improvise.

Gate: Companion C1 may start once R3 is merged; R4 to R6 can run alongside only on files C1 does not touch. Until then no companion code.
Status: [x] R0  [x] R1  [x] R2  [x] R3  [x] R4  [x] R5  [x] R6   (restructure done; Companion C1 may start)
Folding (Joe, 2026-12-16): related chunks share a branch — R0+R1 `refactor/golden-esm`, R2+R3 `refactor/folders-survival`, R4+R5 `refactor/split-big-app`, R6 `refactor/tests-docs`. Order and merge gates unchanged.

#### R0 safety net (branch `refactor/golden`)
Done when: the golden test and the cycle check pass on main and nothing else changed.
- [x] R0.1 List 6 to 8 scenarios on fixed seeds: new game per background, a day of weather, hunt and fish, build a shelter and fire, sleep through a night, a predator night, rescue on ship day, a save and load round trip.
- [x] R0.2 `tests/golden.test.mjs`: replay each scenario through the public API with a seeded `rng` and hash the final state and log.
- [x] R0.3 Commit the expected hashes in `tests/golden.expected.json`; the test fails on any difference and prints which scenario.
- [x] R0.4 Run it three times and on two Node versions to prove it is deterministic (no `Date`, no unseeded `Math.random`).
- [x] R0.5 Add the import-cycle check to `scripts/check.mjs` (passes trivially until R1; it must scan `require` and `import`).
- [x] R0.6 CI runs both; PR, merge, tick.

#### R1 ES modules (branch `refactor/esm`)
Done when: the game boots from one module script, all tests pass unchanged in meaning, golden hashes identical.
- [x] R1.1 Inventory each file's globals, `require`s and what it puts on `globalThis`; list any file that reads a global another file sets.
- [x] R1.2 Convert leaf files first (character, items, tiles, memory, sfx, icons), then up the dependency order to `survival`, `turn`, `game`. Replace each UMD wrapper with `import` and `export`; keep names and exports identical.
- [x] R1.3 `index.html`: replace the 30 script tags with one `<script type="module" src="game.js">`; keep `style.css`.
- [x] R1.4 Tests: `createRequire` becomes `import`; no assertion changes.
- [x] R1.5 `scripts/check.mjs`: follow the import graph from the entry instead of the tag list.
- [x] R1.6 Run check, tests, golden, `scripts/smoke.mjs` (page boots, console clean); README run notes updated; PR, merge, tick.
- If one PR is too large: R1a engine, R1b view and game.

#### R2 move into folders (branch `refactor/folders`)
Done when: every file is in its target folder, no file content changed except import paths.
- [x] R2.1 Write the move table (old path, new path) into the PR description.
- [x] R2.2 `git mv` only, one commit; no edits.
- [x] R2.3 Fix import paths in a second commit; no other edits.
- [x] R2.4 Update `index.html`, `scripts/*`, README file references.
- [x] R2.5 check, tests, golden, smoke; PR, merge, tick.

#### R3 split `survival.js` (branch `refactor/split-survival`; several PRs allowed, one per group)
Done when: `survival.js` is gone, `engine/index.js` re-exports the same API, nothing over about 400 lines, golden identical.
- [x] R3.0 Create `engine/index.js` facade that re-exports the current `Survival` API unchanged (callers do not change).
- [x] R3.1 Extract clock and seasons, weather, needs into `engine/core/`. One section at a time: copy out, import back, tests green, commit.
- [x] R3.2 Extract world, animals, depletion, targets into `engine/world/`.
- [x] R3.3 Extract clothing, tools, buildings, water and food safety, spoilage, traps into `engine/items/`.
- [x] R3.4 Extract conditions and the character-driven parts into `engine/character/`.
- [x] R3.5 Extract predators and the dog into `engine/actors/`.
- [x] R3.6 Extract state, legacy and prerequisites into `engine/save/` and `engine/run/`.
- [x] R3.7 Extract executing an act, plans, time and text into `engine/run/` and `engine/story/`.
- [x] R3.8 Delete the empty `survival.js` shell; the facade is the only entry; README names updated.
- Each substep is its own commit; after each: check, tests, golden. No renames of exported functions.

#### R4 split the other big files (branch `refactor/split-big`; one PR per file)
Done when: no source file over about 400 lines, tables live in `engine/data/`.
- [x] R4.1 `actions.js`: tables to `engine/data/acts-*.js`, logic to `engine/run/acts-*.js` by group (gather, food, camp, rescue, stores, craft, build, escape), helpers in `acts-helpers.js`; `actions.js` keeps `create(deps)` and merges in registry order.
- [x] R4.2 `turn.js`: prompt, reply, events, item menu, narration policy in `engine/story/`; save format/migrations, saves and named games, permadeath and legacy in `engine/save/`; `turn.js` assembles the same API.
- [x] R4.3 `planner.js` and `intent.js` into `engine/planning/` by topic (planner: materials, needs, due-camp/stores/home; intent: patterns, parse, suggest); facades keep the same APIs.
- [x] R4.4 `isoview.js` into `view/iso/` (paint, terrain, objects, overlays, weather, water, footprints, figures, animals, scene with the static-layer cache); smoke script checks the picture still draws.

#### R5 split `game.js` (branch `refactor/app`)
Done when: `app/` holds bootstrap, input, render loop, settings and storage; entry file is under 100 lines.
- [x] R5.1 Map the sections of `game.js` and what state each shares (S, cfg, busy, thinking in bootstrap, read through getters on the shared context A; cursor the keyboard tile; hooks assigned as render/input/settings wire up).
- [x] R5.2 Extract settings and storage, then input, then render loop, then bootstrap (`app/settings.js`, `app/storage.js`, `app/input.js`, `app/render.js`, `app/bootstrap.js`; `game.js` a 3-line entry).
- [x] R5.3 smoke script, check, tests (603 pass, golden identical, smoke pass); PR, merge, tick.

#### R6 tests, CI, docs (branch `refactor/tests-docs`)
Done when: tests mirror the folders, CI finds them all, docs match the code.
- [x] R6.1 Move tests into folders mirroring the source; no assertion edits.
- [x] R6.2 CI: `node --test "tests/**/*.test.mjs"`; confirm the test count equals the count before R6.
- [x] R6.3 README: new layout section and file references; plan.md rules updated for the new paths.
- [x] R6.4 Update the checkpoint.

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
- [x] C1 actor model: `actors[]`, per-actor functions, old-save migration, tests. Engine only. Handles N actors from the start. (Folded with C2 on `feat/companion-actors`, 2026-12-16: personal fields live on the actor, hero mirrored on the root by accessors, `actorView` proxy for companions, SAVE_V 8 with a MIGRATIONS step; golden hashes regenerated for the shape change only, lone-hero values/logs identical.)
- [x] C2 shared/personal split: move fields, shared stocks, balance tests. (Folded with C1: stock cap x party size, regrowth x1/x1.75/x2.5 for 1/2/3 actors, haul per actor; balance tests in `tests/engine/actors/actor.test.mjs`.)
- [x] C3 relation and persuasion: `engine/actors/bond.js`, `engine/actors/talk.js`, intent hooks (`intent-talk.js`), seeded tests. (Folded with C3b+M1+L1+M5 on `feat/companion-relation`, 2026-12-16: bond/respect/grievance on the actor, social traits added to character.js, leading/charisma derived from will/intuition since there is no such stat, golden hashes regenerated for additive saved fields only — stripping them reproduces the old hashes.)
- [x] C3b generation and recruitment: `engine/actors/gen.js`, starting candidate pool, arrival events with chance and cap, join/refuse rolls, seeded tests (same seed gives same pool and same character). (Folded as above. Decision: the party cap is a living cap — a death frees a slot, the dead stay in `actors[]`.)
- [x] C4 planner per actor and coordination: stances, task claims, roles, tests. (Done with M7 on `feat/companion-planner`, 2026-12-16: follow/work/guard stances set by dialogue, tick-by-tick companion execution in fixed actor order, expiring claims with skill/need/id tie-breaks, help worst-off, visible task+reason in HUD data and log; arrival/exposure/relation/ration hooks wired; golden regenerated for additive actor fields only — stripping them reproduces main's hashes.)
- [x] C5 UI: candidate picker at game start (sheets, select a few), arrival prompt (accept or refuse), actor switcher on the sheet, HUD for the whole party, dialogue panel, icons, smoke script. (Done on `feat/companion-ui`, 2026-12-16: picker after hero creation with solo allowed and a sticky confirm, arrival prompt once plus a waiting chip to reopen it, party strip absent for a lone hero, sheet with switcher/needs/pack/relation/conduct label/ration control, dialogue proposals + free text via parseProposal with acceptable counter-offers, companions drawn tinted with name tags posed by task, typed companion commands routed in the main box; legacy next-castaway still starts solo. Golden unchanged — no saved-field or engine-behaviour change, only Hud data additions and the `fresh` party option.)
- [x] C6 story, memory and rules: whole party in the turn call, predators, death, rescue, tuning notes. (Done with L2 on `feat/companion-story`, 2026-12-16: capped per-actor prompt summary 200 chars/actor, 620 total at party 3, lone prompt unchanged; saved partyLog 24 entries as memory/journal source; predators per actor with shared sign, sqrt company deterrence and one encounter a tick; death grave/grief/blame/takeover, party permadeath; third signal opens a 12-tick boat window, room all-but-one (35% everyone), boarding choice with left-behind conduct, ending names boarded/stayed/died; raftBoarding seam for M2. Golden regenerated for additive fields only — stripping partyLog/rescue/ending/fate reproduces main's hashes.)

### Risks to handle (found in review)
- Balance scaling (in C2): depletion, regrowth, food and water needs are tuned for one person. Scale stock draw, regrowth and haul by party size, and add balance tests for 1, 2 and 3 actors so the game is neither impossible nor trivial.
- Visible AI: each actor shows its current task and reason (for example "fishing, hungry") in the HUD and log, so failures look explainable, not random.
- Task deadlocks: claims expire, ties break by skill then need then id, an actor never waits on a claim older than a turn; tests cover two actors wanting one job and each waiting on the other.
- Turn order: fixed actor order per tick, interrupts handled per actor, all rolls from the seeded rng in that order, so tests stay deterministic when actors are in different places.
- Hero dies, companion lives: control moves to a living companion (see Death above) instead of an instant game over.
- Leaving someone behind: rescue has limited room or time (ship window, raft capacity); the hero may leave someone, which costs relation with the rest and shapes the ending.
- Prompt cost: the single turn call gets a capped summary per actor (needs, task, mood, bond, one memory line); older party memory is trimmed by the existing story/journal rules.

### Core mechanic upgrades (each its own branch and PR; engine only first, UI after)
- [x] M1 morale/mood (do first, pairs with C3; folded into `feat/companion-relation`): per-actor mood 0-100 from needs, weather, rest, shared meals, injuries, losses, bond and traits. Effects: work speed, refusal chance, willingness to follow, fights at the low end, small bonus at the high end. Shown in HUD. Tests for drivers and effects.
- [x] M2 raft/boat ending (branch 6, local): base raft room for two, `enlarge` (2 raft parts + 1 rope at a sound raft) for three; explicit departure choice (who boards, supplies cap 0/2/4 of each), companion consent by bond/conduct/grievance/sea risk, devoted companions refuse to be left or to sail without the hero, per-actor voyage outcomes, ending names boarded/stayed/lost/deserted. Original design: an active escape besides waiting for the ship. Built in stages (`steps.js`) from wood, rope/vines and tools; capacity depends on size and sets who can leave; weather and sea risk on departure; second ending with its own text hooks. New action in `actions.js`, `WORK` label, `intent.js`, craft entry.
- M3 injury and illness: infection, fever, broken limb, poisoning from bad food or water, with herbs and nursing (a companion can tend a patient, skill and bond matter). Seeded rolls; heals over days; ties to spoilage and water.
- M4 skills grow by use and hidden traits: skills rise with repeated use and cap by stats; some traits are hidden at generation and revealed by events or time, which makes recruits risky. Stored per actor, old saves default to none revealed.
- [x] M5 rationing policy (folded into `feat/companion-relation`): the hero sets how food and water are shared (equal, by need, hero first) and it feeds relation and mood; companions may object or ignore it by bond. A policy change is judged once, at the first meal actually shared under it (saved `conduct.pending`), so toggling policies farms nothing (#176); justification reads pre-meal needs (#175) and one meal moves the conduct score once, grievance per companion (#177).
- M6 discovery: recipes found by experimenting (combining items, trying plants) instead of all known at start; fog of war on the map revealed by walking and by exploration sites.
- [x] M7 camp sense (done with C4 on `feat/companion-planner`: duplicate fire/buildings redirected to use/stoke/upgrade within camp range, placement quality scales with intelligence/building/campSense, mistakes raise saved campSense, smart companions counter-propose duplicates; seeded tests for duplicate fire at any intelligence, placement tightening, low-intelligence non-repeat). (intelligence, organization, learning from mistakes; hero and companions alike): the planner knows what the camp already has and where it is. A second fire is not lit when a fire already burns near camp — walk to it or stoke it instead (observed bug 2026-12-16: hero lit a second fire with one already burning near camp). Same for duplicates generally: no second shelter, rack, bench, storage or firepit within camp range unless the first is gone, full or too far to serve the need; prefer upgrading (firepit to hearth to fireplace, shelter to hut) over building anew nearby.
  - Placement: new buildings and stored tools are sited as a camp, not scattered — near the existing fire/shelter cluster, on fitting ground, with working room (bench near fire and storage, rack near fire, garden in the open, lookout high). How well this is done scales with intelligence and experience: a sharp, seasoned actor lays out a tight camp from the start; a dull or green one builds where it stands.
  - Learning: mistakes teach. Each wasted duplicate, badly sited building or long trek between scattered stations raises that actor's camp sense (a saved per-actor value, fed by the same experience that grows skills in M4), so even a dumb hero stops repeating the mistake after paying for it once or twice. Companions learn the same way, each at their own rate; a smart companion may also refuse or counter-propose a badly sited order (ties into persuasion).
  - Visible: the log/journal names the lesson ("No sense in two fires — the camp fire is still burning"), and the planner's shown task reason reflects it, so the behavior reads as thought, not a rule. Seeded tests: no duplicate fire near camp at any intelligence; placement distance to camp shrinks with intelligence/experience; a low-intelligence actor who made the mistake once does not repeat it.
- Order: balance scaling in C2, M1 with C3 and L1, M5 with L1, M7 with C4 (planner per actor and coordination — camp sense is planner behavior, and the duplicate-fire fix lands there at the latest; earlier if playtest keeps hitting it), M2 after C6, L3 after C6, then M3, M4, M6 by playtest need. New saved fields follow the save rules above.

### Leadership conduct (selfish vs selfless hero)
Leadership has a cost and a payoff. Selfish play pays early and erodes the party; selfless play costs early and compounds into teamwork. Feeds M1 (morale), M5 (rationing) and the persuasion model.
- Party conduct score: one saved value, moves slowly, driven by what the hero does, not what is said. Inputs: rationing choices, who takes risky jobs, who rests, who is healed or fed first, promises kept or broken, leaving people behind, sharing finds and loot.
- Lagging effects: selfish choices give the hero an immediate edge (food, rest, safety) while mood and bond drift down over days. Selfless choices cost the hero early, then raise mood, cut refusals, speed teamwork and give loyalty in a crisis (storm, night predators, raft departure).
- Per-companion grievance: a small saved value per companion, raised by actions that hurt that companion, decayed by amends. Each companion judges by its own traits: fair-minded hates favoritism, pragmatic forgives selfishness that works, proud resents orders, loyal forgives longer.
- Necessity is not selfishness: the engine checks why a choice was made. Eating first because only the hero can fish, signal or fight, or because the hero is the sickest, is justified and costs nothing or little. Tests cover justified versus unjustified versions of the same action.
- Charisma can mask conduct for a while: companions react to perceived conduct, so a selfish act's grievance/bond hit is scaled down by the mask (the true score still moves in full). A logic check or event exposing the mask removes the shield going forward — later acts hit in full and the mask never rebuilds — but exposure is not a second, retroactive penalty for the acts it covered (#178). Uses the charisma stat as a delay, never a permanent cover.
- Visible feedback: companions react in dialogue, the HUD shows mood and a simple conduct read (not a raw number), the journal records turning points.
- Consequences at the extremes: very low conduct leads to desertion, theft of supplies or mutiny (a companion takes over as leader or leaves); very high conduct means the party backs the hero in crises and accepts risky orders.
- New saved fields (conduct, grievance) default in `newGame`, validated in `cleanState`, covered by an old-save test; all rolls seeded, no LLM calls.
- Chunks: [x] L1 conduct and grievance engine (`engine/actors/conduct.js`) with tests, landed with M1 and M5 (folded, `feat/companion-relation`); L2 dialogue reactions, HUD read and journal hooks (done with C6 on `feat/companion-story`: seeded trait-worded reaction lines in dialogue/log, conduct read in words in sheet/journal, turning points in partyLog); [x] L3 extreme outcomes (branch 6, local): saved `crisis` warning two days ahead (theft conduct<30, desertion <20, mutiny <12, per-companion trait-judged risk), confront/share/let-go choice in dialogue UI, ignored warnings land (theft of supplies, desertion with own pack and possible return, mutiny takeover — player continues as the mutineer — or leaving with supporters), cooldowns between crises, and high-conduct crisis loyalty (conduct>=70, bond>=55) backing the hero in persuasion, storm orders, predators and raft consent.

### Checks for every chunk
- Tests added, `tests/boundary.test.mjs` and `tests/coverage.test.mjs` pass, README and checkpoint updated, `scripts/smoke.mjs` for UI chunks.
- No new LLM calls; all chance rolls are seeded.

## Open
- Restructure: R0-R6 done 2026-12-16 (#151 golden+ESM, #152 folders+survival split, #153 big-file split+app, R6 tests/docs). Golden hashes never changed; 603 tests throughout.
- Companion: C1+C2 done (#163); C3+C3b+M1+L1+M5 done (#164); C4+M7 done (#165); C5 UI done (#166); C6+L2 done (#180); M2+L3 done locally on `feat/raft-conduct-extremes` (not pushed/merged). Companion program complete except M3/M4/M6, parked for playtest and tuning. Numbers (pool size, pick limit, party cap 3, arrival chance, persuasion weights, relation deltas, shared stock draw, mood weights, raft capacity and risk, conduct weights, grievance decay, desertion and mutiny thresholds, claim TTL, stance/candidate scores, camp range/quality/learning, prompt caps 200/620, partyLog 24, predator sqrt deterrence, boat window 12 ticks/room roll) are untuned starting values; stock scaling is cap x N, regrowth x1/x1.75/x2.5.
- Playtest and tune: all numbers are starting values.
- Camp sense (M7): done with C4 — duplicate-fire bug fixed in planner and suggestions; camp range 8, fire range 6, placement reach 2-8 by quality, lesson gains duplicate 22 / siting 14 / trek 9 scaled by intelligence. Untuned starting values.
