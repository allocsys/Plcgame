// Save boot + autosave (S6-T3, plan.md 6.9/11.6): load the
// stored save at start, then write it back every 30 s of real
// time and whenever the app is hidden. Extracted from main.ts
// so the guards are testable without a browser:
//
// - A save that fails to load (unknown/newer version, corrupt
//   data) is never overwritten: boot falls back to a fresh
//   island with autosave blocked, and the stored text stays
//   byte-for-byte untouched until the player explicitly starts
//   a new game (which backs it up, then removes the key).
// - A save that parses but crashes the sim in its first steps is
//   treated the same way (#267): the game never starts from it.
// - New game keeps the run it replaces under BACKUP_KEY, and
//   Menu > Restore previous run swaps it back (#267).
// - A write that stops reaching storage is reported once, and
//   again when writes work again (#267).
// - Scenario runs (perf gate) never write a save.
// - A throwing/rejecting storage backend never crashes a frame.
import type { StorageAdapter } from "../platform/types.ts";
import { BACKUP_KEY, SAVE_KEY, parseSave, serializeSave } from "../sim/save.ts";
import type { SimState } from "../sim/state.ts";
import { createState } from "../sim/state.ts";
import { ensureColony, newColonyGame } from "../sim/colony-start.ts";
import { step } from "../sim/step.ts";

export const AUTOSAVE_MS = 30_000;
// Steps a loaded save is run through, on a second copy, before the
// game starts from it.
export const BOOT_CHECK_STEPS = 120;

export const SAVE_FAILED_NOTICE =
  "Could not store your progress: this device is blocking or out of storage. " +
  "Closing the game now would lose this run.";
export const SAVE_RECOVERED_NOTICE = "Saving works again.";

export interface BootResult {
  state: SimState;
  notice: string | null;
  // True when a stored save could not be loaded: autosave must
  // stay off so the unreadable save is preserved untouched.
  saveBlocked: boolean;
  // True when there was no save at all: show character creation.
  freshGame: boolean;
  // True when a readable previous run is stored for Restore.
  hasBackup: boolean;
}

// Runs a second copy of the save through its first steps so a save
// that validates but crashes the sim is caught before play starts.
function crashOnLoad(saved: string, run: typeof step): string | null {
  const copy = parseSave(saved);
  if (!copy.ok) return copy.reason;
  ensureColony(copy.state); // check the migrated game, as boot plays it
  try {
    for (let n = 0; n < BOOT_CHECK_STEPS; n++) run(copy.state, []);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "unknown error";
  }
}

async function hasReadableBackup(storage: StorageAdapter): Promise<boolean> {
  try {
    const text = await storage.get(BACKUP_KEY);
    return text !== null && parseSave(text).ok;
  } catch {
    return false;
  }
}

// A backup with more progress than the save being replaced stays: a
// second New game tap must not overwrite the real run with an empty island.
async function shouldBackUp(storage: StorageAdapter, current: string): Promise<boolean> {
  const old = await storage.get(BACKUP_KEY);
  if (old === null) return true;
  const oldSave = parseSave(old);
  if (!oldSave.ok) return true;
  const now = parseSave(current);
  return now.ok && now.state.step >= oldSave.state.step;
}

// New game never loses a run to a mis-tap (#267): the save it replaces
// is kept under BACKUP_KEY first. A backup that cannot be written never
// blocks starting over.
export async function discardSave(storage: StorageAdapter): Promise<void> {
  try {
    const current = await storage.get(SAVE_KEY);
    if (current !== null && (await shouldBackUp(storage, current))) {
      await storage.set(BACKUP_KEY, current);
    }
  } catch {
    // starting over still goes ahead
  }
  await storage.remove(SAVE_KEY);
}

// Swaps the stored save and its backup, so nothing is lost either way.
// False, with nothing changed, when there is no readable backup.
export async function restorePrevious(storage: StorageAdapter): Promise<boolean> {
  try {
    const backup = await storage.get(BACKUP_KEY);
    if (backup === null || !parseSave(backup).ok) return false;
    const current = await storage.get(SAVE_KEY);
    if (current !== null) await storage.set(BACKUP_KEY, current);
    try {
      await storage.set(SAVE_KEY, backup);
    } catch (error) {
      await storage.set(BACKUP_KEY, backup); // put the backup back as it was
      throw error;
    }
    if (current === null) await storage.remove(BACKUP_KEY);
    return true;
  } catch {
    return false;
  }
}

