# Plan: real-time overhaul

Status: v4, 2026-12-17 (autonomous-run edition). Owner: the user. Executors: Claude and waley (Muse, Meta). This file is the single source of truth for the overhaul. If something here conflicts with your own idea of what is better, follow this file and raise the idea in your report; do not act on it.

## 0. How to read and use this document

1. Read it fully before touching anything. Sections 1 to 3 are rules, facts and the goal. Sections 4 to 10 are decisions, design and measurable limits. Section 11 is the list of mistakes to avoid. Section 12 is the work, slice by slice. Section 13 is the decisions taken on formerly open questions, and section 14 is risks. Sections 15 to 17 are the operating protocol, the concrete starting specs and the task board. **Read section 15 right after this section: the user is asleep or away while you work and will not answer questions.**
2. Words are used strictly:
   - **MUST / MUST NOT**: a rule. Breaking it means the PR is wrong, even if it works.
   - **SHOULD**: the default. Deviate only with a stated reason in the PR description.
   - **Default (open)**: a decision the user has not made yet. Use the default, record it in `next/LOG.md` under Decisions with a one-line reason and how to change it, and keep going. Never stall waiting for an answer.
   - **Starting value**: a number that is a guess and will be retuned by play. Put it in one named constant, never inline.
3. Work in **slices** (section 12). One slice is several small PRs, not one giant one. Do not start a slice before the previous one is merged and its acceptance list is ticked.
4. **Do not ask the user questions and do not wait for answers.** The user will not be there. When something is unclear, decide using the order in section 15.1, record the decision in `next/LOG.md`, and continue. The only things you may not decide yourself are listed in section 15.2; for those, park the task, log it as a blocker, and move to another task.
5. Never claim something works unless you ran the check that proves it, and say which check. "Should work" is not a report.

## 1. Rules of engagement (from the user; follow always)

These come from the user and override everything else, including this plan's convenience.

1. **Branches and PRs only.** Never push to `main`. Open a PR from a branch. Merge when the GitHub check named `check` is green. Only `main` deploys on Vercel; there are no preview deploys.
2. **Doc-only changes** (`*.md`, `LICENSE`, `.gitignore`) skip CI and Vercel builds by design. They still go through a branch and a PR.
3. **A todo is done only after the work is pushed** to GitHub and you have verified it on the branch (read the file or the commit back). Not before.
4. **Checkpoint holds only dynamic session state**: rules, current status, open issues, next steps. No static or reference information (that belongs in this file). Update the checkpoint at the end of every working session.
5. **Batch LLM work** into the normal turn call. Do not add extra LLM calls. The story layer is expensive; the new director makes few, large calls (section 7.8).
6. **The deployed site is login-protected by the user's choice.** Never make it public, never remove the protection, never add anything that depends on it.
7. **Check before you start**: list remote branches and open PRs first. The user also works with other agents (including waley); do not duplicate or collide. If a branch or PR already covers your task, pick the next unclaimed task from the task board (section 17) and log the skip.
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
- **Time**: the sim counts steps, never reads a clock. Game time (hours, days, seasons) is derived from the step count. Decided: one game day is 15 real minutes at 1x speed (`DAY_SECONDS = 900`, so 18,000 steps a day). Per-day rates (needs, regrowth, ageing) are derived from that constant, never hard-coded. Per-action yields and durations follow the economy rule in 16.3.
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
- Capacitor build of the bundle that installs and runs on an Android device or emulator, to prove the APK path early (build the debug APK in CI if the runner allows it, otherwise locally; the on-device check is logged for the user in `next/LOG.md` and does not block).
- Headless replay test: run the sim from a seed and a command list for N seconds, assert the exact end state.

**Acceptance**
- Tapping ground walks the hero there smoothly with no stagger; changing the target mid-walk redirects immediately.
- The old game at its old entry is untouched and still passes all its checks.
- Frame-time budget (10.1) passes in CI. The phone feel check is logged under Needs phone check in `next/LOG.md` and does not block the next task.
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

**Deliverables**: retune numbers with the balance harness and bots (final feel tuning by the user is logged, not blocking); full save and load and autosave polish; parity checklist (below) ticked; a written cutover plan (prepared, NOT executed); removal of the old run loop and now-dead old code prepared as a **draft PR that no agent merges**.

