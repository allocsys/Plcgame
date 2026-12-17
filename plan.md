# Plan: real-time rewrite

Status: draft, written 2026-12-17. Edit freely; slices become todos once agreed.

## Goal

Turn the game into a continuous, real-time survival game in the spirit of Don't Starve, with fluid movement and actions and no stagger between steps. Keep the game logic and core mechanics. Keep the story layer, but as a director that makes few, large decisions.

## Decisions (from the user, 2026-12-17)

1. A full rewrite of the run loop, keeping the logic and core mechanics.
2. Free movement in a continuous world (not tile to tile).
3. No pause whatsoever. Menus and dialogue never stop the world.
4. Tap to move stays. Tapping the ground walks there; tapping a thing walks to it and acts on it.
5. The story layer stays, as a director of scenarios and events: fewer calls, bigger decisions. It never blocks the game.
6. Keep the isometric canvas look.
7. Perfect code that stays smooth on phones, with zero reliance on where the game is deployed: an APK comes later (user, 2026-12-17).
8. Use proper languages and tools for each job instead of plain JavaScript everywhere (user, 2026-12-17). Read as: TypeScript in strict mode for all game code, a real build tool, and the right layer for each kind of graphics. See Languages and tools.
9. Overhaul first and keep it solo for now, but leave room for multiplayer later (user, 2026-12-17). No networking is built in this overhaul; the architecture just must not block it. See Solo first, multiplayer later.

## Why it staggers today

The engine is turn based. An action is a plan of steps; playback animates one step, waits, then runs the next, behind a busy lock. That step-then-wait rhythm is the stagger. The rules underneath (needs, crafting, weather, bonds, companions) are plain data and well tested, and they carry over.

## Target architecture

- **Fixed-timestep simulation**, about 20 steps a second, with entities at floating-point positions. Seeded randomness, so the sim stays deterministic and testable ("run N seconds of game time, check the outcome").
- **Timed actions.** Every action is a state with a duration (chop for 2 seconds) that can be interrupted by moving, by danger or by a new order. No busy lock.
- **Rendering interpolates** between simulation steps, so motion is smooth at any frame rate.
- **Movement.** A tap finds a path and the character steers along it. Tapping an object walks to it and then runs its action. Companions use the same movement and act in parallel; their work queues, delegation and stances map onto it directly.
- **Rules layer kept.** Needs, items, recipes and costs, weather, bonds and moods, companion decisions are reused, with rates and durations retuned for real time.
- **Director (story layer).** Runs rarely (for example at dawn and dusk, or on a big event). Returns a small structured batch of beats: what, trigger, time. The game validates and schedules them on its own clock. A built-in fallback table covers a late or failed call. Narration appears when it arrives and never holds anything up.

## Languages and tools

Checked against the repo on main (2026-12-17): the world is already drawn on a Canvas 2D context by an isometric painter (`view/iso/`, with a cached static layer); only the HUD, sheets, dialogue and menus are HTML and CSS. The code is plain JavaScript with no package.json, no types and no build step. So the change is the language and the tooling, not a move off the DOM.

| Layer | Choice | Why |
| --- | --- | --- |
| Sim, rules, director, saves | TypeScript, strict | Pure logic with no DOM; the compiler catches the state-shape and unit mistakes a real-time rewrite will otherwise hit. |
| World rendering | Canvas 2D, isometric, offscreen static layer | Already in place and fast enough for one island. Moves to WebGL through PixiJS only if the performance gate fails (see Open questions). |
| HUD, sheets, dialogue, menus | HTML and CSS (TypeScript for the logic) | Best for text, layout and accessibility; updated a few times a second. |
| Art assets | Made in dedicated tools (Aseprite or Pixel Studio for pixels, Inkscape or Figma for vectors), exported as PNG sprite sheets or SVG | Code draws art; it does not stand in for it. Today the figures and objects are drawn in code. |
| Build and dev | Vite plus `tsc --noEmit` | Hot reload in development; one bundle with bundled fonts and relative paths for packaging. |
| Tests | Node's test runner running the TypeScript tests directly (type stripping or tsx), unchanged in spirit | Keeps the fast, dependency-light test loop and the deterministic sim replay. |
| App shell | Capacitor, wrapping the Vite build | APK and iOS from the same code. |

