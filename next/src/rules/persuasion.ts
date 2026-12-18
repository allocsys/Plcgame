// Persuasion (plan.md Slice 4, S4-T3): the hero proposes, the
// companion answers from leading, logic, charisma and relation
// against caution/stubborn/proud traits and need urgency. Ported
// from engine/actors/talk.js (+ react.js lines). Pure: the sim
// rolls, applies outcomes and stores counters.

import type { PersonLike, RelState } from "./bonds.ts";
import { charisma, clamp, hasTrait, leading } from "./bonds.ts";
import type { ConductState } from "./conduct.ts";
import { conductLabel, crisisLoyalty, perceivedConduct } from "./conduct.ts";
import type { Stance } from "./companions.ts";
import { STANCES } from "./companions.ts";
import { STEPS_PER_DAY } from "./time-scale.ts";

export type ProposalKind =
  | "go" | "do" | "split" | "rest" | "stance" | "share" | "feed" | "join";
export const PROPOSAL_KINDS: readonly ProposalKind[] = [
  "go", "do", "split", "rest", "stance", "share", "feed", "join",
];

// A proposal is plain data, stored on the actor as a counter.
export interface Proposal {
  kind: ProposalKind;
  act: string | null;
  stance: Stance | null;
  risk: number;
  queue: boolean;
  together: boolean;
  target: number | null;
  x: number | null;
  y: number | null;
}

const BASE_RISK: Readonly<Record<ProposalKind, number>> = {
  go: 0.2, do: 0.2, split: 0.5, rest: 0, stance: 0.1, share: 0, feed: 0, join: 0.3,
};
// How risky an ordered act reads: hunting is the dangerous ask.
const ACT_RISK: Readonly<Record<string, number>> = {
  hunt: 0.55, fish: 0.25, fire: 0.3, chop: 0.15, forage: 0.15,
  gather: 0.15, dig: 0.15, shelter: 0.2, settrap: 0.2, checktrap: 0.2,
};
export const actRisk = (act: string, night: boolean, storm: boolean): number =>
  clamp((ACT_RISK[act] ?? 0.2) + (night ? 0.2 : 0) + (storm ? 0.2 : 0), 0, 1);

export function makeProposal(
  kind: ProposalKind,
  opts: {
    act?: string; stance?: Stance; risk?: number; queue?: boolean;
    together?: boolean; target?: number; x?: number; y?: number;
  } = {},
): Proposal | null {
  if (!PROPOSAL_KINDS.includes(kind)) return null;
  const proposal: Proposal = {
    kind,
    act: typeof opts.act === "string" ? opts.act.slice(0, 30) : null,
    stance: kind === "stance"
      ? (opts.stance && STANCES.includes(opts.stance) ? opts.stance : "follow")
      : null,
    risk: opts.risk !== undefined && Number.isFinite(opts.risk)
      ? clamp(opts.risk, 0, 1) : BASE_RISK[kind],
    queue: opts.queue === true && (kind === "do" || kind === "go" || kind === "rest"),
    together: opts.together === true && kind === "do" && opts.queue !== true,
    target: opts.target ?? null,
    x: opts.x ?? null,
    y: opts.y ?? null,
  };
  if (kind === "do" && !proposal.act) return null;
  if (kind === "go" && proposal.x === null && !proposal.act) return null;
  return proposal;
}

export interface NeedsLike {
  hunger: number; thirst: number; warmth: number; energy: number;
}
const ACT_NEED: Readonly<Record<string, keyof NeedsLike | "injury">> = {
  fish: "hunger", hunt: "hunger", forage: "hunger", eat: "hunger", cook: "hunger",
  drink: "thirst", fill: "thirst", chop: "warmth", fire: "warmth", stoke: "warmth",
  shelter: "warmth", sleep: "energy", rest: "energy", wait: "energy", treat: "injury",
};

