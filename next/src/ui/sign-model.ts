// The sign picker (plan.md 8c, P7d-3): real things within the host's
// range the voice can stir, with the reason a sign is not possible right
// now. Mirrors the checks in sim/signs.ts (it never decides: the sim
// re-validates the command). Pure: state in, plain data out.
import { effectsOf } from "../rules/branches.ts";
import { SIGN_FOCUS, SIGN_RANGE, signFlavour, signRefusal, signable } from "../rules/signs.ts";
import type { SimState } from "../sim/state.ts";

export const SIGN_LIST_MAX = 6;

export const KIND_LABEL: Readonly<Record<string, string>> = {
  bush: "Bushes", water: "Water", animal: "An animal", tree: "A tree", rocks: "Rocks",
};

export interface SignTarget {
  id: number;
  kind: string;
  label: string;
  tiles: number; // whole tiles from the host
  flavour: string; // what the voice would stir
  reason: string | null; // why it cannot be done now, null when it can
}

export interface SignModel {
  targets: SignTarget[];
  blocked: string | null; // a reason that holds for every target
  cost: number; // focus one sign costs for this voice
}

export function signCost(state: SimState): number {
  const effects = effectsOf(state.parasite.branches, state.parasite.level);
  return Math.max(1, Math.round(SIGN_FOCUS * effects.sign));
}

export function signModel(state: SimState): SignModel {
  const host = state.actors[0];
  const parasite = state.parasite;
  const cost = signCost(state);
  if (!host || host.dead || parasite.adrift) return { targets: [], blocked: "the voice has no host", cost };
  let blocked: string | null = null;
  if (host.asleep) blocked = "he is asleep";
  else if (host.mind.discovery.open !== null) blocked = "he is waiting for your answer";
  else if (host.mind.pending) blocked = "a thought is already on his mind";
  const sinceLast = parasite.lastSign === null ? null : state.step - parasite.lastSign;
  const targets: SignTarget[] = [];
  for (const entity of state.entities) {
    const kind = String(entity.kind);
    if (!signable(kind)) continue;
    const distance = Math.hypot(entity.x - host.x, entity.y - host.y);
    if (distance > SIGN_RANGE) continue;
    targets.push({
      id: entity.id, kind, label: KIND_LABEL[kind] ?? kind, tiles: Math.round(distance),
      flavour: signFlavour(kind),
      reason: blocked ?? signRefusal({ kind, distance, focus: parasite.focus, cost, sinceLast }),
    });
  }
  targets.sort((a, b) => a.tiles - b.tiles || a.id - b.id);
  return { targets: targets.slice(0, SIGN_LIST_MAX), blocked, cost };
}
