// Party memory (plan.md Companion C6/L2): the engine's own record of what
// happened to the party — joins, refusals, deaths, takeovers, rescues,
// conduct turning points and lessons. Saved as s.partyLog, capped, oldest
// trimmed first (the story/journal trimming rule for party memory). This is
// the per-actor memory-line source for the turn prompt (one line each) and
// the journal's party section. Engine facts only; the AI may word them, it
// never writes them. Additive field: an old save starts with an empty log.
import { dayNum } from "../core/clock.js";
import { isInt } from "../core/util.js";
import { actorName } from "./actor.js";

export const PARTY_LOG_MAX = 24; // entries kept; older party memory falls off
export const PARTY_LOG_TEXT = 120; // chars per entry
export const PARTY_LOG_KINDS = ["join", "refuse", "arrival", "death", "takeover", "rescue",
  "left", "boarded", "conduct", "lesson", "signal", "warning", "theft", "desertion", "mutiny", "return"];

const cleanText = v => typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, PARTY_LOG_TEXT) : "";

// Validate a saved log: known kinds, bounded day/text, newest kept.
export function cleanPartyLog(v, time = 0) {
  const day = Math.max(1, dayNum(time || 0));
  return (Array.isArray(v) ? v : [])
    .filter(e => e && typeof e === "object" && PARTY_LOG_KINDS.includes(e.kind) && cleanText(e.text))
    .map(e => ({ day: isInt(e.day) && e.day > 0 ? Math.min(e.day, day) : day,
      kind: e.kind, who: isInt(e.who) && e.who >= 0 ? e.who : null, text: cleanText(e.text) }))
    .slice(-PARTY_LOG_MAX);
}

// Record one party event. who is an actor (or id) the memory belongs to, or
// null for the whole party. Returns the entry, or null for a lone hero with
// nobody to remember it with — lone play keeps an empty log and its old
// prompt/journal exactly. (A death that leaves a lone survivor still
// records: the party existed, and the survivor remembers.)
export function recordParty(s, kind, who, text) {
  if (!s || !PARTY_LOG_KINDS.includes(kind) || !cleanText(text)) return null;
  const actors = Array.isArray(s.actors) ? s.actors : [];
  if (actors.length < 2 && !s.newcomer) return null;
  if (!Array.isArray(s.partyLog)) s.partyLog = [];
  const entry = { day: dayNum(s.time || 0), kind,
    who: who && typeof who === "object" ? (isInt(who.id) ? who.id : null) : isInt(who) ? who : null,
    text: cleanText(text) };
  s.partyLog = [...s.partyLog, entry].slice(-PARTY_LOG_MAX);
  return entry;
}

// The one memory line an actor carries into the prompt: their newest logged
// event, else a plain derived fact (dead, rescued, time together), else "".
export function memoryLine(s, actor) {
  if (!actor) return "";
  const log = Array.isArray(s?.partyLog) ? s.partyLog : [];
  const mine = log.filter(e => e.who === actor.id);
  if (mine.length) return mine.at(-1).text;
  const partyTurn = log.filter(e => ["conduct", "rescue", "death", "takeover", "left", "boarded"].includes(e.kind));
  if (s?.actors?.[0] === actor && partyTurn.length) return partyTurn.at(-1).text; // the hero remembers the party's last turn
  const name = actorName(actor);
  if (actor.hp <= 0) return name + " " + (actor.deathCause || "died") + ".";
  if (actor.fate === "rescued") return name + " was taken off the island by boat.";
  if (actor.fate === "deserted") return name + " deserted the party.";
  const together = actor.rel?.together || 0;
  if (together >= 24) return name + " has survived " + Math.floor(together / 24) + " day"
    + (together >= 48 ? "s" : "") + " beside the party.";
  return name + " is travelling with the party.";
}

// Recent entries as journal lines, newest last.
export const partyLogLines = (s, n = 8) => (Array.isArray(s?.partyLog) ? s.partyLog : [])
  .slice(-n).map(e => "Day " + e.day + " — " + e.text);
