// Host generations and the years between them (plan.md section 17,
// ERA-1 to ERA-4). Called from enterHost, the one road into a new
// host. A host left alive (expulsion, mutiny) is not a generation; a
// dormant wait adds none of its own. No sim RNG.
import { eraOver, fadedTaint, nextEra, rollEraLength, rollLeapYears, yearLabel } from "../rules/era.ts";
import { fullStock } from "../rules/entities.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";

// `slept` is the years a dormant voice lay in the ground: they are added
// to the leap's own, so the world is weathered once.
export function countGeneration(
  state: SimState, from: ActorState, events: SimEvent[], slept = 0,
): void {
  let years = slept;
  if (from.dead) {
    const era = state.parasite.era;
    if (era.length === 0) era.length = rollEraLength(state.seed, era.index);
    era.generation += 1;
    years += rollLeapYears(state.seed, era.index, era.generation);
  }
  if (years > 0) passYears(state, years, events);
  if (eraOver(state.parasite.era)) {
    state.parasite.era = nextEra(state.parasite.era);
    const since = Math.floor(state.step / STEPS_PER_DAY);
    if (since > 0) state.parasite.era.since = since; // new rungs wait from today
    const taint = state.parasite.taint;
    taint.corruption = fadedTaint(taint.corruption);
    taint.resentment = fadedTaint(taint.resentment);
    events.push({ type: "note", actor: null,
      text: `A long sleep. It is ${yearLabel(state.parasite.era.year)}.` });
  }
}

// What the years do to one place or creature: the land recovers, the
// game is a fresh population, stores have been drawn down by half,
// plots lie fallow and fires are cold. Buildings stand.
function weather(entity: EntityState, step: number): void {
  for (const act of Object.keys(entity.stocks)) {
    entity.stocks[act] = { left: fullStock(act).left, atStep: step };
  }
  if (entity.kind === "animal") {
    entity.x = entity.homeX;
    entity.y = entity.homeY;
    entity.animalMode = "graze";
    entity.modeSteps = 0;
  }
  if (entity.kind === "garden") {
    entity.plantedStep = -1;
    entity.doneStep = -1;
    entity.item = null;
  }
  if (entity.kind === "campfire") {
    entity.lit = false;
    entity.fuelSteps = 0;
  }
  for (const stack of entity.stored) stack.count = Math.ceil(stack.count / 2);
}

// The calendar jumps: everyone living is older by as much.
export function passYears(state: SimState, years: number, events: SimEvent[]): void {
  state.parasite.era.year += years;
  for (const actor of state.actors) {
    if (!actor.dead) actor.age += years;
  }
  for (const entity of state.entities) weather(entity, state.step);
  events.push({ type: "note", actor: null, text: `${years} years pass.` });
}
