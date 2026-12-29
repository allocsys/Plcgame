// The nudge command (plan.md sections 2-3): a thought planted in the
// host's head. He weighs it against his own needs and nature and
// answers: accept (acts after a short lag), defer ("later", half
// cost), resist (full cost, a suspicion bump) or override (a pressing
// need beats it, no cost). One RNG draw per nudge, from state.rng.
// Acting on an accepted thought is sim/mind.ts's job.

import { openness, acceptChance, addStrain, clashSuspicion, nudgeCost, CLASH_FIT,
  effStage, nudgeLagSteps, recordNudge, stageOf, BASE_STRAIN, DEFER_FIT, DEFER_LAG_MULT, DEFER_WINDOW_STEPS,
  RECENT_NUDGE_HOURS, REPEAT_SUSPICION, RESIST_SUSPICION, STRAIN_REFUSE, WALL_SUSPICION } from "../rules/mind.ts";
import type { NudgeAct } from "../rules/mind.ts";
import { effectsOf } from "../rules/branches.ts";
import { partyCapFor } from "./colony-roster.ts";
import { PATH_STRAIN, helpedAfter } from "../rules/discovery.ts";
import { spendFocus } from "../rules/focus.ts";
import { POOL_FOCUS, poolAccept, poolExtra, poolSplit } from "../rules/hive.ts";
import { isCarrier, nudgeUpkeep } from "../rules/infection.ts";
import { memoryKey, nudgeCostFactor, nudgeXp, remember } from "../rules/parasite.ts";
import { LESSON_DONE, lessonPending, paceFactor } from "../rules/onboarding.ts";
import {
  DREAM_ACCEPT, DREAM_STRAIN, DREAM_SUSPICION, DREAM_TELL_SUSPICION, DREAM_WINDOW_STEPS, dreamRefusal, dreamsOdd,
} from "../rules/dream-nudge.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { detailOf } from "../rules/thought-log.ts";
import { toneAccept, toneResent, toneThought } from "../rules/tone.ts";
import { isNightAtStep } from "../rules/weather.ts";
import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { answerFavor, collected, isAsking } from "./debt.ts";
import { pooledWith } from "./hive.ts";
import { contestLost } from "./rival.ts";
import { notThoughtOf } from "./hunch.ts";
import { voiceKnows } from "./lore.ts";
import { echoFit, echoStrain } from "./echo-use.ts";
import { inspireFit, overridden } from "./inspire-fit.ts";
import { applyGift, applyHunch, applyInsight } from "./revelation.ts";
import { ensureWants, wantFit } from "./wants.ts";
import { carrierCount, earnXp, gainSuspicion } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import { logThought } from "./thought-log.ts";
import { turnsHim } from "./crossroads.ts";
import { TURN_ACCEPT, TURN_STRAIN } from "../rules/crossroads.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity, livingParty } from "./state.ts";
import { craftAction, useAction } from "./validate.ts";

type NudgeCommand = Extract<Command, { kind: "nudge" }>;

// The act a command asks for, or why it cannot be asked.
function actOf(state: SimState, c: NudgeCommand): NudgeAct | string {
  switch (c.nudge) {
    case "go":
      return Number.isFinite(c.x) && Number.isFinite(c.y)
        ? { t: "go", x: c.x as number, y: c.y as number }
        : "go needs a point";
    case "do":
      if (c.target === undefined || !findEntity(state, c.target)) return "do needs a target";
      return { t: "do", target: c.target, action: c.action ? c.action : null };
    case "make":
      if (!c.recipe) return "make needs a recipe";
      return craftAction(c.recipe) ? { t: "make", recipe: c.recipe } : `unknown recipe ${c.recipe}`;
    case "use":
      if (!c.item) return "use needs an item";
      return useAction(c.item) ? { t: "use", item: c.item } : `${c.item} has no direct use`;
    case "sleep":
      return { t: "sleep" };
    case "invite":
      if (!state.newcomer) return "nobody is waiting";
      return livingParty(state).length >= partyCapFor(state) ? "the party is full" : { t: "invite" };
    case "suggest": {
      if (!c.action) return "suggest needs an action";
      const mate = c.who === undefined ? null : state.actors.find((a) => a.id === c.who);
      if (c.who !== undefined && (!mate || mate.dead || mate === state.actors[0])) {
        return "suggest needs a living companion";
      }
      return { t: "suggest", who: c.who ?? null, action: c.action, target: c.target ?? null, queue: c.queue === true };
    }
    default:
      return "that kind of nudge is not ready yet";
  }
}

