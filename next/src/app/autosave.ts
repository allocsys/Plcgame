// Save boot + autosave (S6-T3, plan.md 6.9/11.6): load the
// stored save at start, then write it back every 30 s of real
// time and whenever the app is hidden. Extracted from main.ts
// so the guards are testable without a browser:
//
// - A save that fails to load (unknown/newer version, corrupt
//   data) is never overwritten: boot falls back to a fresh
//   island with autosave blocked, and the stored text stays
//   byte-for-byte untouched until the player explicitly starts
//   a new game (which removes the key first).
// - Scenario runs (perf gate) never write a save.
// - A throwing/rejecting storage backend never crashes a frame.
import type { StorageAdapter } from "../platform/types.ts";
import { SAVE_KEY, parseSave, serializeSave } from "../sim/save.ts";
import type { SimState } from "../sim/state.ts";
import { createState } from "../sim/state.ts";

export const AUTOSAVE_MS = 30_000;

export interface BootResult {
  state: SimState;
  notice: string | null;
  // True when a stored save could not be loaded: autosave must
  // stay off so the unreadable save is preserved untouched.
  saveBlocked: boolean;
  // True when there was no save at all: show character creation.
  freshGame: boolean;
}

export async function bootState(
  storage: StorageAdapter,
  opts: { fresh: boolean; seed: number },
): Promise<BootResult> {
  if (opts.fresh) await storage.remove(SAVE_KEY);
  const saved = opts.fresh ? null : await storage.get(SAVE_KEY);
  if (!saved) {
    return { state: createState(opts.seed), notice: null, saveBlocked: false, freshGame: true };
  }
  const loaded = parseSave(saved);
  if (loaded.ok) {
    return { state: loaded.state, notice: "Save loaded.", saveBlocked: false, freshGame: false };
  }
  return {
    state: createState(opts.seed),
    notice:
      `Could not load the save: ${loaded.reason}. ` +
      "Autosave is off so it stays untouched; Menu > New game starts over.",
    saveBlocked: true,
    freshGame: false,
  };
}

// The seed named by ?seed=N, or a random one. A seed only ever
// seeds a NEW island; it never decides whether a save is loaded.
export function seedFromParams(params: URLSearchParams): number {
  const raw = params.get("seed");
  const parsed = raw === null ? Number.NaN : Number(raw);
  if (Number.isFinite(parsed)) return Math.floor(parsed);
  return Math.floor(Math.random() * 0xffffffff) ^ (Date.now() & 0xffff);
}

// The boot decision from the page URL (#246). Scenario runs get a
// seeded island and touch no storage (autosave is off for them).
// Everything else goes through bootState: a stored save loads
// whatever ?seed= says; the seed only applies when there is no
// save, or with ?new=1.
export async function bootFromParams(
  storage: StorageAdapter,
  params: URLSearchParams,
  inScenario: boolean,
): Promise<BootResult> {
  const seed = seedFromParams(params);
  if (inScenario) {
    return { state: createState(seed), notice: null, saveBlocked: false, freshGame: false };
  }
  return bootState(storage, { fresh: params.get("new") === "1", seed });
}

export interface Autosave {
  // Frame hook: writes when the 30 s interval has elapsed.
  // Returns true when a write was issued.
  tick(nowMs: number): boolean;
  // Immediate write (app hidden). Returns true when issued.
  saveNow(): boolean;
  readonly blocked: boolean;
}

export function createAutosave(deps: {
  storage: StorageAdapter;
  getState: () => SimState;
  blocked?: boolean;
  scenario?: boolean;
  startMs: number;
}): Autosave {
  const blocked = deps.blocked === true || deps.scenario === true;
  let nextAt = deps.startMs + AUTOSAVE_MS;
  const saveNow = (): boolean => {
    if (blocked) return false;
    try {
      void Promise.resolve(
        deps.storage.set(SAVE_KEY, serializeSave(deps.getState())),
      ).catch(() => undefined);
    } catch {
      return false; // a broken backend must not crash the frame
    }
    return true;
  };
  return {
    blocked,
    saveNow,
    tick(nowMs: number): boolean {
      if (nowMs < nextAt) return false;
      nextAt = nowMs + AUTOSAVE_MS;
      return saveNow();
    },
  };
}
