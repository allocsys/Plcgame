// The rival voice: nudge contests (rules/rival.ts) and the
// `rival` command answers (sim/second-voice.ts).
import { addStrain } from "../rules/mind.ts";
import {
  AGENDA_LINES, DRIVEN_MAX, LOST_STRAIN, RIVAL_WINDOW_STEPS,
  agendaEdge, contest, isRivalAction,
} from "../rules/rival.ts";
import type { SimEvent } from "./events.ts";
import { answerSecondVoice } from "./second-voice.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

function pickHost(state: SimState, avoid: readonly number[]): ActorState | null {
  const open = companionsOf(state).filter((a) => !avoid.includes(a.id));
  return open[0] ?? null;
}

function rivalLeaves(state: SimState, events: SimEvent[]): void {
  const rival = state.parasite.rival;
  if (rival.host !== null) rival.driven = [...rival.driven, rival.host].slice(-DRIVEN_MAX);
  rival.level -= 1;
  rival.lastWhisper = null;
  const next = rival.level >= 1 ? pickHost(state, rival.driven) : null;
  const hero = state.actors[0];
  if (next) {
    rival.host = next.id;
    if (rival.known && hero) events.push({ type: "note", actor: hero.id,
      text: "The other voice slips away from him, and out of reach." });
    return;
  }
  rival.host = null;
  rival.gone = true;
  rival.stance = "none";
  if (rival.known && hero) events.push({ type: "note", actor: hero.id,
    text: "The other voice is gone." });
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
  return answerSecondVoice(state, action, events);
}
