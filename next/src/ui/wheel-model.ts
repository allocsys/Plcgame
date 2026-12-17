// Radial action wheel model (plan.md 12.15, todo #7): pure functions
// from sim state to at most five actions around a point, and the
// screen layout that keeps the whole ring on screen. No DOM;
// hud-wheel.ts draws it and hud.ts runs the picked item.
//
// Who gets a wheel: the hero (sleep, stop/wake, drink, bag, craft),
// a companion (share food, stance, rest, details) and a thing on a
// long press (its action list). A plain tap on a thing or on the
// ground keeps doing the obvious action (plan.md 11.14).
import type { EntityAction } from "../rules/entities.ts";
import type { Command } from "../sim/commands.ts";
import type { ActorState } from "../sim/state.ts";
import { actionModel } from "./model.ts";

export const WHEEL_MAX = 5;

export type WheelSheet = "bag" | "craft" | "party";

export interface WheelItem {
  id: string;
  label: string;
  // Exactly one of these runs when the item is picked.
  command?: Command;
  sheet?: WheelSheet;
}

export interface Wheel {
  title: string;
  items: WheelItem[];
}

const cap = (items: WheelItem[]): WheelItem[] => items.slice(0, WHEEL_MAX);

// The hero: replaces the loose Sleep button. A sleeper only gets Wake.
export function selfWheel(hero: ActorState): Wheel {
  if (hero.dead) return { title: "You", items: [] };
  if (hero.asleep) {
    return {
      title: "You",
      items: [{ id: "wake", label: "Wake", command: { kind: "stop", actor: hero.id } }],
    };
  }
  const items: WheelItem[] = [
    { id: "sleep", label: "Sleep", command: { kind: "sleep", actor: hero.id } },
  ];
  if (actionModel(hero)?.canStop) {
    items.push({ id: "stop", label: "Stop", command: { kind: "stop", actor: hero.id } });
  }
  if (hero.water.clean + hero.water.dirty > 0) {
    items.push({
      id: "drink", label: "Drink",
      command: { kind: "doAction", actor: hero.id, action: "drink" },
    });
  }
  items.push({ id: "bag", label: "Bag", sheet: "bag" });
  items.push({ id: "craft", label: "Craft", sheet: "craft" });
  return { title: "You", items: cap(items) };
}

const STANCES: { stance: "follow" | "work" | "guard"; label: string }[] = [
  { stance: "follow", label: "Follow" },
  { stance: "work", label: "Work" },
  { stance: "guard", label: "Guard" },
];

// A companion: share food, the two stances they are not in, a rest
// request, and the full party sheet for everything else.
export function companionWheel(actor: ActorState): Wheel {
  const details: WheelItem = { id: "details", label: "Details", sheet: "party" };
  if (actor.dead || actor.fate === "deserted") return { title: actor.name, items: [details] };
  const items: WheelItem[] = [
    {
      id: "feed", label: "Share food",
      command: { kind: "propose", actor: actor.id, proposal: "feed" },
    },
    ...STANCES.filter((s) => s.stance !== actor.stance).map((s): WheelItem => ({
      id: `stance-${s.stance}`, label: s.label,
      command: { kind: "stance", actor: actor.id, stance: s.stance },
    })),
    {
      id: "rest", label: "Ask to rest",
      command: { kind: "propose", actor: actor.id, proposal: "rest" },
    },
    details,
  ];
  return { title: actor.name, items: cap(items) };
}

// A thing: its action list (the old long-press menu), each an
// interact order with that action.
export function entityWheel(
  title: string,
  actions: EntityAction[],
  heroId: number,
  entityId: number,
): Wheel {
  return {
    title,
    items: cap(actions.map((a): WheelItem => ({
      id: a.action, label: a.label,
      command: { kind: "interact", actor: heroId, target: entityId, action: a.action },
    }))),
  };
}

export interface WheelLayout {
  // Where the ring is centred after keeping it on screen.
  cx: number;
  cy: number;
  slots: { x: number; y: number }[];
}

export const WHEEL_RADIUS = 84;
export const WHEEL_ITEM = 64; // item button size, px

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

// Items evenly round a circle, first at the top and clockwise. The
// ring opens at the tap point and slides only as far as it must to
// stay inside the viewport.
export function wheelLayout(
  count: number,
  point: { x: number; y: number },
  width: number,
  height: number,
  radius = WHEEL_RADIUS,
  item = WHEEL_ITEM,
  margin = 8,
): WheelLayout {
  const reach = radius + item / 2 + margin;
  const cx = clamp(point.x, reach, Math.max(reach, width - reach));
  const cy = clamp(point.y, reach, Math.max(reach, height - reach));
  const slots = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, count);
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
  return { cx, cy, slots };
}
