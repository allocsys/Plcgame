# Cutover: old turn-based game -> new real-time game (S6-T5/T6)

Status: executed 2026-12-17 on branch `next/s6-cutover`, authorized by Joe
(including merging the cutover, merge-on-green). Base: `main` c6e6d65
(#242, Slice 6 balance merged, main CI green). Slices 1-5 and S6-T1..T4
(parity ports, parity checklist, save guards, balance pass) were already
merged before this.

## What changes

1. The new real-time game (in `next/`, strict TypeScript + Vite) becomes
   the game served at the site root. Before cutover the root served the
   old turn-based game and the new game lived under `/next/` via the
   S1-T11 preview assembly (`scripts/assemble-preview.mjs`).
2. The old run loop and all now-dead old code are deleted:
   `engine/`, `view/`, `app/`, `game.js`, root `index.html`, old
   `tests/` (including `tests/golden.*` and `tests/preview-assembly.test.mjs`),
   and root `scripts/` (`check.mjs`, `undef.mjs`, `assemble-preview.mjs`,
   `live.mjs`, `smoke.mjs`).
3. Nothing in `next/src` imported the old code. Four parity test files
   imported old `engine/` tables for equality checks; those expectations
   were snapshotted into `next/tests/fixtures/old-parity.json` (captured
   from the old engine at c6e6d65, loaded via `next/tests/old-parity.ts`)
   before deletion, so the ported tables/sweeps stay pinned.
   `next/tests/old-engine.d.ts` is deleted with them.
4. Deploy (`vercel.json`): install `cd next && npm ci`, build
   `cd next && npm run build`, output `next/dist` served at root. The
   `/next/` preview arrangement and `dist-preview/` are gone. Only `main`
   deploys (`git.deploymentEnabled`), and the docs-only `ignoreCommand`
   skip is kept unchanged.
5. CI (`.github/workflows/ci.yml`): the old syntax check and old unit
   tests are removed (their code is gone); the `next/` checks remain
   required: `npm ci`, `npm run check` (typecheck + tests + boundary),
   and the throttled-Chrome perf gate (`npm run perf`). Docs-only
   `paths-ignore` is unchanged.
6. `README.md` rewritten for the new game; `plan.md` marked finished
   with a slice summary; page title drops the "(next)" suffix.
7. In-game note (character creation + menu): saves from the old
   turn-based game do not carry over.

## Order

Single PR, in this order inside it: snapshot parity fixture -> repoint
the four parity tests -> delete old code -> repoint deploy + CI ->
docs (this file, README, plan status) -> verify locally (full next test
suite, typecheck, boundary, perf gate, production build, served-build
screenshot at 390px) -> merge on green CI including the perf gate ->
verify main CI green after merge; fix forward if it is not.

## Saves

Old saves do not carry over (plan.md 6.9): the state shape changed, the
new game uses its own versioned format under its own storage key
(`plcgame-next-save-v1`), and it never reads or corrupts old save data.
Returning players start a fresh island. This is stated in-game on the
creation sheet and in the menu, and in the README.

## Rollback

Revert the cutover PR (one merge commit) and redeploy `main`: that
restores the old game at root, the `/next/` preview assembly, the old
CI steps, and the old README in one step. Git history is the rollback;
nothing else (no data migration, no external service) needs undoing.
New-game saves made after cutover stay readable by the `/next/` preview
build in the reverted tree, since the save format/key do not change.