**Parity checklist** (each item has a test or a recorded user check): needs and deprivation; weather and seasons; animals and depletion; items, recipes, tools and wear; buildings; clothing and wetness; spoilage and drying; traps; exploration sites; dog; night predators; mood, dreams, omens and milestones; party, bonds, conduct, stances, queues, delegation; story memory and journal; rescue and raft endings; permadeath and legacy if the user wants it carried over (open).

**Cutover rule**: the new game becomes the main entry only when the user says so. Until then both exist. Old code is deleted only after cutover is merged and stable. **Agents never perform cutover or delete old code.**

### Slice 7 (later, outside this overhaul). Multiplayer

Gets its own plan when the solo game is live. Server, protocol, snapshots, prediction, interest management, and a Rust/WASM decision if player counts or world size call for it.

### Report format after each PR and slice

1. What changed (one short paragraph, plain words).
2. Which acceptance items are now true, each with the check that proves it (command, test name, or "user check needed").
3. What was checked in headless Chrome only and what needs a phone verdict.
4. Defaults you took on open questions.
5. Anything in this plan you think is wrong, with your reason (do not act on it).
6. Branch and PR links, and confirmation the commit is on GitHub.

## 13. Decisions taken on formerly open questions (final unless the user changes them)

| # | Question | Default |
| --- | --- | --- |
| 13.1 | Pathfinding: grid with smoothing, or navmesh | Grid A* with smoothing |
| 13.2 | Renderer: Canvas 2D or PixiJS from Slice 1 | Canvas 2D; switch only if the throttled gate fails with the scene at hand |
| 13.3 | Art: keep code-drawn figures or redraw as sprite sheets | Keep code-drawn until the look is settled |
| 13.4 | New folder name | `next/` |
| 13.5 | Length of a game day in real time | **15 real minutes** (`DAY_SECONDS = 900`) |
| 13.6 | Autosave cadence | Every 30 s real time and on app-hidden |
| 13.7 | Director cadence and cap | Dawn and dusk plus big events; max 2 calls per in-game day |
| 13.8 | Test runner | Node's built-in runner; revisit Vitest only if needed |
| 13.9 | Is permadeath with legacy carried over | Out of scope for the overhaul; do not port it unless the user asks later |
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
- An unattended run can drift for hours before anyone sees it. Section 15 limits what an agent may decide alone, and `next/LOG.md` makes every decision reviewable in the morning.

## 15. Autonomous operation protocol

The user starts you and goes to sleep. Nobody answers questions. Your job is to make steady, safe, reviewable progress and leave a clear trail.

### 15.1 How to decide alone

When something is unclear, settle it in this order and stop at the first that answers it:

1. The explicit text of this plan.
2. The default in section 13 or the value in section 16.
3. What the old game does (read its code and tests).
4. The simplest option that respects the boundaries in 6, 7 and 8.
5. The more reversible option.

Then write the decision in `next/LOG.md` under Decisions (date, what, why, how to change it) and continue. Do not write long deliberations; one or two lines.

### 15.2 Never decide these alone (park the task, log a blocker, do something else)

- Anything destructive: deleting old code, force-pushing, rewriting history, deleting branches or PRs you did not create, deleting data.
- Changing the old game's behaviour, or changing deployment config in a way you cannot prove leaves the old site byte-for-byte the same (see 16.10).
- Making the site public or touching its login protection.
- Committing secrets, API keys or tokens; adding a paid service, an account or a new external host.
- Cutover to the new game, or merging the old-code removal PR.
- Networking, a server or multiplayer code.
- Reopening a locked decision in section 4.

### 15.3 Start of every session

1. Read this file. Load the checkpoint. Read `next/LOG.md` (create it in S1-T1 if missing).
2. List remote branches and open PRs. Do not touch other people's branches.
3. If one of your own PRs is open: if green, merge it; if red, go to 15.5.
4. Take the first task on the board (section 17) that is not in LOG.md Done, not claimed by an open branch or PR, and whose dependencies are done.

### 15.4 Branches, PRs, merging

