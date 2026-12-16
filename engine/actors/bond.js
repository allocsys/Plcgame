// Relation (plan.md Companion C3): each companion carries a `rel` toward the
// hero who leads the party — bond (trust, liking) and respect (the hero's lead
// is credible), both 0..100, plus grievance (conduct.js raises and decays it),
// ticks together and shared meals. The hero's own rel is kept for uniformity
// (and for the day a companion is promoted); it is not read while they lead.
// All numbers are untuned starting values. No rolls here: events are applied
// by name, so later branches (planner, story) hook the same table.
import { clamp } from "../core/util.js";

export const REL_BASE = { bond: 45, respect: 45 };
// What a companion's own traits do to how they start toward any leader.
const OWN = { loyal: [12, 4], wary: [-12, -4], proud: [-6, -8], stubborn: [-2, -6], fairMinded: [4, 0], pragmatic: [0, 4], cautious: [-4, 0], reckless: [2, -2] };
// What the hero's traits do to how a newcomer first reads them.
const HERO = { loyal: [6, 2], fairMinded: [5, 3], pragmatic: [0, 3], proud: [-5, -2], wary: [-4, 0], stubborn: [-2, 2] };
// A leader whose background plainly fits the island starts credible; a
// companion with that background of their own needs less leading.
const LEAD_BG = { survivalist: 8, medic: 8, hunter: 5, fisher: 5, castaway: 0, office: -6 };
const OWN_BG = { survivalist: -4, hunter: -2, fisher: -2, medic: -2, castaway: 0, office: 3 };

const traitsOf = c => Array.isArray(c?.traits) ? c.traits : [];
export const hasTrait = (actorOrChar, t) => traitsOf(actorOrChar?.char || actorOrChar).includes(t);

// Starting relation of a companion character toward a hero character (either
// may be null: a lone actor's placeholder, or an unknown leader).
export function startRel(char, heroChar) {
  let bond = REL_BASE.bond, respect = REL_BASE.respect;
  for (const t of traitsOf(char)) { const d = OWN[t]; if (d) { bond += d[0]; respect += d[1]; } }
  for (const t of traitsOf(heroChar)) { const d = HERO[t]; if (d) { bond += d[0]; respect += d[1]; } }
  if (heroChar) {
    respect += LEAD_BG[heroChar.bg] || 0;
    if (char && heroChar.bg && char.bg === heroChar.bg) bond += 6; // shared past, shared shorthand
  }
  if (char) respect += OWN_BG[char.bg] || 0;
  return { bond: clamp(bond, 0, 100), respect: clamp(respect, 0, 100), grievance: 0, together: 0, meals: 0 };
}

// Saved rel, validated field by field: an old save (or junk) starts from the
// trait/background defaults, so a pre-C3 companion loads as a fresh relation.
export function cleanRel(v, char, heroChar) {
  const base = startRel(char, heroChar), o = v && typeof v === "object" ? v : {};
  const num = (x, d, hi = 100) => Number.isFinite(x) ? clamp(Math.round(x * 10) / 10, 0, hi) : d;
  return { bond: num(o.bond, base.bond), respect: num(o.respect, base.respect),
    grievance: num(o.grievance, 0), together: Number.isInteger(o.together) && o.together > 0 ? Math.min(o.together, 100000) : 0,
    meals: Number.isInteger(o.meals) && o.meals > 0 ? Math.min(o.meals, 10000) : 0 };
}

export const relOf = actor => actor?.rel && typeof actor.rel === "object" ? actor.rel : startRel(actor?.char, null);
// Make sure an actor carries a writable rel (hand-built fakes, old saves that
// skipped cleanState). Returns it.
export function ensureRel(actor, heroChar) {
  if (!actor.rel || typeof actor.rel !== "object") actor.rel = startRel(actor.char, heroChar);
  return actor.rel;
}

