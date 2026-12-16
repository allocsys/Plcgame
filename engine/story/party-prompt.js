// The whole party in the one turn call (plan.md Companion C6, Risks: prompt
// cost): a capped summary per actor — needs, task and reason, mood, bond
// label, one memory line — inside a hard total cap, enforced at party cap 3
// (dead/rescued actors included, trimmed first). The engine decides
// outcomes and relation; the AI only words them, and plans only the hero.
// A lone hero gets "" here, so their prompt is byte-identical to before C6.
import { actorName, actorsOf, heroOf } from "../actors/actor.js";
import { bondLabel } from "../actors/bond.js";
import { memoryLine } from "../actors/party-log.js";
import Mood from "../character/mood.js";
import { taskLabel } from "../planning/party.js";

// Prompt budget (chars): per actor line, the memory line inside it, and the
// whole block. At party 3 the block is at most ~140 tokens of party facts.
export const PARTY_PROMPT = { perActor: 200, memory: 72, total: 620 };

const need = v => v >= 80 ? "fine" : v >= 50 ? "okay" : v >= 30 ? "low" : "critical";
const clip = (t, n) => t.length > n ? t.slice(0, Math.max(0, n - 1)).trimEnd() + "…" : t;

function actorLine(s, a) {
  const name = clip(actorName(a), 24), hero = a === heroOf(s);
  const mem = clip(memoryLine(s, a), PARTY_PROMPT.memory);
  let head;
  if (a.hp <= 0) head = name + " (dead, " + (a.deathCause || "died") + ")";
  else if (a.fate === "rescued") head = name + " (rescued, gone from the island)";
  else if (a.fate === "deserted") head = name + " (deserted the party)";
  else head = name + " (" + (hero ? "hero, you plan for them" : "companion, " + (a.stance || "follow"))
    + ", hp " + a.hp + "/" + a.max
    + ", hunger " + need(a.hunger) + ", thirst " + need(a.thirst)
    + ", warmth " + need(a.warmth) + ", energy " + need(a.energy)
    + (a.injury ? ", injury " + a.injury : "") + (a.illness ? ", illness " + a.illness : "")
    + "; " + clip(a.task ? taskLabel(a.task) : "idle", 40)
    + "; mood " + Mood.band(a).kind
    + (hero ? "" : "; bond " + bondLabel(a)) + ")";
  // Memory keeps its space: the head is clipped around it, not over it.
  return mem ? clip(head, PARTY_PROMPT.perActor - mem.length - 12) + " Remembers: " + mem
    : clip(head, PARTY_PROMPT.perActor);
}

// The PARTY block for the state line, or "" for a lone hero. Living actors
// first in fixed party order, then the dead/rescued; the total cap trims
// from the end, so the living are never squeezed out by history.
export function partySummary(s) {
  const actors = actorsOf(s);
  if (!Array.isArray(s?.actors) || actors.length < 2) return "";
  const ordered = [...actors.filter(a => a.hp > 0 && !a.fate),
    ...actors.filter(a => a.hp <= 0 || a.fate)];
  const rescue = s.rescue ? " A rescue boat waits at " + s.rescue.x + "," + s.rescue.y
    + " with room for " + s.rescue.room + " until tick " + s.rescue.until + " (now " + s.time + ")." : "";
  const crisis = s.crisis && ["theft", "desertion", "mutiny"].includes(s.crisis.kind)
    ? " A conduct crisis is open (" + s.crisis.kind + ", " + s.crisis.stage + ")." : "";
  const body = ordered.map(a => actorLine(s, a)).join(" | ") + rescue + crisis;
  return clip("PARTY: " + body, PARTY_PROMPT.total);
}
