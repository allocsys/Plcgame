// The dog as a scout carrier (plan.md 8c, "Animal host", P7f-3). Once
// a game hour a tamed dog near the host soaks up the thread like a
// companion does; a carrier dog can be sent on an errand (a point or a
// thing), and when he stops he points at what is near, which the host
// reads as his own find. No strain and no suspicion: the dog is no
// one's mind to wear down. If the host falls with the dog holding the
// thread, the voice rides in him (a lifeboat) until it reaches a
// human head. The numbers live in rules/dog-host.ts. The only RNG is
// the one roll when the thread tries to take, so a run with no tamed
// dog at the gate level never touches the stream.
import {
  DOG_ARRIVE, DOG_ERRAND_COOLDOWN_STEPS, DOG_ERRAND_FOCUS, DOG_ERRAND_MAX_STEPS, DOG_ERRAND_RANGE,
  DOG_ERRAND_XP, DOG_MIN_LEVEL, DOG_POINT_RANGE, DOG_XP_MULT, dogInfectChance,
} from "../rules/dog-host.ts";
import { spendFocus } from "../rules/focus.ts";
import {
  CONTACT_RANGE, addExposure, clearInfection, contactGain, isCarrier, mature, matured, missedRoll,
  readyToRoll, seed,
} from "../rules/infection.ts";
import type { NudgeAct } from "../rules/mind.ts";
import { addXp } from "../rules/parasite.ts";
import { DOG_FOLLOW_SPEED } from "../rules/predators.ts";
import { SIGN_FADE_STEPS, SIGN_LAG_STEPS, signable } from "../rules/signs.ts";
import { STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import { nearLitFire } from "./context.ts";
import { dogEntity } from "./effects-gear.ts";
import type { SimEvent } from "./events.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

// The dog entity when he is tamed, alive and holding the thread.
export function dogHolds(state: SimState): EntityState | null {
  const dog = state.dog;
  const entity = dogEntity(state);
  return entity && dog.state === "tamed" && dog.hp > 0 && isCarrier(state.parasite.dog.inf) ? entity : null;
}

const note = (events: SimEvent[], actor: ActorState | undefined, text: string): void => {
  if (actor) events.push({ type: "note", actor: actor.id, text });
};

// Once a game hour while the voice has a living host: exposure, the
// roll, incubation. The thread is lost when the dog is.
export function updateDogThread(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const thread = state.parasite.dog;
  const dog = state.dog;
  const entity = dogEntity(state);
  if (!entity || dog.state !== "tamed" || dog.hp <= 0) {
    if (!thread.inside) {
      clearInfection(thread.inf);
      thread.errand = null;
    }
    return;
  }
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) return;
  const inf = thread.inf;
  if (matured(inf, state.step)) {
    mature(inf, state.step);
    note(events, host, `${dog.name} lifts his head, as if he heard something.`);
  }
  if (inf.stage !== "none" || state.parasite.level < DOG_MIN_LEVEL) return;
  const near = Math.hypot(entity.x - host.x, entity.y - host.y) <= CONTACT_RANGE;
  const fire = nearLitFire(state, entity.x, entity.y);
  addExposure(inf, contactGain({
    bond: dog.trust,
    near,
    sharedFood: near && dog.fedDay === dayAtStep(state.step),
    sharedCamp: fire !== null && fire === nearLitFire(state, host.x, host.y),
    sleepingNear: near && host.asleep,
  }));
  if (!readyToRoll(inf)) return;
  if (nextFloat(state) < dogInfectChance(state.parasite.level)) {
    seed(inf, state.step);
    note(events, host, `A thread of the voice takes hold in ${dog.name}.`);
  } else {
    missedRoll(inf);
  }
}

export interface ErrandAsk { x?: number; y?: number; target?: number }

