// Signs (plan.md 8c, P7d-3): the voice stirs a real thing near the host.
// He reads it as his own discovery: it becomes a put-off "go and see"
// thought he follows once he is idle, with no accept roll (he found it
// himself) and no strain. It costs focus, has a cooldown, and the
// numbers live in rules/signs.ts. No RNG here.
import { effectsOf } from "../rules/branches.ts";
import { spendFocus } from "../rules/focus.ts";
import {
  SIGN_FADE_STEPS, SIGN_FOCUS, SIGN_LAG_STEPS, SIGN_REPEAT_SUSPICION, SIGN_WITNESS_RANGE,
  SIGN_WITNESS_SUSPICION, signFlavour, signRefusal, signRepeats,
} from "../rules/signs.ts";
import { isNightAtStep } from "../rules/weather.ts";
import type { NudgeAct } from "../rules/mind.ts";
import type { SimEvent } from "./events.ts";
import { overridden } from "./inspire-fit.ts";
import { gainSuspicion } from "./parasite.ts";
import type { SimState } from "./state.ts";
import { hostOf, hostOthers } from "./colony-roster.ts";
import { witnessBelief } from "./daimon-people.ts";
import { colonyBegun, findEntity } from "./state.ts";

// Returns a reject reason, or null when the sign was made.
export function applySign(state: SimState, target: number, events: SimEvent[]): string | null {
  const host = hostOf(state);
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return "the voice has no host";
  const mind = host.mind;
  if (host.asleep) return "he is asleep";
  if (mind.discovery.open !== null) return "he is waiting for your answer";
  if (mind.pending) return "a thought is already on his mind";
  const entity = findEntity(state, target);
  if (!entity) return "there is nothing there";
  const sinceLast = parasite.lastSign === null ? null : state.step - parasite.lastSign;
  const cost = Math.max(1, Math.round(SIGN_FOCUS * effectsOf(parasite.branches, parasite.level).sign));
  const refusal = signRefusal({
    kind: String(entity.kind),
    distance: Math.hypot(entity.x - host.x, entity.y - host.y),
    focus: parasite.focus,
    cost,
    sinceLast,
  });
  if (refusal) return refusal;
  const act: NudgeAct = { t: "do", target: entity.id, action: null };
  // A pressing need of his own beats a curiosity: nothing is spent.
  if (overridden(state, host, act)) return "he has more pressing needs";
  spendFocus(parasite, cost);
  parasite.lastSign = state.step;
  const due = state.step + SIGN_LAG_STEPS;
  mind.pending = { kind: "do", act, due, waitIdle: true, until: due + SIGN_FADE_STEPS };
  events.push({ type: "note", actor: host.id, text: signFlavour(String(entity.kind)) });
  // Seen at an odd moment, or repeated too soon: he and the others start to wonder.
  if (signRepeats(sinceLast)) gainSuspicion(state, mind, SIGN_REPEAT_SUSPICION);
  // E-2 belief: by day a stirred thing is explained away
  // (Mundane); at night it is not (Uncanny), per witness in range.
  const watchers = hostOthers(state).filter((mate) =>
    !mate.asleep && Math.hypot(mate.x - host.x, mate.y - host.y) <= SIGN_WITNESS_RANGE);
  if (colonyBegun(state)) { // E-2 belief, begun colony only
    for (const mate of watchers) {
      witnessBelief(state, mate, isNightAtStep(state.step) ? "uncanny" : "mundane");
    }
  }
  if (isNightAtStep(state.step) && watchers.length) {
    gainSuspicion(state, mind, SIGN_WITNESS_SUSPICION);
  }
  return null;
}
