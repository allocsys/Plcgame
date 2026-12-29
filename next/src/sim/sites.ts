// Site discovery and camp upkeep (S6-T1): walking next to a site
// finds it (old world/discovery.js), garden growth and storage-pit
// ageing run on the step clock (old run/tick.js), rescaled: a
// garden's doneStep moves by the weather/season rate each step,
// stored food rots at STORE_RATE of its pack life.

import {
  OVERRIPE_TICKS, STORE_RATE, gardenRate,
} from "../rules/buildings.ts";
import { itemDef } from "../rules/items.ts";
import { siteDef } from "../rules/sites.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import {
  WEATHER, seasonAtStep, weatherCodeAtStep, wxAtStep,
} from "../rules/weather.ts";
import { lookoutNear, storedCount } from "./camp.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";
import { entitiesOfKind, entitiesOfKinds } from "./spatial.ts";

export function siteEntities(state: SimState): EntityState[] {
  return entitiesOfKind(state, "site").slice();
}
export function siteOf(state: SimState, kind: string): EntityState | null {
  return entitiesOfKind(state, "site").find((e) => e.species === kind) ?? null;
}

// Discovery: a site is found by walking next to it; in fog only by
// standing on it; from a lookout it is spotted further off. Any
// living party member can find it; the note goes to the finder.
export function updateDiscovery(state: SimState, events: SimEvent[]): void {
  const fog = weatherCodeAtStep(state.seed, state.step) === "fog";
  for (const site of siteEntities(state)) {
    if (site.seen) continue;
    for (const actor of livingParty(state)) {
      const reach = fog ? 0 : lookoutNear(state, actor) ? 2 : 1;
      const d = Math.abs(Math.floor(site.x) - Math.floor(actor.x)) +
        Math.abs(Math.floor(site.y) - Math.floor(actor.y));
      if (d > reach) continue;
      site.seen = true;
      const def = siteDef(site.species);
      if (def) events.push({ type: "note", actor: actor.id, text: def.found });
      break;
    }
  }
}

// Climbing the lookout (old scanLookout + forecast): places
// within three tiles are spotted, animal sign nearby is read,
// tomorrow's sky is judged from up high.
export function scanLookout(
  state: SimState, actor: ActorState,
): { found: string[]; sign: string[]; forecast: string } {
  const found: string[] = [];
  for (const site of siteEntities(state)) {
    if (site.seen) continue;
    const d = Math.abs(Math.floor(site.x) - Math.floor(actor.x)) +
      Math.abs(Math.floor(site.y) - Math.floor(actor.y));
    if (d > 3) continue;
    site.seen = true;
    if (site.species) found.push(site.species);
  }
  const sign = [...new Set(entitiesOfKind(state, "animal")
    .filter((e) => e.species && e.animalMode !== "gone" &&
      Math.abs(Math.floor(e.x) - Math.floor(actor.x)) +
      Math.abs(Math.floor(e.y) - Math.floor(actor.y)) <= 2)
    .map((e) => e.species as string))];
  const day = Math.floor(state.step / ticksToSteps(24)) + 1;
  const tomorrow = WEATHER[weatherCodeAtStep(state.seed, state.step + ticksToSteps(24))];
  void day;
  return {
    found, sign,
    forecast: `Tomorrow looks like ${tomorrow.name.toLowerCase()}.`,
  };
}

// Garden growth and pit ageing, once a step. Rates are per old
// tick in the old game; here doneStep shifts by (rate-1) steps
// per step, which is the same share over any span.
export function updateCamp(state: SimState, events: SimEvent[]): void {
  const wx = wxAtStep(state.seed, state.step);
  const season = seasonAtStep(state.step);
  for (const e of entitiesOfKinds(state, ["garden", "storage"])) {
    if (e.kind === "garden" && e.plantedStep >= 0) {
      if (state.step >= e.doneStep + ticksToSteps(OVERRIPE_TICKS)) {
        e.plantedStep = -1;
        e.doneStep = -1;
        events.push({ type: "note", actor: null,
          text: e.item === "grain" ? "The grain in your garden plot has rotted standing." : "The berries in your garden plot have rotted on the bush." });
        e.item = null;
        continue;
      }
      const wasRipe = state.step - 1 >= e.doneStep;
      if (state.step < e.doneStep) {
        e.doneStep -= gardenRate(wx.code, season) - 1;
      }
      if (!wasRipe && state.step >= e.doneStep) {
        events.push({ type: "note", actor: null,
          text: e.item === "grain" ? "Grain is ripe in your garden plot." : "Berries are ripe in your garden plot." });
      }
    }
    if (e.kind === "storage" && e.stored.length) {
      const before = storedCount(e);
      e.stored = e.stored.filter((s) => {
        const gone = itemDef(s.item)?.life?.gone;
        if (gone === undefined) return true;
        const age = (s.storedStep - s.stockedStep) +
          (state.step - s.storedStep) * STORE_RATE;
        return age < ticksToSteps(gone) / Math.max(0.1, wx.spoil);
      });
      if (storedCount(e) < before) {
        events.push({ type: "note", actor: null,
          text: "Some food in your storage pit has rotted." });
      }
    }
  }
}
