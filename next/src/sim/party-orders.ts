// The hero's orders to companions (plan.md Slice 4, S4-T2/T3):
// delegation, group delegation, job sharing, stances, and
// dialogue proposals -- all gated by persuasion when contested
// (grievance high, bond/mood low, dangerous or unfair order) and
// always for dialogue proposals. Routine orders to a content
// companion land without a roll, so the queue acceptance choices
// hold; a refusal/counter costs a little relation, stores the
// counter for the sheet, and asks wait (old talk.js).

import { silverTongue } from "./daimon-people.ts";
import { willShareLast } from "../rules/bonds.ts";
import {
  ASK_WAIT_STEPS, QUEUE_MAX, TOGETHER_ACTS,
} from "../rules/companions.ts";
import type { Stance } from "../rules/companions.ts";
import type { Proposal, ProposalKind } from "../rules/persuasion.ts";
import {
  COUNTER_BAND, acceptChance, actRisk, counterFor, makeProposal, needFit,
  needUrgency, persuasionReasons, persuasionTerms, reactionLine,
} from "../rules/persuasion.ts";
import { daylightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { interruptAction } from "./actions.ts";
import { desert } from "./crisis.ts";
import type { SimEvent } from "./events.ts";
import { readyFoodCount, readyFoodItem, transferItem } from "./inventory.ts";
import { clearMovement } from "./movement.ts";
import { assignJob, engaged, jobForAct, targetFor, taskLabel, worstNeed } from "./party-ai.ts";
import { ORDER_SCORE, skillOf } from "./party-decide.ts";
import {
  applyRelEvent, heroPerson, personOf, recordConduct, shareSuppliesWith,
} from "./relations.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, QueuedJob, SimState } from "./state.ts";
import { companionsOf, heroOf } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};

export function proposalLabel(proposal: Proposal): string {
  switch (proposal.kind) {
    case "do": return taskLabel(proposal.act ?? "work");
    case "rest": return "rest";
    case "stance": return `${proposal.stance ?? "follow"} stance`;
    case "split": return "work apart";
    case "share": return "share food";
    case "feed": return "take a share of food";
    case "go": return "head over there";
    case "join": return "join the party";
  }
}

function persuasionInput(state: SimState, actor: ActorState, proposal: Proposal) {
  const weather = weatherCodeAtStep(state.seed, state.step);
  return {
    hero: heroPerson(state),
    companion: personOf(actor),
    rel: actor.rel,
    mood: actor.mood,
    needs: actor.needs,
    hurt: actor.injury + actor.illness,
    conduct: state.conduct,
    proposal,
    storm: weather === "storm" || weather === "thunder",
  };
}

// Contested orders roll; routine ones to a content companion do
// not. Dangerous = risk at/above half; unfair = hero-first
// rations while they are hungry and sent to work.
function contested(state: SimState, actor: ActorState, proposal: Proposal): boolean {
  const input = persuasionInput(state, actor, proposal);
  const fit = needFit(actor.needs, input.hurt, proposal);
  return actor.rel.grievance >= 25 || actor.rel.bond < 35 || actor.mood < 35 ||
    proposal.risk >= 0.5 ||
    (state.ration === "heroFirst" && actor.needs.hunger < 40 && proposal.kind === "do") ||
    (needUrgency(actor.needs, input.hurt) > 0.5 && fit <= 0);
}

export type ProposalOutcome = "accept" | "counter" | "refuse" | "wait";

// Roll (or wave through) one proposal. Applies the relation cost
// and counter/ask-wait bookkeeping; the caller applies an accept.
export function rollProposal(
  state: SimState,
  actor: ActorState,
  proposal: Proposal,
  events: SimEvent[],
  always = false,
): ProposalOutcome {
  if (!always && !contested(state, actor, proposal)) {
    actor.counter = null;
    actor.askWaitStep = 0;
    return "accept";
  }
  if (silverTongue(state, actor, events)) {
    actor.counter = null;
    actor.askWaitStep = 0;
    events.push({ type: "proposalAnswered", actor: actor.id, outcome: "accept", reasons: [] });
    return "accept";
  }
  if (state.step < actor.askWaitStep) {
    note(events, actor, `${actor.name} has just answered; give them a moment.`);
    events.push({ type: "proposalAnswered", actor: actor.id, outcome: "wait", reasons: [] });
    return "wait";
  }
  const input = persuasionInput(state, actor, proposal);
  const terms = persuasionTerms(input);
  const chance = acceptChance(terms);
  const roll = nextFloat(state);
  const outcome: ProposalOutcome = roll < chance ? "accept"
    : roll < chance + COUNTER_BAND ? "counter" : "refuse";
  const reasons = persuasionReasons(input, terms.fit);
  events.push({ type: "proposalAnswered", actor: actor.id, outcome, reasons });
  if (outcome === "accept") {
    actor.counter = null;
    actor.askWaitStep = 0;
    return outcome;
  }
  applyRelEvent(actor, "refusal", outcome === "counter" ? 0.5 : 1);
  actor.askWaitStep = state.step + ASK_WAIT_STEPS;
  const reaction = reactionLine({
    name: actor.name, traits: actor.traits, rel: actor.rel,
    conduct: state.conduct,
    crisisKind: state.crisis?.actorId === actor.id ? state.crisis.kind : null,
    seed: state.seed, step: state.step, actorId: actor.id,
  });
  if (outcome === "counter") {
    actor.counter = counterFor(actor.needs, proposal);
    note(events, actor,
      `${actor.name} counters: ${proposalLabel(actor.counter)} instead` +
      `${reasons.length ? ` (${reasons[0]})` : ""}. Accept it from Party.`);
  } else {
    actor.counter = null;
    note(events, actor,
      `${actor.name} refuses to ${proposalLabel(proposal)}` +
      `${reasons.length ? ` — ${reasons.join("; ")}` : ""}.`);
  }
  if (reaction) note(events, actor, reaction);
  return outcome;
}

