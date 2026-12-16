// App storage (plan.md R5): localStorage with a memory fallback, JSON load, seeds,
// the autosave and named-game slots. Storage can be blocked, full or hold corrupt
// data: fall back to memory / defaults instead of crashing at load.
import Turn from "../engine/story/turn.js";

const mem = new Map(), MEM = new Proxy({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) }, { get: (t, k) => k in t ? t[k] : mem.get(k), set: (t, k, v) => (mem.set(k, String(v)), true) });
export const LS = (() => { try { localStorage.getItem("pcl"); return localStorage } catch { return MEM } })();
export const load = k => { try { return JSON.parse(LS[k]) } catch { return null } };
export const newSeed = () => Math.floor(Math.random() * 2147483646) + 1;

// The running game autosaves in pclSurv; a named one is also copied to its slot when saved or set aside.
export const persist = S => { try { LS.pclSurv = JSON.stringify(S) } catch { } };
export const slots = () => Turn.cleanSlots(load("pclSlots"));
export function writeSlots(list) { try { LS.pclSlots = JSON.stringify(list); return true } catch { return false } }
export function stash(S) { if (!S.name) return true; const l = Turn.putSlot(slots(), S); return !!l && writeSlots(l) }