// How well the plan fits the companion's visible needs, -1..1.
export function needFit(
  needs: NeedsLike, hurt: number, proposal: Proposal,
): number {
  const worst = Math.min(needs.hunger, needs.thirst, needs.warmth, needs.energy);
  let fit = 0;
  if (proposal.kind === "rest") {
    fit = needs.energy < 35 ? 1 : needs.energy < 55 ? 0.4 : -0.3;
  } else if (proposal.kind === "feed") {
    fit = Math.min(needs.hunger, needs.thirst) < 40 ? 1 : 0.3;
  } else if (proposal.kind === "share") {
    fit = Math.min(needs.hunger, needs.thirst) < 40 ? -1 : 0.3;
  } else if (proposal.kind === "join") {
    fit = worst < 40 || hurt > 0 ? 0.7 : 0.2;
  } else if (proposal.kind === "stance") {
    fit = proposal.stance === "guard" && (hurt > 0 || needs.energy < 40) ? 0.8
      : proposal.stance === "follow" ? 0.2 : 0;
  } else {
    const key = proposal.act ? ACT_NEED[proposal.act] : undefined;
    if (key === "injury") fit = hurt > 0 ? 1 : -0.2;
    else if (key) fit = needs[key] < 35 ? 1 : needs[key] < 55 ? 0.5 : 0;
    if (proposal.kind === "split") fit -= 0.3;
  }
  if (worst < 25 && fit <= 0) fit -= 0.5;
  return clamp(fit, -1, 1);
}

// Urgency of the companion's own needs, 0..1.
export function needUrgency(needs: NeedsLike, hurt: number): number {
  const low = Math.min(needs.hunger, needs.thirst, needs.warmth, needs.energy);
  return clamp((45 - low) / 45, 0, 1) * 0.7 + clamp(hurt / 4, 0, 1) * 0.3;
}

export interface PersuasionInput {
  hero: PersonLike;
  companion: PersonLike;
  rel: RelState;
  mood: number;
  needs: NeedsLike;
  hurt: number;
  conduct: ConductState;
  proposal: Proposal;
  storm: boolean;
}
export interface PersuasionTerms { pull: number; resistance: number; fit: number }

// The two sides of the roll, exposed so tests and the HUD show why.
export function persuasionTerms(input: PersuasionInput): PersuasionTerms {
  const { hero, companion, rel, proposal } = input;
  const fit = needFit(input.needs, input.hurt, proposal);
  const loyalty = crisisLoyalty(input.conduct, rel, companion.traits);
  const pull = (leading(hero) - 3) * 6
    + (hero.stats.int - 3) * 4 * Math.max(0, fit) + fit * 14
    + (charisma(hero) - 3) * 5
    + (rel.bond - 45) * 0.35 + (rel.respect - 45) * 0.3
    + (input.mood - 55) * 0.12 - rel.grievance * 0.25
    + loyalty;
  let resistance = needUrgency(input.needs, input.hurt) * (fit > 0.3 ? 4 : 16)
    + proposal.risk * 22;
  if (hasTrait(companion, "cautious")) resistance += 6 + proposal.risk * 10;
  if (hasTrait(companion, "wary")) resistance += proposal.kind === "join" ? 14 : 5;
  if (hasTrait(companion, "stubborn")) resistance += 8;
  if (hasTrait(companion, "proud")) {
    resistance += proposal.kind === "stance" || proposal.kind === "do" ? 9 : 5;
  }
  if (hasTrait(companion, "loyal")) resistance -= 6;
  if (hasTrait(companion, "pragmatic") && fit > 0.3) resistance -= 5;
  if (hasTrait(companion, "reckless")) resistance -= proposal.risk * 8;
  if (input.storm) resistance -= loyalty * 0.5;
  return { pull, resistance, fit };
}

export const acceptChance = (terms: PersuasionTerms): number =>
  clamp(0.55 + (terms.pull - terms.resistance) / 90, 0.03, 0.97);
export const COUNTER_BAND = 0.25;