// Derived leader scores from the six stats (there is no charisma/leading stat;
// plan.md's pull terms map onto will/intuition/int plus traits/background).
// Each is roughly 1..5, 3 average. logic is just int, read in talk.js.
export function leading(char) {
  if (!char) return 3;
  return clamp((char.will ?? 3) + (LEAD_BG[char.bg] || 0) / 8 + (hasTrait(char, "stubborn") ? 0.5 : 0) + (hasTrait(char, "loyal") ? 0.3 : 0), 1, 5.5);
}
export function charisma(char) {
  if (!char) return 3;
  return clamp(((char.intuition ?? 3) + (char.will ?? 3)) / 2 + (hasTrait(char, "fairMinded") ? 0.4 : 0)
    + (hasTrait(char, "loyal") ? 0.3 : 0) + (hasTrait(char, "proud") ? 0.3 : 0) - (hasTrait(char, "wary") ? 0.4 : 0), 1, 5.5);
}

// Relation events: [bond, respect] deltas. Negative kinds also raise
// grievance (conduct.js judges how much, by traits); positive kinds amend it.
// Later branches call applyRelEvent with these names — the stub event API.
export const REL_EVENTS = {
  sharedMeal: [3, 1], rescue: [12, 8], helped: [5, 3], promiseKept: [5, 6], planWorked: [4, 5],
  sharedLoot: [4, 2], timeTogether: [1, 0], injuryCaused: [-10, -6], brokenPromise: [-9, -7],
  fight: [-14, -8], refusal: [-2, 0], planFailed: [-2, -4], leftBehind: [-20, -15], exposure: [-12, -8]
};

// Apply one event to a companion's relation. scale multiplies the deltas
// (a bigger rescue, a worse injury). Returns the deltas actually applied.
export function applyRelEvent(actor, kind, scale = 1) {
  const d = REL_EVENTS[kind];
  if (!actor || !d) return { bond: 0, respect: 0 };
  const rel = ensureRel(actor), k = Number.isFinite(scale) ? clamp(scale, 0, 3) : 1;
  const before = { bond: rel.bond, respect: rel.respect };
  rel.bond = clamp(rel.bond + d[0] * k, 0, 100);
  rel.respect = clamp(rel.respect + d[1] * k, 0, 100);
  if (kind === "sharedMeal") rel.meals++;
  if (d[0] < 0) rel.grievance = clamp(rel.grievance - d[0] * k * 0.6, 0, 100);
  else rel.grievance = clamp(rel.grievance - d[0] * k * 0.8, 0, 100); // amends decay it faster than slights raise it
  return { bond: rel.bond - before.bond, respect: rel.respect - before.respect };
}

// ---- Effects helpers (planner/story read these; thresholds untuned) ----
// General willingness to go along, 0..1.
export const willingness = actor => {
  const r = relOf(actor);
  return clamp(0.2 + r.bond * 0.005 + r.respect * 0.003 - r.grievance * 0.003 + (hasTrait(actor, "loyal") ? 0.08 : 0), 0, 1);
};
// Hand over their last food/water: high bond, or loyal and not estranged.
export const willShareLast = actor => relOf(actor).bond >= 60 || (hasTrait(actor, "loyal") && relOf(actor).bond >= 40);
// Drop their own work to help when the hero is worst off.
export const willHelp = actor => willingness(actor) >= 0.45;
// Refuse to leave the hero behind (rescue/raft pressure, later branches).
export const refusesToLeave = actor => relOf(actor).bond >= 75 || (hasTrait(actor, "loyal") && relOf(actor).bond >= 55);
// Chance a bad moment turns into a fight that ends teamwork for the day:
// only at very low bond and low mood; proud/stubborn flare sooner.
export function fightChance(actor, mood = 55) {
  const r = relOf(actor);
  if (r.bond >= 25 || mood >= 40) return 0;
  let p = (25 - r.bond) / 100 + (40 - mood) / 200 + r.grievance / 400;
  if (hasTrait(actor, "proud") || hasTrait(actor, "stubborn")) p += 0.05;
  if (hasTrait(actor, "loyal")) p -= 0.05;
  return clamp(p, 0, 0.6);
}
export const bondLabel = actor => {
  const b = relOf(actor).bond;
  return b >= 75 ? "devoted" : b >= 60 ? "close" : b >= 45 ? "steady" : b >= 30 ? "strained" : b >= 15 ? "hostile" : "done with you";
};
