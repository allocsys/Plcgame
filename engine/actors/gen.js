// Generation and recruitment (plan.md Companion C3b): companions are
// generated, never created by the player — same stat budget, trait list and
// background rules as the hero (character.js), rolled from a seeded rng.
// The starting candidate pool derives from the world seed, so reloads show
// the same pool. In game, arrivals (wreck survivor, cave hermit, castaway
// washed ashore) are seeded chances tied to sites and storms, rarer at the
// living cap; a newcomer joins only if the persuasion roll (talk.js) agrees,
// and a refused or ignored newcomer moves on. Engine only, no LLM: the AI
// may only word the introduction. Numbers are untuned starting values.
import Ch from "../character/character.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { dayNum } from "../core/clock.js";
import { weatherOf, weatherOfDay } from "../core/weather.js";
import Sites from "../world/sites.js";
import { PARTY_CAP, addActor, aliveActors, heroOf, makeActor } from "./actor.js";
import { cleanRel, startRel } from "./bond.js";
import { applyProposal, makeProposal, persuade } from "./talk.js";
import { recordParty } from "./party-log.js";

export const POOL_SIZE = 4, PICK_CAP = 2; // offer about 4, pick up to 2, party cap 3 (plan.md defaults)
const NAMES = ["Mara", "Ivo", "Sana", "Tomas", "Priya", "Jonas", "Lena", "Kofi", "Anya", "Ruth",
  "Silas", "Noor", "Emil", "Tara", "Hugo", "Ines", "Mateo", "Freya", "Omar", "June",
  "Caspar", "Mira", "Dario", "Elif", "Bram", "Sofia", "Kenji", "Alma", "Ravi", "Greta",
  "Yusuf", "Clara", "Nils", "Aisha", "Piotr", "Lila", "Sven", "Rosa", "Idris", "Maren"];
const BGS = [["castaway", 3], ["survivalist", 2], ["hunter", 2], ["fisher", 2], ["medic", 1], ["office", 2]];
const SOCIAL = ["loyal", "fairMinded", "pragmatic", "stubborn", "proud", "wary"];
const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

// One generated character from rng: name, age, background, stats and traits
// bought inside the hero's POINTS budget (Ch.spent <= POINTS after Ch.clean,
// which also enforces one temperament). At most two social traits, so a
// generated person reads as a person, not a list.
export function generateChar(rng, excludeNames) {
  // A newcomer never duplicates a party name (#184): typed commands address
  // companions by name, so a second Mara would shadow the first. The drawn
  // name steps forward through the list to the next free one — no extra rng
  // draws, so the seeded stream is unchanged when nothing is excluded.
  const taken = new Set([...(excludeNames || [])].map(n => String(n).toLowerCase()));
  let name = pick(rng, NAMES);
  for (let i = 0; taken.has(name.toLowerCase()) && i < NAMES.length; i++)
    name = NAMES[(NAMES.indexOf(name) + 1) % NAMES.length];
  const total = BGS.reduce((n, [, w]) => n + w, 0);
  let roll = rng() * total, bg = "castaway";
  for (const [k, w] of BGS) { if ((roll -= w) < 0) { bg = k; break; } }
  for (let attempt = 0; attempt < 40; attempt++) {
    const c = { name, age: 18 + Math.floor(rng() * 43), bg, traits: [] };
    for (const k of Object.keys(Ch.STATS)) c[k] = 3;
    // Traits first: 0-3, social ones capped at two, cautious/reckless exclusive.
    const traitKeys = Object.keys(Ch.TRAITS), want = Math.floor(rng() * 4);
    for (let i = 0; i < want * 3 && c.traits.length < want; i++) {
      const t = pick(rng, traitKeys);
      if (c.traits.includes(t)) continue;
      if (SOCIAL.includes(t) && c.traits.filter(x => SOCIAL.includes(x)).length >= 2) continue;
      if ((t === "cautious" && c.traits.includes("reckless")) || (t === "reckless" && c.traits.includes("cautious"))) continue;
      c.traits.push(t);
    }
    // Then spend what is left of the budget on stat steps (each costs 2);
    // a step down buys points back, as it does for the hero.
    let guard = 0;
    while (Ch.spent(c) < Ch.POINTS - 1 && guard++ < 12) {
      const k = pick(rng, Object.keys(Ch.STATS));
      if (c[k] < Ch.STAT.max && Ch.spent(c) + Ch.STAT.cost <= Ch.POINTS) c[k]++;
      else if (rng() < 0.3 && c[k] > Ch.STAT.min) c[k]--;
    }
    const clean = Ch.clean(c);
    if (Ch.spent(clean) <= Ch.POINTS && clean.name) return clean;
  }
  return Ch.clean({ name, age: 30, bg, traits: [] });
}

