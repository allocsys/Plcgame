# Plan

State (2026-12-16): main at `8f657ab` (#147). All planned work (phases 1-6, expansion A-H, brainstorm 1-6, HUD density) is done. Details are in the README and git history.

## Rules
- One branch and PR per chunk; merge when CI is green.
- `engine/` stays DOM-free; chance rolls use the passed `rng` or the world seed. No new LLM calls.
- New saved fields: default in `newGame`, validated in `cleanState`, covered by an old-save test. Bump `SAVE_V` and add a `MIGRATIONS` step in `turn.js` only if a field changes shape.
- New item: entry in `items.js`, icon in `view/icons.js`. New action: entry in `actions.js`, a `WORK` label in `turn.js`, stages in `steps.js`, commands in `intent.js`, craft entry in `craft.js` if built by hand.
- Keep `tests/coverage.test.mjs` passing with empty `GAPS`.
- Update README, run `scripts/check.mjs`, the tests and, for UI changes, `scripts/smoke.mjs`.

## Open
- Playtest and tune: all numbers are starting values.
