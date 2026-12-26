// The Rival voice in the sim (plan.md 8c, P7g-1). Off unless the player
// turns it on (command `rival`). Once on, it takes a companion on day
// RIVAL_DAY, whispers to him every few game hours, and any nudge of
// ours to him inside a whisper's window is a contest (rules/rival.ts).
// The only rolls are expel and absorb, one draw each, from state.rng;
// a run with the rival off never touches the stream.
import { focusCap, spendFocus } from "../rules/focus.ts";
import { isCarrier } from "../rules/infection.ts";
import { addStrain } from "../rules/mind.ts";
import {
  ABSORB_CORRUPTION, ABSORB_FOCUS, AGENDA_LINES, COOPERATE_FOCUS, DRIVEN_MAX, EXPEL_FOCUS, FAIL_SUSPICION,
  LEECH_DRAIN, LOST_STRAIN, RIVAL_DAY, RIVAL_HOLD, RIVAL_LEVEL_MAX, RIVAL_WHISPER_HOURS, RIVAL_WINDOW_STEPS,
  absorbChance, absorbXp, agendaEdge, arrivalLevel, canAbsorb, contest, expelChance, isRivalAction, rollAgenda,
  startRival, worldStartsRival,
} from "../rules/rival.ts";
import type { RivalAction } from "../rules/rival.ts";
import { STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { answerSecondVoice } from "./second-voice.ts";
import { earnXp, gainSuspicion } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

function say(state: SimState, events: SimEvent[], text: string): void {
  const hero = state.actors[0];
  if (hero) events.push({ type: "note", actor: hero.id, text });
}

// Who it could take next: a living companion it was not driven from,
// one of our carriers first (that is where the two voices meet).
function pickHost(state: SimState, avoid: readonly number[]): ActorState | null {
  const open = companionsOf(state).filter((a) => !avoid.includes(a.id));
  return open.find((a) => isCarrier(a.mind.infection)) ?? open[0] ?? null;
}

// It lost its hold on this host: weaker, and on to another, or gone.
function rivalLeaves(state: SimState, events: SimEvent[]): void {
  const rival = state.parasite.rival;
  if (rival.host !== null) rival.driven = [...rival.driven, rival.host].slice(-DRIVEN_MAX);
  rival.level -= 1;
  rival.lastWhisper = null;
  const next = rival.level >= 1 ? pickHost(state, rival.driven) : null;
  if (next) {
    rival.host = next.id;
    rival.hold = RIVAL_HOLD;
    if (rival.known) say(state, events, "The other voice slips away from him, and out of reach.");
    return;
  }
  rival.host = null;
  rival.gone = true;
  rival.stance = "none";
  if (rival.known) say(state, events, "The other voice is gone.");
}

// Once a game hour while the voice has a living host and the setting is on.
export function updateRival(state: SimState, events: SimEvent[]): void {
  const rival = state.parasite.rival;
  if (rival.gone) return;
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  if (worldStartsRival(state.parasite.era, rival)) { // the world brings one (ERA-R)
    rival.on = true;
    rival.agenda = rollAgenda(state.seed, state.parasite.era.generation);
  }
  if (!rival.on) return;
  const hero = state.actors[0];
  const parasite = state.parasite;
  if (!hero || hero.dead || parasite.adrift) return;
  if (rival.host === null) {
    if (dayAtStep(state.step) < RIVAL_DAY) return;
    const pick = pickHost(state, rival.driven);
    if (!pick) return;
    rival.host = pick.id; // it arrives unseen: no note, no sign
    rival.level = arrivalLevel(parasite.level);
    rival.hold = RIVAL_HOLD;
    return;
  }
  const host = state.actors.find((a) => a.id === rival.host);
  if (!host || host.dead || host.fate === "deserted") {
    rivalLeaves(state, events);
    return;
  }
  if (state.step % (RIVAL_WHISPER_HOURS * STEPS_PER_OLD_TICK) === 0) rival.lastWhisper = state.step;
  if (rival.stance === "cooperate") {
    parasite.focus = Math.min(focusCap(parasite.level), parasite.focus + COOPERATE_FOCUS);
  } else if (rival.agenda === "leech") {
    parasite.focus = Math.max(0, parasite.focus - LEECH_DRAIN);
  }
}

// Called from applyNudge once the fit is known. True when the rival won
// the contest: our thought is lost. Any contest shows the player there
// is a second voice.
export function contestLost(
  state: SimState, actor: ActorState, fit: number, events: SimEvent[], kind?: string,
): boolean {
  const rival = state.parasite.rival;
  if (!rival.on || rival.gone || rival.host !== actor.id || rival.lastWhisper === null) return false;
  if (state.step - rival.lastWhisper >= RIVAL_WINDOW_STEPS) return false;
  const verdict = contest(fit, rival.level, rival.stance, agendaEdge(rival.agenda, kind));
  const first = !rival.known;
  rival.known = true;
  if (first && rival.agenda !== null) events.push({ type: "note", actor: actor.id, text: AGENDA_LINES[rival.agenda] });
  if (verdict === "rival") {
    addStrain(actor.mind, LOST_STRAIN);
    events.push({ type: "note", actor: actor.id, text: "Someone else is whispering to him. His own thought wins out." });
    return true;
  }
  events.push({ type: "note", actor: actor.id, text: "A second voice stirs in him, then falls silent." });
  if (rival.stance === "outcompete") {
    rival.hold -= 1;
    if (rival.hold <= 0) rivalLeaves(state, events);
  }
  return false;
}

// The `rival` command. Returns a reject reason, or null.
export function applyRival(state: SimState, action: unknown, events: SimEvent[]): string | null {
  if (!isRivalAction(action)) return "there is no such answer";
  const parasite = state.parasite;
  const rival = parasite.rival;
  const act: RivalAction = action;
  if (state.newPlay) return answerSecondVoice(state, act, events);
  if (act === "on") {
    if (rival.on) return "the rival is already allowed";
    rival.on = true;
    return null;
  }
  if (act === "off") {
    parasite.rival = { ...startRival(), declined: true }; // and the world does not bring it back
    return null;
  }
  const hero = state.actors[0];
  if (!rival.on || !rival.known || rival.host === null || rival.gone) return "there is no other voice you know of";
  if (!hero || hero.dead || parasite.adrift) return "the voice has no host";
  if (act === "cooperate" || act === "outcompete") {
    if (rival.stance === act) return "that is already your answer";
    rival.stance = act;
    say(state, events, act === "cooperate" ? "The voice lets the other whisperer be, and shares what it has."
      : "The voice sets itself against the other whisperer.");
    return null;
  }
  if (act === "expel") {
    const chance = expelChance(parasite.level, parasite.focus, rival.level);
    if (!spendFocus(parasite, EXPEL_FOCUS)) return "not enough focus";
    if (nextFloat(state) < chance) {
      say(state, events, "The voice drives the other one out.");
      rivalLeaves(state, events);
    } else {
      rival.hold = Math.min(RIVAL_HOLD, rival.hold + 1);
      gainSuspicion(state, hero.mind, FAIL_SUSPICION);
      say(state, events, "The other voice clings on, and he feels something wrestling in his head.");
    }
    return null;
  }
  if (act !== "absorb") return "there is no such answer";
  // absorb
  if (!canAbsorb(parasite.level, rival.level)) return "the other voice is stronger than yours";
  const chance = absorbChance(parasite.level, rival.level);
  if (!spendFocus(parasite, ABSORB_FOCUS)) return "not enough focus";
  if (nextFloat(state) < chance) {
    const xp = absorbXp(rival.level);
    rival.host = null;
    rival.gone = true;
    rival.stance = "none";
    parasite.taint.corruption = Math.min(100, parasite.taint.corruption + ABSORB_CORRUPTION);
    say(state, events, "The voice swallows the other whole, and grows.");
    earnXp(state, xp, events);
  } else {
    rival.level = Math.min(RIVAL_LEVEL_MAX, rival.level + 1);
    gainSuspicion(state, hero.mind, FAIL_SUSPICION);
    say(state, events, "The other voice turns on it, and comes away stronger.");
  }
  return null;
}
