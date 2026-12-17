# Castaway (Plcgame)

A real-time island-survival game: wake on a shore, keep yourself fed,
watered, warm and rested, build a camp, recruit companions, and escape
by signal fire or raft — or just keep living. The world never pauses
for menus: tap ground to walk, tap a thing to use it, long-press for
more actions. One game day is 15 real minutes. Isometric Canvas 2D,
HTML/CSS HUD, strict TypeScript, deterministic fixed-step sim
(20 steps/s, seeded), fully playable offline.

> **Old saves don't carry over.** This is the real-time rewrite of the
> old turn-based game (cut over 2026-12-17, see `next/CUTOVER.md`).
> The save format changed with the state shape, so returning players
> start a fresh island. The old game is in git history before the
> cutover merge.

## Run / develop

Everything lives in `next/` (the repo root is just deploy + docs).
Node 22+.

```sh
cd next
npm ci
npm run dev          # Vite dev server; add -- --host for a phone on LAN
npm run build        # production bundle -> next/dist (relative paths, offline-ready)
npm run check        # typecheck (tsc --noEmit) + unit tests + boundary check
npm test             # unit tests only (node --test on TypeScript)
npm run perf         # perf gate: throttled headless Chrome, budgets in perf-budget.json
npm run balance      # balance harness (idle/reference bots over fixed seeds)
```

Serve `next/dist/` with any static host; there is no server. Deploys:
Vercel builds `next/` from `main` only and serves `next/dist` at the
root (see `vercel.json`); docs-only changes skip the build.

## Android APK

Capacitor wraps the same Vite build (`next/capacitor.config.ts`,
`next/android/`):

```sh
cd next
npm run build
npx cap sync android
npx cap open android   # or build with Gradle / Android Studio
```

## Story director (optional)

The game is complete with no key and no network: a built-in fallback
table drives story beats and narration. Optionally, in the in-game
menu you can enable the director and bring your own key (Claude,
OpenAI, Gemini, or a local Ollama/LM Studio endpoint). It makes at
most 2 calls per in-game day, never blocks the game, and any failure
falls back to the table. The key is stored only on your device,
outside the save.

## Layout

```
next/
  index.html        entry page
  src/
    sim/            pure deterministic sim: state, step, commands, systems
    rules/          ported rules as data + pure functions
    director/       story beats: schema, validation, scheduler, fallback, providers
    render/         isometric canvas painter, camera, interpolation
    ui/             HUD and sheets (HTML/CSS + TS)
    platform/       storage, audio, haptics, lifecycle adapters
    app/            wiring; the only layer that knows all the others
  tests/            mirrors src/ (incl. parity checklist + old-parity fixture)
  tools/            balance bots/harness
  android/          Capacitor Android shell
plan.md             the real-time overhaul plan (finished; slice summary inside)
next/CUTOVER.md     cutover record: what changed, order, rollback
```

`sim/` and `rules/` import nothing from the DOM, renderer, UI or
platform — a boundary test (`npm run boundary`, part of `check`)
enforces it. Saves are versioned plain-data snapshots, autosaved every
30 s and when the app hides; unknown/newer versions fail safely.

Work on branches, merge through PRs; CI (`.github/workflows/ci.yml`)
runs `npm run check` plus the perf gate on PRs and pushes to `main`,
skipping docs-only changes.
