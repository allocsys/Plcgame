// In-memory storage adapter: the fallback when localStorage is unavailable
// (private mode, quota, a locked-down webview) and the fake tests use.
import type { StorageAdapter } from "./types.ts";

export function createMemoryStorage(initial: Record<string, string> = {}): StorageAdapter {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}