- Branch name: `next/s<slice>-t<task>-<slug>`, for example `next/s1-t4-pathfinding`. One task per branch. Branch from the latest `main`; rebase if `main` moved.
- PR title: `[next S1-T4] short description`.
- PR description, always these headings: **What**, **Acceptance proven** (command or test name for each item), **Checks run**, **Needs phone check**, **Defaults taken**, **Deviations from the plan** (with reason).
- Update `next/LOG.md` in the same PR as the work.
- Merge yourself, using **squash**, when the `check` job is green and the PR touches only `next/`, the CI workflow addition described in 7.1, or docs. Then confirm the commit is on `main` and the file is readable there. A todo counts as done only then (rule 1.3).
- Do not merge a PR that touches old-game files, `vercel.json` or root config unless the task explicitly says so and you have the proof required in 16.10.

### 15.5 When CI is red

Read the log, fix the cause, push. At most 3 attempts for the same failure. Never disable a check, skip a test, loosen a budget in the performance config, or add a retry to hide flakiness. If it is still red after 3 attempts, convert the PR to draft, write the log excerpt and your diagnosis under Blockers in LOG.md, and move to an independent task. If no independent task is left, end the session with an accurate checkpoint.

### 15.6 Phone and feel checks never block you

Anything that needs the user's eyes or hands goes under Needs phone check in LOG.md with exact steps (the URL or command, what to do, what good looks like, which constant to change if it feels wrong). Then continue. Keep feel-sensitive numbers (speeds, durations, camera zoom) as named constants so the user's later feedback is a one-line change.

### 15.7 Logging

`next/LOG.md`, append only, newest entries at the top of each section: **Decisions**, **Blockers**, **Needs phone check**, **Done** (task id, PR link, merge commit), **Notes for the next session**. Plain, short, dated. This plan file stays static; do not edit `plan.md` unless the user asks.

### 15.8 Checkpoint

At the end of every session update the checkpoint with dynamic state only: what is merged, open PRs, current blockers, the next task id. Nothing static.

### 15.9 Gates before you merge anything

- `check` is green (old checks plus the new toolchain checks).
- The new code passes `tsc --noEmit`, unit tests, the boundary test and, from S1-T9 on, the performance gate.
- The PR has the six headings from 15.4 and the LOG.md update.
- No file outside the PR's task scope changed.
- Nothing generated, no screenshots, no data dumps, no secrets.

### 15.10 When to stop

Stop when every task through S6 (except the never-by-agent items in 15.2) is done, or when everything left is blocked. Then write a final summary in LOG.md Notes and the checkpoint. Do not invent extra work, extra features or refactors to fill the time.

### 15.11 Secrets and providers

Never commit or print API keys. All tests use fake providers. The director and router are tested only against fakes.

## 16. Concrete starting specs

All numbers are **starting values** in named constants (one `constants.ts` per system) unless marked fixed. Where the old game already has the number, read it from the old code and port it; do not invent.

### 16.1 Time

- `STEP_HZ = 20`, `STEP_MS = 50` (fixed).
- `DAY_SECONDS = 900`, `STEPS_PER_DAY = 18000` (fixed by decision 13.5).
- The old game has 24 ticks a day, and one old tick is one game hour. So one game hour is 37.5 real seconds, `STEPS_PER_OLD_TICK = 750`.
- Daylight and night hours per season come from the old tables (night falls at 17:00 summer, 14:00 winter, 16:00 spring, 15:00 autumn; dusk and dawn ramps about three hours). Port them from `engine/core/clock.js` and `engine/core/weather.js`; do not retype them.

### 16.2 Rescaling rates

- Anything the old code expresses **per tick as a game-hour rate** (need drain, regrowth, spoilage life, fire burn time, wetness, weather change, conditions): `perStep = perTick / STEPS_PER_OLD_TICK`; durations in steps = `ticks * STEPS_PER_OLD_TICK`. Do this in one module (`rules/time-scale.ts`) with tests, and use it everywhere.
- Anything that is an **action duration** (how long the actor spends working) uses the action rule in 16.3, not the game-hour rescale.

### 16.3 Economy rule (action durations and yields)

