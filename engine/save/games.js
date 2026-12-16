// Saves and named games (plan.md R4.2): validating a stored save, a fresh game, named slots
// and save files. Anything unreadable is dropped or refused, never trusted.
import Sv from "../index.js";
import Mem from "../story/memory.js";
import { cleanChoices } from "../story/reply.js";
import { startMarks } from "../story/narration.js";
import { cleanLegacy } from "./permadeath.js";
import { SAVE_V, MAX_LOG, MAX_HIST, MAX_SLOTS, MAX_NAME, MAX_FILE, migrate, str } from "./format.js";

// ---- Saves ----
export const cleanHistory = h => (Array.isArray(h) ? h : []).filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
  .map(m => ({ role: m.role, content: m.content.slice(0, 2500) })).slice(-MAX_HIST);
export const cleanLog = l => (Array.isArray(l) ? l : []).filter(e => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string").map(e => [e[0].slice(0, 20), e[1].slice(0, 900)]).slice(-MAX_LOG);


// A fresh game from a seed: { v, world, g, log, h, mem, choices }.
export function fresh(seed, char, opts) {
  const world = Sv.genWorld(seed);
  const g = Sv.newGame(world, char, opts?.party || []); // opts.party: picked companion specs (C5)
  return { v: SAVE_V, name: "", mode: opts?.mode === "permadeath" ? "permadeath" : "normal", legacy: [], world, g, log: [], h: [], mem: Mem.emptyMem(), choices: [], ...startMarks(g, world) };
}
// Validate a stored save. Returns a safe save or null (then the caller starts a new game).
export function cleanSave(old) {
  const v = migrate(old);
  if (!v || typeof v !== "object" || v.v !== SAVE_V) return null;
  const world = Sv.cleanWorld(v.world);
  if (!world) return null;
  const g = Sv.cleanState(v.g, world), marks = startMarks(g, world);
  if (Array.isArray(v.seen)) marks.seen = [...new Set(v.seen.filter(c => Object.hasOwn(Sv.TERRAIN, c)))];
  if (Number.isInteger(v.nightDay)) marks.nightDay = v.nightDay;
  return { v: SAVE_V, name: str(v.name, MAX_NAME), mode: v.mode === "permadeath" ? "permadeath" : "normal", legacy: cleanLegacy(v.legacy), world, g, ...marks, log: cleanLog(v.log), h: cleanHistory(v.h), mem: Mem.cleanMemory(v.mem), choices: cleanChoices(v.choices) };
}

// ---- Named games and files ----
// Stored slots: a list of saves, each with its own name. Anything unreadable is dropped.
export const cleanSlots = v => (Array.isArray(v) ? v : []).map(cleanSave).filter(s => s && s.name).slice(0, MAX_SLOTS);
// Put a named game first, replacing one with the same name. Returns null when there is no room for a new one.
export function putSlot(slots, save) {
  const rest = slots.filter(s => s.name !== save.name);
  return !save.name || rest.length >= MAX_SLOTS ? null : [save, ...rest];
}
export const exportSave = save => JSON.stringify({ app: "plcgame", save });
// A file's text -> a safe save. Throws with a readable message.
export function importSave(text) {
  let v = null;
  if (typeof text === "string" && text.length <= MAX_FILE) try { v = JSON.parse(text); } catch { /* reported below */ }
  const save = v && v.app === "plcgame" ? cleanSave(v.save) : null;
  if (!save) throw new Error("That file is not a Castaway save.");
  return save;
}