// The starting pool: derived from the world seed alone, so the same seed
// always offers the same candidates (reloads included), names distinct.
export function candidatePool(seed, n = POOL_SIZE) {
  const rng = seeded(((isInt(seed) ? seed : 1) ^ 0x9e3779b9) >>> 0), out = [], seen = new Set();
  for (let guard = 0; out.length < Math.max(0, n) && guard < 200; guard++) {
    const c = generateChar(rng);
    if (seen.has(c.name)) continue;
    seen.add(c.name); out.push(c);
  }
  return out;
}

// Start-of-game picks: validate the chosen indices (at most PICK_CAP, inside
// the pool, no repeats) and return their character specs for newGame's party.
export function pickCandidates(pool, indices) {
  if (!Array.isArray(pool) || !Array.isArray(indices)) return null;
  const idx = [...new Set(indices)];
  if (idx.length > PICK_CAP || idx.some(i => !isInt(i) || i < 0 || i >= pool.length)) return null;
  return idx.map(i => pool[i]);
}

// ---- Arrivals in game ----
// kind: where they come from, the base chance when its trigger fires, and
// what they arrive with (needs are set on the actor, pack in inv).
export const ARRIVALS = {
  wreck: { site: "wreck", chance: 0.18, hunger: 55, thirst: 60, energy: 65, inv: { wood: 2, rope: 1 } },
  cave: { site: "cave", chance: 0.15, hunger: 70, thirst: 70, energy: 80, inv: { berries: 2, herbs: 1 } },
  ashore: { site: null, chance: 0.12, hunger: 45, thirst: 50, energy: 50, inv: {} }
};
export const NEWCOMER_STAYS = 48; // ticks a refused/ignored newcomer waits before moving on

// Chance an arrival trigger produces someone: base by kind, a quarter of it
// at the living cap (rarer, not impossible — a death may free a slot), zero
// while a newcomer is already waiting. ashore only after a storm night.
export function arrivalChance(s, kind) {
  const def = ARRIVALS[kind];
  if (!def || !s || s.over || s.newcomer) return 0;
  // Ashore after a storm night: storm today, or yesterday's storm whose
  // morning this is (the tick hook rolls at the day boundary, C4).
  if (kind === "ashore" && !["storm", "thunder"].includes(weatherOf(s))
    && !(dayNum(s.time) > 1 && ["storm", "thunder"].includes(weatherOfDay(s.wseed, dayNum(s.time) - 1)))) return 0;
  return def.chance * (aliveActors(s).length >= PARTY_CAP ? 0.25 : 1);
}

// Roll an arrival trigger (searching the wreck/cave, the morning after a
// storm). On success the newcomer waits in s.newcomer (saved) at the site —
// or beside the hero for ashore — with a provisional relation toward the
// hero. Returns the newcomer or null. Fixed order: one rng draw for the
// chance, then generation draws, so seeded tests replay exactly.
export function rollArrival(s, kind, rng, world) {
  const p = arrivalChance(s, kind);
  if (!p || typeof rng !== "function" || rng() >= p) return null;
  const hero = heroOf(s), def = ARRIVALS[kind];
  const site = def.site && world ? Sites.siteOf(world, def.site) : null;
  const char = generateChar(rng, (s.actors || []).map(a => a.char?.name).filter(Boolean));
  s.newcomer = { kind, char, x: site ? site.x : hero.x, y: site ? site.y : hero.y,
    arrivedAt: s.time || 0, leavesAt: (s.time || 0) + NEWCOMER_STAYS,
    rel: startRel(char, hero.char) };
  recordParty(s, "arrival", null, char.name + " appeared near the party, watching.");
  return s.newcomer;
}

