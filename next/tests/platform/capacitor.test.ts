// Capacitor adapters (#253) against fake plugins and a fake host.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCapacitorHaptics, createCapacitorLifecycle, createCapacitorPlatform,
  createCapacitorStorage,
} from "../../src/platform/capacitor.ts";
import type { AppPlugin, CapacitorHost, PreferencesPlugin } from "../../src/platform/capacitor.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import type { HapticsAdapter, LifecycleAdapter, Platform } from "../../src/platform/types.ts";

function fakePreferences(fail = false): PreferencesPlugin & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async ({ key }) => {
      if (fail) throw new Error("native down");
      return { value: data.get(key) ?? null };
    },
    set: async ({ key, value }) => {
      if (fail) throw new Error("native down");
      data.set(key, value);
    },
    remove: async ({ key }) => {
      if (fail) throw new Error("native down");
      data.delete(key);
    },
  };
}

test("native storage round-trips and falls back to older webview data", async () => {
  const prefs = fakePreferences();
  const fallback = createMemoryStorage();
  const storage = createCapacitorStorage(prefs, fallback);
  await fallback.set("old", "from-localStorage");
  assert.equal(await storage.get("old"), "from-localStorage");
  await storage.set("k", "v");
  assert.equal(prefs.data.get("k"), "v");
  assert.equal(await storage.get("k"), "v");
  await storage.remove("old");
  assert.equal(await fallback.get("old"), null);
  await storage.remove("k");
  assert.equal(await storage.get("k"), null);
});

test("a failing native storage degrades to the fallback", async () => {
  const fallback = createMemoryStorage();
  const storage = createCapacitorStorage(fakePreferences(true), fallback);
  await storage.set("k", "v");
  assert.equal(await storage.get("k"), "v");
  await storage.remove("k");
  assert.equal(await storage.get("k"), null);
});

test("native haptics clamp, and a refusing plugin uses the browser haptics", async () => {
  const seen: (number | undefined)[] = [];
  const backup: string[] = [];
  const fallback: HapticsAdapter = {
    tap: () => backup.push("tap"),
    buzz: () => backup.push("buzz"),
  };
  const haptics = createCapacitorHaptics({
    vibrate: async (options) => {
      seen.push(options?.duration);
    },
  }, fallback);
  haptics.tap();
  haptics.buzz(10_000);
  assert.deepEqual(seen, [12, 500]);
  const refusing = createCapacitorHaptics({
    vibrate: () => Promise.reject(new Error("no")),
  }, fallback);
  refusing.tap();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(backup, ["tap"]);
  createCapacitorHaptics({
    vibrate: () => {
      throw new Error("sync");
    },
  }, fallback).buzz(5);
  assert.deepEqual(backup, ["tap", "buzz"]);
});

function fakeBase(): LifecycleAdapter & { set(visible: boolean): void } {
  let visible = true;
  const listeners = new Set<(visible: boolean) => void>();
  return {
    isVisible: () => visible,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (next) => {
      visible = next;
      for (const listener of listeners) listener(next);
    },
  };
}

test("lifecycle is visible only while page and native app are both active", () => {
  const base = fakeBase();
  let push: (state: { isActive: boolean }) => void = () => undefined;
  const app: AppPlugin = {
    addListener: async (_event, listener) => {
      push = listener;
      return { remove: async () => undefined };
    },
  };
  const lifecycle = createCapacitorLifecycle(app, base);
  const seen: boolean[] = [];
  const off = lifecycle.onChange((visible) => seen.push(visible));
  assert.equal(lifecycle.isVisible(), true);
  push({ isActive: false });
  assert.equal(lifecycle.isVisible(), false);
  base.set(false); // already hidden: no repeat
  push({ isActive: true });
  assert.equal(lifecycle.isVisible(), false, "page still hidden");
  base.set(true);
  assert.equal(lifecycle.isVisible(), true);
  assert.deepEqual(seen, [false, true]);
  off();
  push({ isActive: false });
  assert.deepEqual(seen, [false, true]);
});

test("lifecycle without the app plugin follows the page", () => {
  const base = fakeBase();
  const lifecycle = createCapacitorLifecycle(null, base);
  const seen: boolean[] = [];
  lifecycle.onChange((visible) => seen.push(visible));
  base.set(false);
  assert.deepEqual(seen, [false]);
});

function browserPlatform(): Platform {
  return {
    storage: createMemoryStorage(),
    audio: {
      unlock: () => undefined,
      play: () => Promise.resolve(),
      setMuted: () => undefined,
      isMuted: () => false,
    },
    haptics: { tap: () => undefined, buzz: () => undefined },
    lifecycle: fakeBase(),
  };
}

test("the Capacitor platform uses native plugins only where they exist", () => {
  const browser = browserPlatform();
  const bare: CapacitorHost = {
    isNativePlatform: () => true,
    isPluginAvailable: () => false,
    getPlugin: () => {
      throw new Error("not installed");
    },
  };
  const none = createCapacitorPlatform(bare, browser);
  assert.equal(none.storage, browser.storage);
  assert.equal(none.haptics, browser.haptics);
  assert.equal(none.audio, browser.audio);

  const full: CapacitorHost = {
    isNativePlatform: () => true,
    isPluginAvailable: () => true,
    getPlugin: <T>(name: string): T =>
      (name === "Preferences" ? fakePreferences()
        : name === "Haptics" ? { vibrate: async () => undefined }
        : { addListener: async () => ({ remove: async () => undefined }) }) as T,
  };
  const native = createCapacitorPlatform(full, browser);
  assert.notEqual(native.storage, browser.storage);
  assert.notEqual(native.haptics, browser.haptics);
  assert.equal(native.audio, browser.audio);
});

test("a host that throws on availability counts as no plugins", () => {
  const browser = browserPlatform();
  const host: CapacitorHost = {
    isNativePlatform: () => true,
    isPluginAvailable: () => {
      throw new Error("bridge");
    },
    getPlugin: () => {
      throw new Error("bridge");
    },
  };
  assert.equal(createCapacitorPlatform(host, browser).storage, browser.storage);
});
