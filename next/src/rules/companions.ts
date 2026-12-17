// Companions (plan.md Slice 4, S4-T1/T2): who they are and the
// numbers the decision loop runs on, ported simplified from the old
// engine/actors/gen.js (candidate pool, arrivals), talk.js (stances,
// persuasion), queue.js (work queues) and planning/party.js
// (follow/lending ranges, claims). Full bonds, conduct, mood and
// rationing are S4-T3; traits and backgrounds are carried now so
// that slice has its inputs. Pure data and pure functions.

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
  castaway: { weight: 3, xp: {} },
  survivalist: { weight: 2, xp: { foraging: 10, firemaking: 10 } },
  hunter: { weight: 2, xp: { hunting: 40 } },
  fisher: { weight: 2, xp: { fishing: 40 } },
  medic: { weight: 1, xp: { medicine: 40 } },
  office: { weight: 2, xp: { crafting: 10 } },
};

// Social traits (old gen.js SOCIAL plus cautious/reckless): at most
// two per person, so a generated companion reads as a person.
export const SOCIAL_TRAITS: readonly string[] = [
  "loyal", "fairMinded", "pragmatic", "stubborn", "proud", "wary", "cautious", "reckless",
];

export interface Candidate {
  name: string;
  background: string;
  traits: string[];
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
  let background = "castaway";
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
  return { name, background, traits };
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
// Wreck and cave triggers wait for exploration sites (Slice 6);
// ashore fires the morning after a storm night.
export type ArrivalKind = "wreck" | "cave" | "ashore";
export const ARRIVALS: Readonly<Record<ArrivalKind, {
  chance: number; hunger: number; thirst: number; energy: number; inv: Record<string, number>;
}>> = {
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

// Simplified persuasion for a join offer (old talk.js persuade with
// neutral leading/charisma/relation, which S4-T3 fills in): company
// and a camp beat alone, more so when hungry or hurt; wary,
// stubborn and proud types resist, loyal ones lean in. The roll
// itself is the caller's seeded draw: accept under the chance, a
// counter-offer (camp at the edge first) in the next quarter,
// refuse past that.
export function joinAcceptChance(
  traits: readonly string[],
  needs: { hunger: number; thirst: number; warmth: number; energy: number },
  hurt: number,
): number {
  const worst = Math.min(needs.hunger, needs.thirst, needs.warmth, needs.energy);
  const fit = worst < 40 || hurt > 0 ? 0.7 : 0.2; // old needFit "join"
  let pull = fit * 14;
  let resistance = 0.3 * 22; // join risk
  if (traits.includes("wary")) resistance += 14;
  if (traits.includes("stubborn")) resistance += 8;
  if (traits.includes("proud")) resistance += 5;
  if (traits.includes("cautious")) resistance += 6 + 0.3 * 10;
  if (traits.includes("loyal")) pull += 6;
  if (traits.includes("pragmatic") && fit > 0.3) pull += 5;
  if (traits.includes("reckless")) resistance -= 0.3 * 8;
  return Math.min(0.97, Math.max(0.03, 0.55 + (pull - resistance) / 90));
}

export const COUNTER_BAND = 0.25;
