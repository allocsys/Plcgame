// Save safety (#267, plan.md 6.9): a failed write is reported (once, and
// again on recovery), a save that parses but crashes the sim never starts
// the game, and New game keeps the run it replaces so a mis-tap is not final.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bootState, createAutosave, discardSave, restorePrevious,
} from "../../src/app/autosave.ts";
import type { StorageLike } from "../../src/platform/browser.ts";
import { createLocalStorageAdapter } from "../../src/platform/browser.ts";
import type { PreferencesPlugin } from "../../src/platform/capacitor.ts";
import { createCapacitorStorage } from "../../src/platform/capacitor.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import type { StorageAdapter } from "../../src/platform/types.ts";
import { BACKUP_KEY, SAVE_KEY, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function playedSave(seed: number, steps: number): string {
  const state = createState(seed);
  for (let n = 0; n < steps; n++) step(state, []);
  return serializeSave(state);
}

test("a rejected write is reported once, then again on recovery and relapse", async () => {
  let rejecting = true;
  const storage: StorageAdapter = {
    get: () => Promise.resolve(null),
    set: () => (rejecting ? Promise.reject(new Error("quota")) : Promise.resolve()),
    remove: () => Promise.resolve(),
  };
  const events: string[] = [];
  const autosave = createAutosave({
    storage, getState: () => createState(11), startMs: 0,
    onWriteFailure: () => { events.push("failed"); },
    onWriteRecovered: () => { events.push("recovered"); },
  });
  autosave.saveNow();
  await settle();
  autosave.saveNow();
  await settle();
  assert.deepEqual(events, ["failed"], "reported once, not on every write");
  rejecting = false;
  autosave.saveNow();
  await settle();
  assert.deepEqual(events, ["failed", "recovered"]);
  rejecting = true;
  autosave.saveNow();
  await settle();
  assert.deepEqual(events, ["failed", "recovered", "failed"]);
});

test("a backend that only keeps memory counts as a failed write", async () => {
  let durable = false;
  const storage: StorageAdapter = {
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    persistent: () => durable,
  };
  const events: string[] = [];
  const autosave = createAutosave({
    storage, getState: () => createState(11), startMs: 0,
    onWriteFailure: () => { events.push("failed"); },
    onWriteRecovered: () => { events.push("recovered"); },
  });
  autosave.saveNow();
  await settle();
  assert.deepEqual(events, ["failed"]);
  durable = true;
  autosave.saveNow();
  await settle();
  assert.deepEqual(events, ["failed", "recovered"]);
});

test("a storage that throws is reported, and a throwing notice never escapes", async () => {
  const throwing: StorageAdapter = {
    get: () => Promise.resolve(null),
    set: () => { throw new Error("denied"); },
    remove: () => Promise.resolve(),
  };
  let told = 0;
  const autosave = createAutosave({
    storage: throwing, getState: () => createState(11), startMs: 0,
    onWriteFailure: () => { told += 1; throw new Error("notice failed"); },
  });
  assert.equal(autosave.saveNow(), false);
  assert.equal(told, 1);
});

test("the localStorage adapter reports when it degraded to memory", async () => {
  const failing: StorageLike = {
    getItem: () => null,
    setItem: () => { throw new Error("quota"); },
    removeItem: () => undefined,
  };
  const adapter = createLocalStorageAdapter(failing);
  assert.equal(adapter.persistent?.(), true);
  await adapter.set("k", "v");
  assert.equal(adapter.persistent?.(), false);
  assert.equal(await adapter.get("k"), "v", "still readable for this session");
  assert.equal(createLocalStorageAdapter(null).persistent?.(), false);
});

test("the Capacitor adapter reports a failed native write", async () => {
  const plugin: PreferencesPlugin = {
    get: () => Promise.resolve({ value: null }),
    set: () => Promise.reject(new Error("native down")),
    remove: () => Promise.resolve(),
  };
  const durableFallback = createLocalStorageAdapter({
    getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
  });
  const onDurable = createCapacitorStorage(plugin, durableFallback);
  assert.equal(onDurable.persistent?.(), true);
  await onDurable.set("k", "v");
  assert.equal(onDurable.persistent?.(), true, "the webview copy is still durable");

  const onMemory = createCapacitorStorage(plugin, createLocalStorageAdapter(null));
  await onMemory.set("k", "v");
  assert.equal(onMemory.persistent?.(), false);
});

test("New game keeps the run it replaces and boots a fresh island", async () => {
  const played = playedSave(7, 100);
  const storage = createMemoryStorage({ [SAVE_KEY]: played });
  const boot = await bootState(storage, { fresh: true, seed: 9 });
  assert.equal(boot.freshGame, true);
  assert.equal(boot.hasBackup, true);
  assert.equal(await storage.get(SAVE_KEY), null);
  assert.equal(await storage.get(BACKUP_KEY), played);
});

test("a second New game tap does not overwrite the backup with an empty island", async () => {
  const played = playedSave(7, 100);
  const storage = createMemoryStorage({ [SAVE_KEY]: played });
  await discardSave(storage);
  await storage.set(SAVE_KEY, playedSave(9, 0)); // the fresh island, autosaved
  await discardSave(storage);
  assert.equal(await storage.get(SAVE_KEY), null);
  assert.equal(await storage.get(BACKUP_KEY), played, "the real run is still the backup");
});

test("an unreadable save is backed up only when there is no good backup", async () => {
  const storage = createMemoryStorage({ [SAVE_KEY]: "not json {{{" });
  await discardSave(storage);
  assert.equal(await storage.get(BACKUP_KEY), "not json {{{");

  const played = playedSave(7, 100);
  const kept = createMemoryStorage({ [SAVE_KEY]: "not json {{{", [BACKUP_KEY]: played });
  await discardSave(kept);
  assert.equal(await kept.get(BACKUP_KEY), played);
  assert.equal(await kept.get(SAVE_KEY), null);
});

test("a backup that cannot be written never blocks New game", async () => {
  const inner = createMemoryStorage({ [SAVE_KEY]: playedSave(7, 10) });
  const storage: StorageAdapter = {
    get: (key) => inner.get(key),
    set: (key, value) => (key === BACKUP_KEY
      ? Promise.reject(new Error("quota")) : inner.set(key, value)),
    remove: (key) => inner.remove(key),
  };
  await discardSave(storage);
  assert.equal(await inner.get(SAVE_KEY), null);
});

test("restore swaps the save and its backup, so nothing is lost", async () => {
  const older = playedSave(7, 100);
  const newer = playedSave(9, 30);
  const storage = createMemoryStorage({ [SAVE_KEY]: newer, [BACKUP_KEY]: older });
  assert.equal(await restorePrevious(storage), true);
  assert.equal(await storage.get(SAVE_KEY), older);
  assert.equal(await storage.get(BACKUP_KEY), newer);
  // And it swaps back.
  assert.equal(await restorePrevious(storage), true);
  assert.equal(await storage.get(SAVE_KEY), newer);
  assert.equal(await storage.get(BACKUP_KEY), older);
});

test("restore with no current save just brings the backup back", async () => {
  const older = playedSave(7, 100);
  const storage = createMemoryStorage({ [BACKUP_KEY]: older });
  assert.equal(await restorePrevious(storage), true);
  assert.equal(await storage.get(SAVE_KEY), older);
  assert.equal(await storage.get(BACKUP_KEY), null);
});

test("restore changes nothing when the backup is missing or unreadable", async () => {
  const current = playedSave(9, 30);
  const none = createMemoryStorage({ [SAVE_KEY]: current });
  assert.equal(await restorePrevious(none), false);
  assert.equal(await none.get(SAVE_KEY), current);

  const bad = createMemoryStorage({ [SAVE_KEY]: current, [BACKUP_KEY]: "garbage" });
  assert.equal(await restorePrevious(bad), false);
  assert.equal(await bad.get(SAVE_KEY), current);
  assert.equal(await bad.get(BACKUP_KEY), "garbage");
});

test("a save that parses but crashes the sim never starts the game", async () => {
  const stored = playedSave(7, 100);
  const storage = createMemoryStorage({ [SAVE_KEY]: stored });
  const boom: typeof step = () => { throw new Error("boom"); };
  const boot = await bootState(storage, { fresh: false, seed: 42, runStep: boom });
  assert.equal(boot.saveBlocked, true);
  assert.equal(boot.freshGame, false);
  assert.equal(boot.state.seed, 42, "a fresh island, not the crashing save");
  assert.match(boot.notice ?? "", /Could not load the save: it crashed the game \(boom\)/);
  assert.doesNotMatch(boot.notice ?? "", /Restore previous run/);
  const autosave = createAutosave({
    storage, getState: () => boot.state, blocked: boot.saveBlocked, startMs: 0,
  });
  assert.equal(autosave.saveNow(), false);
  assert.equal(await storage.get(SAVE_KEY), stored, "stored save untouched");
});

test("a crashing save offers the previous run when one is stored", async () => {
  const storage = createMemoryStorage({
    [SAVE_KEY]: playedSave(7, 100), [BACKUP_KEY]: playedSave(8, 50),
  });
  const boom: typeof step = () => { throw new Error("boom"); };
  const boot = await bootState(storage, { fresh: false, seed: 42, runStep: boom });
  assert.equal(boot.saveBlocked, true);
  assert.equal(boot.hasBackup, true);
  assert.match(boot.notice ?? "", /Menu > Restore previous run or New game starts over/);
});
