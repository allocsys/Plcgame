// Talking to a companion (plan.md Companion C3): plain commands addressed to
// a companion become a proposal (actors/talk.js) for the persuasion roll,
// never a hero step — the companion answers, the engine decides. Rationing
// orders (M5) parse here too. parse() in intent-parse.js is untouched, so a
// lone hero's commands read exactly as before; the UI/planner branch routes
// a parsed proposal to persuade(). Anything not plain returns null.
import { PLACES } from "./intent-patterns.js";

// Verbs a companion can be asked to do, mapped to engine acts.
const DO = { fish: "fish", hunt: "hunt", forage: "forage", chop: "chop", gather: "forage", cook: "cook",
  eat: "eat", drink: "drink", "fetch water": "fill", "get water": "fill", "light a fire": "fire",
  "tend the fire": "stoke", "stoke the fire": "stoke", build: "shelter", "build a shelter": "shelter",
  "treat yourself": "treat", "check the traps": "check" };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// parseProposal(text, names): names are the companions' first names (any case).
// Returns { who, proposal } / { who: null, ration } / null. who is the name as
// given in `names`, so the caller can find the actor.
export function parseProposal(text, names = []) {
  const t = String(text || "").toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  if (!t || t.length > 120 || /[?[\]:]/.test(t)) return null;
  // Rationing policy (M5): how food and water are shared out.
  if (/^(?:share|split|ration)(?: the)? (?:food|water|rations?)? ?(?:out )?equally$|^equal (?:shares|rations)$/.test(t))
    return { who: null, ration: "equal" };
  if (/^(?:share|split|ration)(?: the)? (?:food|water|rations?)? ?(?:out )?by need$|^whoever needs it most (?:eats|drinks) first$/.test(t))
    return { who: null, ration: "need" };
  if (/^(?:i|hero) (?:eat|drink|get fed) first$|^(?:hero|me) first (?:for )?(?:food|water|rations?)?$/.test(t))
    return { who: null, ration: "heroFirst" };
  if (/^(?:let'?s )?split up$/.test(t)) return { who: names[0] || null, proposal: { kind: "split", risk: 0.5 } };
  for (const name of names) {
    const n = esc(String(name).toLowerCase().split(" ")[0]);
    const addressed = t.match(new RegExp(`^(?:ask|tell|get) ${n} to (.+)$`)) || t.match(new RegExp(`^${n}[, ]+(.+)$`));
    if (!addressed) continue;
    const rest = addressed[1].trim();
    const who = name;
    if (/^(?:rest|sleep|take a rest|lie down)$/.test(rest)) return { who, proposal: { kind: "rest", risk: 0 } };
    if (/^(?:follow me|stay with me|come with me)$/.test(rest)) return { who, proposal: { kind: "stance", stance: "follow", risk: 0.1 } };
    if (/^(?:guard(?: the)? camp|keep watch|stay here|watch the camp)$/.test(rest)) return { who, proposal: { kind: "stance", stance: "guard", risk: 0.1 } };
    if (/^(?:work(?: on your own)?|find your own work|keep busy)$/.test(rest)) return { who, proposal: { kind: "stance", stance: "work", risk: 0.1 } };
    if (/^split up$/.test(rest)) return { who, proposal: { kind: "split", risk: 0.5 } };
    if (/^(?:share|give me)(?: some)? (?:food|water)$/.test(rest)) return { who, proposal: { kind: "share", risk: 0 } };
    const go = rest.match(/^(?:go|head|walk)(?: back)?(?: to)?(?: the| my| a)? ([a-z ]+)$/);
    if (go && PLACES[go[1]]) return { who, proposal: { kind: "go", to: PLACES[go[1]], risk: 0.2 } };
    if (DO[rest]) return { who, proposal: { kind: "do", act: DO[rest], risk: rest === "hunt" ? 0.45 : 0.2 } };
    return null; // addressed to them, but not plain: the AI sorts it out
  }
  // Sharing with a named companion: "share food with Mara" feeds Mara
  // (#182) — the hero gives, she receives. "Mara, give me food" above is
  // the opposite direction and stays "share".
  const share = t.match(/^share (?:food|water) with ([a-z]+)$/);
  if (share) {
    const who = names.find(n => String(n).toLowerCase().split(" ")[0] === share[1]);
    if (who) return { who, proposal: { kind: "feed", risk: 0 } };
  }
  return null;
}
