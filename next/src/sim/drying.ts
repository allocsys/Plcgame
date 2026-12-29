// Drying racks in the sim (moved out of updateEscape in
// sim/escape.ts, RESCUE-1): every rack's hanging batches dry at
// the rack's rate (fire beside it, firepit, sun on sand, weather
// dry rate) and rot once they have hung too long. step.ts runs
// this just before updateEscape, as it always ran first inside it.

import { dryRate } from "../rules/drying.ts";
import { itemDef } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { wxAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { entitiesOfKind } from "./spatial.ts";
import { tileCodeAt } from "./context.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

const note = (events: SimEvent[], text: string): void => {
  events.push({ type: "note", actor: null, text });
};

export function updateDrying(state: SimState, events: SimEvent[]): void {
  const wx = wxAtStep(state.seed, state.step);
  const sunny = ["clear", "calm", "heat"].includes(wx.code);
  for (const rack of entitiesOfKind(state, "rack")) {
    if (!rack.drying.length) continue;
    const smoke = entitiesOfKind(state, "campfire").some((e) => e.lit &&
      Math.abs(Math.floor(e.x) - Math.floor(rack.x)) +
      Math.abs(Math.floor(e.y) - Math.floor(rack.y)) <= 1);
    const firepit = buildingNear(state, "firepit", rack.x, rack.y, 1.6) !== null;
    const rate = dryRate({ weatherDry: wx.dry, sunny,
      onSand: tileCodeAt(state, rack.x, rack.y) === "S",
      smokeFire: smoke, firepit });
    const goneTicks = itemDef("dried")?.life?.gone ?? 240;
    rack.drying = rack.drying.filter((batch) => {
      if (state.step >= batch.doneStep + ticksToSteps(goneTicks) / Math.max(0.1, wx.spoil)) {
        note(events, `The dried ${batch.kind} on the rack has rotted.`);
        return false;
      }
      const wasReady = state.step - 1 >= batch.doneStep;
      if (state.step < batch.doneStep) batch.doneStep -= rate - 1;
      if (!wasReady && state.step >= batch.doneStep) {
        note(events, `The ${batch.kind} on the rack has dried.`);
      }
      return true;
    });
  }
}