In the old game a day had 24 ticks of work and an action cost 1 to 3 ticks. In real time an action takes seconds, so a player can do many more actions a day. Do not let that silently break survival balance. Rules:

1. Per-action **yields, odds and costs stay as in the old game** (ported unchanged).
2. Per-action **duration** in steps = `oldTicks * ACTION_STEPS_PER_OLD_TICK`, with `ACTION_STEPS_PER_OLD_TICK = 60` (3 real seconds per old tick) to start. Skill and condition scaling use the old formulas (each skill level takes 5% off time, never below half).
3. Scarcity comes from the ported depletion and regrowth (rescaled by 16.2) and from walking time, not from action duration alone.
4. **Balance harness (S2-T8)**: a script runs the old engine headless in Node with an idle policy (only waits) on 50 fixed seeds and records the day of death. It writes the distribution to `next/tools/baseline.json` (committed; small). The new sim with an idle bot on the same seeds must have a median day of death within 1 day of the old one. A simple reference bot (satisfies the lowest need, otherwise gathers wood and forages) must survive to day 7 on at least 70% of 50 seeds and must not trivially max every need all game (average of each need below 85%). If it fails, adjust `ACTION_STEPS_PER_OLD_TICK` within 20 to 300, and walk speed within 1.5 to 3.0 tiles per second, and re-run. Record the final values and the harness output in LOG.md.
5. These bots are tests, not features. Keep them under `next/tools/` and `next/tests/`.

### 16.4 Movement

- Hero walk speed 2.0 tiles per second; companion 1.9. Terrain speed multipliers (swamp, hills, sand, etc.) are ported from the old tile data.
- Arrival tolerance 0.1 tile; interact reach 0.9 tile.
- Passability and impassable tiles are ported from the old `engine/world/tiles.js` and `gen.js`. Read them to see how water, rocks and swamps behave; do not guess.
- No collision between actors in Slices 1 to 4.
- Path search budget per sim step: at most 2,000 node expansions; longer searches continue next step. A path is recomputed only when the target or the blocking tiles change.

### 16.5 Action durations (real seconds at base skill; starting values)

forage 3, drink 2, eat 3, stoke 1.5, gather stones 5, fish 8, chop 6, light fire 5, craft a simple item 4, build a shelter 20. These are the targets that `ACTION_STEPS_PER_OLD_TICK` should produce; if the old tick counts give very different numbers, keep the old ratios between actions and scale together.

### 16.6 Camera and rendering

Port the old zoom and follow logic (`zoomFor`, `frame`, `toWorld`, `clampZoom`, `clampCam`, `panBy`, `zoomAt`, `pinchCam`, `wheelFactor`, `isTap`) as pure functions with their tests. Backing resolution capped at 2x. Offscreen static layers are one per diagonal band, as in the old painter. Tap versus drag threshold as in the old `isTap`.

### 16.7 State skeleton (a guide: names may change, the properties may not)

```ts
export interface SimState {
  version: 1;
  seed: number;
  rng: number;              // PRNG state, uint32
  step: number;             // steps since the start
  world: WorldState;        // terrain codes, per-tile stocks
  players: PlayerState[];   // slots; one today
  actors: ActorState[];     // hero first; later companions
  entities: EntityState[];  // trees, items on ground, animals, fires
  nextId: number;           // id counter, part of state
}
```

Properties that must hold: plain data only, versioned, every thing has an id, no functions, no `Map` or `Set`, no cycles, JSON round-trips to an identical state.

### 16.8 State hash and determinism test

`hashState(state)`: serialize to JSON with object keys sorted recursively, then FNV-1a 32-bit over the UTF-16 code units. The determinism test runs the same seed and command list (a) at a steady frame schedule, (b) at an irregular one with long and short frames, (c) with a save and reload in the middle, and asserts the three final hashes are equal.

### 16.9 Performance gate

