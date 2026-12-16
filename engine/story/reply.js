// Reading the AI reply (plan.md R4.2): first JSON object out, choices and memory update cleaned,
// everything beyond the safe plan dropped.
import Sv from "../index.js";
import Mem from "./memory.js";
import { str } from "../save/format.js";

// ---- Reading the reply ----
// Take the first JSON object out of the reply. Throws if there is none or it does not parse.
export function parseReply(raw) {
  const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("The AI did not answer with a plan");
  try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error("The AI answer could not be read"); }
}
export const cleanChoices = v => (Array.isArray(v) ? v : []).map(c => str(c, 60)).filter(Boolean).slice(0, 3);
// Memory update proposed by the AI, cleaned with the same caps as a stored memory.
export const cleanUpdate = p => Mem.cleanMemory({ bible: p?.bible, npcs: p?.memory?.npcs, facts: p?.memory?.facts, summary: p?.summary });
// One reply -> { plan, choices, update }. Everything the AI sent beyond this is dropped.
export function readReply(raw, world) {
  const p = parseReply(raw);
  return { plan: Sv.sanitizePlan(p, world), choices: cleanChoices(p.choices), update: cleanUpdate(p) };
}

