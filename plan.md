# Plan: real-time overhaul

Status: draft v3, 2026-12-17. Owner: the user. Executors: Claude and waley (Muse, Meta). This file is the single source of truth for the overhaul. If something here conflicts with your own idea of what is better, follow this file and raise the idea in your report; do not act on it.

## 0. How to read and use this document

1. Read it fully before touching anything. Sections 1 to 3 are rules, facts and the goal. Sections 4 to 10 are decisions, design and measurable limits. Section 11 is the list of mistakes to avoid. Section 12 is the work, slice by slice. Section 13 is open questions with defaults, and section 14 is risks.
2. Words are used strictly:
   - **MUST / MUST NOT**: a rule. Breaking it means the PR is wrong, even if it works.
   - **SHOULD**: the default. Deviate only with a stated reason in the PR description.
   - **Default (open)**: a decision the user has not made yet. Use the default, mark it in your report, and make it easy to change. Do not stall waiting.
   - **Starting value**: a number that is a guess and will be retuned by play. Put it in one named constant, never inline.
3. Work in **slices** (section 12). One slice is several small PRs, not one giant one. Do not start a slice before the previous one is merged and its acceptance list is ticked.
4. If anything in a task is ambiguous in a way that changes the architecture, the save format, a public interface or a locked decision, **stop and ask the user one short question**. If it is only a detail, take the default, note it, and continue.
5. Never claim something works unless you ran the check that proves it, and say which check. "Should work" is not a report.

## 1. Rules of engagement (from the user; follow always)

These come from the user and override everything else, including this plan's convenience.

1. **Branches and PRs only.** Never push to `main`. Open a PR from a branch. Merge when the GitHub check named `check` is green. Only `main` deploys on Vercel; there are no preview deploys.
2. **Doc-only changes** (`*.md`, `LICENSE`, `.gitignore`) skip CI and Vercel builds by design. They still go through a branch and a PR.
3. **A todo is done only after the work is pushed** to GitHub and you have verified it on the branch (read the file or the commit back). Not before.
4. **Checkpoint holds only dynamic session state**: rules, current status, open issues, next steps. No static or reference information (that belongs in this file). Update the checkpoint at the end of every working session.
5. **Batch LLM work** into the normal turn call. Do not add extra LLM calls. The story layer is expensive; the new director makes few, large calls (section 7.8).
6. **The deployed site is login-protected by the user's choice.** Never make it public, never remove the protection, never add anything that depends on it.
7. **Check before you start**: list remote branches and open PRs first. The user also works with other agents (including waley); do not duplicate or collide. If a branch or PR already covers your task, say so and stop.
8. **Phone first.** The user plays on a phone. Headless Chrome is a check, not a verdict. At the end of each slice, say plainly "checked in headless Chrome only; needs a phone verdict" until the user has seen it on a phone.
9. **No new features that were not asked for.** No refactors of the old game. No cleanups outside the slice. No "while I was there".

## 2. Facts about the repo today (verified 2026-12-17)

Do not rely on memory for anything else; read the file.

- Plain JavaScript ES modules. No `package.json`, no lockfile, no build step, no dependencies, no types. Node 22 in CI.
- CI (`.github/workflows/ci.yml`) runs two things on PRs and pushes to `main`: `node scripts/check.mjs` (syntax, import graph and cycle check) and `node --test "tests/**/*.test.mjs"`. Doc-only changes are skipped.
- Layers, kept apart by `tests/boundary.test.mjs`: `engine/` (rules, no screen, sound or storage), `view/` (draws and plays), `app/` (wires them; entered from the 3-line `game.js`; `index.html` loads one module script).
- The world is already drawn on a **Canvas 2D** context by an isometric painter in `view/iso/` (`iso.js` math, `isoview.js` facade, then `terrain`, `objects`, `water`, `footprints`, `figures`, `animals`, `overlays`, `weather`, `scene`). It already caches the static picture into offscreen layers and repaints only dynamic things. Only the HUD, panels, dialogs and the map input are HTML and CSS (`view/ui/`, `view/style.css`).
- The engine is **turn based**. An action is a plan of steps; `engine/run/` executes it tick by tick and returns a timeline; `view/ui/playback.js` animates that timeline one step at a time with a busy lock. That step-wait-step rhythm is the stagger.
- The rules are plain data and logic and are heavily tested: needs, weather, seasons, animals, depletion, items, recipes, tools, buildings, clothing, spoilage, traps, sites, dog, night predators, mood, dreams and omens, party (companions, bonds, conduct, stances, queues, delegation), saves (`SAVE_V` 8). `tests/golden.test.mjs` hashes whole-game behaviour of the OLD loop.
- The story layer is bring-your-own-key (Claude, OpenAI, Gemini or a local server). The game starts and plays without a key; the key is only for free-form text and the narration.
- The old game is in production use. It MUST keep working, unmodified in behaviour, until the new game reaches parity and the user approves cutover.

