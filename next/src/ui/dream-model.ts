// The dream cue (plan.md 8c, P7e-1): while the host sleeps the voice can
// whisper him a thought at half the strain and suspicion. The thought
// waits and lands on waking. Mirrors the checks in sim/nudge.ts (it never
// decides: the sim re-validates the command). Pure: state in, plain data out.
import { dreamRefusal, dreamsOdd } from "../rules/dream-nudge.ts";
import { signable } from "../rules/signs.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { KIND_LABEL } from "./sign-model.ts";

export const DREAM_LIST_MAX = 3;
export const DREAM_RANGE = 14; // tiles from the sleeper a dream can reach for

export interface DreamOption {
  id: number;
  label: string; // what he would dream of
  command: Command;
}

export interface DreamModel {
  hasHost: boolean;
  asleep: boolean;
  waiting: boolean; // a dreamt thought waits in him for morning
  reason: string | null; // why no dream can be given now
  odd: boolean; // one more dream would look odd to him
  options: DreamOption[]; // only while he sleeps
}

export function dreamModel(state: SimState): DreamModel {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) {
    return { hasHost: false, asleep: false, waiting: false, reason: "the voice has no host", odd: false, options: [] };
  }
  const waiting = host.mind.pending?.dream === true;
  const odd = dreamsOdd(parasite.dreams + 1);
  if (!host.asleep) return { hasHost: true, asleep: false, waiting, reason: null, odd, options: [] };
  const sinceLast = parasite.lastDream === null ? null : state.step - parasite.lastDream;
  const reason = host.mind.discovery.open !== null ? "he is waiting for your answer"
    : dreamRefusal("do", sinceLast);
  const near: { id: number; kind: string; distance: number }[] = [];
  for (const entity of state.entities) {
    const kind = String(entity.kind);
    if (!signable(kind)) continue;
    const distance = Math.hypot(entity.x - host.x, entity.y - host.y);
    if (distance <= DREAM_RANGE) near.push({ id: entity.id, kind, distance });
  }
  near.sort((a, b) => a.distance - b.distance || a.id - b.id);
  const options = near.slice(0, DREAM_LIST_MAX).map((n): DreamOption => ({
    id: n.id,
    label: KIND_LABEL[n.kind] ?? n.kind,
    command: { kind: "nudge", actor: host.id, nudge: "do", target: n.id },
  }));
  return { hasHost: true, asleep: true, waiting, reason, odd, options };
}