Rules for the move: the sim and rules layers never import the DOM or the renderer (the existing boundary test is kept and extended); dependencies are few, pinned and dev-only except the renderer and Capacitor; the old JavaScript keeps running until cutover and is not converted in place.

Rust is not used now. The sim is a handful of entities on one island, and phone frame time is dominated by drawing, which Canvas does in the browser whatever the language. Rust compiled to WASM is the documented escalation if the performance gate or a much bigger world shows the sim itself is the bottleneck (pathfinding on a large map, hundreds of active entities, or a busy multiplayer server tick). Keeping the sim pure, data-only and free of DOM access means a hot piece can be swapped for WASM later without touching the rest. Don't Starve follows the same split: a fast engine underneath and the gameplay rules in a scripting layer.

## Solo first, multiplayer later

This overhaul ships a solo game. Nothing in it opens a socket, runs a server or syncs state. What it does is keep the shape that multiplayer needs, because retrofitting it into a finished sim is far harder than designing for it.

Design rules, checked in PRs:

- **All changes go through commands.** The player and companions send commands (move here, chop that, craft this) and the sim applies them. Nothing in the UI or renderer edits sim state directly. Solo is then the same thing as one client talking to a local sim.
- **State is plain serializable data**: no functions, class instances or DOM references. The same data is the save file, a replay and, later, a network snapshot.
- **Deterministic, fixed-step, seeded.** Same seed and same command stream give the same result. This is also what makes tests, replays and later client prediction possible.
- **Stable ids and no hidden globals.** Every entity and player has an id; no module-level mutable state; no direct reads of wall-clock time or `Math.random` in the sim.
- **A player is a slot, not the world.** The sim holds a list of players (one today), each with an owned character and its own companions and queues. No code assumes there is only one player character.
- **The renderer and HUD read state and render it**; they never reach into the sim's internals. A remote client could drive them from snapshots unchanged.
- **The director is a plugin on the sim's side.** It reads state and emits scheduled beats. In multiplayer it runs once per world on the server, not per client.
- **The sim runs in plain Node as well as the browser**, so it can later run on a server unchanged. This is already required for tests.

