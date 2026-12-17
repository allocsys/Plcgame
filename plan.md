# Plan: real-time overhaul

Status: finished, 2026-12-17. Owner: the user.

All six slices shipped and the cutover (S6-T5/T6, `next/CUTOVER.md`) merged
the new real-time game in as the main entry at the site root and deleted the
old turn-based code (git history is the rollback). Slice summary: 1 —
foundation/sim core, island, pathfinding, renderer, perf gate, Capacitor,
preview deploy; 2 — timed actions, needs, items/fire/water/food, HUD, saves,
sleep; 3 — daylight/weather/seasons, animals/depletion, traps/clothing,
predators/dog, balance harness; 4 — companions (autonomy, queues, delegation,
stances, bonds/conduct, party HUD); 5 — story director (beats, fallback,
provider router, memory/journal, call cap); 6 — parity ports (tools/workbench,
buildings, sites, drying/curing, mood/dreams/omens, raft/rescue), parity
checklist, save guards, balance pass, cutover. Old saves do not carry over
(6.9). Slice 7 (multiplayer) remains later/outside this overhaul and gets its
own plan. Sections below are the plan as written, except section 3 and 6.1, which
describe the repo as it is now. Sections 4 and 8 and the slice text refer to
the old turn-based code, which no longer exists.

## 1. Goal

A continuous, real-time survival game in the spirit of Don't Starve: fluid movement and actions, no stagger between steps, no in-game pause. The game logic and core mechanics are kept. The story layer is kept as a director that makes few, large decisions and never blocks the game. The game stays smooth on phones, plays offline and is packaged as an APK later. It ships solo first, shaped so multiplayer can be added later without rewriting the sim.

## 2. Decisions

1. A full rewrite of the run loop, keeping the logic and core mechanics.
2. Free movement in a continuous world (not tile to tile).
3. No in-game pause: menus, inventory, crafting and dialogue never stop the world. In solo, hiding the app or locking the phone pauses the game. On a multiplayer server (later) the world keeps running and anything that can happen does.
4. Tap to move stays. Tapping ground walks there; tapping a thing walks to it and acts on it.
5. The story layer stays as a director of scenarios and events: fewer calls, bigger decisions, never blocking.
6. The isometric canvas look stays.
7. Smooth on phones, with no reliance on where the game is deployed. An APK comes later.
8. Proper languages and tools: strict TypeScript, Vite, Canvas 2D for the world, HTML and CSS for the HUD, art made in dedicated tools (section 5).
9. Overhaul first, solo for now, with room for multiplayer later (section 7). No networking in this overhaul.
10. One game day is 15 real minutes.

## 3. The repo today (verified 2026-12-17)

