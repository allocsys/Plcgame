// Platform adapters (S1-T8): storage round-trips through the memory fake
// and a fake localStorage, failure degradation, guarded haptics, the
// audio stub and visibility lifecycle with a fake document.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAudioStub, createHaptics, createLocalStorageAdapter, createVisibilityLifecycle,
} from "../../src/platform/browser.ts";
import type { StorageLike, VisibilityDocument } from "../../src/platform/browser.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";

test("memory storage round-trips set, get and remove", async () => {
  const storage = createMemoryStorage();
  assert.equal(await storage.get("save"), null);
  await storage.set("save", "{\"step\":1}");
  assert.equal(await storage.get("save"), "{\"step\":1}");
  await storage.set("save", "{\"step\":2}");
  assert.equal(await storage.get("save"), "{\"step\":2}");
  await storage.remove("save");
  assert.equal(await storage.get("save"), null);
});

test("localStorage adapter round-trips through a fake backend", async () => {
  const data = new Map<string, string>();
  const backend: StorageLike = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
  const storage = createLocalStorageAdapter(backend);
  await storage.set("seed", "42");
  assert.equal(data.get("seed"), "42", "written through to the backend");
  assert.equal(await storage.get("seed"), "42");
  await storage.remove("seed");
  assert.equal(await storage.get("seed"), null);
});

test("a throwing storage backend degrades to memory instead of crashing", async () => {
  const backend: StorageLike = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  const storage = createLocalStorageAdapter(backend);
  await storage.set("k", "v");
  assert.equal(await storage.get("k"), "v");
  await storage.remove("k");
  assert.equal(await storage.get("k"), null);
});

test("no backend at all still round-trips in memory", async () => {
  const storage = createLocalStorageAdapter(null);
  await storage.set("k", "v");
  assert.equal(await storage.get("k"), "v");
});

test("haptics tap and buzz through the vibrate function, clamped", () => {
  const seen: (number | number[])[] = [];
  const haptics = createHaptics((pattern) => {
    seen.push(pattern);
    return true;
  });
  haptics.tap();
  haptics.buzz(120);
  haptics.buzz(10_000);
  assert.deepEqual(seen, [12, 120, 500]);
});

test("haptics without vibrate, or with a throwing one, never throws", () => {
  createHaptics(null).tap();
  createHaptics(() => {
    throw new Error("nope");
  }).buzz(50);
});

test("audio stub accepts play and tracks mute", async () => {
  const audio = createAudioStub();
  audio.unlock();
  await audio.play("chop");
  assert.equal(audio.isMuted(), false);
  audio.setMuted(true);
  assert.equal(audio.isMuted(), true);
  await audio.play("chop");
});

test("visibility lifecycle reports changes and unsubscribes", () => {
  const listeners = new Set<() => void>();
  const doc: VisibilityDocument = {
    hidden: false,
    visibilityState: "visible",
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
  };
  const lifecycle = createVisibilityLifecycle(doc);
  assert.equal(lifecycle.isVisible(), true);
  const seen: boolean[] = [];
  const off = lifecycle.onChange((visible) => seen.push(visible));
  doc.hidden = true;
  doc.visibilityState = "hidden";
  for (const listener of listeners) listener();
  assert.equal(lifecycle.isVisible(), false);
  doc.hidden = false;
  doc.visibilityState = "visible";
  for (const listener of listeners) listener();
  assert.deepEqual(seen, [false, true]);
  off();
  assert.equal(listeners.size, 0);
});

test("lifecycle without a document reports visible and never fires", () => {
  const lifecycle = createVisibilityLifecycle(null);
  assert.equal(lifecycle.isVisible(), true);
  const off = lifecycle.onChange(() => { throw new Error("must not fire"); });
  off();
});
