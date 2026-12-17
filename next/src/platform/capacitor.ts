// Capacitor platform (#253, plan.md 6.10): native storage, haptics and app
// lifecycle behind the same interfaces as the browser ones. This file never
// imports @capacitor/core: the host (capacitor-host.ts) is passed in, so it
// runs under tests with a fake. A plugin that is not installed in the
// native project is reported unavailable by the host and its browser
// adapter stays in use, so the game always runs. Plugin packages
// (@capacitor/preferences, @capacitor/haptics, @capacitor/app) are added to
// next/package.json when the Android build needs them.
import type {
  HapticsAdapter, LifecycleAdapter, LifecycleListener, Platform, StorageAdapter,
} from "./types.ts";

export interface PreferencesPlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}
export interface HapticsPlugin {
  vibrate(options?: { duration?: number }): Promise<void>;
}
export interface AppPlugin {
  addListener(
    event: "appStateChange",
    listener: (state: { isActive: boolean }) => void,
  ): Promise<{ remove(): Promise<void> }>;
}

export interface CapacitorHost {
  isNativePlatform(): boolean;
  isPluginAvailable(name: string): boolean;
  getPlugin<T>(name: string): T;
}

// Native key-value storage. A save from before native storage lives in the
// webview's localStorage (the fallback), so a miss falls through to it, and
// a failing native call degrades to it instead of losing the write.
export function createCapacitorStorage(
  plugin: PreferencesPlugin,
  fallback: StorageAdapter,
): StorageAdapter {
  let nativeOk = true;
  return {
    async get(key) {
      try {
        const { value } = await plugin.get({ key });
        if (value !== null) return value;
      } catch {
        // fall through to the fallback
      }
      return fallback.get(key);
    },
    async set(key, value) {
      try {
        await plugin.set({ key, value });
        nativeOk = true;
      } catch {
        nativeOk = false;
        await fallback.set(key, value);
      }
    },
    async remove(key) {
      try {
        await plugin.remove({ key });
      } catch {
        // the fallback copy is removed below either way
      }
      await fallback.remove(key);
    },
    // Durable while native writes work; after a failure only as durable as
    // the webview fallback says it is.
    persistent: () => nativeOk || fallback.persistent?.() !== false,
  };
}

export function createCapacitorHaptics(
  plugin: HapticsPlugin,
  fallback: HapticsAdapter,
): HapticsAdapter {
  const run = (ms: number, backup: () => void): void => {
    try {
      void plugin.vibrate({ duration: Math.max(0, Math.min(500, Math.round(ms))) }).catch(backup);
    } catch {
      backup();
    }
  };
  return {
    tap: () => run(12, () => fallback.tap()),
    buzz: (ms) => run(Number.isFinite(ms) ? ms : 60, () => fallback.buzz(ms)),
  };
}

// Visible means the page is visible and the native app is in the foreground:
// the app plugin reports backgrounding that a webview may not surface as a
// visibilitychange. Listeners hear only real changes of the combined state.
export function createCapacitorLifecycle(
  app: AppPlugin | null,
  base: LifecycleAdapter,
): LifecycleAdapter {
  let active = true;
  let last = base.isVisible();
  const listeners = new Set<LifecycleListener>();
  const current = (): boolean => active && base.isVisible();
  const notify = (): void => {
    const visible = current();
    if (visible === last) return;
    last = visible;
    for (const listener of [...listeners]) listener(visible);
  };
  base.onChange(notify);
  if (app) {
    try {
      void app
        .addListener("appStateChange", (state) => {
          active = state.isActive;
          notify();
        })
        .catch(() => undefined);
    } catch {
      // No app plugin: the page visibility alone drives the lifecycle.
    }
  }
  return {
    isVisible: current,
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// Native platform where plugins exist; every other piece stays as the
// browser platform has it (audio is WebAudio in the webview too).
export function createCapacitorPlatform(host: CapacitorHost, browser: Platform): Platform {
  const has = (name: string): boolean => {
    try {
      return host.isPluginAvailable(name);
    } catch {
      return false;
    }
  };
  return {
    storage: has("Preferences")
      ? createCapacitorStorage(host.getPlugin<PreferencesPlugin>("Preferences"), browser.storage)
      : browser.storage,
    audio: browser.audio,
    haptics: has("Haptics")
      ? createCapacitorHaptics(host.getPlugin<HapticsPlugin>("Haptics"), browser.haptics)
      : browser.haptics,
    lifecycle: createCapacitorLifecycle(
      has("App") ? host.getPlugin<AppPlugin>("App") : null,
      browser.lifecycle,
    ),
  };
}