## 3. Goal

A continuous, real-time survival game in the spirit of Don't Starve: fluid movement and actions, no stagger between steps, no pause. Keep the game logic and core mechanics. Keep the story layer, but as a **director** that makes few, large decisions and never blocks the game. Perfectly smooth on phones, playable offline, packaged as an APK later. Solo first, shaped so multiplayer can be added later without rewriting the sim.

## 4. Locked decisions (do not reopen; raise concerns in your report only)

1. A full rewrite of the run loop, keeping the logic and core mechanics.
2. Free movement in a continuous world (not tile to tile).
3. **No pause whatsoever.** Menus, inventory, crafting and dialogue never stop the world. (Safety valve: the app lifecycle may stop the loop when the app is hidden; see 7.10. That is not a pause feature.)
4. Tap to move stays. Tapping ground walks there; tapping a thing walks to it and acts on it.
5. The story layer stays, as a director of scenarios and events: fewer calls, bigger decisions. It never blocks the game.
6. Keep the isometric canvas look.
7. Smooth on phones, with zero reliance on where the game is deployed. An APK comes later.
8. Proper languages and tools: strict TypeScript, Vite, Canvas 2D for the world, HTML and CSS for the HUD, art made in dedicated tools (section 6).
9. Overhaul first, **solo for now**, with room for multiplayer later (section 8). No networking code in this overhaul.

## 5. Why it staggers today (so you know what to remove)

The engine plans an action as a list of steps, plays one step, waits for the animation, then runs the next, behind a busy lock. The root cause is not speed; it is that **time advances only when the player acts, in whole steps**. The fix is that time always advances in small fixed steps and actions are states that take time. Do not "speed up" the old playback; it is being replaced, not tuned.

## 6. Languages and tools

| Layer | Choice | Reason |
| --- | --- | --- |
| Sim, rules, director, saves | TypeScript, `strict: true` | Pure logic with no DOM. The compiler catches state-shape and unit mistakes a real-time rewrite otherwise hits. |
| World rendering | Canvas 2D, isometric, offscreen static layer (as today) | Already in place and fast. Switch to PixiJS (WebGL) only if the performance gate fails (open question 13.2). |
| HUD, sheets, dialogue, menus | HTML and CSS, logic in TypeScript | Best for text, layout and accessibility. Updated a few times a second. |
| Art | Made in Aseprite or Pixel Studio (pixels), Inkscape or Figma (vectors); exported as PNG sprite sheets or SVG | Code draws art; it does not stand in for it. Today figures and objects are drawn in code. Default (open): keep code-drawn art until the look is settled. |
| Build and dev | Vite, plus `tsc --noEmit` | Hot reload in dev; one bundle with bundled fonts and relative paths for packaging. |
| Tests | Node's built-in test runner running TypeScript (type stripping or `tsx`) | Keeps the fast, light test loop and the deterministic sim replay. Default (open): do not adopt Vitest yet. |
| App shell | Capacitor wrapping the Vite build | APK and iOS from one codebase. |
| Server (later) | Node or Bun, running the same sim | One codebase on client and server. Out of scope now. |

Rules for the move:

