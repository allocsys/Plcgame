// Save boot + autosave guards (S6-T3, plan.md 6.9/11.6): the
// 30 s interval, the hidden write, scenario runs never writing,
// and -- the important one -- an unloadable (newer/corrupt) save
// is never overwritten, byte for byte, until a new game is
// explicitly started.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTOSAVE_MS, bootState, createAutosave } from "../../src/app/autosave.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import type { StorageAdapter } from "../../src/platform/types.ts";
import { SAVE_KEY, SAVE_VERSION, parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("boot: no save is a fresh game; a good save loads", async () => {
  const storage = createMemoryStorage();
  const fresh = await bootState(storage, { fresh: false, seed: 42 });
  assert.equal(fresh.freshGame, true);
  assert.equal(fresh.saveBlocked, false);
  assert.equal(fresh.state.seed, 42);

  const played = createState(7);
  for (let n = 0; n < 100; n++) step(played, []);
  await storage.set(SAVE_KEY, serializeSave(played));
  const loaded = await bootState(storage, { fresh: false, seed: 42 });
  assert.equal(loaded.freshGame, false);
  assert.equal(loaded.saveBlocked, false);
  assert.equal(loaded.notice, "Save loaded.");
  assert.equal(loaded.state.seed, 7);
  assert.equal(loaded.state.step, played.step);
});

test("boot: newer and corrupt saves block autosave and stay untouched", async () => {
  for (const stored of [
    JSON.stringify({ version: SAVE_VERSION + 1, seed: 7, state: {} }),
    "not json at all {{{",
    JSON.stringify({ version: 0, seed: 7, state: {} }),
  ]) {
    const storage = createMemoryStorage({ [SAVE_KEY]: stored });
    const boot = await bootState(storage, { fresh: false, seed: 42 });
    assert.equal(boot.saveBlocked, true, stored);
    assert.equal(boot.freshGame, false);
    assert.match(boot.notice ?? "", /Could not load the save:/);
    assert.match(boot.notice ?? "", /Autosave is off so it stays untouched/);
    // Interval ticks and hidden-writes alike must not touch it.
    const autosave = createAutosave({
      storage, getState: () => boot.state,
      blocked: boot.saveBlocked, startMs: 0,
    });
    assert.equal(autosave.blocked, true);
    assert.equal(autosave.tick(AUTOSAVE_MS), false);
    assert.equal(autosave.tick(AUTOSAVE_MS * 10), false);
    assert.equal(autosave.saveNow(), false);
    assert.equal(await storage.get(SAVE_KEY), stored, "stored save untouched");
    // Explicit new game is the only way past it: key removed.
    const restarted = await bootState(storage, { fresh: true, seed: 9 });
    assert.equal(restarted.freshGame, true);
    assert.equal(restarted.saveBlocked, false);
    assert.equal(await storage.get(SAVE_KEY), null);
  }
});

test("autosave: writes on the 30s interval and on demand, not before", async () => {
  const storage = createMemoryStorage();
  const state = createState(11);
  const autosave = createAutosave({ storage, getState: () => state, startMs: 1000 });
  assert.equal(autosave.blocked, false);
  assert.equal(autosave.tick(1000 + AUTOSAVE_MS - 1), false);
  assert.equal(await storage.get(SAVE_KEY), null, "nothing written early");
  assert.equal(autosave.tick(1000 + AUTOSAVE_MS), true);
  const first = await storage.get(SAVE_KEY);
  assert.ok(first && parseSave(first).ok, "interval write is a loadable save");
  // The interval re-arms from the write, not from boot.
  step(state, []);
  assert.equal(autosave.tick(1000 + AUTOSAVE_MS * 2 - 1), false);
  assert.equal(await storage.get(SAVE_KEY), first);
  assert.equal(autosave.tick(1000 + AUTOSAVE_MS * 2), true);
  const second = await storage.get(SAVE_KEY);
  assert.ok(second && second !== first, "second write carries the new step");
  // Hidden-app write is immediate, interval or not.
  step(state, []);
  assert.equal(autosave.saveNow(), true);
  const third = await storage.get(SAVE_KEY);
  assert.ok(third && third !== second);
  const reloaded = parseSave(third as string);
  assert.ok(reloaded.ok && reloaded.state.step === state.step);
});

test("autosave: scenario runs never write; broken storage never crashes", async () => {
  const storage = createMemoryStorage();
  const state = createState(11);
  const scenario = createAutosave({
    storage, getState: () => state, scenario: true, startMs: 0,
  });
  assert.equal(scenario.tick(AUTOSAVE_MS * 5), false);
  assert.equal(scenario.saveNow(), false);
  assert.equal(await storage.get(SAVE_KEY), null);

  const throwing: StorageAdapter = {
    get: () => Promise.resolve(null),
    set: () => { throw new Error("quota"); },
    remove: () => Promise.resolve(),
  };
  const rejecting: StorageAdapter = {
    get: () => Promise.resolve(null),
    set: () => Promise.reject(new Error("denied")),
    remove: () => Promise.resolve(),
  };
  for (const broken of [throwing, rejecting]) {
    const autosave = createAutosave({ storage: broken, getState: () => state, startMs: 0 });
    assert.equal(autosave.saveNow(), broken === rejecting);
    assert.equal(autosave.tick(AUTOSAVE_MS), broken === rejecting);
  }
  // Let the rejected write settle: no unhandled rejection.
  await new Promise((resolve) => setTimeout(resolve, 0));
});