- `playwright-core` (dev dependency, pinned) driving system Chrome, headless. Viewport 390 by 844, device scale factor 2, CPU throttled 4x through the Chrome DevTools Protocol (`Emulation.setCPUThrottlingRate`).
- A scripted scenario selected by URL (`?scenario=walk`, later `?scenario=full-camp`) runs 60 seconds after a 3 second warm-up and records `requestAnimationFrame` deltas and per-step sim time.
- Fail if frame time p95 is above 16.7 ms, p99 above 33 ms, any frame above 100 ms, or sim step p95 above 10 ms.
- Allocation check: force a garbage collection, run 60 seconds of game time, force again, and fail if retained heap grew by more than 5 MB.
- Budgets live in one config file. Changing a budget needs a Decisions entry with a reason; never change one just to make a PR pass.
- The scenario list grows with the slices (companions in S4, weather and animals in S3).

### 16.10 Getting the new game onto a phone (preview deployment)

Only `main` deploys and the root has no build step, so the new game must be served without disturbing the old site. This is the riskiest task; treat it carefully.

1. Read `vercel.json` and how the old site is served before changing anything.
2. Preferred approach: a build step that produces one static output containing the old files unchanged plus the new game's Vite build under `/next/`. Write a script that assembles that output and a test that proves every old file is present and byte-identical.
3. Put this in its **own PR** (S1-T11). The PR description must include the proof from step 2 and a statement of how to roll back (revert the PR).
4. Keep the existing `ignoreCommand` behaviour (skip builds for docs-only changes, same list as CI `paths-ignore`).
5. If you cannot prove the old site is unaffected, do **not** merge. Leave the PR as draft, log a blocker, and tell the user in LOG.md that phone preview is waiting on a decision. Everything else continues without it.
6. If neither approach is safe, the fallback is to document `npm run dev -- --host` for the user to run, and log it.

### 16.11 Toolchain details

- Node 22, npm. Inside `next/`: `typescript`, `vite`, `playwright-core` (dev), and from S1-T10 `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`. Pin exact versions. Choose the latest stable release that is at least 14 days old; record the versions in LOG.md.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `isolatedModules`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `allowImportingTsExtensions`, `noEmit`.
- Tests run with Node's own runner on `.ts` files via type stripping (flag `--experimental-strip-types` if the Node version needs it). So **in code that tests import**: no `enum`, no `namespace`, no constructor parameter properties; use `import type`; write imports with the `.ts` extension.
- npm scripts in `next/package.json`: `dev`, `build`, `typecheck`, `test`, `perf`, `check` (typecheck plus test plus boundary).
- CI: keep the existing job named `check` and add steps to it for `next/` (`npm ci`, `npm run check`, and the perf gate when it exists), so the required check name does not change. Keep the two old commands exactly as they are.
- Capacitor: app id `com.allocsys.plcgame` (default), web dir `dist`, Android only. Commit the Capacitor config; commit the generated `android/` folder only if it is under 5 MB excluding build outputs, otherwise generate it in CI. Log which.

### 16.12 Style and naming

Match the old code: 2 spaces, double quotes, semicolons. Files kebab-case. Types and interfaces PascalCase, functions and variables camelCase, constants UPPER_SNAKE. One system per file, about 400 lines at most. Comments say why, not what. No formatter dependency. Commit messages are imperative and start with `next:`.

### 16.13 Fonts

Find which fonts the old `index.html` and `view/style.css` load, add them as bundled assets (for example via pinned `@fontsource` packages, or font files with their license), and give every font a real fallback stack. Nothing may be fetched from a font CDN at run time.

## 17. Task board

Take tasks in order. A task is done when its acceptance is proven, the PR is merged, and it is listed in LOG.md Done. Section 12 gives the acceptance criteria of each slice; if the board and section 12 differ on **what to build next**, the board decides, and section 12 still decides whether a slice is accepted.

### Slice 1

