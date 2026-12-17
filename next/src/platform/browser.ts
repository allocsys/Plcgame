// Browser platform implementations (S1-T8): localStorage storage with a
// memory fallback, a silent WebAudio-ready stub, guarded navigator.vibrate
// haptics and visibility lifecycle. Every browser global is feature-checked
// so the game still runs where one is missing, and each factory takes its
// dependency as an optional argument so tests can pass fakes.
import { createWebAudioAdapter } from "./audio.ts";
import { createMemoryStorage } from "./memory-storage.ts";
import type {
  AudioAdapter, HapticsAdapter, LifecycleAdapter, LifecycleListener, Platform, StorageAdapter,
} from "./types.ts";

// The slice of the Web Storage API the adapter needs.
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null; // accessing localStorage itself can throw in some webviews
  }
}

// localStorage-backed storage. A throwing backend (quota, private mode)
// degrades to memory for the rest of the session instead of crashing.
export function createLocalStorageAdapter(
  backend: StorageLike | null = browserStorage(),
): StorageAdapter {
  const fallback = createMemoryStorage();
  let broken = backend === null;
  return {
    async get(key) {
      if (broken || !backend) return fallback.get(key);
      try {
        return backend.getItem(key);
      } catch {
        broken = true;
        return fallback.get(key);
      }
    },
    async set(key, value) {
      if (broken || !backend) return fallback.set(key, value);
      try {
        backend.setItem(key, value);
      } catch {
        broken = true;
        await fallback.set(key, value);
      }
    },
    async remove(key) {
      if (broken || !backend) return fallback.remove(key);
      try {
        backend.removeItem(key);
      } catch {
        broken = true;
        await fallback.remove(key);
      }
    },
    persistent: () => !broken,
  };
}

// Silent audio stub: tracks mute, accepts play requests, makes no sound.
// The browser platform uses the WebAudio adapter (audio.ts); the stub stays
// for tests and as a no-sound fallback.
export function createAudioStub(): AudioAdapter {
  let muted = false;
  return {
    unlock: () => undefined,
    play: () => Promise.resolve(),
    setMuted: (next) => {
      muted = next;
    },
    isMuted: () => muted,
  };
}

export type VibrateFn = (pattern: number | number[]) => boolean;

function browserVibrate(): VibrateFn | null {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return null;
  return (pattern) => navigator.vibrate(pattern);
}

export function createHaptics(vibrate: VibrateFn | null = browserVibrate()): HapticsAdapter {
  const run = (pattern: number): void => {
    if (!vibrate) return;
    try {
      vibrate(Math.max(0, Math.min(500, Math.round(pattern))));
    } catch {
      // Haptics are decoration; a refusing platform is not an error.
    }
  };
  return {
    tap: () => run(12),
    buzz: (ms) => run(Number.isFinite(ms) ? ms : 60),
  };
}

// The slice of document the lifecycle adapter needs.
export interface VisibilityDocument {
  hidden: boolean;
  visibilityState?: string;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

function browserDocument(): VisibilityDocument | null {
  return typeof document !== "undefined" ? document : null;
}

// visibilitychange lifecycle: hidden means paused in solo (plan.md 6.10).
// Without a document (tests, a worker) it reports visible and never fires.
export function createVisibilityLifecycle(
  doc: VisibilityDocument | null = browserDocument(),
): LifecycleAdapter {
  const isVisible = (): boolean => {
    if (!doc) return true;
    return doc.visibilityState ? doc.visibilityState === "visible" : !doc.hidden;
  };
  return {
    isVisible,
    onChange: (listener: LifecycleListener) => {
      if (!doc) return () => undefined;
      const handler = (): void => listener(isVisible());
      doc.addEventListener("visibilitychange", handler);
      return () => doc.removeEventListener("visibilitychange", handler);
    },
  };
}

export function createBrowserPlatform(): Platform {
  return {
    storage: createLocalStorageAdapter(),
    audio: createWebAudioAdapter(),
    haptics: createHaptics(),
    lifecycle: createVisibilityLifecycle(),
  };
}
