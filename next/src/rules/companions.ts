// Companions (plan.md Slice 4, S4-T1/T2): who they are and the
// numbers the decision loop runs on, ported from the old
// engine/actors/gen.js (candidate pool, arrivals), talk.js
// (stances), queue.js (work queues) and planning/party.js
// (follow/lending ranges, claims). Bonds/conduct/persuasion live
// in rules/bonds.ts, conduct.ts and persuasion.ts (S4-T3).
// Pure data and pure functions.

import type { CharStats } from "./bonds.ts";
import { STAT_KEYS, defaultStats } from "./bonds.ts";
import { ticksToSteps } from "./time-scale.ts";
import { seeded } from "./weather.ts";

// Party cap is a living cap (old PARTY_CAP): hero plus two, and a
// death frees a slot for a recruit. The starting pool offers four,
// of whom up to two may be picked on day one (old POOL_SIZE/PICK_CAP).
export const PARTY_CAP = 3;
export const POOL_SIZE = 4;
export const PICK_CAP = 2;

// Work queue (old queue.js): at most five jobs lined up per
// companion; share/feed style orders happen now or not at all.
export const QUEUE_MAX = 5;

export type Stance = "follow" | "work" | "guard";
export const STANCES: readonly Stance[] = ["follow", "work", "guard"];

// Decision loop cadence: an idle companion re-decides at most this
// often, staggered by actor id so the party never decides in one
// step. A finished job re-decides on the next step regardless, so
// urgent needs and queued jobs are taken up between jobs at once.
export const DECISION_INTERVAL_STEPS = 20;

// Followers (old planning/party.js): how close they keep, and how
// far from the hero an odd job may take them while lending a hand.
export const FOLLOW_SLACK = 1.2;
export const HELP_RANGE = 3;
export const LENDING = "lending a hand";

// Hero autonomy: the hero joins the companion decision loop once he
// has had no order, action or sleep of the player's own for this many
// steps (20 steps = 1 s, so 5 s). Any command clears the auto task and
// restarts the delay. His work stays within HERO_LEASH tiles of the
// camp, so left alone he keeps near the group instead of wandering off.
export const HERO_IDLE_STEPS = 100;
export const HERO_LEASH = 14;

// Camp sense (old planning/camp-sense.js): a burning fire within
// this range is the camp fire -- walked to or stoked, never doubled.
export const CAMP_RANGE = 8;

// A task claim older than this blocks nobody (old CLAIM_TTL, in
// steps): the claimant is stuck or the job went stale.
export const CLAIM_TTL_STEPS = 6000;

// After a refused or countered join offer, asking again waits this
// long (old askWaitAt same-tick guard, stretched to real time).
export const ASK_WAIT_STEPS = 400;

// Acts the whole party can do side by side on one spot (old
// talk.js TOGETHER_ACTS): group delegation shares the target and
// takes no claim.
export const TOGETHER_ACTS: readonly string[] = [
  "fish", "hunt", "forage", "chop", "gather", "dig",
];

const NAMES = [
  "Mara", "Ivo", "Sana", "Tomas", "Priya", "Jonas", "Lena", "Kofi", "Anya", "Ruth",
  "Silas", "Noor", "Emil", "Tara", "Hugo", "Ines", "Mateo", "Freya", "Omar", "June",
  "Caspar", "Mira", "Dario", "Elif", "Bram", "Sofia", "Kenji", "Alma", "Ravi", "Greta",
  "Yusuf", "Clara", "Nils", "Aisha", "Piotr", "Lila", "Sven", "Rosa", "Idris", "Maren",
];

// Backgrounds with old gen.js weights, and the starting skill xp
// each brings (simplified from old startXp: a trade reads as about
// two skill levels, a knack as one).
export const BACKGROUNDS: Readonly<Record<string, { weight: number; xp: Record<string, number> }>> = {
  // Village trades (plan.md 16): who the villagers are. Weight 0 keeps the old
  // island backgrounds readable in old saves without drawing them any more.
  farmer: { weight: 4, xp: { foraging: 40, building: 10 } },
  shepherd: { weight: 2, xp: { foraging: 20, sneaking: 10, medicine: 10 } },
  potter: { weight: 1, xp: { crafting: 40, firemaking: 10 } },
  smith: { weight: 1, xp: { crafting: 30, firemaking: 20, building: 10 } },
  woodcutter: { weight: 2, xp: { building: 40 } },
  hunter: { weight: 1, xp: { hunting: 40 } },
  fisher: { weight: 2, xp: { fishing: 40 } },
  medic: { weight: 1, xp: { medicine: 40 } },
  castaway: { weight: 0, xp: {} },
  survivalist: { weight: 0, xp: { foraging: 10, firemaking: 10 } },
  office: { weight: 0, xp: { crafting: 10 } },
};

// Social traits (old gen.js SOCIAL plus cautious/reckless): at most
// two per person, so a generated companion reads as a person.
export const SOCIAL_TRAITS: readonly string[] = [
  "loyal", "fairMinded", "pragmatic", "stubborn", "proud", "wary", "cautious", "reckless",
];

export interface Candidate {
  name: string;
  age: number;
  background: string;
  traits: string[];
  stats: CharStats;
}

