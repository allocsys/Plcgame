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

## Why it staggers today

The engine is turn based. An action is a plan of steps; playback animates one step, waits, then runs the next, behind a busy lock. That step-then-wait rhythm is the stagger. The rules underneath (needs, crafting, weather, bonds, companions) are plain data and well tested, and they carry over.

## Target architecture

- **Fixed-timestep simulation**, about 20 steps a second, with entities at floating-point positions. Seeded randomness, so the sim stays deterministic and testable ("run N seconds of game time, check the outcome").
- **Timed actions.** Every action is a state with a duration (chop for 2 seconds) that can be interrupted by moving, by danger or by a new order. No busy lock.
- **Rendering interpolates** between simulation steps, so motion is smooth at any frame rate.
- **Movement.** A tap finds a path and the character steers along it. Tapping an object walks to it and then runs its action. Companions use the same movement and act in parallel; their work queues, delegation and stances map onto it directly.
- **Rules layer kept.** Needs, items, recipes and costs, weather, bonds and moods, companion decisions are reused, with rates and durations retuned for real time.
- **Director (story layer).** Runs rarely (for example at dawn and dusk, or on a big event). Returns a small structured batch of beats: what, trigger, time. The game validates and schedules them on its own clock. A built-in fallback table covers a late or failed call. Narration appears when it arrives and never holds anything up.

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
- The game stays plain HTML, JavaScript and Canvas so wrapping it with Capacitor is packaging only. Verified with a Capacitor build in Slice 1.
- Backgrounding: when the app is hidden or the phone locks, the loop stops; on return it fast-forwards a capped amount of time.

### Code quality

- Strict module boundaries: the sim is pure logic with no DOM.
- Type checking across the whole codebase with no runtime dependency.
- Keep the import-cycle and undefined-name checks.
- Unit tests for the rules and a deterministic replay test for the sim.
- No merge with a failed check or a failed performance gate.
- Development stays with no build step; a build is added only for packaging the APK.

## Delivery

Only `main` deploys, so the new game is built in its own folder behind its own entry page while the current game stays playable. Every slice is a normal branch and PR, merged when the check is green. Cutover happens when the new game reaches parity.

## Slices

1. **Sim core.** Loop, free movement, pathfinding, tap to move, smooth rendering on one island. Also: the performance gate in CI, bundled fonts, the adapter boundaries, and a Capacitor build to prove the APK path early.
2. **Timed actions and needs.** Chop, forage, drink, eat, campfire, with health, food, water, warmth and energy running continuously.
3. **World pressure.** Day and night, weather, predators that chase.
4. **Companions in real time.** Autonomy, work queues, delegation and stances on the new loop.
5. **Director.** Beat schema, validation, scheduling, fallback table, narration feed.
6. **Finish.** Saves, retuning every number by play, cutover, removal of the old run loop.

## Costs and risks

- Many PRs over a long stretch.
- Old saves will not carry over: the state shape changes.
- The golden tests are replaced; rule-level tests are ported.
- Every tuned number needs retuning for real time.
- Phone performance with a loop that never pauses (see Non-negotiables).
- About 80 code comments still cite the old plan ("plan.md R5" and similar); they are replaced as the old code is removed.

## Open questions

- Pathfinding approach on a continuous map (grid underneath with smooth steering, or a navmesh).
- How much of the old tile map and art carries over as is.
- Save format and how often to autosave without a pause.
- Director cadence and the cap on calls per in-game day.
