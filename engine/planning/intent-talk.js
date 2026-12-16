// Talking to a companion (plan.md Companion C3): plain commands addressed to
// a companion become a proposal (actors/talk.js) for the persuasion roll,
// never a hero step — the companion answers, the engine decides. Rationing
// orders (M5) parse here too. parse() in intent-parse.js is untouched, so a
// lone hero's commands read exactly as before; the UI/planner branch routes
// a parsed proposal to persuade(). Anything not plain returns null.
import { TOGETHER_ACTS } from "../actors/talk.js";
import { PLACES } from "./intent-patterns.js";

// Verbs a companion can be asked to do, mapped to engine acts. Every act the
// camp planner can pick is orderable (todo #3), so the hero can delegate camp
// work as well as survival chores.
const DO = { fish: "fish", hunt: "hunt", forage: "forage", chop: "chop", gather: "forage", cook: "cook",
  eat: "eat", drink: "drink", "fetch water": "fill", "get water": "fill", "light a fire": "fire",
  "tend the fire": "stoke", "stoke the fire": "stoke", build: "shelter", "build a shelter": "shelter",
  "treat yourself": "treat", "check the traps": "check",
  "gather wood": "chop", "chop wood": "chop", "get wood": "chop", "collect firewood": "chop", "fetch wood": "chop",
  "gather stone": "gather", "gather stones": "gather", "get stone": "gather", "get stones": "gather", "fetch stones": "gather",
  "gather food": "forage", "find food": "forage", "dig": "dig", "dig clay": "dig", "gather clay": "dig",
  "make a bed": "bed", "build a bed": "bed", "build a drying rack": "rack", "build a rack": "rack", "make a rack": "rack",
  "build a workbench": "bench", "build a bench": "bench", "make a workbench": "bench",
  "build a storage pit": "storage", "dig a storage pit": "storage", "build storage": "storage",
  "build a firepit": "firepit", "build a stone firepit": "firepit", "upgrade the firepit": "hearth", "build a hearth": "hearth",
  "build a hut": "hut", "upgrade the shelter": "hut", "expand the tent": "expand", "expand the shelter": "expand",
  "insulate the tent": "insulate", "insulate the shelter": "insulate", "plant a garden": "garden", "build a garden": "garden",
  "build a lookout": "lookout", "dry the food": "dry", "dry the fish": "dry", "dry food": "dry", "collect the dried food": "collect" };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// What was asked of a companion (or of everyone), as a proposal, or null when it is not plain.
function parseRest(said) {
  // "then chop wood", "after that, dig clay": the same job, lined up.
  const later = said.match(/^(?:then|after that|later|next|queue)[, ]+(.+)$/);
  if (later) {
    const p = parseNow(later[1].trim());
    return p && QUEUEABLE.includes(p.kind) ? { ...p, queue: true } : null;
  }
  return parseNow(said);
}
const QUEUEABLE = ["do", "go", "rest"];
function parseNow(rest) {
  if (/^(?:rest|sleep|take a rest|lie down)$/.test(rest)) return { kind: "rest", risk: 0 };
  if (/^(?:follow me|stay with me|come with me)$/.test(rest)) return { kind: "stance", stance: "follow", risk: 0.1 };
  if (/^(?:guard(?: the)? camp|keep watch|stay here|watch the camp)$/.test(rest)) return { kind: "stance", stance: "guard", risk: 0.1 };
  if (/^(?:work(?: on your own)?|find your own work|keep busy)$/.test(rest)) return { kind: "stance", stance: "work", risk: 0.1 };
  if (/^split up$/.test(rest)) return { kind: "split", risk: 0.5 };
  if (/^(?:share|give me)(?: some)? (?:food|water)$/.test(rest)) return { kind: "share", risk: 0 };
  const go = rest.match(/^(?:go|head|walk)(?: back)?(?: to)?(?: the| my| a)? ([a-z ]+)$/);
  if (go && PLACES[go[1]]) return { kind: "go", to: PLACES[go[1]], risk: 0.2 };
  if (DO[rest]) return { kind: "do", act: DO[rest], risk: rest === "hunt" ? 0.45 : 0.2 };
  return null;
}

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
  // The whole party at once (todo #3): "everyone gather stones", "all of you, chop wood". Share and feed are
  // one-to-one, so they are not offered to a group. Returns { who: null, all: true, proposal }.
  const everyone = t.match(/^(?:(?:ask|tell|get) )?(?:everyone|everybody|all of you|all)(?: to)?[, ]+(.+)$/)
    || t.match(/^(?:ask|tell|get) (?:everyone|everybody|all of you) to (.+)$/);
  if (everyone) {
    const said = everyone[1].trim().replace(/ together$/, "");
    const proposal = parseRest(said);
    if (proposal) return proposal.kind === "share" ? null
      : { who: null, all: true, proposal: TOGETHER_ACTS.includes(proposal.act) && !proposal.queue ? { ...proposal, together: true } : proposal };
    // "everyone chop wood, gather stones and fetch water": several jobs, shared out.
    const acts = said.split(/\s*(?:,|\band\b)\s*/).filter(Boolean).map(part => DO[part]);
    return acts.length > 1 && acts.length <= 6 && acts.every(Boolean) ? { who: null, all: true, split: acts } : null;
  }
  for (const name of names) {
    const n = esc(String(name).toLowerCase().split(" ")[0]);
    const addressed = t.match(new RegExp(`^(?:ask|tell|get) ${n} to (.+)$`)) || t.match(new RegExp(`^${n}[, ]+(.+)$`));
    if (!addressed) continue;
    const rest = addressed[1].trim();
    const who = name;
    const proposal = parseRest(rest);
    if (proposal) return { who, proposal };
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
