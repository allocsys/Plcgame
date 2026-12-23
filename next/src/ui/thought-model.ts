// The thoughts the Host pane offers (voice sheet rework): a few real
// nudges that answer what he lacks, the most pressing first. The sim
// still rolls and validates each one. Pure: state in, plain data out.
import { ITEMS } from "../rules/items.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { useAction, WATER_ITEM } from "../sim/validate.ts";
import { needBars } from "./model.ts";
import { thingsNear } from "./near-things.ts";

export const THOUGHT_MAX = 3;
const FIRE_RANGE = 30;

export interface Thought {
  id: string;
  label: string;
  why: string | null; // the need it answers, null for an ordinary thought
  command: Command;
}

export function thoughtModel(state: SimState): Thought[] {
  const host = state.actors[0];
  if (!host || host.dead || host.asleep || state.parasite.adrift) return [];
  const actor = host.id;
  const bars = needBars(host.needs);
  const low = (id: string): boolean => bars.some((b) => b.id === id && b.state !== "ok");

  const fire = state.entities
    .filter((e) => e.kind === "campfire" || e.kind === "firepit")
    .map((e) => ({ id: e.id, distance: Math.hypot(e.x - host.x, e.y - host.y) }))
    .filter((e) => e.distance <= FIRE_RANGE)
    .sort((a, b) => a.distance - b.distance || a.id - b.id)[0];
  const food = Object.keys(ITEMS).find((item) => (host.inv[item] ?? 0) > 0 && useAction(item)?.action === "eat");
  const water = thingsNear(state, FIRE_RANGE, 99).find((n) => n.kind === "water");

  const warm: Thought | null = fire ? {
    id: "fire", label: "Go back to the fire", why: low("warmth") ? "he is cold" : null,
    command: { kind: "nudge", actor, nudge: "do", target: fire.id },
  } : null;
  const eat: Thought | null = food ? {
    id: "eat", label: "Eat what you carry", why: low("hunger") ? "he is hungry" : null,
    command: { kind: "nudge", actor, nudge: "use", item: food },
  } : null;
  const carried = host.water.clean + host.water.dirty > 0;
  const drink: Thought | null = !low("thirst") ? null : carried ? {
    id: "drink", label: "Drink what you carry", why: "he is thirsty",
    command: { kind: "nudge", actor, nudge: "use", item: WATER_ITEM },
  } : water ? {
    id: "drink", label: "Go and drink", why: "he is thirsty",
    command: { kind: "nudge", actor, nudge: "do", target: water.id, action: "drink" },
  } : null;
  const rest: Thought = {
    id: "rest", label: "Rest a while", why: low("energy") ? "he is worn out" : null,
    command: { kind: "nudge", actor, nudge: "sleep" },
  };

  const all = [warm, drink, eat, rest].filter((t): t is Thought => t !== null);
  // Stable sort: the ones that answer a need come first.
  all.sort((a, b) => Number(b.why !== null) - Number(a.why !== null));
  return all.slice(0, THOUGHT_MAX);
}
