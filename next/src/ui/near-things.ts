// Real things near the host that a thought can point him at (the same
// kinds the voice can stir as signs), nearest first. Shared by the
// dream and debt rows. Pure: state in, plain data out.
import { signable } from "../rules/signs.ts";
import type { SimState } from "../sim/state.ts";
import { KIND_LABEL } from "./sign-model.ts";

export interface NearThing {
  id: number;
  kind: string;
  label: string;
  distance: number; // tiles from the host
}

// `from` is where to look from; the host's own spot when left out.
export function thingsNear(
  state: SimState, range: number, max: number, from?: { x: number; y: number },
): NearThing[] {
  const origin = from ?? state.actors[0];
  if (!origin) return [];
  const found: NearThing[] = [];
  for (const entity of state.entities) {
    const kind = String(entity.kind);
    if (!signable(kind)) continue;
    const distance = Math.hypot(entity.x - origin.x, entity.y - origin.y);
    if (distance <= range) found.push({ id: entity.id, kind, label: KIND_LABEL[kind] ?? kind, distance });
  }
  found.sort((a, b) => a.distance - b.distance || a.id - b.id);
  return found.slice(0, max);
}
