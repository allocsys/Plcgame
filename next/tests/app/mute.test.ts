import assert from "node:assert/strict";
import { test } from "node:test";
import { MUTE_KEY, loadMute, setMute } from "../../src/app/mute.ts";
import { createAudioStub } from "../../src/platform/browser.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import type { StorageAdapter } from "../../src/platform/types.ts";

const broken: StorageAdapter = {
  get: () => Promise.reject(new Error("no storage")),
  set: () => Promise.reject(new Error("no storage")),
  remove: () => Promise.reject(new Error("no storage")),
};

test("sound is on when nothing is stored", async () => {
  const audio = createAudioStub();
  await loadMute(createMemoryStorage(), audio);
  assert.equal(audio.isMuted(), false);
});

test("muting applies at once and is remembered for the next boot", async () => {
  const storage = createMemoryStorage();
  const audio = createAudioStub();
  setMute(storage, audio, true);
  assert.equal(audio.isMuted(), true);
  await Promise.resolve();
  assert.equal(await storage.get(MUTE_KEY), "1");
  const next = createAudioStub();
  await loadMute(storage, next);
  assert.equal(next.isMuted(), true);
  setMute(storage, next, false);
  await Promise.resolve();
  const after = createAudioStub();
  await loadMute(storage, after);
  assert.equal(after.isMuted(), false);
});

test("a storage that fails neither crashes nor blocks the toggle", async () => {
  const audio = createAudioStub();
  await loadMute(broken, audio);
  assert.equal(audio.isMuted(), false);
  setMute(broken, audio, true);
  assert.equal(audio.isMuted(), true);
});