// Saved newcomer, validated: a known kind, a cleaned character, a position
// and a leaving time still ahead; anything else is nobody waiting.
export function cleanNewcomer(v, time, heroChar) {
  if (!v || typeof v !== "object" || !ARRIVALS[v.kind]) return null;
  const char = Ch.clean(v.char);
  if (!char.name || !isInt(v.x) || !isInt(v.y)) return null;
  const leavesAt = isInt(v.leavesAt) ? v.leavesAt : time + NEWCOMER_STAYS;
  if (leavesAt <= time) return null;
  return { kind: v.kind, char, x: v.x, y: v.y,
    arrivedAt: isInt(v.arrivedAt) ? clamp(v.arrivedAt, 0, time) : time, leavesAt,
    askWaitAt: isInt(v.askWaitAt) && v.askWaitAt >= 0 && v.askWaitAt <= time ? v.askWaitAt : null, // additive (#168)
    rel: cleanRel(v.rel, char, heroChar) };
}

// The hero offers a place in the party; the newcomer answers with the
// persuasion roll (wary/proud types may refuse). Accept: they join as a full
// actor with their own needs and pack, if the living cap allows. Refuse or
// counter: they stay waiting until leavesAt, then move on (tick clears it).
// The waiting newcomer as a would-be actor: arrival needs/pack, provisional
// relation, and the same-tick ask guard carried across offers (#168).
function newcomerActor(s) {
  const n = s.newcomer, hero = heroOf(s), def = ARRIVALS[n.kind];
  const actor = makeActor(n.char, n.x, n.y);
  actor.stance = "work"; // recruits help with camp work by default (#10); a guard counter overrides it
  actor.rel = cleanRel(n.rel, n.char, hero.char);
  actor.hunger = def.hunger; actor.thirst = def.thirst; actor.energy = def.energy;
  actor.askWaitAt = Number.isInteger(n.askWaitAt) ? n.askWaitAt : null;
  for (const [k, v] of Object.entries(def.inv)) if (k in actor.inv) actor.inv[k] = v;
  return actor;
}

export function offerJoin(s, rng) {
  const n = s?.newcomer;
  if (!n) return { outcome: "none", actor: null };
  const actor = newcomerActor(s);
  const answer = persuade(s, actor, makeProposal("join"), rng);
  if (answer.outcome === "wait") return { ...answer, actor: null }; // asked already this tick (#168)
  if (answer.outcome !== "accept") {
    n.rel = actor.rel; n.askWaitAt = actor.askWaitAt;
    recordParty(s, "refuse", null, n.char.name + " would not join the party yet.");
    return { ...answer, actor: null };
  }
  const joined = addActor(s, actor);
  if (!joined) return { ...answer, outcome: "full", actor: null }; // at the living cap: they wait, or move on
  s.newcomer = null;
  recordParty(s, "join", joined, joined.char.name + " joined the party.");
  return { ...answer, actor: joined };
}

// The hero accepts the newcomer's counter to a join offer (#169): they join
// on their terms, no second roll — camp at the edge (guard stance) for a
// join counter, or their need-first counter (rest/feed) as their first
// order. The living cap still applies; at the cap they keep waiting.
export function acceptJoinCounter(s, counter) {
  const n = s?.newcomer;
  if (!n) return { outcome: "none", actor: null };
  const terms = counter && makeProposal(counter.kind, counter);
  if (!terms) return { outcome: "none", actor: null };
  const actor = newcomerActor(s);
  const joined = addActor(s, actor);
  if (!joined) return { outcome: "full", actor: null };
  joined.askWaitAt = null;
  if (terms.kind === "join") joined.stance = "guard"; // camp at the edge first
  else applyProposal(joined, terms, s.time || 0);
  s.newcomer = null;
  recordParty(s, "join", joined, joined.char.name + " joined the party, on their terms.");
  return { outcome: "accept", actor: joined, counter: terms };
}

// The hero turns them away (or ignores them past leavesAt, in tick): gone.
export function dismissNewcomer(s) {
  const n = s?.newcomer || null;
  if (s) s.newcomer = null;
  if (n) recordParty(s, "refuse", null, n.char.name + " was turned away and moved on alone.");
  return n;
}
