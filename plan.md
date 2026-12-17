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

## Why it staggers today

The engine is turn based. An action is a plan of steps; playback animates one step, waits, then runs the next, behind a busy lock. That step-then-wait rhythm is the stagger. The rules underneath (needs, crafting, weather, bonds, companions) are plain data and well tested, and they carry over.

## Target architecture

- **Fixed-timestep simulation**, about 20 steps a second, with entities at floating-point positions. Seeded randomness, so the sim stays deterministic and testable ("run N seconds of game time, check the outcome").
- **Timed actions.** Every action is a state with a duration (chop for 2 seconds) that can be interrupted by moving, by danger or by a new order. No busy lock.
- **Rendering interpolates** between simulation steps, so motion is smooth at any frame rate.
- **Movement.** A tap finds a path and the character steers along it. Tapping an object walks to it and then runs its action. Companions use the same movement and act in parallel; their work queues, delegation and stances map onto it directly.
- **Rules layer kept.** Needs, items, recipes and costs, weather, bonds and moods, companion decisions are reused, with rates and durations retuned for real time.
- **Director (story layer).** Runs rarely (for example at dawn and dusk, or on a big event). Returns a small structured batch of beats: what, trigger, time. The game validates and schedules them on its own clock. A built-in fallback table covers a late or failed call. Narration appears when it arrives and never holds anything up.

## Delivery

Only `main` deploys, so the new game is built in its own folder behind its own entry page while the current game stays playable. Every slice is a normal branch and PR, merged when the check is green. Cutover happens when the new game reaches parity.

## Slices

1. **Sim core.** Loop, free movement, pathfinding, tap to move, smooth rendering on one island. Check phone performance early.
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
- Phone performance with a loop that never pauses.
- About 80 code comments still cite the old plan ("plan.md R5" and similar); they are replaced as the old code is removed.

## Open questions

- Pathfinding approach on a continuous map (grid underneath with smooth steering, or a navmesh).
- How much of the old tile map and art carries over as is.
- Save format and how often to autosave without a pause.
- Director cadence and the cap on calls per in-game day.
