// Radial action wheel model (plan.md 12.15, todo #7): pure functions
// from sim state to at most five actions around a point, and the
// screen layout that keeps the whole ring on screen. No DOM;
// hud-wheel.ts draws it and hud.ts runs the picked item.
//
// Who gets a wheel: the hero (sleep, stop/wake, drink, bag, craft),
// a companion (share food, stance, rest, details) and a thing on a
// long press (its action list). A plain tap on a thing or on the
// ground keeps doing the obvious action (plan.md 11.14).
import { SKILLS, SKILL_MAX_LEVEL, skillLevelFromXp } from "../rules/actions.ts";
import type { SkillName } from "../rules/actions.ts";
import { STAT_KEYS } from "../rules/bonds.ts";
import type { CharStats } from "../rules/bonds.ts";
import type { EntityAction } from "../rules/entities.ts";
import { GATED, GATED_RECIPES, closeness } from "../rules/hunch.ts";
import { canGift } from "../rules/revelations.ts";
import type { Command } from "../sim/commands.ts";
import type { ActorState } from "../sim/state.ts";
import { actionModel } from "./model.ts";

export const WHEEL_MAX = 5;
// The host's own wheel and its whisper sub-wheels hold up to seven:
// at radius 84 neighbours are still more than one item apart.
export const WHISPER_WHEEL_MAX = 7;

export type WheelSheet = "bag" | "craft" | "party";

export interface WheelItem {
  id: string;
  label: string;
  // Exactly one of these runs when the item is picked.
  command?: Command;
  sheet?: WheelSheet;
  // Or opens another wheel in place (Insight, Gift, Back).
  wheel?: Wheel;
  // Whisper: the app opens the brain (ui/hud-brain.ts) instead of `wheel`.
  brain?: boolean;
}

export interface Wheel {
  title: string;
  items: WheelItem[];
}

const cap = (items: WheelItem[]): WheelItem[] => items.slice(0, WHEEL_MAX);

export const SKILL_LABEL: Readonly<Record<SkillName, string>> = {
  fishing: "Fishing", hunting: "Hunting", firemaking: "Fire", foraging: "Forage",
  building: "Build", crafting: "Craft", cooking: "Cook", medicine: "Medic",
  sneaking: "Sneak", fighting: "Fight",
};

export const STAT_LABEL: Readonly<Record<keyof CharStats, string>> = {
  int: "Int", intuition: "Intuit", strength: "Str", endurance: "Endur", dex: "Dex", will: "Will",
};

// Insight: the skills he can still learn, the ones he works at most
// first (they feel the most like his own idea), then Back.
export function insightWheel(hero: ActorState, back: Wheel): Wheel {
  const skills = SKILLS
    .filter((s) => skillLevelFromXp(hero.skillXp[s]) < SKILL_MAX_LEVEL)
    .map((skill) => ({ skill, xp: hero.skillXp[skill] ?? 0 }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, WHISPER_WHEEL_MAX - 1);
  const items = skills.map(({ skill }): WheelItem => ({
    id: `insight-${skill}`, label: SKILL_LABEL[skill],
    command: { kind: "nudge", actor: hero.id, nudge: "insight", skill },
  }));
  items.push({ id: "back", label: "Back", wheel: back });
  return { title: "Insight", items };
}

// Gift: the stats that can still rise, then Back.
export function giftWheel(hero: ActorState, back: Wheel): Wheel {
  const items = STAT_KEYS.filter((stat) => canGift(hero.stats[stat])).map((stat): WheelItem => ({
    id: `gift-${stat}`, label: STAT_LABEL[stat],
    command: { kind: "nudge", actor: hero.id, nudge: "gift", stat },
  }));
  items.push({ id: "back", label: "Back", wheel: back });
  return { title: "Gift", items };
}

// Hunch: the gated recipes he has not thought of, the nearest to his
// own idea first (cheapest to plant), then Back.
export function hunchWheel(hero: ActorState, back: Wheel): Wheel {
  const items = GATED_RECIPES
    .filter((recipe) => !hero.mind.known.includes(recipe))
    .map((recipe) => ({ recipe, close: closeness(recipe, hero.stats, hero.skillXp, hero.inv) }))
    .sort((a, b) => b.close - a.close)
    .slice(0, WHISPER_WHEEL_MAX - 1)
    .map(({ recipe }): WheelItem => ({
      id: `hunch-${recipe}`, label: GATED[recipe]?.label ?? recipe,
      command: { kind: "nudge", actor: hero.id, nudge: "hunch", recipe },
    }));
  items.push({ id: "back", label: "Back", wheel: back });
  return { title: "Hunch", items };
}

// Whisper: what the voice can hand a host beyond a nudge. Insight
// and Gift always; Hunch while he has recipes left to think of.
export function whisperWheel(hero: ActorState, back: Wheel): Wheel {
  const whisper: Wheel = { title: "Whisper", items: [] };
  whisper.items.push(
    { id: "insight", label: "Insight", wheel: insightWheel(hero, whisper) },
    { id: "gift", label: "Gift", wheel: giftWheel(hero, whisper) },
  );
  if (GATED_RECIPES.some((recipe) => !hero.mind.known.includes(recipe))) {
    whisper.items.push({ id: "hunch", label: "Hunch", wheel: hunchWheel(hero, whisper) });
  }
  whisper.items.push({ id: "back", label: "Back", wheel: back });
  return whisper;
}

// The hero: replaces the loose Sleep button. A sleeper only gets Wake.
// With whisper on (a real game, where he is a host) one Whisper item
// opens a sub-wheel of Insight, Gift and Hunch.
export function selfWheel(hero: ActorState, whisper = false): Wheel {
  if (hero.dead) return { title: "You", items: [] };
  if (hero.asleep) {
    // As a host (whisper on) Wake is the action strip's button: one home.
    if (whisper) return { title: "You", items: [] };
    return {
      title: "You",
      items: [{ id: "wake", label: "Wake", command: { kind: "stop", actor: hero.id } }],
    };
  }
  const items: WheelItem[] = [
    { id: "sleep", label: "Sleep", command: { kind: "sleep", actor: hero.id } },
  ];
  const drink: WheelItem | null = hero.water.clean + hero.water.dirty > 0
    ? { id: "drink", label: "Drink", command: { kind: "doAction", actor: hero.id, action: "drink" } }
    : null;
  if (!whisper) {
    if (actionModel(hero)?.canStop) {
      items.push({ id: "stop", label: "Stop", command: { kind: "stop", actor: hero.id } });
    }
    if (drink) items.push(drink);
    items.push({ id: "bag", label: "Bag", sheet: "bag" });
    items.push({ id: "craft", label: "Craft", sheet: "craft" });
    return { title: "You", items: cap(items) };
  }
  // The host's wheel holds only what the bottom bar and the action
  // strip do not: Bag and Craft are tabs, Stop and Wake sit on the strip.
  if (drink) items.push(drink);
  const root: Wheel = { title: "You", items: [] };
  items.push({ id: "whisper", label: "Whisper", wheel: whisperWheel(hero, root), brain: true });
  root.items = items.slice(0, WHISPER_WHEEL_MAX);
  return root;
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