- The sim and rules layers MUST NOT import the DOM, the renderer, `window`, `document`, `localStorage`, `fetch`, `performance.now` or `Date.now`. A test enforces it (extend `tests/boundary.test.mjs` in the new folder, do not weaken the old one).
- Dependencies: few, pinned to exact versions, dev-only except the renderer (if PixiJS is adopted) and Capacitor. Adding any dependency needs a one-line reason in the PR. No dependency for things a few lines do.
- The old JavaScript keeps running until cutover and is **not converted in place**. Rules are ported file by file into the new folder as their slice needs them, with their tests (section 9).
- **Rust is not used now.** The sim is a few dozen entities on one island; phone frame time is dominated by drawing, which Canvas does whatever the language. Rust compiled to WASM is the documented escalation if the performance gate or a much bigger world shows the sim itself is the bottleneck (large-map pathfinding, hundreds of active entities, a busy multiplayer server tick). Keeping the sim pure and data-only means a hot piece can be swapped for WASM later without touching the rest. Do not introduce Rust or WASM without the user's say-so.

## 7. Target architecture

### 7.1 Folder layout (default, open)

The new game lives in its own folder with its own entry page; the old game stays playable at its current entry.

```
next/                     (default name; the user may rename)
  index.html              new entry page
  package.json            the toolchain lives inside next/ (see the note below)
  src/
    sim/                  pure logic, no DOM: state, step, commands, systems, rng
    rules/                ported rules as data and pure functions (needs, items, recipes, weather...)
    director/             story beats: schema, validate, schedule, fallback table
    render/               canvas painter, camera, interpolation
    ui/                   HUD and panels (HTML/CSS + TS)
    platform/             adapters: storage, audio, haptics, lifecycle (browser and Capacitor)
    app/                  wires everything; the only place that knows about all layers
  tests/                  mirrors src/
```

Note on `package.json`: the repo has none today and CI assumes none. Slice 1 adds the toolchain inside `next/` and updates the workflow to `npm ci` there and run the new checks **in addition to** the old two commands. Do not add a root `package.json` and do not change how the old game builds or deploys. Vercel's deploy for `main` MUST still serve the old game unchanged until cutover.

### 7.2 The sim: fixed timestep, deterministic