- Only the new real-time game exists. It lives in `next/` (strict TypeScript, Vite, Node 22 in CI). The repo root holds `README.md`, `plan.md`, `LICENSE`, `vercel.json` and `.github/workflows/ci.yml`; there is no root `package.json`.
- The old turn-based game (`engine/`, `view/`, `app/`, `game.js`, root `index.html`, old `tests/` and root `scripts/`) was deleted at cutover (PR #252, `next/CUTOVER.md`). Git history is the rollback.
- CI (`.github/workflows/ci.yml`, job `check`) runs in `next/`: `npm ci`, `npm run check` (typecheck, tests and boundary test) and the throttled-Chrome perf gate (`npm run perf`), on PRs and pushes to `main`. Doc-only changes are skipped. Only `main` deploys on Vercel: it builds `next/` and serves `next/dist` at the site root.
- Layers inside `next/src/`: `sim/` and `rules/` (pure logic, kept free of DOM and clocks by the boundary test), `director/`, `render/`, `ui/`, `platform/` and `app/` (wires them).
- The world is drawn on a Canvas 2D context by the isometric painter in `render/`, with static layers cached offscreen and only dynamic things repainted. The HUD, sheets and dialogs are HTML and CSS in `ui/`.
- Time always advances in fixed steps and actions are timed states; there is no busy lock. The rules from the old game were ported with their tests; expectations from the old engine are pinned in `next/tests/fixtures/old-parity.json`.
- The story layer is bring-your-own-key (Claude, OpenAI, Gemini or a local server). The game starts and plays without a key; the key only serves free-form text and narration.
- Saves use the new versioned format under the key `plcgame-next-save-v1`. Old saves do not carry over (6.9).

## 4. Why it staggers today

The engine plans an action as a list of steps, plays one, waits for the animation, then runs the next. The root cause is that time advances only when the player acts, in whole steps. The fix is that time always advances in small fixed steps and actions are states that take time. Speeding up the old playback does not fix it.

## 5. Languages and tools

| Layer | Choice | Reason |
| --- | --- | --- |
| Sim, rules, director, saves | TypeScript, strict | Pure logic with no DOM. The compiler catches state-shape and unit mistakes a real-time rewrite otherwise hits. |
| World rendering | Canvas 2D, isometric, offscreen static layer (as today) | Already in place and fast. PixiJS (WebGL) is the escalation if the performance gate fails (section 11). |
| HUD, sheets, dialogue, menus | HTML and CSS, logic in TypeScript | Best for text, layout and accessibility. Updated a few times a second. |
| Art | Aseprite or Pixel Studio (pixels), Inkscape or Figma (vectors), exported as PNG sprite sheets or SVG | Code draws art. Figures and objects stay code-drawn until the look is settled. |
| Build and dev | Vite plus `tsc --noEmit` | Hot reload in dev; one bundle with bundled fonts and relative paths. |
| Tests | Node's built-in test runner on TypeScript | Keeps the fast, light test loop and the deterministic sim replay. |
| App shell | Capacitor wrapping the Vite build | APK and iOS from one codebase. |
| Server (later) | Node or Bun running the same sim | One codebase on client and server. Out of scope now. |

Constraints of the setup:

- The sim and rules layers import nothing from the DOM, renderer, UI, platform, `window`, `document`, `localStorage`, `fetch`, `performance.now` or `Date.now`. A boundary test in the new folder enforces it; the old boundary test is untouched.
- Dependencies are few, pinned to exact versions and dev-only, except Capacitor and (if adopted) the renderer.
- The old JavaScript is not converted in place. Rules are ported file by file into the new folder as their slice needs them, with their tests (section 8).
- Rust is not used now. The sim is a few dozen entities on one island and phone frame time is dominated by drawing, which Canvas does in the browser whatever the language. Rust compiled to WASM is the documented escalation if the performance gate or a much bigger world shows the sim itself is the bottleneck (large-map pathfinding, hundreds of active entities, a busy multiplayer server tick). A pure, data-only sim lets a hot piece be swapped for WASM later without touching the rest. Don't Starve follows a similar split: a fast engine underneath and the gameplay rules in a scripting layer.

## 6. Target architecture

### 6.1 Folder layout

The new game lives in `next/` with its own entry page, and is served at the site root since cutover.

```
next/
  index.html              new entry page
  package.json            toolchain lives inside next/
  capacitor.config.ts     Android shell (generated android/ folder alongside)
  perf-budget.json        frame-time budgets for the perf gate
  scripts/                check.mjs (boundary, cycles, names), perf.mjs (perf gate)
  tools/                  balance harness and report
  src/
    sim/                  pure logic: state, step, commands, systems, rng
    rules/                ported rules as data and pure functions
    director/             story beats: schema, validation, scheduler, fallback table
    render/               canvas painter, camera, interpolation
    ui/                   HUD and panels (HTML/CSS + TS)
    platform/             adapters: storage, audio, haptics, lifecycle
    app/                  wires everything; the only place that knows all layers
  tests/                  mirrors src/
```

The toolchain lives inside `next/`; there is no root `package.json`. The CI job `check` runs the `next/` steps (section 3). Before cutover the old game was built and deployed unchanged beside it; that arrangement is gone.

### 6.2 The sim: fixed timestep, deterministic

- 20 steps per second (one step is 50 ms of game time).
- The sim is a function of (state, commands). Same seed and same command stream give a bit-identical end state.
- One seeded PRNG whose state lives inside the sim state (mulberry32 or equivalent). `Math.random` is not used in `sim/` or `rules/`; every draw comes from the PRNG in a fixed order.
- The sim counts steps and never reads a clock. Game time (hours, days, seasons) derives from the step count. One game day is 15 real minutes at 1x speed.
- World space is continuous, in tile units (a tile is 1.0 by 1.0). Positions are floats; speeds are tiles per second. The old terrain codes (G, F, S, R, W, M, H) and tile map carry over as ground truth.
- State is plain data: numbers, strings, booleans, arrays and plain objects. No functions, class instances with behaviour, `Map` or `Set`, DOM references or cycles. State carries a `version` field from day one.
- Entities have stable ids. Players are slots: `state.players[]`, each with an id, an owned character and that character's companions. One player today.
- Each step returns plain-data events (`{type, ...}`) for the HUD, log, sound and narration ("item gained", "need low", "weather changed", "beat fired"). The sim never calls the UI.

### 6.3 Commands

Everything the player, a companion's AI, the director or (later) a remote client does is a command, applied at the start of a step. UI and renderer code never edit state directly. Starting set (extended per slice, names kept stable):

```ts
type Command =
  | { kind: "moveTo";   actor: ActorId; x: number; y: number }
  | { kind: "interact"; actor: ActorId; target: EntityId }     // walk to it, then run its default action
  | { kind: "doAction"; actor: ActorId; action: ActionId; target?: EntityId }
  | { kind: "stop";     actor: ActorId }
  | { kind: "use";      actor: ActorId; item: ItemId }
  | { kind: "craft";    actor: ActorId; recipe: RecipeId }
  | { kind: "say";      actor: ActorId; text: string };         // later slices
```

A new order replaces the actor's current one. Commands are validated; an invalid command is dropped with an explanatory event, never a crash.

### 6.4 Timed actions

- Every action is a state with a duration in game time (for example, chop). Progress is part of state and is drawn as a ring.
- An action is interrupted by a new move or action order, a danger event (predator, critical need) or the target disappearing. Whether partial progress is kept is a data field per action, and an event is emitted.
- No lock exists. The player can always move, open a menu, queue or change orders.
- The logic for costs, chances and hauls comes from the ported rules (section 8). Their numbers, and all action times, are retuned for real time (12.3).

### 6.5 Movement and pathfinding

- A tap produces `moveTo`. The path is found over a grid underneath (the existing tiles, with passable, impassable and slow terrain such as swamp and hills), then the actor steers smoothly along it with float positions. Grid A* with path smoothing; a navmesh only if it looks wrong.
- Pathfinding does not allocate in the steady state (reused buffers) and is bounded per step, so one tap never causes a long frame.
- Tapping an object produces `interact`: walk within reach, then start its action. If the object moves or vanishes, the order ends with an event.
- Companions use the same movement and action code and act in parallel with the player. Their work queues, delegation, stances and autonomy map onto commands the AI issues at a decision interval.

### 6.6 Rendering

- The renderer reads the last two sim states and draws at `alpha` between them, so motion is smooth at any frame rate and a slow frame never changes game behaviour.
- The loop uses `requestAnimationFrame` with an accumulator that runs 0 to N sim steps per frame, capped (5 steps of catch-up; beyond that time is dropped rather than spiralling).
- Terrain and static objects are pre-rendered once into offscreen canvases, as today; only what moves is redrawn. Pixel ratio is capped at 2. Layers rebuild only when the island, camp, view size or backing scale changes.
- The painter reads state and draws it. It holds no game logic and changes no state.

### 6.7 Rules layer

Needs, items, recipes and costs, weather and seasons, animals and depletion, spoilage, traps, tools and wear, buildings, clothing, sites, the dog, predators, mood, dreams and omens, bonds and conduct, and companion decisions are reused as pure functions over the new state. Numbers are retuned for real time through the time constants (section 12), then by play. Rules are ported before they are changed.

### 6.8 Director (story layer)

- Runs rarely, capped at 2 calls per in-game day: one scheduled call at dawn (its beats cover the whole day, dusk included) and one reserved for the first big event of the day (a death, a first discovery, a ship sighting). Later big events that day use the fallback table. An unused event call does not carry over.
- One call returns a small structured batch of beats (what, trigger, game time) plus optional narration. The game validates every beat against a schema and the rules (unknown items, impossible triggers and out-of-range numbers are dropped) and schedules them on its own clock.
- A built-in fallback table covers a late, missing or failed call. The game is fully playable with no key and no network; the director is an optional plugin behind one interface (`Director.plan(summary) -> Promise<BeatBatch>`). Keys and endpoints are configuration.
- Narration appears when it arrives and never holds anything up. The sim never awaits a promise.
- The summary sent to the AI is capped and built from state, as the old prompt builders do. The AI never sets numbers or outcomes; the engine does.

### 6.9 Saves

- A new versioned format. Old saves do not carry over (the state shape changes); the old game keeps reading its own saves.
- A save is the serialized state plus the seed and a format version. It doubles as a replay start point and, later, a network snapshot.
- Autosave serializes, then writes through the storage adapter off the hot path: every 30 s of real time and when the app is hidden.
- Loading an unknown or newer version fails safely with a message and never corrupts data.
- A write that stops reaching storage (a rejected write, or a backend that fell back to memory) shows a notice once, and another when writes work again.
- A save that parses but crashes the sim in its first steps is refused like an unreadable one: a fresh island with autosave off, the stored text untouched.
- New game keeps the run it replaces under a backup key (never replacing a backup that has more progress). Menu > Restore previous run swaps the two, so nothing is lost either way.

### 6.10 Platform and lifecycle

- Storage, audio, haptics and app lifecycle sit behind small adapter interfaces in `platform/`, with browser and Capacitor implementations. The sim and rules never touch them.
- In solo, when the app is hidden or the phone locks, the loop stops and the game is paused. On return no game time has passed.

## 7. Solo first, multiplayer later

This overhaul ships a solo game. It opens no sockets, runs no server and syncs no state. It keeps the shape multiplayer needs, because retrofitting that into a finished sim is far harder than designing for it:

1. All changes go through commands. Solo is one client talking to a local sim.
2. State is plain serializable data: the same data is the save, a replay and later a snapshot.
3. The sim is deterministic, fixed-step and seeded.
4. Entities and players have stable ids; there is no module-level mutable state and no wall-clock or `Math.random` in the sim.
5. A player is a slot, not the world.
6. The renderer and HUD read state and render it; they never reach into the sim's internals.
7. The director lives on the sim side and would run once per world on a server.
8. The sim runs in plain Node as well as the browser.

Planned for later: a long-running server (Vercel serverless cannot hold real-time connections; Railway or Render can), the network protocol, snapshots and client prediction, interest management, accounts and anti-cheat. Offline solo stays the baseline; multiplayer is an optional mode.

## 8. Port map

| Old area | Fate | Notes |
| --- | --- | --- |
| `engine/core` (clock, needs, weather, util) | Port (clock in Slice 1, needs in Slice 2, weather in Slice 3) | Per-tick rates rescaled through the time constants. Weather and seasons stay derived from seed and clock. |
| `engine/world` (tiles, gen, animals, depletion, sites, camp, ship, targets) | Port terrain and gen first (Slice 1), the rest in the slice that needs it | The same seed gives the same island, preserving old art and balance. |
| `engine/items`, `engine/data` | Port in Slice 2 | Items, recipes, tools, buildings, clothing, spoilage, traps, water, raft, fire. Data tables stay data. |
| `engine/character` | Port in Slices 2 and 3 | Health, mood, conditions, dreams, omens, skills. |
| `engine/actors` | Dog and predators in Slice 3; party in Slice 4 | Bond, conduct, queue, delegate, talk, voyage, extremes, rescue, death. |
| `engine/planning` | Replace the planner with timed actions and the director; port the plain-command parser where it still fits | The model router is ported in Slice 5. |
| `engine/run` | Replace | This is the turn-based loop being removed. Action effects are ported as timed actions; the plan-stepping machinery is not. |
| `engine/story` | Prompt building, memory and journal in Slice 5; HUD models from Slice 1 on | |
| `engine/save` | Replace with the new versioned format | Legacy migration code is not ported. |
| `view/iso/*` | Port to TypeScript in `render/`, adding interpolation | Same look; static-layer cache kept. |
| `view/ui/*`, CSS, `app/*` | Port progressively | HUD and sheets are reused as design and rewritten against the new state. |
| `tests/golden.*` | Stay with the old game | Replaced for the new game by deterministic replay tests. |
| All old paths | Untouched until cutover (Slice 6) | |

## 9. Quality targets

### 9.1 Smooth on phones

| Budget | Target |
| --- | --- |
| Frame rate | 60 fps on a mid-range Android phone |
| Sim step | about 10 ms or less per frame, worst case including catch-up steps |
| Render | about 6 ms or less per frame |
| Allocation in the steady-state loop | bounded: retained heap growth stays under 5 MB over 60 s of play (checked in CI). Entity lookups use a derived kind and grid index (`sim/spatial.ts`), not saved. State stays plain JSON, so there are no typed arrays or pooled entities; A* buffers are plain arrays on the actor's resumable search, allocated per search. |
| HUD DOM updates | a few times a second, never per frame |

- Fixed timestep with interpolation: a slow frame never changes game behaviour.
- A performance gate in CI (from Slice 1) runs a scripted scenario in throttled headless Chrome and fails the PR when frame times exceed the budget (specification in section 12.9). Throttled Chrome is an approximation, so a real-phone check backs it up.
- A steady-state allocation check bounds heap growth over a long run. It measures retained heap, not zero allocation. Typed arrays and entity pooling were dropped from the design (#254): state has to round-trip through JSON for saves, hashing and the resumable path search (6.2, 12.7), and measured sim step time (p95 about 1 ms) and heap growth (under 1 MB per minute) leave no problem to solve. Revisit if a larger world or a server tick shows one.

### 9.2 No reliance on the deployment

- Self-contained: everything bundled, paths relative. Fonts are bundled (the current game loads them from Google Fonts, which would break offline).
- Fully playable offline; the director is optional (6.8).
- The output is a static bundle with no server, so wrapping it with Capacitor is packaging only. A Capacitor build in Slice 1 proves it.
- Nothing depends on Vercel, its serverless functions or its login protection.

### 9.3 Code quality

- Strict TypeScript across the new codebase, checked with `tsc --noEmit` in CI. No `any` or `@ts-ignore` without a stated reason.
- Strict module boundaries. Import-cycle and undefined-name checks are carried over to the new folder.
- Unit tests for every ported rule and a deterministic replay test for the sim.
- Small PRs (about 600 changed lines or fewer, excluding ported tests and generated files), merged when CI is green and the performance gate passes.

## 10. Slices

Each slice is a series of small branches and PRs. Only `main` deploys, so the new game is built in its own folder behind its own entry page while the current game stays playable.

### Slice 1. Foundation and sim core

Goal: a new game folder with a real toolchain and one island that can be walked around smoothly by tapping, at 60 fps on a phone, deterministic, with the APK path proven.

Contents:
- `next/` with `package.json`, strict `tsconfig`, Vite config, entry page, the folder layout from 6.1. CI runs `npm ci`, `tsc --noEmit`, the new unit tests and the boundary test in addition to the old checks.
- Sim core: versioned state, seeded PRNG in state, fixed-step loop with capped accumulator, command queue, `moveTo`, events out.
- World: terrain and island generation ported (same seed, same island), passable and slow terrain.
- Grid pathfinding with smoothing, bounded per step, allocation-free in steady state.
- One actor (the hero) as a float position with speed and facing.
- Renderer: ported isometric painter with static-layer cache, interpolation, camera following the hero, tap-to-world mapping, pixel-ratio cap.
- Platform adapters (storage, audio, haptics, lifecycle) with browser implementations; bundled fonts.
- Performance gate and steady-state allocation test in CI.
- A Capacitor build of the bundle for Android.
- A headless replay test: run the sim from a seed and a command list for N seconds and assert the exact end state.

Acceptance:
- Tapping ground walks the hero there smoothly with no stagger; a new target mid-walk redirects at once.
- The old game at its old entry is untouched and passes all its checks.
- The frame budget (9.1) passes in CI.
- The same seed and commands give identical state hashes at different frame rates and across a save and reload.
- The boundary test shows `sim/` and `rules/` import nothing from DOM, render, UI or platform.
- The game runs with the network disabled.

Out of scope: needs, items, actions, weather, animals, companions, director.

### Slice 2. Timed actions and needs

Goal: chop, forage, drink, eat and light a campfire, with health, food, water, warmth and energy running continuously.

Contents:
- The timed action system (6.4) with progress, interruption and events.
- Ported rules: needs and rates (rescaled), health, items and first recipes, fire, water, food basics, spoilage, with their tests.
- Interact-by-tap on trees, water, berries and fire.
- HUD (HTML and CSS) showing needs, inventory, the current action with a progress ring, and a craft panel; menus and crafting open without stopping the world.
- Versioned save and load, autosave off the hot path.
- The phone HUD layout (12.15) and sleep (12.16).

Acceptance:
- No busy lock exists in `next/`.
- A new order mid-action interrupts it cleanly and emits an event.
- Needs drain and recover continuously; a long scripted replay survives or dies deterministically.
- Every ported rule has its old test ported and passing, plus a real-time test.
- The performance gate stays green.

Out of scope: weather, animals, buildings beyond the campfire, companions, director.

### Slice 3. World pressure

Goal: day and night, weather and seasons, predators that chase.

Contents: daylight and temperature curves; weather and seasons ported (derived from seed and clock); animals and depletion; traps; clothing, wetness and gear effects; night predators and the dog as chasing and fleeing entities; weather, season and animal rendering in the dynamic layer; the balance harness and calibration (12.3).

Acceptance:
- Weather and seasons match the old tables for the same seed and day (test).
- A healthy actor cannot be killed by predators in one night, as in the old game (test).
- The frame budget holds with weather overlays and animals on a phone-sized view.

Out of scope: companions, director.

### Slice 4. Companions in real time

Goal: autonomy, work queues, delegation and stances on the new loop.

Contents: companions as actors on the same movement and action code; a decision loop at an interval; ported stances, work queues, delegation, group delegation, followers lending a hand, bonds, conduct, mood effects, rationing and persuasion; party HUD strip and sheets.

Acceptance:
- Three actors act in parallel with no stagger and no lock.
- The old queue behaviour choices hold: urgent needs go first between jobs; a task under way is not interrupted; stance and split orders clear the queue.
- The frame budget holds with a full party.

Out of scope: director, multiplayer.

### Slice 5. Director

Goal: the story layer as a rare, non-blocking plugin.

Contents: beat schema, validation, scheduling on the game clock, fallback table, narration feed; the provider router (Claude, OpenAI, Gemini, local) behind the `Director` interface; story memory, journal and prompt builders; the per-day call cap.

Acceptance:
- With no key and no network the game plays fully on the fallback table.
- A provider call never blocks a frame (test with a deliberately slow fake provider).
- Malformed beats are dropped with an event (test).
- The call cap is enforced (test).
- Tests use fake providers only.

### Slice 6. Finish and cutover

Contents:
- Remaining parity ports, each with tests: tools and workbench, buildings, exploration sites, drying and curing, mood milestones, dreams and omens, raft and rescue endings.
- A parity checklist test that fails if any checklist item has no test.
- Save polish and guards for unknown and newer versions.
- A balance pass with the harness.
- A written cutover plan in `next/CUTOVER.md` (what changes, in what order, how to roll back).
- A draft PR removing the old run loop and now-dead old code. (Done: merged as the cutover, see `next/CUTOVER.md`.)

Parity checklist: needs and deprivation; weather and seasons; animals and depletion; items, recipes, tools and wear; buildings; clothing and wetness; spoilage and drying; traps; exploration sites; dog; night predators; mood, dreams, omens and milestones; party, bonds, conduct, stances, queues, delegation; story memory and journal; rescue and raft endings; character creation; mutiny; water purification; rationing; persuasion.

Cutover: the new game becomes the main entry when the user decides. Until then both exist. Old code is deleted after cutover is merged and stable. Permadeath with legacy is not part of the overhaul. (Executed 2026-12-17 on the user's decision: new game at root, old code deleted in the same PR, rollback = revert that PR.)

### Slice 7 (later, outside this overhaul). Multiplayer

Server, protocol, snapshots, prediction, interest management, and a Rust/WASM decision if player counts or world size call for it. It gets its own plan when the solo game is live.

## 11. Decisions on formerly open questions

| # | Question | Decision |
| --- | --- | --- |
| 11.1 | Pathfinding: grid with smoothing or navmesh | Grid A* with smoothing |
| 11.2 | Renderer: Canvas 2D or PixiJS | Canvas 2D; PixiJS if the throttled performance gate fails with the scene at hand |
| 11.3 | Art: code-drawn or sprite sheets | Code-drawn until the look is settled |
| 11.4 | New folder name | `next/` |
| 11.5 | Real length of a game day | 15 minutes (`DAY_SECONDS = 900`) |
| 11.6 | Autosave cadence | Every 30 s real time and when the app is hidden |
| 11.7 | Director cadence and cap | One call at dawn, one reserved for a big event; at most 2 calls per in-game day |
| 11.8 | Test runner | Node's built-in runner |
| 11.9 | Permadeath with legacy | Not carried over unless asked later |
| 11.10 | Multiplayer shape (later): small co-op or large persistent world | Undecided; decides TypeScript server versus Rust |
| 11.11 | Companions in multiplayer: AI or other players' characters | Undecided; the player-slot design allows either |
| 11.12 | Old art and tile art | All of it ported |
| 11.13 | Sleep | Normal speed while anyone is awake; faster when everyone sleeps (12.16) |
| 11.14 | Tapping a thing that supports several actions | A tap does the most obvious action; a long press shows the others |
| 11.15 | App hidden or phone locked | Solo pauses; a multiplayer server keeps running |

## 12. Concrete specs

Numbers are starting values kept in named constants (one `constants.ts` per system), unless marked fixed. Where the old game has the number, it is read from the old code and ported rather than retyped.

### 12.1 Time

- `STEP_HZ = 20` and `STEP_MS = 50` (fixed).
- `DAY_SECONDS = 900` and `STEPS_PER_DAY = 18000` (fixed).
- The old game has 24 ticks a day and one old tick is one game hour. One game hour is 37.5 real seconds, so `STEPS_PER_OLD_TICK = 750`.
- Daylight and night hours per season come from the old tables (night falls at 17:00 summer, 14:00 winter, 16:00 spring, 15:00 autumn; dusk and dawn ramps about three hours), ported from `engine/core/clock.js` and `engine/core/weather.js`.

### 12.2 Rescaling rates

- Anything the old code expresses per tick as a game-hour rate (need drain, regrowth, spoilage life, fire burn time, wetness, weather change, conditions) converts as `perStep = perTick / STEPS_PER_OLD_TICK`, and durations in steps as `ticks * STEPS_PER_OLD_TICK`. This lives in one module (`rules/time-scale.ts`) with tests.
- Action durations (how long an actor spends working) are set for the new game (12.3, 12.5).

### 12.3 Economy and balance harness

Sleep, actions and every other task are tuned for the new game. The old numbers are a starting point, not a target, and the old game is not used as a balance baseline.

1. Every action has its own duration. Durations, yields, costs, need rates and regrowth are named constants and can each be changed.
2. Skill and condition scaling keep the old formulas.
3. Scarcity comes from depletion and regrowth, walking time and action time.
4. Starting targets, checked from Slice 3 by headless bots on 50 fixed seeds and adjustable by the owner: an idle bot dies on day 2 to 4; a reference bot (satisfies the lowest need, otherwise gathers wood and forages) survives to day 7 on at least 70% of seeds; that bot spends 40% to 70% of waking time on keeping itself alive, which leaves time to build and explore.
5. The bots are tests and tools under `next/tools/` and `next/tests/`, not features.

### 12.4 Movement

- Hero walk speed 2.0 tiles per second; companion 1.9. Terrain speed multipliers (swamp, hills, sand) are ported from the old tile data.
- Arrival tolerance 0.1 tile; interact reach 0.9 tile.
- Passability is ported from the old `engine/world/tiles.js` and `gen.js`.
- No collision between actors in Slices 1 to 4.
- Pathfinding budget: at most 2,000 node expansions per sim step; longer searches continue on the next step. A path is recomputed only when the target or the blocking tiles change.

### 12.5 Action durations

Real seconds at base skill, tuned from the starting values (3/6/9/12/18) to the 12.3 targets and confirmed by the owner's phone play-test on 2026-12-17. The old tick costs are listed for reference only.

| Action | Old ticks | Seconds |
| --- | --- | --- |
| drink, eat, stoke, fill | 1 | 7 |
| forage, gather stones, dig, boil, cook | 2 | 20 |
| chop, fish, light fire | 3 | 26 |
| hunt | 4 | 36 |
| build a shelter | 6 | 52 |

Sleep has no fixed duration (12.16).

### 12.6 Camera and rendering

The old zoom and follow logic (`zoomFor`, `frame`, `toWorld`, `clampZoom`, `clampCam`, `panBy`, `zoomAt`, `pinchCam`, `wheelFactor`, `isTap`) is ported as pure functions with their tests. Backing resolution is capped at 2x. Offscreen static layers are one per diagonal band, as in the old painter. The tap versus drag threshold follows the old `isTap`.

### 12.7 State skeleton (a guide; names may change, the properties hold)

```ts
export interface SimState {
  version: 1;
  seed: number;
  rng: number;              // PRNG state, uint32
  step: number;             // steps since the start
  world: WorldState;        // terrain codes, per-tile stocks
  players: PlayerState[];   // slots; one today
  actors: ActorState[];     // hero first; later companions
  entities: EntityState[];  // trees, items on the ground, animals, fires
  nextId: number;           // id counter, part of state
}
```

Properties: plain data only, versioned, every thing has an id, no functions, no `Map` or `Set`, no cycles, JSON round-trips to an identical state.

### 12.8 State hash and determinism test

`hashState(state)` serializes to JSON with object keys sorted recursively, then runs FNV-1a 32-bit over the UTF-16 code units. The determinism test runs the same seed and command list (a) on a steady frame schedule, (b) on an irregular one with long and short frames, and (c) with a save and reload in the middle, and checks the three final hashes are equal.

### 12.9 Performance gate

- `playwright-core` (dev dependency, pinned) drives system Chrome, headless. Viewport 390 by 844, device scale factor 2, CPU throttled 4x through the Chrome DevTools Protocol (`Emulation.setCPUThrottlingRate`).
- A scripted scenario selected by URL (`?scenario=walk`, later `?scenario=full-camp`) runs 60 seconds after a 3 second warm-up and records `requestAnimationFrame` deltas and per-step sim time.
- Pass criteria: frame time p95 at most 16.7 ms, p99 at most 33 ms, no frame above 100 ms, sim step p95 at most 10 ms.
- Allocation check: force a garbage collection, run 60 seconds of game time, force again; retained heap growth stays under 5 MB.
- Budgets live in one config file. The scenario list grows with the slices (weather and animals in Slice 3, companions in Slice 4).

### 12.10 Preview deployment

Only `main` deploys and the repo root has no build step, so serving the new game on a phone means extending the deploy without changing what the old site serves:

1. `vercel.json` and the current serving setup are read first.
2. The preferred approach is a build step that produces one static output containing the old files unchanged plus the new game's Vite build under `/next/`. A script assembles it and a test checks that every old file is present and byte-identical.
3. It ships in its own PR, with that proof and a rollback note (revert the PR).
4. The existing `ignoreCommand` behaviour is kept (skip builds for docs-only changes, same list as CI `paths-ignore`).
5. If the old site cannot be proven unaffected, the PR stays draft and the fallback is `npm run dev -- --host`, run locally.

### 12.11 Toolchain

- Node 22 and npm. Inside `next/`: `typescript`, `vite`, `playwright-core` (dev) and, from the Capacitor task, `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`. Exact versions pinned, taking the latest stable release at least 14 days old.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `isolatedModules`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `allowImportingTsExtensions`, `noEmit`.
- Tests run with Node's own runner on `.ts` files via type stripping (`--experimental-strip-types` if the Node version needs it). Code the tests import therefore avoids `enum`, `namespace` and constructor parameter properties, uses `import type`, and writes imports with the `.ts` extension.
- npm scripts in `next/package.json`: `dev`, `build`, `typecheck`, `test`, `perf`, `check` (typecheck, test and boundary).
- CI: the existing job `check` keeps its name and gains the `next/` steps, so the required check name does not change.
- Capacitor: app id `com.allocsys.plcgame`, web dir `dist`, Android only. The Capacitor config is committed; the generated `android/` folder is committed only if it is under 5 MB excluding build outputs, otherwise it is generated in CI.

### 12.12 Style and naming

Matches the old code: 2 spaces, double quotes, semicolons. Files kebab-case; types and interfaces PascalCase; functions and variables camelCase; constants UPPER_SNAKE. One system per file, about 400 lines at most. Commit messages are imperative and start with `next:`. No formatter dependency.

### 12.13 Fonts

The fonts loaded by the old `index.html` and `view/style.css` are bundled as assets (for example pinned `@fontsource` packages or font files with their licences), each with a real fallback stack. Nothing is fetched from a font CDN at run time.

### 12.14 Predators

Logical defaults, tuned after the plan is finished. They hunt only at night, from day 3, and the first at-risk night only shows tracks and a howl. Notice radius 6 tiles; chase speed 2.4 tiles per second (the hero walks at 2.0, so fire, shelter or company is the way out, not running); they give up beyond 10 tiles or after 15 s. A lit fire keeps them 3 tiles away. Shelter, torch, dog, company, raw food, terrain and weather change the risk as in `engine/actors/predators.js`, and damage is ported from it. A predator within the notice radius wakes sleepers.

### 12.15 Phone HUD layout

A redesign for portrait phones, not a port of the old HUD. The world fills the screen and the HUD sits on top of it.

- Top: day, clock and weather on one line, with a speed mark while time runs fast. Need bars sit below it, compact, with a warning state.
- Left edge: party strip (from Slice 4).
- Above the bottom bar: the current action with its progress ring and a stop button; short messages appear here too.
- Bottom bar, within thumb reach: Bag, Craft, Party, Journal, Menu.
- Sheets slide up from the bottom, cover at most 55% of the height and close with a swipe, so the world stays visible and running.
- Touch targets are at least 44 px, safe-area insets are respected, and nothing relies on hover. Landscape comes later.

### 12.16 Sleep

While any character is awake, time is normal. When every living character is asleep (all players' characters and companions), time runs at `SLEEP_TIME_SCALE = 8`, so 8 game hours take about 37 s. Needs, weather, fire and predators follow the same clock. An actor sleeps until rested, woken by danger or critical need, or given an order; one awake actor returns time to normal. Speed-up means more sim steps per real second, never longer steps, so the sim stays deterministic. The catch-up cap in 6.6 scales with it, and the performance gate includes a sleeping scenario.

## 13. Task board

### Slice 1

- S1-T1 Toolchain skeleton in `next/` (package.json, tsconfig, Vite, scripts, placeholder entry page, folder layout), CI steps added to the `check` job.
- S1-T2 Sim core: constants, state skeleton, seeded PRNG in state, `hashState`, fixed-step loop with capped accumulator, command queue, events out; determinism test using a trivial command.
- S1-T3 World: terrain codes, island generation and passability ported. Test: for 20 fixed seeds the new map equals the old engine's map.
- S1-T4 Pathfinding, steering and `moveTo` with the budget in 12.4.
- S1-T5 Boundary, import-cycle and undefined-name checks for `next/`.
- S1-T6 Renderer port with interpolation, static-layer cache, camera functions and tap-to-world mapping.
- S1-T7 App wiring: `requestAnimationFrame` loop, input, lifecycle (hidden pauses, show resumes), tap-to-move.
- S1-T8 Platform adapters and bundled fonts (12.13).
- S1-T9 Performance gate and allocation check (12.9).
- S1-T10 Capacitor build (12.11).
- S1-T11 Preview deployment (12.10), as its own PR.

### Slice 2

- S2-T1 `rules/time-scale.ts` (12.2) with tests and the action duration table (12.3, 12.5).
- S2-T2 Timed action system.
- S2-T3 Needs and health ported with tests, rescaled.
- S2-T4 Items, recipes, fire, water, food basics and spoilage ported with tests.
- S2-T5 Entities and interact-by-tap (trees, water, berries, fire, items on the ground): a tap does the most obvious action, a long press lists the others.
- S2-T6 Phone HUD to the layout in 12.15 (needs, inventory, current action with progress ring, craft panel).
- S2-T7 Versioned save, load and autosave.
- S2-T8 Sleep and the all-asleep speed-up (12.16).

### Slice 3

- S3-T1 Daylight, temperature, weather and seasons ported with equality tests against the old tables.
- S3-T2 Animals and depletion ported.
- S3-T3 Traps, clothing, wetness and gear effects ported.
- S3-T4 Night predators and the dog as chasing and fleeing entities, with the one-night guarantee tested.
- S3-T5 Weather, season and animal rendering in the dynamic layer; performance scenarios extended.
- S3-T6 Balance harness, reference and idle bots, and tuning to the targets (12.3).

### Slice 4

- S4-T1 Companions as actors on the same movement and action code, acting in parallel.
- S4-T2 Companion decision loop, stances, work queues, delegation, group delegation, followers lending a hand and autonomy.
- S4-T3 Bonds, conduct, mood effects, rationing and persuasion.
- S4-T4 Party HUD strip and sheets.
- S4-T5 Full-party performance scenario.

### Slice 5

- S5-T1 `Director` interface, beat schema, validation and scheduler on the game clock.
- S5-T2 Fallback table and narration feed.
- S5-T3 Provider router (Claude, OpenAI, Gemini, local) behind the interface, tested with fakes.
- S5-T4 Story memory, journal and prompt builders with summary caps.
- S5-T5 Call cap per in-game day, slow-provider test and malformed-output test.

### Slice 6

- S6-T1 Remaining parity ports with tests: tools and workbench, buildings, exploration sites, drying and curing, mood milestones, dreams and omens, raft and rescue endings.
- S6-T2 Parity checklist test.
- S6-T3 Save polish and version guards.
- S6-T4 Balance pass with the harness.
- S6-T5 `next/CUTOVER.md`.
- S6-T6 Draft PR removing the old run loop and dead old code.

## 14. Costs and risks

- Many PRs over a long stretch.
- Old saves do not carry over: the state shape changes.
- The old golden tests are replaced for the new game; rule-level tests are ported.
- Every tuned number needs retuning for real time; expect a long retuning pass in Slice 6.
- Phone performance with a loop that never pauses.
- About 80 comments in the old code still cite the old plan ("plan.md R5" and similar); they go away as the old code is removed.
- Moving about 200 JavaScript files to TypeScript, file by file as slices need them rather than in bulk.
- A build step and dev dependencies appear for the first time. CI gets slower and the lockfile has to stay current.
- Designing for multiplayer without building it risks over-engineering; only the cheap boundaries (commands, plain-data state, determinism, player slots) are paid for now.
- A save format that doubles as a snapshot has to be versioned from day one.
- Extending the deploy to serve the new game touches the old site's pipeline; section 12.10 limits that risk.