// What a counter-offer looks like: same intent, safer/need-first.
export function counterFor(needs: NeedsLike, proposal: Proposal): Proposal {
  if (needs.energy < 40 && proposal.kind !== "rest") {
    return makeProposal("rest") as Proposal;
  }
  if (Math.min(needs.hunger, needs.thirst) < 40 && proposal.kind !== "feed") {
    return makeProposal("feed") as Proposal;
  }
  if (proposal.kind === "split") return makeProposal("stance", { stance: "follow" }) as Proposal;
  if (proposal.kind === "join") return makeProposal("join", { risk: 0.1 }) as Proposal;
  return { ...proposal, risk: Math.max(0, proposal.risk - 0.25) };
}

export function persuasionReasons(input: PersuasionInput, fit: number): string[] {
  const reasons: string[] = [];
  if (fit > 0.3) reasons.push("the plan answers a need they can feel");
  if (fit < -0.2) reasons.push("the plan ignores what they need most");
  if (input.rel.bond >= 65) reasons.push("they trust the hero");
  if (input.rel.grievance >= 25) reasons.push("old grievances are in the way");
  if (input.proposal.risk >= 0.5) reasons.push("the order is dangerous");
  if (hasTrait(input.companion, "proud")) reasons.push("pride makes orders chafe");
  if (hasTrait(input.companion, "wary")) reasons.push("they are wary of being led");
  if (input.mood < 35) reasons.push("their spirits are low");
  return reasons;
}

// Reaction lines (old react.js): what they say about how they are
// led, templated by band; picked by a seeded hash, no rng drawn. The
// hash uses the game day, not the step, so a line holds all day
// instead of flipping every frame.
const LINES: Readonly<Record<string, readonly string[]>> = {
  fairMinded: ["Equal shares, or don't call it a party.", "I count the portions. So does everyone."],
  proud: ["I take orders. I don't take being used.", "Ask me like a person, not a tool."],
  loyal: ["I've followed you this far. Don't make it hard to keep doing it.", "I want to trust the plan. Help me."],
  pragmatic: ["Selfish can work. This isn't working.", "Show me the payoff and I'll stop complaining."],
  wary: ["I knew the shares would slide your way.", "Watching you is becoming a job of its own."],
  grievance: ["We need to talk about how things are shared.", "It isn't the hunger. It's who eats first."],
  hostile: ["Don't ask me for anything. Not today.", "We're done pretending this is fair."],
  theft: ["I count the portions. Mine keeps coming up short.", "Stores are for the party. All of the party."],
  desertion: ["I could walk to the far side and never look back.", "Don't be surprised if my pack is gone one morning."],
  devoted: ["Where you go, I go. That's settled.", "You kept us alive. I remember that."],
  content: ["Fair shares, fair orders. I can work with that.", "We're a party. It feels like one."],
};

export function reactionLine(input: {
  name: string;
  traits: readonly string[];
  rel: RelState;
  conduct: ConductState;
  crisisKind: string | null;
  seed: number;
  step: number;
  actorId: number;
}): string {
  const { rel } = input;
  const label = conductLabel(input.conduct);
  let band: string | null = null;
  if (input.crisisKind === "theft" || input.crisisKind === "desertion") band = input.crisisKind;
  else if (rel.bond < 20 || rel.grievance >= 55) band = "hostile";
  else if (rel.grievance >= 15 ||
      (rel.bond < 35 && (label === "selfish" || label === "tyrannical"))) {
    band = ["fairMinded", "proud", "loyal", "pragmatic", "wary"]
      .find((t) => input.traits.includes(t)) ?? "grievance";
  } else if (rel.bond >= 75 && perceivedConduct(input.conduct) >= 50) band = "devoted";
  else if (rel.bond >= 60 && rel.grievance < 5 && perceivedConduct(input.conduct) >= 55) {
    band = "content";
  }
  if (!band) return "";
  const list = LINES[band] as readonly string[];
  const hash = Math.imul(
    (input.seed ^ Math.imul(Math.floor(input.step / STEPS_PER_DAY) + 1, 97) ^ Math.imul(input.actorId, 13) ^
      band.length * 7) >>> 0,
    2246822519,
  ) >>> 0;
  return `${input.name}: "${list[hash % list.length]}"`;
}