const targetOf = (act: NudgeAct): number | null => (act.t === "do" ? act.target : null);

// Only recipes and items are ideas the voice can give twice.
const ideaOf = (act: NudgeAct): string | null =>
  act.t === "make" ? memoryKey("make", act.recipe) : act.t === "use" ? memoryKey("use", act.item) : null;

const THOUGHT: Readonly<Record<NudgeAct["t"], string>> = {
  go: "Maybe I should head over there.",
  do: "Maybe I should see to that.",
  make: "Maybe I should make something.",
  use: "Maybe I should use that.",
  sleep: "I could do with a rest.",
  suggest: "Maybe they could lend a hand.",
  invite: "Maybe I should hear them out.",
};

function thought(events: SimEvent[], actor: ActorState, text: string): void {
  events.push({ type: "note", actor: actor.id, text });
}

// Plan 14.6: a Sleep thought costs 1 strain and is accepted when he
// is tired (energy under 70) or it is night; otherwise "not tired".
// No roll, so it never trips the fit and suspicion maths.
const TIRED_BELOW = 70;

function sleepThought(
  state: SimState, actor: ActorState, act: NudgeAct, events: SimEvent[],
): null {
  const mind = actor.mind;
  if (actor.needs.energy >= TIRED_BELOW && !isNightAtStep(state.step)) {
    thought(events, actor, "I'm not tired.");
    logThought(state, actor, { kind: "sleep", detail: null, outcome: "refused", text: "I'm not tired." });
    return null;
  }
  addStrain(mind, BASE_STRAIN.sleep);
  const due = state.step + nudgeLagSteps(mind.strain, stageOf(mind.suspicion));
  mind.pending = { kind: "sleep", act, due, waitIdle: false, until: due };
  recordNudge(mind, { kind: "sleep", target: null, step: state.step });
  const text = toneThought(state.parasite.tone, "sleep", "I could do with a rest.");
  thought(events, actor, text);
  logThought(state, actor, { kind: "sleep", detail: null, outcome: "taken", text });
  return null;
}

