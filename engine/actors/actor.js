// The actor model (plan.md Companion C1/C2): a party is state.actors[], each a
// full individual; actors[0] is the hero the player controls. Shared fields
// (world clock, fires, shelters and other structures, tile stocks in s.used,
// traps, sites, predators, the dog, signal/rescue, milestones, over/escaped)
// stay on the state itself. Personal fields (below) live only on the actor.
//
// Existing engine code reads and writes personal fields on the state (s.inv,
// s.hunger, s.x ...). To keep that working unchanged, attachHero() defines
// enumerable accessors on the state delegating each personal field to
// actors[0], so s.inv IS the hero's pack and Object.assign/spread snapshots
// still see the hero's values. The accessors follow actors[0] dynamically:
// promoting a companion to the front hands control to them. toJSON drops the
// duplicated root personal fields, so a saved state is shared fields plus
// actors[] and nothing twice.
//
// A companion runs the same per-actor logic through actorView(): a proxy whose
// personal fields resolve to that actor and everything else to the shared
// state, so doAct/tick/planner code written for one castaway works per actor.
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import Dreams from "../character/dreams.js";
import Mood from "../character/mood.js";
import { startRel } from "./bond.js";
import { HP_MAX } from "../core/needs.js";
import { GARMENTS } from "../items/clothing.js";
import { emptyBatches, emptyInv } from "../items/food.js";
import { emptyTools } from "../items/tools.js";

export const PARTY_CAP = 3; // hero plus up to two companions (plan.md default, tune by play)

// Fields that belong to one actor, never to the party. Everything else on the
// state is shared. id/deathCause are actor-only: on a view they resolve to the
// actor, but they are not mirrored on the root (root cause is the game-over
// cause, shared).
export const PERSONAL = ["x", "y", "hp", "max", "char", "xp", "lessons", "hunger", "thirst", "warmth", "energy",
  "injury", "illness", "sick", "inv", "batches", "water", "tools", "torchUntil", "debt", "mood", "effects",
  "meals", "lastRest", "omens", "wet", "worn", "wear", "gear", "stiff", "campTry", "dressTry", "healTry", "rel",
  "stance", "campSense", "task", "order", "queue"];
const ACTOR_ONLY = ["id", "deathCause", "fate", "fateAt", "askWaitAt"];
const OWN = new Set([...PERSONAL, ...ACTOR_ONLY]);

const startWear = c => ({ body: Ch.BACKGROUNDS[c.bg]?.wear in GARMENTS ? Ch.BACKGROUNDS[c.bg].wear : "shirt", head: null });

// A fresh actor at (x, y) with the same starting needs, pack and gear a hero
// starts with. char is a character spec (or null for the default castaway).
export function makeActor(char, x, y, id = 0) {
  const c = Ch.clean(char), max = HP_MAX + Ch.mods(c).hp, worn = startWear(c);
  return {
    id, x, y, hp: max, max, char: c, xp: Ch.startXp(c), lessons: Ch.cleanLessons(),
    hunger: 80, thirst: 80, warmth: 80, energy: 90, injury: 0, illness: 0, sick: Cd.emptySick(),
    inv: emptyInv(), batches: emptyBatches(), water: { clean: 0, dirty: 0, risk: 0 }, tools: emptyTools(),
    torchUntil: 0, debt: Cd.emptyDebt(), mood: Mood.START, effects: [], meals: [], lastRest: null,
    omens: Dreams.emptyOmens(), wet: 0, worn, wear: { [worn.body]: GARMENTS[worn.body].life }, gear: [],
    stiff: 0, campTry: 0, dressTry: 0, healTry: 0, rel: startRel(c, null), deathCause: null, fate: null, fateAt: null,
    stance: "follow", campSense: 0, task: null, order: null, queue: [], askWaitAt: null
  };
}

// Mirror the hero's personal fields on the state root (see header). Idempotent.
export function attachHero(s) {
  for (const k of PERSONAL) {
    const d = Object.getOwnPropertyDescriptor(s, k);
    if (d && !d.writable && (d.get || d.set)) continue; // already an accessor
    Object.defineProperty(s, k, {
      enumerable: true, configurable: true,
      get() { return s.actors?.[0]?.[k]; },
      set(v) { if (s.actors?.[0]) s.actors[0][k] = v; }
    });
  }
  if (!Object.getOwnPropertyDescriptor(s, "toJSON"))
    Object.defineProperty(s, "toJSON", {
      enumerable: false, configurable: true, writable: true,
      value() {
        const out = {};
        for (const k of Object.keys(s)) if (!PERSONAL.includes(k)) out[k] = s[k];
        return out;
      }
    });
  return s;
}