Out of scope now, planned for later: the server (a long-running Node or Bun process; Vercel serverless can't hold real-time connections, and Railway or Render can), the network protocol, snapshots and client prediction, interest management, accounts, and anti-cheat. Offline solo stays the baseline and multiplayer an optional mode, which fits the no-reliance-on-deployment rule.

## Non-negotiables

Each rule is measurable and is checked in a PR, not left as an intention.

### Smooth on phones

| Budget | Target |
| --- | --- |
| Frame rate | 60 fps on a mid-range Android phone |
| Sim step | about 10 ms or less per frame |
| Render | about 6 ms or less per frame |
| Allocation in the steady-state loop | none (pooled entities, typed arrays, spatial hash for nearby queries) |
| HUD DOM updates | a few times a second, never per frame |

- Fixed timestep with interpolation: a slow frame never changes game behaviour.
- Terrain is drawn once into an offscreen canvas; only what moves is redrawn. The pixel ratio is capped.
- Performance gate in CI: headless Chrome with the CPU throttled; a PR fails if frame times go over budget. A real-phone check backs it up, because throttled Chrome is only an approximation.

### No reliance on the deployment

- Self-contained: everything is bundled and paths are relative. Fonts are bundled too (the current game loads them from Google Fonts, which would break offline).
- Fully playable offline. The director is an optional plugin behind one interface; the built-in fallback table is the baseline game. An API key or endpoint is configuration, never hard-coded.
- Platform adapters for storage, audio, haptics and the app lifecycle. The sim never touches the DOM or the browser, so it runs in plain Node for tests.
- Nothing depends on Vercel, its serverless functions or its login protection.
- The output is a static bundle (HTML, JavaScript, CSS, assets) with no server, so wrapping it with Capacitor is packaging only. Verified with a Capacitor build in Slice 1.
- Backgrounding: when the app is hidden or the phone locks, the loop stops; on return it fast-forwards a capped amount of time.

### Code quality

- Strict module boundaries: the sim is pure logic with no DOM.
- TypeScript in strict mode across the new codebase, checked with `tsc --noEmit` in CI. No `any` without a comment saying why.
- Keep the import-cycle and undefined-name checks.
- Unit tests for the rules and a deterministic replay test for the sim.
- No merge with a failed check or a failed performance gate.
- Vite for development and the bundle. The check stays fast: type check, unit tests, the boundary test and the performance gate.

## Delivery

Only `main` deploys, so the new game is built in its own folder behind its own entry page while the current game stays playable. Every slice is a normal branch and PR, merged when the check is green. Cutover happens when the new game reaches parity.

## Slices

1. **Foundation and sim core.** Toolchain first (package.json, strict TypeScript, Vite, CI running type check and tests, the new game in its own folder). Then loop, free movement, pathfinding, tap to move, smooth rendering on one island. Also: the performance gate in CI, bundled fonts, the adapter boundaries, and a Capacitor build to prove the APK path early. The command and serializable-state boundaries from Solo first, multiplayer later are set up here, with a test that runs the sim headless from a command list and compares the end state.
2. **Timed actions and needs.** Chop, forage, drink, eat, campfire, with health, food, water, warmth and energy running continuously.
3. **World pressure.** Day and night, weather, predators that chase.
4. **Companions in real time.** Autonomy, work queues, delegation and stances on the new loop.
5. **Director.** Beat schema, validation, scheduling, fallback table, narration feed.
6. **Finish.** Saves, retuning every number by play, cutover, removal of the old run loop.
7. **Later, outside this overhaul: multiplayer.** Server, protocol, snapshots, prediction, and a decision on Rust/WASM if player counts or world size call for it. Gets its own plan when the solo game is live.

## Costs and risks

- Many PRs over a long stretch.
- Old saves will not carry over: the state shape changes.
- The golden tests are replaced; rule-level tests are ported.
- Every tuned number needs retuning for real time.
- Phone performance with a loop that never pauses (see Non-negotiables).
- Designing for multiplayer without building it risks over-engineering. The rule is to pay only for the cheap boundaries (commands, plain-data state, determinism, player slots) and defer everything else.
- A save format that doubles as a snapshot has to be versioned from day one, or old saves break on every change.
- Moving about 200 JavaScript files to TypeScript: the rules layer is ported file by file as its slice needs it, with its tests; it is not a bulk conversion.
- A build step and dev dependencies appear for the first time. CI gets slower and the lockfile must be kept current.
- About 80 code comments still cite the old plan ("plan.md R5" and similar); they are replaced as the old code is removed.

## Open questions

- Pathfinding approach on a continuous map (grid underneath with smooth steering, or a navmesh).
- Renderer: stay on Canvas 2D, or adopt PixiJS (WebGL) from Slice 1. Default is Canvas 2D; switch if the throttled performance gate shows the island with companions, animals and weather cannot hold 60 fps.
- Art: keep the figures and objects drawn in code, or redraw them as sprite sheets once the look is settled.
- Whether the test runner stays Node's own or moves to Vitest once the toolchain exists.
- Multiplayer shape, decided later: co-op for a few players or a large persistent world with server resets. This decides whether a TypeScript server is enough or Rust is worth it.
- Whether companions stay AI-controlled in multiplayer or become other players' characters; the player-slot design should allow either.
- How much of the old tile map and art carries over as is.
- Save format and how often to autosave without a pause.
- Director cadence and the cap on calls per in-game day.