// Apply an accepted proposal. Returns a refusal reason when the
// job itself is infeasible here (no relation cost: not their fault).
function applyAccepted(
  state: SimState, actor: ActorState, proposal: Proposal, events: SimEvent[],
): string | null {
  const hero = heroOf(state);
  switch (proposal.kind) {
    case "stance":
    case "split": {
      applyStanceRaw(state, actor,
        proposal.kind === "split" ? "work" : (proposal.stance ?? "follow"), events);
      return null;
    }
    case "rest": {
      if (proposal.queue) return enqueueJob(state, actor, { kind: "rest" }, events);
      const ok = assignJob(state, actor,
        { act: "sleep", score: ORDER_SCORE, reason: "resting as asked", ordered: true },
        events);
      return ok ? null : `${actor.name} can't rest here`;
    }
    case "go": {
      if (proposal.x === null || proposal.y === null) return "nowhere to go";
      if (proposal.queue) {
        return enqueueJob(state, actor, { kind: "go", x: proposal.x, y: proposal.y }, events);
      }
      const ok = assignJob(state, actor, {
        act: "goto", score: ORDER_SCORE, reason: "as you asked",
        x: proposal.x, y: proposal.y, ordered: true,
      }, events);
      return ok ? null : `${actor.name} can't get there`;
    }
    case "do": {
      const act = proposal.act as string;
      if (proposal.queue) {
        return enqueueJob(state, actor,
          proposal.target === null ? { kind: "do", action: act }
            : { kind: "do", action: act, target: proposal.target }, events);
      }
      const job = jobForAct(state, actor, act, ORDER_SCORE, "as you asked", {
        target: proposal.target ?? undefined, ordered: true, together: proposal.together,
      });
      if (!job) return `${actor.name} can't ${taskLabel(act)} here`;
      if (!assignJob(state, actor, job, events)) return `${actor.name} can't get to that`;
      note(events, actor, `${actor.name}: ${taskLabel(job.act)} — as you asked.`);
      // Sending them into danger while the hero stays safe is
      // conduct they judge (old riskyJobCompanion).
      if (proposal.risk >= 0.5 && hero?.action?.actionId !== act) {
        recordConduct(state, "riskyJobCompanion", { targets: [actor] }, events);
      }
      return null;
    }
    case "share": {
      // They give the hero food/water (old share task).
      if (!hero) return "nobody to share with";
      const food = readyFoodItem(actor);
      const keepLast = readyFoodCount(actor) <= 1 && !willShareLast(actor.rel, actor.traits);
      if (food && !keepLast && transferItem(actor, hero, food, 1)) {
        applyRelEvent(actor, "sharedMeal", 0.5);
        note(events, actor, `${actor.name} shares ${food} with you.`);
        return null;
      }
      if (actor.water.clean > 1) {
        actor.water.clean -= 1;
        hero.water.clean += 1;
        applyRelEvent(actor, "sharedMeal", 0.5);
        note(events, actor, `${actor.name} shares clean water with you.`);
        return null;
      }
      note(events, actor, `${actor.name} has nothing to share.`);
      return null;
    }
    case "feed": {
      const gave = shareSuppliesWith(state, actor, events, 1);
      if (!gave.food && !gave.water) {
        note(events, actor, "You have nothing ready to share. Gather some first.");
        return null;
      }
      recordConduct(state, "feedCompanionFirst", { targets: [actor] }, events);
      applyRelEvent(actor, "sharedMeal", 0.5);
      applyRelEvent(actor, "helped", 0.7);
      return null;
    }
    case "join":
      return "joining is asked at the party sheet";
  }
}

const riskFor = (state: SimState, act: string): number => {
  const weather = weatherCodeAtStep(state.seed, state.step);
  return actRisk(act, daylightAtStep(state.step) < 0.35,
    weather === "storm" || weather === "thunder");
};

