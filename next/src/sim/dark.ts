// Night is dark in new play (plan.md 18, RW-2c): a hero with no light
// gets a warning, then is attacked every few seconds until he reaches
// one. A lit fire, a burning torch or a hut is safe.
import { hardness } from "./hardness.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { coverFor } from "./camp.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { wakeForDanger } from "./sleep.ts";
import type { ActorState, SimState } from "./state.ts";

export const DARK_GRACE_STEPS = 5 * STEP_HZ;
export const DARK_SHARE = 0.15; // of full health per attack (RW-9: time to reach a light)

export function inLight(state: SimState, actor: ActorState): boolean {
  return actor.torchUntilStep > state.step ||
    nearLitFire(state, actor.x, actor.y) !== null || coverFor(state, actor).hut;
}

export function updateDark(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!state.newPlay || !hero || hero.dead || !isNightAtStep(state.step) || state.daimon?.night !== undefined ||
      (hero.wardedUntilStep ?? 0) > state.step || inLight(state, hero)) {
    delete state.darkSteps;
    return;
  }
  // Making a light is never cut short: it takes longer than the grace,
  // so an interrupted hero could never get one going again.
  const lighting = hero.action?.actionId === "fire" || hero.action?.actionId === "light";
  const steps = (state.darkSteps ?? 0) + 1;
  state.darkSteps = steps;
  if (steps === 1) {
    if (!lighting) wakeForDanger(state, hero.id, events);
    events.push({ type: "note", actor: hero.id,
      text: "It is pitch dark and something is moving close. Get to a light, now!" });
    return;
  }
  if ((steps - 1) % DARK_GRACE_STEPS !== 0) return;
  if (!lighting) wakeForDanger(state, hero.id, events);
  hero.needs.hp = Math.max(0, hero.needs.hp - hero.needs.maxHp * DARK_SHARE * hardness(state, hero));
  if (hero.injury < 1) hero.injury = 1; // torn, not bleeding out by morning
  if (hero.needs.hp <= 0) hero.deathCause = "dark";
  events.push({ type: "note", actor: hero.id, text: "Something in the dark tears at you. You need light." });
}