// Character budget (old character.js POINTS/STAT): stats run
// 1..5, 3 average, a step up costs 2 points, a step down buys
// points back; social traits cost as listed.
export const CHAR_POINTS = 4;
export const STAT_COST = 2;
export const TRAIT_COSTS: Readonly<Record<string, number>> = {
  loyal: 2, fairMinded: 1, pragmatic: 1, stubborn: -1, proud: -1,
  wary: -1, cautious: 0, reckless: 0,
};
export function candidateSpent(traits: readonly string[], stats: CharStats): number {
  return traits.reduce((n, t) => n + (TRAIT_COSTS[t] ?? 0), 0) +
    STAT_KEYS.reduce((n, k) => n + (stats[k] - 3) * STAT_COST, 0);
}

// One generated companion from a seeded rng stream. A name already
// in the party steps forward through the list to the next free one
// (old gen.js #184: typed commands address companions by name).
export function generateCandidate(rng: () => number, excludeNames: readonly string[] = []): Candidate {
  const taken = new Set(excludeNames.map((n) => n.toLowerCase()));
  let name = NAMES[Math.floor(rng() * NAMES.length) % NAMES.length] as string;
  for (let i = 0; taken.has(name.toLowerCase()) && i < NAMES.length; i++) {
    name = NAMES[(NAMES.indexOf(name) + 1) % NAMES.length] as string;
  }
  const entries = Object.entries(BACKGROUNDS);
  const total = entries.reduce((n, [, def]) => n + def.weight, 0);
  let roll = rng() * total;
  let background = "farmer";
  for (const [key, def] of entries) {
    if ((roll -= def.weight) < 0) { background = key; break; }
  }
  const traits: string[] = [];
  const want = Math.floor(rng() * 3); // 0..2
  for (let i = 0; i < want * 4 && traits.length < want; i++) {
    const trait = SOCIAL_TRAITS[Math.floor(rng() * SOCIAL_TRAITS.length) % SOCIAL_TRAITS.length] as string;
    if (traits.includes(trait)) continue;
    if ((trait === "cautious" && traits.includes("reckless")) ||
        (trait === "reckless" && traits.includes("cautious"))) continue;
    traits.push(trait);
  }
  const age = 18 + Math.floor(rng() * 43);
  // Spend what is left of the budget on stat steps (old gen.js);
  // a step down buys points back, as it does for the hero.
  const stats = defaultStats();
  let guard = 0;
  while (candidateSpent(traits, stats) < CHAR_POINTS - 1 && guard++ < 12) {
    const key = STAT_KEYS[Math.floor(rng() * STAT_KEYS.length) % STAT_KEYS.length] as keyof CharStats;
    if (stats[key] < 5 && candidateSpent(traits, stats) + STAT_COST <= CHAR_POINTS) stats[key] += 1;
    else if (rng() < 0.3 && stats[key] > 1) stats[key] -= 1;
  }
  if (candidateSpent(traits, stats) > CHAR_POINTS) {
    for (const key of STAT_KEYS) stats[key] = Math.min(stats[key], 3);
  }
  return { name, age, background, traits, stats };
}

// The starting pool derives from the world seed alone, so the same
// seed always offers the same candidates, names distinct.
export function candidatePool(seed: number, n: number = POOL_SIZE): Candidate[] {
  const rng = seeded(((Number.isInteger(seed) ? seed : 1) ^ 0x9e3779b9) >>> 0);
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (let guard = 0; out.length < Math.max(0, n) && guard < 200; guard++) {
    const candidate = generateCandidate(rng);
    if (seen.has(candidate.name)) continue;
    seen.add(candidate.name);
    out.push(candidate);
  }
  return out;
}

// Arrivals in game (old gen.js ARRIVALS): where they come from, the
// base chance when its trigger fires, and what they arrive with.
// In the village (plan.md 16) the one live kind is a neighbour who
// walks over: fed, rested, empty-handed, rolled at each dawn. Wreck,
// cave and ashore stay readable for old saves and tests until
// VILLAGE-6 removes them.
export type ArrivalKind = "neighbour" | "wreck" | "cave" | "ashore";
export const ARRIVALS: Readonly<Record<ArrivalKind, {
  chance: number; hunger: number; thirst: number; energy: number; inv: Record<string, number>;
}>> = {
  neighbour: { chance: 0.15, hunger: 80, thirst: 85, energy: 80, inv: {} },
  wreck: { chance: 0.18, hunger: 55, thirst: 60, energy: 65, inv: { wood: 2, rope: 1 } },
  cave: { chance: 0.15, hunger: 70, thirst: 70, energy: 80, inv: { berries: 2, herbs: 1 } },
  ashore: { chance: 0.12, hunger: 45, thirst: 50, energy: 50, inv: {} },
};
// How long a refused or ignored newcomer waits before moving on
// (old NEWCOMER_STAYS, 48 old ticks).
export const NEWCOMER_STAYS_STEPS = ticksToSteps(48);

// Chance an arrival trigger produces someone: base by kind, a
// quarter of it at the living cap (rarer, not impossible -- a death
// may free a slot), zero while a newcomer is already waiting.
export function arrivalChance(kind: ArrivalKind, livingParty: number, newcomerWaiting: boolean): number {
  if (newcomerWaiting) return 0;
  return ARRIVALS[kind].chance * (livingParty >= PARTY_CAP ? 0.25 : 1);
}