- **Step rate**: 20 steps per second (one step = 50 ms of game time). Starting value, one constant (`STEP_MS`).
- **The sim is a pure function of (state, commands).** `step(state, commands) -> state` (mutating in place is allowed for speed as long as the API is documented and the state stays plain data). Same seed and same command stream MUST give a bit-identical end state.
- **Randomness**: one seeded PRNG whose state is stored inside the sim state (default: mulberry32 or an equivalent tiny generator). `Math.random` is forbidden in `sim/` and `rules/`. Every random draw comes from the PRNG, in a fixed order.
- **Time**: the sim counts steps, never reads a clock. Game time (hours, days, seasons) is derived from the step count. Default (open): one game day is 8 real minutes at 1x speed (as in Don't Starve); the old 24-ticks-a-day rates are rescaled from that constant, not hard-coded.
- **World space**: continuous, in tile units (a tile is 1.0 by 1.0). Entity positions are floats. Speeds are tiles per second. The old tile map and terrain codes (G, F, S, R, W, M, H) are the ground truth for terrain and carry over.
- **State** is plain data: numbers, strings, booleans, arrays and plain objects. No classes with behaviour, no functions, no `Map` or `Set` in saved state (use arrays and objects), no references to DOM or renderer objects, no cycles. State has a `version` field from day one.
- **Entities** have stable string or integer ids, never array indexes as identity. Players are **slots**: `state.players[]` each with an id, an owned character and that character's companions. One player today. No code may assume there is exactly one.
- **Events out**: each step returns a list of plain-data events (`{type, ...}`) for the HUD, log, sound and narration to consume ("item gained", "need low", "weather changed", "beat fired"). The sim never calls the UI.

### 7.3 Commands (the only way to change the sim)

Everything the player, a companion's AI, the director or (later) a remote client does is a command, applied at the start of a step. Nothing in `ui/` or `render/` edits state directly. Minimum set for Slice 1 and 2 (extend per slice; keep names stable):

```ts
type Command =
  | { kind: "moveTo";   actor: ActorId; x: number; y: number }
  | { kind: "interact"; actor: ActorId; target: EntityId }       // walk to it, then run its default action
  | { kind: "doAction"; actor: ActorId; action: ActionId; target?: EntityId }
  | { kind: "stop";     actor: ActorId }
  | { kind: "use";      actor: ActorId; item: ItemId }
  | { kind: "craft";    actor: ActorId; recipe: RecipeId }
  | { kind: "say";      actor: ActorId; text: string };           // later slices
```

A new order replaces the actor's current one (interrupt rules in 7.4). Commands are validated; an invalid command is dropped with an event explaining why, never a crash.

### 7.4 Timed actions (no busy lock, ever)

- Every action is a **state with a duration** in game time (for example, chop: 2 s of game time at base skill). The actor is "doing X, 40% done"; progress is part of state and drawn as a ring.
- An action can be **interrupted** by: a new move or action order, a danger event (predator, fire spreading, need critical), or the target disappearing. Interruption is clean: partial progress is lost or kept per action (data field), and an event is emitted.
- There is **no lock** that stops the player from giving orders. The player can always move, open a menu, queue or change orders.
- Costs, chances, hauls and times come from the ported rules (section 9), rescaled to real time through the single time constant.

### 7.5 Movement and pathfinding

- A tap produces a `moveTo`. The path is found over a **grid underneath** (the existing tiles, with passable/impassable and slow terrain such as swamp and hills), then the actor **steers smoothly** along the path with floats. Default (open): grid A* with path smoothing, not a navmesh. Revisit only if it looks wrong.
- Pathfinding MUST NOT allocate in the steady state (reuse buffers) and MUST be bounded per step (spread long searches over several steps if needed) so one tap never causes a long frame.
- Tapping an object produces `interact`: walk to a reach distance of the object, then start its action. If the object moves or vanishes, the order ends with an event.
- Companions use the **same** movement and action code and act in parallel with the player. Their work queues, delegation, stances and autonomy from the old game map onto commands the AI issues each decision interval.

### 7.6 Rendering: interpolate, never simulate

- The renderer reads the last two sim states and draws at `alpha` between them, so motion is smooth at any frame rate and a slow frame never changes game behaviour.
- Draw loop uses `requestAnimationFrame`; the accumulator runs 0..N sim steps per frame with a cap (max 5 steps catch-up per frame; beyond that, drop time rather than spiral).
- Terrain and static objects are pre-rendered once into offscreen canvases, as today; only what moves is redrawn each frame. Device pixel ratio is capped (default 2). Rebuild layers only when the island, camp, view size or backing scale changes.
- The painter reads state and draws it. It MUST NOT hold game logic or change state.

### 7.7 Rules layer (kept, retuned)

Needs, items, recipes and costs, weather and seasons, animals and depletion, spoilage, traps, tools and wear, buildings, clothing, sites, dog, predators, mood, dreams and omens, bonds and conduct, companion decisions are **reused**. They become pure functions over the new state. Their numbers are retuned for real time through the time constant, then by play. See the port map in section 9. Do not "improve" a rule while porting; port it, test it, then (separately, if asked) change it.

### 7.8 Director (story layer)

- Runs **rarely**: by default at dawn and at dusk, and on a big event (a death, a first discovery, a ship sighting). Hard cap on calls per in-game day (default 2). One call, not many.
- The call returns a small **structured batch of beats** (what, trigger, game time), plus optional narration text. The game **validates** every beat against a schema and the rules (an unknown item, an impossible trigger or out-of-range number is dropped, never trusted) and **schedules** it on the game's own clock.
- A **built-in fallback table** covers a late, missing or failed call. The game MUST be fully playable with no key and no network; the director is an optional plugin behind one interface (`Director.plan(summary) -> Promise<BeatBatch>`). Key and endpoint are configuration, never hard-coded.
- Narration appears when it arrives and **never holds anything up**. The sim never awaits a promise.
- The story summary sent to the AI is capped and built from state (as the old prompt builders do); the AI never sets numbers or outcomes, the engine does.

### 7.9 Saves

- New save format, versioned from day one. **Old saves do not carry over** (the state shape changes); the old game keeps reading its own saves.
- A save is the serialized state plus the seed and a format version. It must double as a replay start point and, later, a network snapshot.
- Autosave runs in the background without a pause: serialize, then write through the storage adapter off the hot path. Default (open): every 30 s of real time and on app-hidden.
- Loading an unknown or newer version fails safely with a message; it never corrupts data.

### 7.10 Platform adapters and lifecycle

- Storage, audio, haptics, clock-for-UI and app lifecycle sit behind small adapter interfaces in `platform/`, with a browser implementation and a Capacitor implementation. The sim and rules never touch them.
- **Backgrounding**: when the app is hidden or the phone locks, the loop stops. On return it **fast-forwards a capped amount of game time** (default cap: 2 game hours) through the same `step` function, so the result is deterministic and safe.

## 8. Solo first, multiplayer later

This overhaul ships a solo game. **Nothing in it opens a socket, runs a server or syncs state.** What it does is keep the shape multiplayer needs, because retrofitting that into a finished sim is far harder than designing for it. These are rules, checked in PRs:

1. All changes go through commands (7.3). Solo is one client talking to a local sim.
2. State is plain serializable data (7.2). The same data is the save, a replay and later a snapshot.
3. The sim is deterministic, fixed-step and seeded (7.2).
4. Entities and players have stable ids; no module-level mutable state; no wall-clock or `Math.random` in the sim.
5. A player is a slot, not the world (7.2).
6. The renderer and HUD read state and render it; they never reach into the sim's internals.
7. The director lives on the sim side and would run once per world on a server, not once per client.
8. The sim runs in plain Node as well as the browser.

Out of scope now, planned later: a long-running server (Vercel serverless cannot hold real-time connections; Railway or Render can), the network protocol, snapshots and client prediction, interest management, accounts, anti-cheat. Offline solo stays the baseline; multiplayer is an optional mode. Open questions for later are in section 13.

## 9. Port map: what happens to each old part

Old paths are in the current repo on `main`. "Port" means rewrite as typed, pure code in `next/src/rules/` (or `sim/`) **with its tests ported and passing**. "Replace" means the new design supersedes it. "Leave" means do not touch it.

| Old area | Fate | Notes |
| --- | --- | --- |
| `engine/core` (clock, needs, weather, util) | Port (Slice 1 clock, Slice 2 needs, Slice 3 weather) | Rescale rates through the time constant. Weather and seasons stay derived from seed and clock. |
| `engine/world` (tiles, gen, animals, depletion, sites, camp, ship, targets) | Port terrain and gen first (Slice 1), the rest in the slice that needs it | World generation MUST produce the same island for the same seed unless the user agrees otherwise; this keeps old art and balance. |
| `engine/items`, `engine/data` | Port with Slice 2 | Items, recipes, tools, buildings, clothing, spoilage, traps, water, raft, fire. Data tables stay data. |
| `engine/character` (health, mood, conditions, dreams, omens, skills) | Port with Slices 2 and 3 | |
| `engine/actors` (party, bond, conduct, dog, predators, death, rescue, queue, delegate, talk, voyage, extremes) | Port dog and predators in Slice 3; party in Slice 4 | |
| `engine/planning` (planner, intent, router, steps) | **Replace** the planner with timed actions and AI intent; port the plain-command parser (`intent*.js`) as a command source where it still makes sense | The model router (`router.js`, providers) is ported in Slice 5. |
| `engine/run` (tick, runplan, doact, acts-*) | **Replace** | This is the turn-based loop being removed. Action *effects* (what an act changes) are ported as timed actions; the plan-stepping machinery is not. |
| `engine/story` (prompt, memory, narration, journal, hud, status) | Port prompt building, memory, journal in Slice 5; HUD models in Slice 1 onward | |
| `engine/save` | **Replace** with the new versioned format | Legacy migration code is not ported. |
| `view/iso/*` painter | Port to TypeScript in `render/`, adding interpolation | Same look. Keep the static-layer cache. |
| `view/ui/*`, `view/*.css`, `app/*` | Port progressively; HUD and sheets are reused as design, rewritten against the new state | |
| `tests/golden.*` | Leave for the old game; **replace** with new deterministic replay tests for the new game | |
| Everything under old paths | Leave untouched until cutover (Slice 6) | |

## 10. Non-negotiables (measurable; each is checked in a PR)

### 10.1 Smooth on phones

| Budget | Target |
| --- | --- |
| Frame rate | 60 fps on a mid-range Android phone |
| Sim step | about 10 ms or less per frame (worst case, including catch-up steps) |
| Render | about 6 ms or less per frame |
| Allocation in the steady-state loop | none (pooled entities, typed arrays, spatial hash for nearby queries, reused path buffers) |
| HUD DOM updates | a few times a second, never per frame |

- Fixed timestep with interpolation: a slow frame never changes game behaviour.
- **Performance gate in CI** (added in Slice 1): headless Chrome with the CPU throttled runs a scripted scenario (walk, work, weather, companions as they exist at that slice) and records frame times. The PR fails if the budget is exceeded. Throttled Chrome is an approximation, so a real-phone check backs it up and is reported by the user.
- A steady-state allocation check: run N seconds of game time and assert heap growth stays under a small bound.

### 10.2 No reliance on the deployment

- Self-contained: everything bundled, paths relative. Fonts are bundled (the current game loads them from Google Fonts, which would break offline).
- Fully playable offline. The director is optional (7.8).
- The output is a static bundle with no server, so wrapping it with Capacitor is packaging only. Verified with a Capacitor build in Slice 1.
- Nothing depends on Vercel, its serverless functions or its login protection.

### 10.3 Code quality

- Strict TypeScript across the new codebase, `tsc --noEmit` in CI. No `any` without a comment saying why. No `// @ts-ignore` without a reason.
- Strict module boundaries (7.1, 6). Import-cycle and undefined-name checks are kept (port `scripts/check.mjs` and `scripts/undef.mjs` ideas to the new folder).
- Unit tests for every ported rule; a deterministic replay test for the sim.
- No merge with a failed check or a failed performance gate.
- Small PRs. A PR over about 600 changed lines (excluding ported tests and generated files) needs a note on why it could not be split.

## 11. Drift traps: do NOT do these

1. Do not edit the old game's files to "prepare" for the new one, except the CI workflow addition described in 7.1 and nothing else, unless the slice says so.
2. Do not push to `main`. Do not merge a red PR. Do not "fix CI" by disabling a check.
3. Do not add a pause, a "freeze while the menu is open" or a modal that stops the world. If a screen needs to hide the world, the world keeps running under it.
4. Do not call `Math.random`, `Date.now`, `performance.now` or touch the DOM from `sim/` or `rules/`.
5. Do not let UI code mutate state. Send a command.
6. Do not store functions, class instances, `Map` or `Set` in state.
7. Do not add network code, a server, accounts or sync. Not even "just a stub".
8. Do not add an LLM call that is not the director's. Do not make the sim wait on a promise.
9. Do not change game rules while porting. Port first, tune later, in separate PRs.
10. Do not widen the scope: no new items, creatures, mechanics or art unless a slice lists it.
11. Do not hard-code numbers inline. Rates, durations, caps and thresholds are named constants in one place per system, marked as starting values.
12. Do not convert files in bulk. Port what the current slice needs, with its tests.
13. Do not add a dependency without a one-line reason. Do not use an unpinned version.
14. Do not write generated content, long data dumps or screenshots into the repo.
15. Do not say "done" or tick a todo before the commit is on GitHub and verified on the branch.
16. Do not make the site public or remove its login protection.
17. Do not assume the user has seen anything on a phone. Say what was and was not checked.
18. Do not reopen a locked decision (section 4). Raise a concern in the report instead.

## 12. Slices

Each slice: **goal**, **deliverables**, **acceptance** (all must be true to call it done), **tests**, **out of scope**. Every slice is a series of small branches and PRs merged on green. After each slice: update the checkpoint, and report in the format at the end of this section.

### Slice 1. Foundation and sim core

**Goal**: a new game folder with a real toolchain and one island you can walk around smoothly by tapping, at 60 fps on a phone, deterministic, with the APK path proven.

**Deliverables**
- `next/` with `package.json`, strict `tsconfig`, Vite config, entry page, folder layout from 7.1. CI updated to also run `npm ci`, `tsc --noEmit`, the new unit tests and the boundary test, **without** changing the old checks.
- Sim core: state with `version`, seeded PRNG in state, fixed-step loop, accumulator with cap, command queue, `moveTo`, events out.
- World: terrain and island generation ported from the old game (same seed gives the same island), passable and slow terrain.
- Pathfinding on the grid with smoothing, bounded per step, allocation-free in steady state.
- One actor (the hero) as a float position with speed and facing; companions NOT yet.
- Renderer: ported isometric painter with static-layer cache and interpolation, camera following the hero, tap-to-world mapping, DPR cap.
- Platform adapters (storage, audio, haptics, lifecycle) with browser implementations; fonts bundled.
- Performance gate in CI; steady-state allocation test.
- Capacitor build of the bundle that installs and runs on an Android device or emulator, to prove the APK path early (the user does the device check).
- Headless replay test: run the sim from a seed and a command list for N seconds, assert the exact end state.

**Acceptance**
- Tapping ground walks the hero there smoothly with no stagger; changing the target mid-walk redirects immediately.
- The old game at its old entry is untouched and still passes all its checks.
- Frame-time budget (10.1) passes in CI; the user confirms feel on a phone.
- Deterministic: the same seed and commands give identical state hashes on two runs and under different frame rates (feed the sim with different frame timings and compare).
- Boundary test proves `sim/` and `rules/` import nothing from DOM, render, UI, platform.
- Fully works offline (verified by running with the network disabled).

**Out of scope**: needs, items, actions, weather, animals, companions, director, saves beyond a minimal serialize and restore used by the tests.

### Slice 2. Timed actions and needs

**Goal**: chop, forage, drink, eat, light a campfire, with health, food, water, warmth and energy running continuously.

**Deliverables**
- Timed action system (7.4) with progress, interruption and events.
- Ported rules: needs and their rates (rescaled by the time constant), health, items and the first recipes, fire, water, food basics. Ported with their tests.
- Interact-by-tap on trees, water, berries, fire.
- HUD (HTML/CSS) showing needs, inventory, current action with a progress ring; updates a few times a second. Menus and crafting open without stopping the world.
- Minimal save and load using the new versioned format; autosave off the hot path.

**Acceptance**
- No busy lock exists anywhere. A search for the old lock pattern returns nothing in `next/`.
- Giving a new order mid-action interrupts it cleanly and emits an event.
- Needs drain and recover continuously; a long scripted replay survives or dies deterministically.
- Every ported rule has its old test ported and passing, plus a real-time test.
- Performance gate still green with the added systems.

**Out of scope**: weather, animals, buildings beyond the campfire, companions, director.

### Slice 3. World pressure

**Goal**: day and night, weather and seasons, predators that chase.

**Deliverables**: clock-driven daylight and temperature curves; weather and seasons ported (derived from seed and clock); night predators and the dog ported as chasing and fleeing entities with the same encounter odds logic; animals and depletion; wetness, clothing and gear effects as needed.

**Acceptance**: weather and seasons match the old game's tables for the same seed and day (test); predators never kill a healthy actor in one night (the old guarantee is kept and tested); frame budget holds with weather overlays and animals on a phone-sized view.

**Out of scope**: companions, director.

### Slice 4. Companions in real time

**Goal**: autonomy, work queues, delegation, stances and group delegation running on the new loop.

**Deliverables**: companions as actors using the same movement and action code; their AI issues commands at a decision interval; ported bonds, conduct, mood effects, queues, delegation, stances, followers lending a hand with slack, rationing; party HUD strip and sheets.

**Acceptance**: three actors act in parallel with no stagger and no lock; the old queue behaviour choices are kept (urgent needs go first between jobs; a task under way is not interrupted; stance and split orders clear the queue) unless the user changes them; frame budget holds with a full party.

**Out of scope**: director, multiplayer.

### Slice 5. Director

**Goal**: the story layer as a rare, non-blocking plugin.

**Deliverables**: beat schema, validation, scheduling on the game clock, fallback table, narration feed; the provider router ported (Claude, OpenAI, Gemini, local) behind the single `Director` interface; story memory and journal ported; call-cap per day enforced.

**Acceptance**: with no key and no network the game plays fully using the fallback table; with a key, a call never blocks a frame (test with a deliberately slow fake provider); invalid beats are dropped with an event (test with malformed output); the cap is enforced (test).

### Slice 6. Finish and cutover

**Deliverables**: retune every number by play (with the user); full save and load and autosave polish; parity checklist (below) ticked; cutover plan; removal of the old run loop and now-dead old code in a separate PR after the user approves.

**Parity checklist** (each item has a test or a recorded user check): needs and deprivation; weather and seasons; animals and depletion; items, recipes, tools and wear; buildings; clothing and wetness; spoilage and drying; traps; exploration sites; dog; night predators; mood, dreams, omens and milestones; party, bonds, conduct, stances, queues, delegation; story memory and journal; rescue and raft endings; permadeath and legacy if the user wants it carried over (open).

**Cutover rule**: the new game becomes the main entry only when the user says so. Until then both exist. Old code is deleted only after cutover is merged and stable.

### Slice 7 (later, outside this overhaul). Multiplayer

Gets its own plan when the solo game is live. Server, protocol, snapshots, prediction, interest management, and a Rust/WASM decision if player counts or world size call for it.

### Report format after each PR and slice

1. What changed (one short paragraph, plain words).
2. Which acceptance items are now true, each with the check that proves it (command, test name, or "user check needed").
3. What was checked in headless Chrome only and what needs a phone verdict.
4. Defaults you took on open questions.
5. Anything in this plan you think is wrong, with your reason (do not act on it).
6. Branch and PR links, and confirmation the commit is on GitHub.

## 13. Open questions (use the default until the user decides)

| # | Question | Default |
| --- | --- | --- |
| 13.1 | Pathfinding: grid with smoothing, or navmesh | Grid A* with smoothing |
| 13.2 | Renderer: Canvas 2D or PixiJS from Slice 1 | Canvas 2D; switch only if the throttled gate fails with the scene at hand |
| 13.3 | Art: keep code-drawn figures or redraw as sprite sheets | Keep code-drawn until the look is settled |
| 13.4 | New folder name | `next/` |
| 13.5 | Length of a game day in real time | 8 real minutes |
| 13.6 | Autosave cadence | Every 30 s real time and on app-hidden |
| 13.7 | Director cadence and cap | Dawn and dusk plus big events; max 2 calls per in-game day |
| 13.8 | Test runner | Node's built-in runner; revisit Vitest only if needed |
| 13.9 | Is permadeath with legacy carried over | Not in Slices 1 to 5; decide at Slice 6 |
| 13.10 | Multiplayer shape (later): small co-op or large persistent world with resets | Undecided; decides TypeScript server vs Rust |
| 13.11 | Companions in multiplayer: AI-controlled or other players' characters | Undecided; the player-slot design must allow either |
| 13.12 | How much old art and tile art carries over unchanged | All of it, ported |

## 14. Costs and risks

- Many PRs over a long stretch; the discipline in sections 1 and 11 is what keeps that cheap.
- Old saves will not carry over: the state shape changes.
- The old golden tests are replaced for the new game; rule-level tests are ported.
- Every tuned number needs retuning for real time; expect a long retuning pass in Slice 6.
- Phone performance with a loop that never pauses (section 10.1).
- About 80 comments in the old code still cite the old plan ("plan.md R5" and similar). They are not touched now; they go away as the old code is removed.
- Moving about 200 JavaScript files to TypeScript: ported file by file as slices need them, never in bulk.
- A build step and dev dependencies appear for the first time. CI gets slower and the lockfile must stay current.
- Designing for multiplayer without building it risks over-engineering. Pay only for the cheap boundaries (commands, plain-data state, determinism, player slots) and defer everything else.
- A save format that doubles as a snapshot must be versioned from day one.
- Two agents working in parallel can collide. Check branches and PRs first (rule 1.7) and keep slices small.
