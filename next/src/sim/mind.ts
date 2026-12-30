// Per-step upkeep of the host's mind (plan.md sections 5-6): strain
// heals, suspicion fades toward its floor, and an accepted nudge whose
// lag has passed turns into the ordinary command the hero would have
// given himself. Returns those commands; step.ts applies them, which
// keeps this file clear of apply-command.ts (no import cycle).

import {
  addStrain, addSuspicion, effStage, nudgedRecently, stageOf, strainBand, strainRecoverPerStep,
  suspicionDecayPerStep,
} from "../rules/mind.ts";
import type { NudgeAct } from "../rules/mind.ts";
import { DREAM_WINDOW_STEPS } from "../rules/dream-nudge.ts";
import { detailOf } from "../rules/thought-log.ts";
import { STEPS_PER_DAY, ticksToSteps } from "../rules/time-scale.ts";
import type { Command } from "./commands.ts";
import { updateVoiceDiscovery } from "./discovery.ts";
import { discoveryDaily } from "./discovery-costs.ts";
import type { SimEvent } from "./events.ts";
import { discoverDaily } from "./hunch.ts";
import { grantMood } from "./mood.ts";
import { parasiteDaily } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { hostOf, hostOthers, isHost } from "./colony-roster.ts";
import { strainRecoveryMult, suspicionDecayMult } from "../rules/strain-break.ts";
import { updateStrainBreak } from "./strain-break.ts";
import { strainCollapse } from "./strain-collapse.ts";
import { logThought } from "./thought-log.ts";

const MOOD_BEAT_STEPS = 250; // strain refreshes its mood effect this often
const NOON_STEP = STEPS_PER_DAY / 2; // daily stage effects fire at noon
const MIDNIGHT_STEP = ticksToSteps(18); // the day starts at 06:00, so 18 hours on
const NOTICE_RESPECT = 1; // respect a companion loses a day he sees him talk to himself

// He has something on: a timed action, an order or an autonomy job.
export function engaged(hero: ActorState): boolean {
  return hero.action !== null || hero.order !== null || hero.task !== null;
}

export function toCommand(actor: number, act: NudgeAct): Command {
  switch (act.t) {
    case "go": return { kind: "moveTo", actor, x: act.x, y: act.y };
    case "do":
      return act.action
        ? { kind: "interact", actor, target: act.target, action: act.action }
        : { kind: "interact", actor, target: act.target };
    case "make": return { kind: "craft", actor, recipe: act.recipe };
    case "use": return { kind: "use", actor, item: act.item };
    case "sleep": return { kind: "sleep", actor };
    case "invite": return { kind: "invite", actor, nudged: true };
    case "suggest": {
      const target = act.target === null ? {} : { target: act.target };
      return act.who === null
        ? { kind: "delegateAll", actor, action: act.action, ...target }
        : { kind: "delegate", actor: act.who, action: act.action, ...target, ...(act.queue ? { queue: true } : {}) };
    }
  }
}

// What the thoughts do to him (plan.md 5-6): a strained head drags his
// mood, an uneasy host mutters, a suspicious one is seen doing it.
// No RNG, fixed beats, so replays stay identical.
function bodyEffects(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const band = strainBand(hero.mind.strain);
  if (state.step % MOOD_BEAT_STEPS === 0 && (band === "headache" || band === "pounding")) {
    grantMood(state, hero, band, events);
  }
  const stage = stageOf(hero.mind.suspicion);
  const felt = effStage(hero.mind); // once he knows about the voice he stops muttering
  if (state.step % STEPS_PER_DAY === MIDNIGHT_STEP && hero.asleep && felt >= 2) {
    events.push({ type: "note", actor: hero.id, text: "You dream of a voice that is not quite your own." });
  }
  if (state.step % STEPS_PER_DAY !== NOON_STEP) return;
  if (felt >= 2) events.push({ type: "note", actor: hero.id, text: "You catch yourself muttering aloud." });
  discoverDaily(state, hero, events);
  discoveryDaily(state, hero, events);
  if (!isHost(state, hero)) return; // the voice was thrown out of him
  parasiteDaily(state, hero, events);
  if (stage < 3) return;
  for (const mate of hostOthers(state)) {
    mate.rel.respect = Math.max(0, mate.rel.respect - NOTICE_RESPECT);
    events.push({ type: "note", actor: mate.id, text: `${mate.name} watches you talk to yourself.` });
  }
}

export function updateMind(state: SimState, events: SimEvent[] = []): Command[] {
  const hero = hostOf(state);
  if (!hero || hero.dead) return [];
  const mind = hero.mind;
  bodyEffects(state, hero, events);
  if (!isHost(state, hero)) return [];
  updateVoiceDiscovery(state, hero, events);
  strainCollapse(hero, events); // full strain drops him where he stands (plan.md 5), before recovery eases it
  updateStrainBreak(state, hero, events); // sustained refusing strain breaks; sustained calm harmonises
  if (mind.strain > 0) {
    addStrain(mind, -strainRecoverPerStep(hero.asleep, nudgedRecently(mind, state.step)) * strainRecoveryMult(mind));
  }
  // A Hostile host stays wary: his suspicion does not fade.
  if (mind.suspicion > mind.residue && mind.path !== "hostile") {
    addSuspicion(mind, -suspicionDecayPerStep() * suspicionDecayMult(mind));
  }
  const pending = mind.pending;
  if (!pending || state.step < pending.due) return [];
  if (pending.dream && hero.asleep) { // the urge lasts from waking, not from the dream
    pending.until = state.step + DREAM_WINDOW_STEPS;
    return [];
  }
  if (pending.waitIdle && engaged(hero)) {
    if (state.step >= pending.until) {
      mind.pending = null; // the thought faded
      logThought(state, hero, {
        kind: pending.kind, detail: detailOf(pending.act), outcome: "dropped",
        text: "The thought faded before he had a free moment.",
      });
    }
    return [];
  }
  mind.pending = null;
  // A put-off thought is a maybe (plan.md 2): once he is free he follows it
  // with the odds of how well it fits him, otherwise it drops.
  if (pending.follow !== undefined && nextFloat(state) >= pending.follow) {
    events.push({ type: "note", actor: hero.id, text: "On second thought, never mind." });
    logThought(state, hero, {
      kind: pending.kind, detail: detailOf(pending.act), outcome: "dropped", text: "On second thought, never mind.",
    });
    return [];
  }
  return [toCommand(hero.id, pending.act)];
}