const blockedNotice = (why: string, backup: boolean): string =>
  `Could not load the save: ${why}. Autosave is off so it stays untouched; ` +
  `Menu > ${backup ? "Restore previous run or " : ""}New game starts over.`;

// A brand-new game (C-6 flip): a colony household of three with
// the starter list; kin asks pace day one (colony-start.ts).
const guidedState = (seed: number): SimState => newColonyGame(seed);

export async function bootState(
  storage: StorageAdapter,
  opts: { fresh: boolean; seed: number; runStep?: typeof step },
): Promise<BootResult> {
  if (opts.fresh) await discardSave(storage);
  const saved = opts.fresh ? null : await storage.get(SAVE_KEY);
  const hasBackup = await hasReadableBackup(storage);
  if (!saved) {
    return {
      state: guidedState(opts.seed), notice: null, saveBlocked: false, freshGame: true, hasBackup,
    };
  }
  const loaded = parseSave(saved);
  if (loaded.ok) {
    const crash = crashOnLoad(saved, opts.runStep ?? step);
    if (crash === null) {
      ensureColony(loaded.state); // C-6 flip: direct saves migrate on boot
      return {
        state: loaded.state, notice: "Save loaded.", saveBlocked: false, freshGame: false, hasBackup,
      };
    }
    return {
      state: newColonyGame(opts.seed),
      notice: blockedNotice(`it crashed the game (${crash})`, hasBackup),
      saveBlocked: true,
      freshGame: false,
      hasBackup,
    };
  }
  return {
    state: newColonyGame(opts.seed),
    notice: blockedNotice(loaded.reason, hasBackup),
    saveBlocked: true,
    freshGame: false,
    hasBackup,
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
    return {
      state: createState(seed), notice: null, saveBlocked: false, freshGame: false, hasBackup: false,
    };
  }
  return bootState(storage, { fresh: params.get("new") === "1", seed });
}

export interface Autosave {
  // Frame hook: writes when the 30 s interval has elapsed.
  // Returns true when a write was issued.
  tick(nowMs: number): boolean;
  // Immediate write (app hidden). Returns true when issued.
  saveNow(): boolean;
  // No more writes. New game and Restore change the stored save and
  // then reload, and unloading fires "app hidden", which would write
  // the old run straight back over the change.
  stop(): void;
  // Undo stop() when there is no reload after all.
  resume(): void;
  readonly blocked: boolean;
}

export function createAutosave(deps: {
  storage: StorageAdapter;
  getState: () => SimState;
  blocked?: boolean;
  scenario?: boolean;
  startMs: number;
  // Told once when writes stop reaching storage (a rejected write, or a
  // backend that only keeps memory) and once when they work again (#267).
  onWriteFailure?: () => void;
  onWriteRecovered?: () => void;
}): Autosave {
  const blocked = deps.blocked === true || deps.scenario === true;
  let nextAt = deps.startMs + AUTOSAVE_MS;
  let failing = false;
  let stopped = false;
  const report = (ok: boolean): void => {
    if (ok === !failing) return; // no change since the last write
    failing = !ok;
    try {
      if (ok) deps.onWriteRecovered?.();
      else deps.onWriteFailure?.();
    } catch {
      // a notice must never crash a frame
    }
  };
  const saveNow = (): boolean => {
    if (blocked || stopped) return false;
    try {
      void Promise.resolve(
        deps.storage.set(SAVE_KEY, serializeSave(deps.getState())),
      ).then(
        () => report(deps.storage.persistent?.() !== false),
        () => report(false),
      ).catch(() => undefined);
    } catch {
      report(false);
      return false; // a broken backend must not crash the frame
    }
    return true;
  };
  return {
    blocked,
    saveNow,
    stop: () => { stopped = true; },
    resume: () => { stopped = false; },
    tick(nowMs: number): boolean {
      if (nowMs < nextAt) return false;
      nextAt = nowMs + AUTOSAVE_MS;
      return saveNow();
    },
  };
}
