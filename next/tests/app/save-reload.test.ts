// New game and Restore reload the page, and unloading fires the
// "app hidden" save (#267). A stopped autosave must leave the
// stored save as they set it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAutosave, discardSave, restorePrevious } from "../../src/app/autosave.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import { BACKUP_KEY, SAVE_KEY, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";

function setup() {
  const storage = createMemoryStorage();
  const state = createState(3);
  const autosave = createAutosave({ storage, getState: () => state, startMs: 0 });
  return { storage, state, autosave };
}

test("reload save after New game does not bring the old run back", async () => {
  const { storage, state, autosave } = setup();
  autosave.saveNow();
  autosave.stop();
  await discardSave(storage);
  assert.equal(autosave.saveNow(), false);
  assert.equal(await storage.get(SAVE_KEY), null);
  assert.equal(await storage.get(BACKUP_KEY), serializeSave(state));
});

test("reload save after Restore does not overwrite the restored run", async () => {
  const { storage, autosave } = setup();
  const previous = serializeSave(createState(4));
  await storage.set(BACKUP_KEY, previous);
  autosave.saveNow();
  autosave.stop();
  assert.equal(await restorePrevious(storage), true);
  assert.equal(autosave.saveNow(), false);
  assert.equal(await storage.get(SAVE_KEY), previous);
});

test("resume writes again when no reload follows", () => {
  const { autosave } = setup();
  autosave.stop();
  autosave.resume();
  assert.equal(autosave.saveNow(), true);
});
