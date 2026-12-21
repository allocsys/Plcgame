// Counts host generations (plan.md section 17, ERA-1). Called from
// enterHost, the one road into a new host. A host left alive (expulsion,
// mutiny) is not a generation; a dormant wait adds none of its own.
import { rollEraLength } from "../rules/era.ts";
import type { ActorState, SimState } from "./state.ts";

export function countGeneration(state: SimState, from: ActorState): void {
  if (!from.dead) return;
  const era = state.parasite.era;
  if (era.length === 0) era.length = rollEraLength(state.seed, era.index);
  era.generation += 1;
}
