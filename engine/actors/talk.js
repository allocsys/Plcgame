// Persuasion (plan.md Companion C3): the hero proposes, the companion
// answers. The engine decides from leading, logic, charisma and relation
// against the companion's caution/stubborn/proud traits and the urgency of
// their own needs; no LLM call decides it. One seeded roll gives accept,
// counter-offer or refuse. A refusal costs a little relation; a plan that
// later works adds more (bond.js planWorked, applied by whoever ran it).
// Weights are untuned starting values.
import { clamp, seeded } from "../core/util.js";
import { applyRelEvent, charisma, ensureRel, hasTrait, leading, relOf } from "./bond.js";
import { campDuplicate, campQuality } from "../planning/camp-sense.js";
import { recordParty } from "./party-log.js";
import { crisisLoyalty } from "./conduct.js";
import { QUEUE_KINDS, QUEUE_MAX, clearQueue, enqueue } from "./queue.js";
import { weatherOf } from "../core/weather.js";
import { reactionLine } from "./react.js";

export const PROPOSAL_KINDS = ["go", "do", "split", "rest", "stance", "share", "feed", "join"];
export const STANCES = ["follow", "work", "guard"];
// Acts the whole party can do side by side on one spot (todo #6).
export const TOGETHER_ACTS = ["fish", "hunt", "forage", "chop", "gather", "dig"];
// Which visible need an act answers, for the logic term: a plan that feeds a
// hungry companion is plainly a good plan, and they can see it.
const ACT_NEED = { fish: "hunger", hunt: "hunger", forage: "hunger", eat: "hunger", cook: "hunger",
  drink: "thirst", fill: "thirst", chop: "warmth", fire: "warmth", stoke: "warmth", shelter: "warmth",
  sleep: "energy", rest: "energy", wait: "energy", treat: "injury" };
// How risky a proposal reads before the caller adjusts it (0 safe, 1 deadly).
const BASE_RISK = { go: 0.2, do: 0.2, split: 0.5, rest: 0, stance: 0.1, share: 0, feed: 0, join: 0.3 };

// A proposal is plain data: { kind, act?, to?, stance?, risk?, item? }.
// Returns null for anything malformed, so intent/UI hooks can pass it through.
export function makeProposal(kind, opts = {}) {
  if (!PROPOSAL_KINDS.includes(kind)) return null;
  const p = { kind, risk: Number.isFinite(opts.risk) ? clamp(opts.risk, 0, 1) : BASE_RISK[kind] };
  if (typeof opts.act === "string") p.act = opts.act.slice(0, 30);
  if (typeof opts.to === "string") p.to = opts.to.slice(0, 30);
  if (typeof opts.item === "string") p.item = opts.item.slice(0, 30);
  if (kind === "stance") p.stance = STANCES.includes(opts.stance) ? opts.stance : "follow";
  if (kind === "do" && !p.act) return null;
  if (kind === "go" && !p.to && !p.act) return null;
  if (opts.queue === true && QUEUE_KINDS.includes(kind)) p.queue = true; // line it up instead of dropping what they do
  if (opts.together === true && kind === "do" && !p.queue && TOGETHER_ACTS.includes(p.act)) p.together = true;
  return p;
}

// How well the plan fits the companion's visible needs, -1..1. Positive when
// it answers their worst need, negative when it ignores an urgent one.
export function needFit(companion, proposal) {
  if (!companion || !proposal) return 0;
  const need = k => Number.isFinite(companion[k]) ? companion[k] : 80;
  const worst = Math.min(need("hunger"), need("thirst"), need("warmth"), need("energy"));
  const hurt = (companion.injury || 0) + (companion.illness || 0);
  let fit = 0;
  if (proposal.kind === "rest") fit = need("energy") < 35 ? 1 : need("energy") < 55 ? 0.4 : -0.3;
  // "share" asks them to give the hero food; "feed" asks the hero to feed
  // them (#182). A starving companion fits the second, resists the first.
  else if (proposal.kind === "feed") fit = Math.min(need("hunger"), need("thirst")) < 40 ? 1 : 0.3;
  else if (proposal.kind === "share") fit = Math.min(need("hunger"), need("thirst")) < 40 ? -1 : 0.3;
  else if (proposal.kind === "join") fit = worst < 40 || hurt > 0 ? 0.7 : 0.2; // company and a camp beat alone
  else if (proposal.kind === "stance") fit = proposal.stance === "guard" && (hurt > 0 || need("energy") < 40) ? 0.8
    : proposal.stance === "follow" ? 0.2 : 0;
  else {
    const k = ACT_NEED[proposal.act];
    if (k === "injury") fit = hurt > 0 ? 1 : -0.2;
    else if (k) fit = need(k) < 35 ? 1 : need(k) < 55 ? 0.5 : 0;
    if (proposal.kind === "split") fit -= 0.3; // apart is worse unless it plainly pays
  }
  if (worst < 25 && fit <= 0) fit -= 0.5; // starving, and the plan does nothing about it
  return clamp(fit, -1, 1);
}