// Dialogue proposal (share/rest/stance/feed/do/split): always rolls.
export function propose(
  state: SimState,
  actor: ActorState,
  kind: ProposalKind,
  opts: { action?: string; stance?: Stance },
  events: SimEvent[],
): string | null {
  const proposal = makeProposal(kind, {
    act: opts.action, stance: opts.stance,
    risk: kind === "do" && opts.action ? riskFor(state, opts.action) : undefined,
  });
  if (!proposal) return `cannot propose ${kind}`;
  const outcome = rollProposal(state, actor, proposal, events, true);
  if (outcome !== "accept") return null; // answered; note says why
  note(events, actor, `${actor.name} agrees: ${proposalLabel(proposal)}.`);
  return applyAccepted(state, actor, proposal, events);
}

// Take their stored counter-offer as-is, no second roll.
export function acceptCounter(
  state: SimState, actor: ActorState, events: SimEvent[],
): string | null {
  const counter = actor.counter;
  if (!counter) return `${actor.name} has no counter-offer waiting`;
  actor.counter = null;
  actor.askWaitStep = 0;
  note(events, actor, `You agree: ${actor.name} will ${proposalLabel(counter)}.`);
  return applyAccepted(state, actor, counter, events);
}

export function enqueueJob(
  state: SimState, actor: ActorState, entry: QueuedJob, events: SimEvent[],
): string | null {
  if (actor.queue.length >= QUEUE_MAX) return `${actor.name}'s queue is full`;
  actor.queue.push(entry);
  events.push({ type: "jobQueued", actor: actor.id,
    action: entry.kind === "do" ? entry.action : entry.kind });
  if (!engaged(actor) && !actor.asleep) {
    actor.decideStep = Math.min(actor.decideStep, state.step);
  }
  return null;
}

// Order one companion to do an act now, or queue it. Contested
// orders roll persuasion first; a refusal is an answer, not an
// error, so it returns null with the note already in the feed.
export function applyDelegate(
  state: SimState, actor: ActorState, action: string,
  opts: { target?: number; queue?: boolean; together?: boolean },
  events: SimEvent[],
): string | null {
  const proposal = makeProposal("do", {
    act: action, risk: riskFor(state, action),
    queue: opts.queue, together: opts.together, target: opts.target,
  }) as Proposal;
  if (rollProposal(state, actor, proposal, events) !== "accept") return null;
  return applyAccepted(state, actor, proposal, events);
}

// Everyone do X: gather acts share one spot, claims waived; each
// companion answers for themselves.
export function applyDelegateAll(
  state: SimState, action: string, target: number | undefined, events: SimEvent[],
): string | null {
  const crew = companionsOf(state);
  if (!crew.length) return "no companions to order";
  const hero = heroOf(state);
  let shared = target;
  if (shared === undefined && TOGETHER_ACTS.includes(action) && hero) {
    shared = targetFor(state, hero, action, { together: true })?.id;
  }
  let answered = 0;
  for (const actor of crew) {
    if (!applyDelegate(state, actor, action, { target: shared, together: true }, events)) {
      answered += 1;
    }
  }
  return answered ? null : `nobody can ${taskLabel(action)} here`;
}

// Share a list of jobs out (old delegate.js ranking): least
// lined up, then skill, then how well off they are.
export function applyShareJobs(
  state: SimState, actions: string[], events: SimEvent[],
): string | null {
  const crew = companionsOf(state);
  if (!crew.length) return "no companions to share jobs with";
  const load = (a: ActorState): number => a.queue.length + (engaged(a) ? 1 : 0);
  let done = 0;
  for (const action of actions) {
    const ranked = [...crew].sort((a, b) =>
      load(a) - load(b) || skillOf(b, action) - skillOf(a, action) ||
      worstNeed(b) - worstNeed(a) || a.id - b.id);
    for (const actor of ranked) {
      const reason = load(actor) > 0
        ? enqueueJob(state, actor, { kind: "do", action }, events)
        : applyDelegate(state, actor, action, {}, events);
      if (!reason) { done += 1; break; }
    }
  }
  return done ? null : "nobody could take those jobs";
}

function applyStanceRaw(
  state: SimState, actor: ActorState, stance: Stance, events: SimEvent[],
): void {
  actor.queue = [];
  interruptAction(actor, "newOrder", events);
  actor.order = null;
  actor.task = null;
  clearMovement(actor);
  actor.stance = stance;
  actor.decideStep = state.step;
  events.push({ type: "stanceSet", actor: actor.id, stance });
}

// A stance change (or split) is a change of plan: queue cleared,
// current work dropped -- when they accept it. Contested stance
// orders roll first; refusal keeps queue and stance as they were.
export function applyStance(
  state: SimState, actor: ActorState, stance: Stance, events: SimEvent[],
): void {
  const proposal = makeProposal("stance", { stance }) as Proposal;
  if (rollProposal(state, actor, proposal, events) !== "accept") return;
  applyStanceRaw(state, actor, stance, events);
}

// Send a companion away: they leave with their pack (and may
// return if leadership improves); the rest of the party notices.
export function dismissCompanion(
  state: SimState, actor: ActorState, events: SimEvent[],
): string | null {
  if (actor === heroOf(state)) return "you cannot dismiss yourself";
  for (const other of companionsOf(state)) {
    if (other !== actor) applyRelEvent(other, "refusal", 1);
  }
  desert(state, actor, events, "is sent away from the party and leaves.");
  return null;
}
