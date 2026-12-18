// Per-step upkeep of every carrier's mind (plan.md 8b). A carrier has
// his own strain, suspicion and pending thought, exactly like the host:
// strain heals, suspicion fades toward its floor, and an accepted
// thought whose lag has passed turns into the ordinary command he would
// have given himself. Returns those commands; step.ts applies them (the
// same split as sim/mind.ts, so there is no import cycle). No RNG.
// With no living host the voice has no reach and every thought drops.

import { isCarrier } from "../rules/infection.ts";
import {
  addStrain, addSuspicion, nudgedRecently, strainRecoverPerStep, suspicionDecayPerStep,
} from "../rules/mind.ts";
import type { Command } from "./commands.ts";
import { engaged, toCommand } from "./mind.ts";
import type { SimState } from "./state.ts";

export function updateCarrierMinds(state: SimState): Command[] {
  const host = state.actors[0];
  const reach = !!host && !host.dead && !state.parasite.adrift;
  const due: Command[] = [];
  for (const actor of state.actors.slice(1)) {
    if (actor.dead || !isCarrier(actor.mind.infection)) continue;
    const mind = actor.mind;
    if (mind.strain > 0) {
      addStrain(mind, -strainRecoverPerStep(actor.asleep, nudgedRecently(mind, state.step)));
    }
    if (mind.suspicion > mind.residue && mind.path !== "hostile") addSuspicion(mind, -suspicionDecayPerStep());
    const pending = mind.pending;
    if (!pending) continue;
    if (!reach) {
      mind.pending = null;
      continue;
    }
    if (state.step < pending.due) continue;
    if (pending.waitIdle && engaged(actor)) {
      if (state.step >= pending.until) mind.pending = null; // the thought faded
      continue;
    }
    mind.pending = null;
    due.push(toCommand(actor.id, pending.act));
  }
  return due;
}