// Urgency of the companion's own needs, 0..1: hungry or hurt companions
// refuse risk that does not answer the need.
export function needUrgency(companion) {
  if (!companion) return 0;
  const low = Math.min(...["hunger", "thirst", "warmth", "energy"].map(k => Number.isFinite(companion[k]) ? companion[k] : 80));
  return clamp((45 - low) / 45, 0, 1) * 0.7 + clamp(((companion.injury || 0) + (companion.illness || 0)) / 4, 0, 1) * 0.3;
}

// The two sides of the roll, exposed so tests and the HUD can show the why.
// pull: leading + logic (int x need fit) + charisma + relation + mood.
// resistance: caution/stubborn/proud/wary + need urgency + risk as they read it.
export function persuasionTerms(s, companion, proposal) {
  const hero = s?.actors?.[0] || s, rel = relOf(companion), fit = needFit(companion, proposal);
  const mood = Number.isFinite(companion?.mood) ? companion.mood : 55;
  const pull = (leading(hero?.char) - 3) * 6
    + ((hero?.char?.int ?? 3) - 3) * 4 * Math.max(0, fit) + fit * 14
    + (charisma(hero?.char) - 3) * 5
    + (rel.bond - 45) * 0.35 + (rel.respect - 45) * 0.3
    + (mood - 55) * 0.12 - rel.grievance * 0.25
    + crisisLoyalty(s, companion); // L3: a selfless hero is backed in a crisis
  let resistance = needUrgency(companion) * (fit > 0.3 ? 4 : 16)
    + (proposal?.risk || 0) * 22;
  if (hasTrait(companion, "cautious")) resistance += 6 + (proposal?.risk || 0) * 10;
  if (hasTrait(companion, "wary")) resistance += proposal?.kind === "join" ? 14 : 5;
  if (hasTrait(companion, "stubborn")) resistance += 8;
  if (hasTrait(companion, "proud")) resistance += proposal?.kind === "stance" || proposal?.kind === "do" ? 9 : 5;
  if (hasTrait(companion, "loyal")) resistance -= 6;
  if (hasTrait(companion, "pragmatic") && fit > 0.3) resistance -= 5; // it works, that is enough
  if (hasTrait(companion, "reckless")) resistance -= (proposal?.risk || 0) * 8;
  if (["storm", "thunder"].includes(weatherOf(s || {})))
    resistance -= crisisLoyalty(s, companion) * 0.5; // storm orders land from a trusted leader
  return { pull, resistance, fit };
}

// What a counter-offer looks like: the same intent, safer or need-first.
function counterFor(companion, proposal) {
  const need = k => Number.isFinite(companion?.[k]) ? companion[k] : 80;
  if (need("energy") < 40 && proposal.kind !== "rest") return makeProposal("rest");
  if (Math.min(need("hunger"), need("thirst")) < 40 && proposal.kind !== "feed") return makeProposal("feed"); // eat first: be fed, not feed the hero
  if (proposal.kind === "split") return makeProposal("stance", { stance: "follow" });
  if (proposal.kind === "join") return makeProposal("join", { risk: 0.1 }); // camp at the edge first, decide later
  return { ...proposal, risk: Math.max(0, (proposal.risk || 0) - 0.25) };
}