- **S1-T1** Toolchain skeleton in `next/` (package.json, tsconfig, Vite, scripts, placeholder entry page, folder layout from 7.1), CI steps added to the `check` job, `next/LOG.md` created.
- **S1-T2** Sim core: constants, state skeleton, seeded PRNG in state, `hashState`, fixed-step loop with accumulator and catch-up cap, command queue, events out. Tests incl. the determinism test from 16.8 (using a trivial command so it can run before the world exists).
- **S1-T3** World: port terrain codes, island generation and passability. Test: for 20 fixed seeds the new map equals the old engine's map (the test may import the old read-only `engine/world/gen.js`).
- **S1-T4** Pathfinding, steering and `moveTo`, with the budget rules in 16.4. Tests: reaches targets, avoids blocked tiles, redirects mid-walk, never exceeds the per-step budget.
- **S1-T5** Boundary, import-cycle and undefined-name checks for `next/`.
- **S1-T6** Renderer port with interpolation, static-layer cache, camera functions with their tests, tap-to-world mapping.
- **S1-T7** App wiring: `requestAnimationFrame` loop, input, lifecycle (hide, show, capped fast-forward), tap-to-move.
- **S1-T8** Platform adapters (storage, audio, haptics, lifecycle) and bundled fonts (16.13).
- **S1-T9** Performance gate and allocation check (16.9) in CI.
- **S1-T10** Capacitor build (16.11).
- **S1-T11** Phone preview deployment (16.10), isolated PR, merged only with proof.
- **S1-T12** Slice 1 report in LOG.md: acceptance list with proofs, phone checks pending.

### Slice 2

- **S2-T1** `rules/time-scale.ts` (16.2) with tests, and the action-time function (16.3).
- **S2-T2** Timed action system: states with progress, interruption, events, no lock.
- **S2-T3** Needs and health ported (hunger, thirst, warmth, energy, injury, illness) with their tests, rescaled.
- **S2-T4** Items, recipes, fire, water, food basics, spoilage ported with tests.
- **S2-T5** Entities and interact-by-tap (trees, water, berries, fire, items on the ground).
- **S2-T6** HUD (needs, inventory, current action with progress ring, craft panel) updated a few times a second; menus never stop the world.
- **S2-T7** Versioned save, load and off-thread-style autosave (serialize then write through the adapter; 30 s and on hide).
- **S2-T8** Balance harness and bots (16.3), calibration, results in LOG.md.
- **S2-T9** Slice 2 report.

### Slice 3

- **S3-T1** Daylight and temperature curves; weather and seasons ported (seed and clock derived), with the equality tests against the old tables.
- **S3-T2** Animals and depletion ported, with the old guarantees.
- **S3-T3** Traps, clothing, wetness, gear effects ported.
- **S3-T4** Night predators and the dog as chasing and fleeing entities; the "one night cannot kill a healthy actor" guarantee tested.
- **S3-T5** Weather, season and animal rendering in the dynamic layer; perf scenarios extended and green.
- **S3-T6** Slice 3 report.

### Slice 4

- **S4-T1** Companions as actors on the same movement and action code; actors act in parallel.
- **S4-T2** Companion decision loop at an interval, stances, work queues, delegation, group delegation, followers lending a hand, autonomy ported; queue behaviour choices kept (section 12, Slice 4).
- **S4-T3** Bonds, conduct, mood effects, rationing, persuasion ported.
- **S4-T4** Party HUD strip and sheets.
- **S4-T5** Full-party perf scenario green.
- **S4-T6** Slice 4 report.

### Slice 5

- **S5-T1** `Director` interface, beat schema, validation, scheduler on the game clock.
- **S5-T2** Fallback table and narration feed.
- **S5-T3** Provider router (Claude, OpenAI, Gemini, local) ported behind the interface; tested with fakes only.
- **S5-T4** Story memory, journal and prompt builders ported; summary caps kept.
- **S5-T5** Call cap per in-game day, slow-provider test (a frame never waits), malformed-output test.
- **S5-T6** Slice 5 report.

### Slice 6

- **S6-T1** Remaining parity ports, each with tests: tools and workbench, buildings, exploration sites, drying and curing, mood milestones, dreams and omens, raft and rescue endings.
- **S6-T2** Parity checklist test file that fails if any checklist item has no test.
- **S6-T3** Save polish and migration guards (unknown and newer versions fail safe).
- **S6-T4** Balance pass with the harness; results logged.
- **S6-T5** Written cutover plan in `next/CUTOVER.md` (what changes, in what order, how to roll back). **Do not execute it.**
- **S6-T6** Draft PR removing the old run loop and dead old code. **Open as draft; never merge.**
- **S6-T7** Final summary in LOG.md and the checkpoint. Stop (15.10).