// Returns a reject reason, or null when the nudge was heard (whatever
// he decided). The host, actors[0], or a carrier (plan.md 8b) can be
// nudged; a carrier has his own strain, suspicion and refusals but takes
// no revelations and cannot lead.
export function applyNudge(
  state: SimState, actor: ActorState, c: NudgeCommand, events: SimEvent[], sure = false,
): string | null {
  if (actor.id !== state.actors[0]?.id) {
    if (!isCarrier(actor.mind.infection)) return "only the host or a carrier can be nudged";
    if (state.parasite.adrift || state.actors[0]?.dead) return "the voice has no host";
    if (c.nudge === "insight" || c.nudge === "gift" || c.nudge === "hunch") return "revelations reach only the host";
    if (c.nudge === "suggest" || c.nudge === "invite") return "a carrier cannot lead";
  }
  const mind = actor.mind;
  if (actor.id === state.actors[0]?.id) ensureWants(actor); // drawn before any Gift changes his stats
  if (c.nudge === "hush") {
    if (mind.pending) {
      mind.pending = null;
      thought(events, actor, "He lets the thought go.");
    }
    return null;
  }
  // A sleeping host can be given a dream (plan.md 8c): the host only.
  const dreaming = actor.asleep;
  if (dreaming) {
    const last = state.parasite.lastDream;
    const why = actor.id !== state.actors[0]?.id ? "he is asleep"
      : dreamRefusal(c.nudge, last === null ? null : state.step - last);
    if (why) return why;
  }
  if (mind.discovery.open !== null) return "he is waiting for your answer";
  if (c.nudge === "insight") return applyInsight(state, actor, c.skill, events);
  if (c.nudge === "gift") return applyGift(state, actor, c.stat, events);
  if (c.nudge === "hunch") return applyHunch(state, actor, c.recipe, events);
  const act = actOf(state, c);
  if (typeof act === "string") return act;
  if (act.t === "make") {
    const unknown = notThoughtOf(state, actor, act.recipe);
    if (unknown) return unknown;
  }
  // The voice cannot inspire what it has not yet learned (CRAFT-UNKNOWN-2).
  if (actor.id === state.actors[0]?.id && (act.t === "make" || act.t === "use") &&
      !voiceKnows(state, act.t === "make" ? act.recipe : act.item)) {
    return "the voice does not know this yet: watch him make it";
  }
  if (mind.strain >= STRAIN_REFUSE) {
    thought(events, actor, "My head is pounding. I can't think straight.");
    logThought(state, actor, {
      kind: c.nudge, detail: detailOf(act), outcome: "wall", text: "My head is pounding. I can't think straight.",
    });
    gainSuspicion(state, mind, WALL_SUSPICION * (dreaming ? DREAM_SUSPICION : 1));
    return null;
  }
  if (act.t === "sleep") return sleepThought(state, actor, act, events);
  if (overridden(state, actor, act)) {
    thought(events, actor, "That can wait. I have to see to myself first.");
    logThought(state, actor, {
      kind: c.nudge, detail: detailOf(act), outcome: "pressing", text: "That can wait. I have to see to myself first.",
    });
    return null;
  }
  const stage = effStage(mind); // Partner, Cowed and Ally no longer test thoughts
  const fit = echoFit(state, actor, act, wantFit(state, actor, act, inspireFit(state, actor, act)));
  // Ally: he refuses what clashes with his nature for good, at no cost.
  if (mind.path === "ally" && fit < CLASH_FIT) {
    thought(events, actor, "No. That would not be good for either of us.");
    logThought(state, actor, {
      kind: c.nudge, detail: detailOf(act), outcome: "refused", text: "No. That would not be good for either of us.",
    });
    return null;
  }
  // The tutorial nudge (P8-1): the first thought a guided player plants
  // always lands, with no strain and no suspicion, so nudging is learned
  // without a penalty.
  const voice = state.parasite;
  const lesson = !sure && !dreaming && actor.id === state.actors[0]?.id && lessonPending(voice.guided, voice.taught);
  if (!sure && !dreaming && !lesson && contestLost(state, actor, fit, events, c.nudge)) { // the rival's thought won (P7g-1)
    logThought(state, actor, {
      kind: c.nudge, detail: detailOf(act), outcome: "refused", text: "Another thought got there first.",
    });
    return null;
  }
  const base = acceptChance(fit, openness(actor.stats, actor.traits), mind.strain, stage, mind.path);
  // The same thought given to other hosts close together is pooled: it
  // lands easier and the strain is split, for a little focus (plan.md 8c).
  const others = sure || dreaming || lesson ? 0 : pooledWith(state, actor, c.nudge);
  const pooled = others > 0 && spendFocus(state.parasite, POOL_FOCUS) ? poolExtra(others) : 0;
  const bonus = toneAccept(state.parasite.tone, fit, actor.stats.will) + (dreaming ? DREAM_ACCEPT : 0)
    + poolAccept(pooled) * effectsOf(state.parasite.branches, state.parasite.level).pool;
  const turning = turnsHim(state, actor, act);
  const chance = base > 0 ? Math.min(0.95, base + bonus + (turning ? TURN_ACCEPT : 0)) : 0;
  const sus = lesson ? 0 : dreaming ? DREAM_SUSPICION : 1; // half the suspicion in a dream, none in the lesson
  const roll = sure || lesson ? 0 : nextFloat(state); // a collection or the lesson takes no roll
  const asked = !sure && isAsking(state, actor); // he asked: our answer is a favor, no strain
  const idea = ideaOf(act);
  const cost = nudgeCost(c.nudge, fit, mind.strain) * PATH_STRAIN[mind.path]
    * nudgeCostFactor(state.parasite, fit, idea) * nudgeUpkeep(carrierCount(state))
    * echoStrain(state, actor, act) * (turning ? TURN_STRAIN : 1)
    * (dreaming ? DREAM_STRAIN : 1) * (asked ? 0 : 1) * poolSplit(pooled)
    * (lesson ? 0 : paceFactor(voice.guided, state.step));
  const lag = nudgeLagSteps(mind.strain, stage);
  const target = targetOf(act);
  const recentSteps = ticksToSteps(RECENT_NUDGE_HOURS);
  const repeat = mind.recent.some((r) =>
    r.kind === c.nudge && r.target === target && state.step - r.step < recentSteps);
  // Suspicious (stage 3+): he tests a thought that clashes with his
  // nature and refuses it the first time; insisting gets a normal roll.
  const testing = !sure && stage >= 3 && fit < CLASH_FIT && !repeat;
  const answer = sure || lesson ? "accept" : testing ? "resist"
    : roll < chance ? "accept" : fit >= DEFER_FIT ? "defer" : "resist";

  if (answer === "resist") {
    addStrain(mind, cost);
    gainSuspicion(state, mind, RESIST_SUSPICION * sus);
    const text = dreaming ? "He stirs, and the thought slips away."
      : testing ? "Where did that come from? No." : "No... not now.";
    thought(events, actor, text);
    logThought(state, actor, { kind: c.nudge, detail: detailOf(act), outcome: "refused", text });
  } else {
    addStrain(mind, answer === "defer" ? cost / 2 : cost);
    if (answer === "accept") {
      if (turning) state.parasite.crossroads.live = false;
      mind.discovery.helped = helpedAfter(mind.discovery.helped, fit);
      earnXp(state, nudgeXp(fit), events); // a thought he took as his own
      remember(state.parasite, idea);
      if (sure) collected(state, actor, events);
      else if (asked) answerFavor(state, events);
      const taint = state.parasite.taint;
      taint.resentment = Math.min(100, taint.resentment + toneResent(state.parasite.tone));
    }
    gainSuspicion(state, mind, clashSuspicion(fit, mind.strain) * sus);
    const wait = answer === "defer";
    const due = state.step + (wait ? lag * DEFER_LAG_MULT : lag);
    // Suspicious (stage 3+): he tests a Go thought by heading the other
    // way, once. Insisting inside the recent window gets his real answer.
    const opposite = !sure && !wait && !dreaming && stage >= 3 && !repeat && act.t === "go";
    const planned: NudgeAct = opposite && act.t === "go"
      ? { t: "go", x: 2 * actor.x - act.x, y: 2 * actor.y - act.y } : act;
    mind.pending = dreaming
      ? { kind: c.nudge, act: planned, due: state.step, waitIdle: true, until: state.step + DREAM_WINDOW_STEPS, dream: true }
      : { kind: c.nudge, act: planned, due, waitIdle: wait, until: due + DEFER_WINDOW_STEPS, ...(wait ? { follow: fit } : {}) };
    const text = dreaming ? "A half-formed thought drifts through his sleep."
      : wait ? "Later, maybe."
      : opposite ? "Hmm. Why there? I'll go the other way."
        : toneThought(state.parasite.tone, act.t, THOUGHT[act.t]);
    thought(events, actor, text);
    logThought(state, actor, {
      kind: c.nudge, detail: detailOf(act), outcome: wait ? "later" : "taken", text,
    });
  }
  if (repeat) gainSuspicion(state, mind, REPEAT_SUSPICION * sus);
  if (dreaming) {
    const parasite = state.parasite;
    parasite.lastDream = state.step;
    parasite.dreams += 1;
    // Too many dreams in a short run look odd (the odd-dream tell).
    if (dreamsOdd(parasite.dreams)) gainSuspicion(state, mind, DREAM_TELL_SUSPICION);
  }
  if (lesson) {
    voice.taught = true; // the first thought has landed: the lesson is over
    thought(events, actor, LESSON_DONE);
  }
  recordNudge(mind, { kind: c.nudge, target, step: state.step });
  return null;
}