// Roll the answer. rng is the caller's seeded generator; without one the roll
// derives from the world seed, clock and actor id, so it stays reproducible.
// Applies the refusal/counter relation cost itself; acceptance pays later,
// when the plan works (applyRelEvent "planWorked").
export function persuade(s, companion, proposal, rng) {
  if (!companion || !proposal) return { outcome: "refuse", pull: 0, resistance: 0, pAccept: 0, roll: 1, counter: null, reasons: ["no proposal"] };
  // Same-tick guard (#168): the seeded roll derives from seed + time + actor,
  // so re-asking within the tick could never change the answer — it only
  // charged relation again. After a refusal/counter, any further proposal
  // to them waits until time passes: no re-roll, no extra cost. An accepted
  // proposal clears the wait, so a follow-up order in the same tick is fine.
  if (Number.isInteger(s?.time) && companion.askWaitAt === s.time)
    return { outcome: "wait", pull: 0, resistance: 0, pAccept: 0, roll: 1, counter: null,
      reasons: ["they have just answered; give them a moment"], reaction: s ? reactionLine(s, companion) : "" };
  // A full queue is refused before the roll: nothing to charge or remember.
  if (proposal.queue && (companion.queue?.length || 0) >= QUEUE_MAX)
    return { outcome: "queueFull", pull: 0, resistance: 0, pAccept: 0, roll: 1, counter: null, reasons: [], reaction: "" };
  ensureRel(companion, s?.actors?.[0]?.char);
  const { pull, resistance, fit } = persuasionTerms(s, companion, proposal);
  const pAccept = clamp(0.55 + (pull - resistance) / 90, 0.03, 0.97);
  const roll = typeof rng === "function" ? rng()
    : seeded(((s?.wseed || 1) * 2654435761 + (s?.time || 0) * 97 + (companion.id || 0) * 13) >>> 0)();
  const reasons = [];
  if (fit > 0.3) reasons.push("the plan answers a need they can feel");
  if (fit < -0.2) reasons.push("the plan ignores what they need most");
  if (relOf(companion).bond >= 65) reasons.push("they trust the hero");
  if (relOf(companion).grievance >= 25) reasons.push("old grievances are in the way");
  if (hasTrait(companion, "proud")) reasons.push("pride makes orders chafe");
  if (hasTrait(companion, "wary")) reasons.push("they are wary of being led");
  let outcome, counter = null;
  if (roll < pAccept) outcome = "accept";
  else if (roll < pAccept + 0.25) { outcome = "counter"; counter = counterFor(companion, proposal); }
  else outcome = "refuse";
  // Camp sense (M7): a sharp companion counter-proposes a wasted duplicate
  // build instead of obeying it — use, stoke or upgrade what the camp has.
  const dup = proposal.kind === "do" && proposal.act && s ? campDuplicate(s, companion, proposal.act) : null;
  if (dup && outcome === "accept" && campQuality(companion) >= 0.55 && roll < 0.75) {
    outcome = "counter";
    counter = dup.act === "goto" ? makeProposal("go", { to: proposal.act === "bed" ? "shelter" : proposal.act, queue: proposal.queue }) : makeProposal("do", { act: dup.act, queue: proposal.queue });
    reasons.push("the camp already has one; a sharp eye spots the waste");
  }
  if (outcome === "refuse") applyRelEvent(companion, "refusal");
  else if (outcome === "counter") applyRelEvent(companion, "refusal", 0.5);
  else applyProposal(companion, proposal, s?.time || 0);
  companion.askWaitAt = outcome === "accept" ? null : (Number.isInteger(s?.time) ? s.time : null);
  // A party member's refusal is remembered (C6); a newcomer's join refusal
  // is recorded by offerJoin, so it is not doubled here. The reaction line
  // (L2) is what they say about how they are led, templated by the engine.
  if (outcome === "refuse" && proposal.kind !== "join" && s?.actors?.includes(companion))
    recordParty(s, "refuse", companion, (companion.char?.name || "A companion") + " refused an order.");
  return { outcome, pull, resistance, fit, pAccept, roll, counter, reasons,
    reaction: s ? reactionLine(s, companion) : "" };
}

// An accepted proposal lands on the companion (C4): stance changes apply at
// once and clear the current task; orders are taken up by the planner next
// tick and judged on completion (planWorked/planFailed in run/party.js).
export function applyProposal(companion, proposal, time = 0) {
  if (!companion || !proposal) return null;
  if (proposal.queue) {
    // Queued work starts now if they are only filling time on their own.
    if (enqueue(companion, proposal) && !companion.order && !companion.task?.ordered) companion.task = null;
    return companion.stance || null;
  }
  // A new stance is a change of plan: what was lined up is dropped with it.
  if (proposal.kind === "stance" || proposal.kind === "split") clearQueue(companion);
  if (proposal.kind === "stance") {
    companion.stance = STANCES.includes(proposal.stance) ? proposal.stance : "follow";
    companion.task = null; companion.order = null;
  } else if (proposal.kind === "rest") {
    companion.stance = "guard"; companion.task = null;
    companion.order = { kind: "rest", act: null, to: null, at: time };
  } else if (proposal.kind === "split") {
    companion.stance = "work"; companion.task = null; companion.order = null;
  } else if (["do", "go", "share", "feed"].includes(proposal.kind)) {
    companion.order = { kind: proposal.kind, act: proposal.act || null, to: proposal.to || null, at: time };
    if (proposal.together) companion.order.together = true;
    companion.task = null;
  }
  return companion.stance || null;
}
