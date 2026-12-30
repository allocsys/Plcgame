// Save boot + autosave guards (S6-T3, plan.md 6.9/11.6): the
// 30 s interval, the hidden write, scenario runs never writing,
// and -- the important one -- an unloadable (newer/corrupt) save
// is never overwritten, byte for byte, until a new game is
// explicitly started.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTOSAVE_MS, bootFromParams, bootState, createAutosave } from "../../src/app/autosave.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import type { StorageAdapter } from "../../src/platform/types.ts";
import { SAVE_KEY, SAVE_VERSION, parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState, livingParty } from "../../src/sim/state.ts";
import { startColony } from "../../src/sim/colony.ts";
import { step } from "../../src/sim/step.ts";

test("boot: no save is a fresh game; a good save loads", async () => {
  const storage = createMemoryStorage();
  const fresh = await bootState(storage, { fresh: false, seed: 42 });
  assert.equal(fresh.freshGame, true);
  assert.equal(fresh.saveBlocked, false);
  assert.equal(fresh.state.seed, 42);
  // A new game is a colony household, starter list seeded.
  assert.equal(fresh.state.colony.hostId, fresh.state.actors[0]?.id);
  assert.equal(livingParty(fresh.state).length, 3);
  assert.ok((fresh.state.colony.tasks.length ?? 0) > 0);
  assert.equal(fresh.state.colony.attritionGuard, undefined, "guard off");

  const played = createState(7);
  for (let n = 0; n < 100; n++) step(played, []);
  const raw = JSON.parse(serializeSave(played)) as { state: Record<string, unknown> };
  delete raw.state.colony; delete raw.state.daimon; // a pre-colony save
  await storage.set(SAVE_KEY, JSON.stringify(raw));
  const loaded = await bootState(storage, { fresh: false, seed: 42 });
  assert.equal(loaded.freshGame, false);
  assert.equal(loaded.saveBlocked, false);
  assert.equal(loaded.notice, "Save loaded.");
  assert.equal(loaded.state.seed, 7);
  assert.equal(loaded.state.step, played.step);
  // The save migrated on boot, hero = host; the migration stamp
  // is cleared once boot seeding has run (validate-2).
  assert.equal(loaded.state.colony.hostId, loaded.state.actors[0]?.id);
  assert.equal(loaded.state.colony.migratedStep, undefined);
  assert.equal(loaded.state.colony.realGame, true);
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

test("boot from URL: ?seed= never skips a stored save (#246)", async () => {
  const played = createState(7);
  for (let n = 0; n < 100; n++) step(played, []);
  const stored = serializeSave(played);
  const storage = createMemoryStorage({ [SAVE_KEY]: stored });

  // A seed in the URL, a real save in storage: the save wins.
  const boot = await bootFromParams(storage, new URLSearchParams("seed=5"), false);
  assert.equal(boot.freshGame, false);
  assert.equal(boot.saveBlocked, false);
  assert.equal(boot.state.seed, 7);
  assert.equal(boot.state.step, played.step);
  assert.equal(await storage.get(SAVE_KEY), stored, "save untouched at boot");

  // Autosave from that boot writes the loaded game, not a fresh island.
  const autosave = createAutosave({
    storage, getState: () => boot.state, blocked: boot.saveBlocked, startMs: 0,
  });
  assert.equal(autosave.saveNow(), true);
  const after = parseSave((await storage.get(SAVE_KEY)) as string);
  assert.ok(after.ok && after.state.seed === 7 && after.state.step === played.step);
});

test("boot from URL: seed seeds a new island; new=1 replaces the save", async () => {
  // No save: the seed is used and character creation shows.
  const empty = createMemoryStorage();
  const seeded = await bootFromParams(empty, new URLSearchParams("seed=5"), false);
  assert.equal(seeded.freshGame, true);
  assert.equal(seeded.state.seed, 5);

  // Seeded new game, then autosave, then a refresh of the same URL
  // resumes it instead of starting over.
  const autosave = createAutosave({ storage: empty, getState: () => seeded.state, startMs: 0 });
  assert.equal(autosave.saveNow(), true);
  for (let n = 0; n < 50; n++) step(seeded.state, []);
  assert.equal(autosave.saveNow(), true);
  const resumed = await bootFromParams(empty, new URLSearchParams("seed=5"), false);
  assert.equal(resumed.freshGame, false);
  assert.equal(resumed.state.step, seeded.state.step);

  // ?new=1 is the explicit restart, and may carry a seed.
  const restarted = await bootFromParams(empty, new URLSearchParams("new=1&seed=9"), false);
  assert.equal(restarted.freshGame, true);
  assert.equal(restarted.state.seed, 9);
  assert.equal(await empty.get(SAVE_KEY), null);
});

test("boot from URL: a blocked save stays blocked whatever the seed", async () => {
  const stored = JSON.stringify({ version: SAVE_VERSION + 1, seed: 7, state: {} });
  const storage = createMemoryStorage({ [SAVE_KEY]: stored });
  const boot = await bootFromParams(storage, new URLSearchParams("seed=5"), false);
  assert.equal(boot.saveBlocked, true);
  assert.equal(await storage.get(SAVE_KEY), stored);
});

test("boot from URL: scenarios use the seed and never read or write storage", async () => {
  const stored = serializeSave(createState(7));
  const storage = createMemoryStorage({ [SAVE_KEY]: stored });
  const boot = await bootFromParams(storage, new URLSearchParams("scenario=walk&seed=5"), true);
  assert.equal(boot.state.seed, 5);
  assert.equal(boot.freshGame, false);
  assert.equal(boot.state.colony.cap, 6, "scenarios are colony states");
  assert.equal(boot.state.colony.firstDay, undefined, "unbegun: script-driven");
  assert.equal(await storage.get(SAVE_KEY), stored);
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

test("boot: disabled colony migrates keeping its list; colony save untouched", async () => {
  // A save from the flag era with colony switched off (guard on):
  // boot migrates it, keeps the list, guard stays off (decision).
  const off = createState(7);
  startColony(off);
  (off.colony as { enabled?: boolean }).enabled = false;
  off.colony.attritionGuard = true;
  off.colony.tasks.push({
    id: 9, act: "chop", priority: 3, claimedBy: null,
    glyph: "…", reason: "waiting", refusals: [],
  });
  off.colony.nextTaskId = 10;
  const storage = createMemoryStorage({ [SAVE_KEY]: serializeSave(off) });
  const boot = await bootState(storage, { fresh: false, seed: 42 });
  assert.equal(boot.state.colony.tasks.length, 1, "list kept, no starter");
  assert.equal(boot.state.colony.attritionGuard, undefined, "guard off");

  // An already-colony save boots as-is: no re-migration, list kept.
  const on = createState(8);
  startColony(on);
  on.step = 1234;
  const storage2 = createMemoryStorage({ [SAVE_KEY]: serializeSave(on) });
  const boot2 = await bootState(storage2, { fresh: false, seed: 42 });
  assert.equal(boot2.state.colony.migratedStep, undefined, "not re-migrated");
  assert.equal(boot2.state.colony.tasks.length, 0);
});