// Send the carrier dog to a point or a thing. Returns a reject
// reason, or null when he set off. Works in the lifeboat too.
export function applyDogErrand(state: SimState, c: ErrandAsk, events: SimEvent[]): string | null {
  const parasite = state.parasite;
  const thread = parasite.dog;
  if (!isCarrier(thread.inf)) return "the dog does not hear the voice";
  const entity = dogHolds(state);
  if (!entity) return "the dog is not here";
  const host = state.actors[0];
  if (!thread.inside && (!host || host.dead || parasite.adrift)) return "the voice has no host";
  if (thread.errand) return "the dog is already away";
  if (thread.last !== null && state.step - thread.last < DOG_ERRAND_COOLDOWN_STEPS) return "the dog needs a rest";
  let x = c.x;
  let y = c.y;
  let target: number | null = null;
  if (c.target !== undefined) {
    const thing = findEntity(state, c.target);
    if (!thing) return "there is nothing there";
    x = thing.x;
    y = thing.y;
    target = thing.id;
  }
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
    return "an errand needs a place or a thing";
  }
  const from = thread.inside || !host ? entity : host;
  if (Math.hypot(x - from.x, y - from.y) > DOG_ERRAND_RANGE) return "it is too far";
  if (!spendFocus(parasite, DOG_ERRAND_FOCUS)) return "the voice has no focus to spare";
  thread.errand = { x, y, target, since: state.step };
  thread.last = state.step;
  note(events, host, `${state.dog.name} cocks his head, then bounds off.`);
  return null;
}

// Where the voice looks from while it rides in the dog, or null.
export function dogOrigin(state: SimState): { x: number; y: number } | null {
  if (!state.parasite.dog.inside) return null;
  const entity = dogEntity(state);
  return entity ? { x: entity.x, y: entity.y } : null;
}

// The dog stops: he points at the nearest thing the voice could stir,
// and the host, if he is free, turns to see it as his own find.
function finishErrand(state: SimState, entity: EntityState, events: SimEvent[]): void {
  const thread = state.parasite.dog;
  thread.errand = null;
  let found: EntityState | null = null;
  let best = DOG_POINT_RANGE;
  for (const e of state.entities) {
    if (e === entity || !signable(String(e.kind))) continue;
    const d = Math.hypot(e.x - entity.x, e.y - entity.y);
    if (d <= best) { best = d; found = e; }
  }
  const host = state.actors[0];
  if (thread.inside) addXp(state.parasite, DOG_ERRAND_XP * DOG_XP_MULT);
  else earnXp(state, DOG_ERRAND_XP, events);
  if (!found) {
    note(events, host, `${state.dog.name} sniffs about and finds nothing.`);
    return;
  }
  note(events, host, `${state.dog.name} stops short and points at the ${String(found.kind)}.`);
  // In new play the player is the host: a note is all he gets.
  if (state.newPlay || thread.inside || !host || host.dead || host.asleep) return;
  const mind = host.mind;
  if (mind.pending || mind.discovery.open !== null) return;
  const act: NudgeAct = { t: "do", target: found.id, action: null };
  const due = state.step + SIGN_LAG_STEPS;
  mind.pending = { kind: "do", act, due, waitIdle: true, until: due + SIGN_FADE_STEPS };
}

// Called from the dog's own movement (sim/predators.ts). True when an
// errand moved him this step, so he does not follow or wander too.
export function dogErrandStep(
  state: SimState, entity: EntityState, events: SimEvent[],
  move: (x: number, y: number, speed: number) => void,
): boolean {
  const thread = state.parasite.dog;
  const errand = thread.errand;
  if (!errand) return false;
  if (state.dog.state !== "tamed") {
    thread.errand = null;
    return false;
  }
  const dist = Math.hypot(errand.x - entity.x, errand.y - entity.y);
  if (dist > DOG_ARRIVE && state.step - errand.since < DOG_ERRAND_MAX_STEPS) {
    move(errand.x, errand.y, DOG_FOLLOW_SPEED + 0.6);
    return true;
  }
  finishErrand(state, entity, events);
  return true;
}

// The host fell and the dog holds the thread: the voice rides in him.
// The caller has already set it adrift. False when there is no such dog.
export function intoDog(state: SimState, fallen: ActorState, events: SimEvent[]): boolean {
  if (!dogHolds(state)) return false;
  const thread = state.parasite.dog;
  thread.inside = true;
  thread.errand = null;
  note(events, fallen, `${fallen.name} is gone, but the thread in ${state.dog.name} holds. The voice wakes in the dog.`);
  return true;
}

// The dog is lost with the voice inside him: it drifts, with a fresh
// ordinary window to find a human head.
export function loseDog(state: SimState, fallen: ActorState, events: SimEvent[]): void {
  const thread = state.parasite.dog;
  thread.inside = false;
  thread.errand = null;
  clearInfection(thread.inf);
  if (state.parasite.adrift) state.parasite.adrift.sinceStep = state.step;
  note(events, fallen, `${state.dog.name} is gone, and the voice with him. It drifts, searching for a human head.`);
}

// The voice reached a human head again.
export function leaveDog(state: SimState): void {
  const thread = state.parasite.dog;
  thread.inside = false;
  thread.errand = null;
}
