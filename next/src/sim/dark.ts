// Night is dark (plan.md 18, RW-2c; C-5): the dark hunts the
// household -- any colonist out of the light is exposed, attacks
// rotate through the exposed, and an awake watcher halves the
// tear and raises the alarm. A lit fire, a burning torch or a
// hut is safe.
import { hardness } from "./hardness.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { coverFor } from "./camp.ts";
import { raiseAlarm, watchers } from "./colony-defence.ts";
import { attritionGuardOn, colonyBegun, colonists } from "./colony-roster.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { wakeForDanger } from "./sleep.ts";
import type { ActorState, SimState } from "./state.ts";

export const DARK_GRACE_STEPS = 5 * STEP_HZ;
export const DARK_SHARE = 0.15; // of full health per attack (RW-9: time to reach a light)

export function inLight(state: SimState, actor: ActorState): boolean {
  // The household hearth lights its circle (3 tiles).
  return actor.torchUntilStep > state.step ||
    nearLitFire(state, actor.x, actor.y, 3) !== null ||
    coverFor(state, actor).hut;
}
const lighting = (a: ActorState): boolean =>
  a.action?.actionId === "fire" || a.action?.actionId === "light";
const exposed = (state: SimState, a: ActorState): boolean =>
  !a.dead && (a.wardedUntilStep ?? 0) <= state.step && !inLight(state, a);

function tear(
  state: SimState, victim: ActorState, events: SimEvent[], share: number,
): void {
  victim.needs.hp = Math.max(0,
    victim.needs.hp - victim.needs.maxHp * share * hardness(state, victim));
  if (victim.injury < 1) victim.injury = 1; // torn, not bleeding out
  if (victim.needs.hp <= 0) victim.deathCause = "dark";
  events.push({ type: "note", actor: victim.id,
    text: `Something in the dark tears at ${victim.name}. They need light.` });
}

function updateHouseholdDark(state: SimState, events: SimEvent[]): void {
  const out = colonists(state).filter((a) => exposed(state, a));
  for (const a of state.actors) {
    if (!out.includes(a)) delete a.darkSinceStep;
  }
  if (!out.length) { delete state.darkSteps; return; }
  // E-1: the shared counter tore a late joiner on their first
  // step out, with no warning. Cadence/rotation stay shared
  // (per-person cadence concentrated tears and killed hosts in
  // the manager sweep); a fresh joiner is warned and exempt
  // from a tear until their own grace has run.
  const fresh = out.filter((a) => a.darkSinceStep === undefined);
  for (const a of fresh) a.darkSinceStep = state.step;
  const steps = (state.darkSteps ?? 0) + 1;
  state.darkSteps = steps;
  if (fresh.length) {
    for (const a of fresh) if (!lighting(a)) wakeForDanger(state, a.id, events);
    const first = fresh[0] as ActorState;
    events.push({ type: "note", actor: first.id,
      text: `It is pitch dark and something is moving close to ${first.name}. Get to a light, now!` });
  }
  if (steps === 1 || (steps - 1) % DARK_GRACE_STEPS !== 0) return;
  const colony = state.colony;
  colony.defence ??= { alarmUntilStep: 0, darkHits: 0 };
  const victim = out[colony.defence.darkHits % out.length] as ActorState;
  if (state.step - (victim.darkSinceStep ?? state.step) < DARK_GRACE_STEPS) {
    return; // their grace; the turn stays theirs next interval
  }
  colony.defence.darkHits += 1;
  if (!lighting(victim)) wakeForDanger(state, victim.id, events);
  const guarded = watchers(state).some((a) => a.id !== victim.id);
  if (guarded) raiseAlarm(state, events, "something is in the dark");
  // Watcher guard and C-6 attrition option halve, never stack.
  tear(state, victim, events,
    DARK_SHARE * (guarded || attritionGuardOn(state) ? 0.5 : 1));
}

export function updateDark(state: SimState, events: SimEvent[]): void {
  if (!colonyBegun(state) || !isNightAtStep(state.step) || state.daimon?.night !== undefined) {
    delete state.darkSteps;
    for (const a of state.actors) delete a.darkSinceStep;
    return;
  }
  updateHouseholdDark(state, events);
}