export const actorName = a => a?.char?.name || "Your companion";

// Companion notes (#179): per-actor logic writes second person ("You are
// starving.", "Your torch goes out…") because it was written for the hero.
// Prefixed with a companion's name that reads as the companion addressing
// the player, so reword to third person: subject you -> they (before a
// verb, or after a conjunction), object you -> them, your/yours/yourself
// -> their/theirs/themselves. Fragments already in third person
// ("drops the old order") pass through untouched.
// Subject vs object "you" (#179 reopened): the word after does not decide
// it — "keeps you warm" / "makes you ill" / "gives you strength" are
// objects before an adjective or noun, while "so you gather" is a subject
// before a verb. The word before decides most cases: a preposition or a
// verb ("mauls you", "can make you ill") makes it an object; a conjunction
// or relative ("so you…", "what you do", "before you can wake") or the
// start of a clause makes it a subject. A past-tense verb after it
// ("knows you chose…") is a subject clause despite the verb before.
const YOU_PREP = new Set("to for with in on at by from into through over under beside behind without of upon against toward towards near about around past".split(" "));
const YOU_CONJ = new Set("so and but or when while as if unless until whenever where what who that because then otherwise before after than".split(" "));
const YOU_VERB = new Set("make cover shelter follow hurt throw take lose keep give leave wake bite warm cut settle watch read feed help tell find need stop spare soak steady chill maul lunge see let get bring send hold carry charge".split(" "));
const YOU_OBJECT_NEXT = new Set("ill well-fed thirsty inspired warm early strength back down out off up away home first too again now there here".split(" "));
const YOU_PAST_NEXT = new Set("chose left sat slept found got went came took made did was were had".split(" "));
// A verb or auxiliary after "you" makes it a subject clause ("a place you
// know", "something you cannot hear", "tiles you pick") unless the word
// before is itself a verb ("watching you go" stays an object).
const YOU_VERB_NEXT = new Set("are have can cannot could will would should must do carry go build make gather light stand fetch carve boil watch walk upgrade spot look know find feed work want wake take stay sleep share settle run read plan pick pass own keep hunt eat handle happen like need try use see hear feel".split(" "));
export function thirdPerson(text) {
  const cap = (m, word) => /^[A-Z]/.test(m) ? word[0].toUpperCase() + word.slice(1) : word;
  return String(text)
    .replace(/\byou're\b/gi, m => cap(m, "they're"))
    .replace(/\byou've\b/gi, m => cap(m, "they've"))
    .replace(/\byou'll\b/gi, m => cap(m, "they'll"))
    .replace(/\byou'd\b/gi, m => cap(m, "they'd"))
    .replace(/\byourself\b/gi, m => cap(m, "themselves"))
    .replace(/\byours\b/gi, m => cap(m, "theirs"))
    .replace(/\byour\b/gi, m => cap(m, "their"))
    .replace(/\byou\b/gi, (m, offset, whole) => {
      const prev = (whole.slice(0, offset).match(/([A-Za-z-]+)[^A-Za-z-]*$/) || [])[1]?.toLowerCase();
      const clauseStart = !prev || /[.!?;:—–-]\s*$/.test(whole.slice(0, offset));
      const next = (whole.slice(offset + m.length).match(/^\s+([A-Za-z-]+)/) || [])[1]?.toLowerCase();
      if (next && YOU_PAST_NEXT.has(next)) return cap(m, "they");
      if (prev && YOU_PREP.has(prev)) return cap(m, "them");
      if (clauseStart || (prev && YOU_CONJ.has(prev))) return cap(m, "they");
      if (next && YOU_OBJECT_NEXT.has(next)) return cap(m, "them");
      if (!next) return cap(m, "them"); // sentence-final "you" is an object ("too far to charge you")
      if (next && YOU_VERB_NEXT.has(next) && !(prev && (YOU_VERB.has(prev) || (/(ing|ed)$/.test(prev) && !/thing$/.test(prev))))) return cap(m, "they");
      if (prev && (YOU_VERB.has(prev) || /s$/.test(prev) || /(ing|ed)$/.test(prev))) return cap(m, "them");
      return cap(m, "they");
    });
}
export const companionNote = (actor, text) => actorName(actor) + ": " + thirdPerson(text);

// The party, tolerating a state with no actors[] (a hand-built fake in a unit
// test, or a spread snapshot): then the state itself is the one actor.
export const actorsOf = s => Array.isArray(s?.actors) && s.actors.length ? s.actors : [s];
export const heroOf = s => actorsOf(s)[0];
// Alive and still with the party: a rescued or deserted actor (fate, C6/L3)
// keeps their hp but no longer ticks, draws stocks or can be promoted.
export const isAlive = a => !!a && a.hp > 0 && !a.fate;
export const aliveActors = s => actorsOf(s).filter(isAlive);
// Living party size, the number balance scaling keys off. At least 1, so a
// dead or actor-less state scales like a lone hero instead of dividing by 0.
export const partySize = s => Math.max(1, aliveActors(s).length);

// A state-like view of one actor over the shared state: personal fields read
// and write the actor, shared fields read and write the state. Accepts an
// actor object or an index into s.actors. The hero's view is the state itself.
export function actorView(s, who) {
  const actor = typeof who === "number" ? actorsOf(s)[who] : who;
  // The hero's view is the state itself — but only from the root state.
  // From a companion's view, the hero still needs their own proxy, or
  // personal fields would land on the companion (C6 death grief found it).
  const root = !Array.isArray(s?.actors) || s.char === s.actors[0]?.char;
  if (!actor || (actor === heroOf(s) && root)) return s;
  return new Proxy({}, {
    get: (_, k) => OWN.has(k) ? actor[k] : s[k],
    set: (_, k, v) => { if (OWN.has(k)) actor[k] = v; else s[k] = v; return true; },
    has: (_, k) => OWN.has(k) ? k in actor : k in s,
    ownKeys: () => [...new Set([...Object.keys(s), ...PERSONAL])],
    getOwnPropertyDescriptor: (_, k) => OWN.has(k) || k in s
      ? { enumerable: true, configurable: true, writable: true, value: OWN.has(k) ? actor[k] : s[k] }
      : undefined
  });
}

// Add an actor to the party (recruitment, C3b). Returns the actor, or null
// when the living party is already at the cap. Decision (C3b): the cap is a
// living cap — a death frees a slot for a recruit, while the dead stay in
// actors[] (they stay dead, and losses still weigh on morale). Ids are never
// reused within a game, so later tie-breaks by id stay stable.
export function addActor(s, actor) {
  if (!Array.isArray(s.actors)) s.actors = [heroOf(s)];
  if (aliveActors(s).length >= PARTY_CAP) return null;
  actor.id = Math.max(-1, ...s.actors.map(a => Number.isInteger(a.id) ? a.id : -1)) + 1;
  s.actors.push(actor);
  return actor;
}

// The hero is dead but a companion lives: the first living companion (fixed
// actor order) takes over as the controlled hero. Returns them, or null when
// nobody is left. The dead stay in actors[]; they stay dead.
// The new hero starts clean (#174): their companion task (and its claim, so
// it stops blocking the others), pending order and stance are dropped, and
// their own rel resets to the leader placeholder. The remaining companions'
// rel was toward the dead hero, so bond/respect are re-based on the new
// leader (startRel); shared history (together, meals) is kept and grievance
// is halved — grief and blame soften, they do not carry over whole.
export function promoteNext(s) {
  if (!Array.isArray(s.actors) || isAlive(s.actors[0])) return null;
  const i = s.actors.findIndex(isAlive);
  if (i < 0) return null;
  const [next] = s.actors.splice(i, 1);
  s.actors.unshift(next);
  next.task = null; next.order = null; next.queue = []; next.stance = "follow";
  next.rel = startRel(next.char, null);
  for (const a of s.actors.slice(1)) {
    if (!isAlive(a)) continue;
    const old = a.rel && typeof a.rel === "object" ? a.rel : {};
    a.rel = { ...startRel(a.char, next.char),
      grievance: Math.round((Number.isFinite(old.grievance) ? old.grievance : 0) / 2 * 10) / 10,
      together: Number.isInteger(old.together) ? old.together : 0,
      meals: Number.isInteger(old.meals) ? old.meals : 0 };
  }
  return next;
}
