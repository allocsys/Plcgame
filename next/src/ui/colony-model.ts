// Colony C-1 model (colony-plan.md §3/§6): pure state -> person cards
// and selection inspector. No DOM; app/colony.ts renders it. Orders go
// through the existing delegate/queueJob commands, which only accept
// companions -- the host cannot be ordered yet (C-0/C-4 gap), and the
// model says so instead of inventing a command.
import { moodBand } from "../rules/bonds.ts";
import { actionsFor } from "../rules/entities.ts";
import { LOW } from "../rules/needs.ts";
import { taskLabel } from "../sim/party-ai.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { actorColour } from "./party-model.ts";

// §8 default until Joe decides: colony cap 6 (display/order cap here;
// the sim party cap is unchanged in C-1).
export const COLONY_CAP = 6;

export type ColonySelection =
  | { kind: "person"; id: number }
  | { kind: "thing"; id: number };

const worstNeed = (a: ActorState): number =>
  Math.min(a.needs.hunger, a.needs.thirst, a.needs.warmth, a.needs.energy);

export function doingOf(a: ActorState): string {
  if (a.dead) return "dead";
  if (a.fate === "deserted") return "left";
  if (a.asleep) return "sleeping";
  if (a.task) return `${taskLabel(a.task.act)} — ${a.task.reason}`;
  if (a.action) return taskLabel(a.action.actionId);
  if (a.order) return a.order.kind;
  return "idle";
}

// One status glyph per card/row (plan §3): warning beats working.
export function statusGlyph(a: ActorState): string {
  if (a.dead) return "†";
  if (worstNeed(a) < LOW) return "!";
  if (a.asleep) return "☾";
  if (a.task || a.action || a.order) return "●";
  return "○";
}

export interface PersonCard {
  id: number; name: string; colour: string; glyph: string;
  mood: string; host: boolean; warning: boolean; doing: string;
}

export function personCards(state: SimState): PersonCard[] {
  return state.actors
    .filter((a) => !a.dead && a.fate !== "deserted")
    .slice(0, COLONY_CAP)
    .map((a, i) => ({
      id: a.id, name: a.name, colour: actorColour(a),
      glyph: statusGlyph(a), mood: moodBand(a.mood).kind,
      host: i === 0, warning: worstNeed(a) < LOW, doing: doingOf(a),
    }));
}

export interface InspectorVerb {
  id: string; label: string;
  // Existing command route, or null when the sim cannot take it yet.
  route: "delegate" | "queueJob" | "clearQueue" | null;
  action?: string; target?: number; rest?: boolean;
}

export interface Inspector {
  title: string; subtitle: string; lines: string[];
  verbs: InspectorVerb[]; gap: string | null;
}

const PERSON_VERBS: [string, string][] = [
  ["chop", "Chop"], ["forage", "Forage"], ["fish", "Fish"],
  ["hunt", "Hunt"], ["gather", "Gather stones"],
];

export function personInspector(state: SimState, id: number): Inspector | null {
  const a = state.actors.find((x) => x.id === id);
  if (!a) return null;
  const host = state.actors[0]?.id === a.id;
  const needs = (["hunger", "thirst", "warmth", "energy"] as const)
    .map((k) => `${k} ${Math.round(a.needs[k])}`).join(" · ");
  const queue = a.queue.map((j) =>
    j.kind === "rest" ? "rest" : j.kind === "go" ? "walk" : taskLabel(j.action));
  const verbs: InspectorVerb[] = host ? [] : [
    ...PERSON_VERBS.map(([action, label]): InspectorVerb =>
      ({ id: `pin-${action}`, label: `Pin: ${label}`, route: "delegate", action })),
    { id: "queue-rest", label: "Queue: rest", route: "queueJob", rest: true },
    ...(a.queue.length
      ? [{ id: "clear", label: "Clear queue", route: "clearQueue" } as InspectorVerb]
      : []),
  ];
  return {
    title: host ? `${a.name} ★ host` : a.name,
    subtitle: `${statusGlyph(a)} ${doingOf(a)} · mood ${moodBand(a.mood).kind}`,
    lines: [
      needs,
      queue.length ? `Queued: ${queue.join(", ")}` : "Queue empty",
      `Stance ${a.stance} · carry ${Object.entries(a.inv)
        .filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "nothing"}`,
    ],
    verbs,
    gap: host
      ? "Host orders: delegate/queueJob reject the host (companions only) — C-4 gap."
      : null,
  };
}

const KIND_NAMES: Record<string, string> = {
  tree: "Trees", bush: "Berry bush", rocks: "Rocks", water: "Water",
  swamp: "Swamp", campfire: "Campfire", item: "On the ground",
  trap: "Trap", dog: "Dog", shelter: "Shelter", rack: "Drying rack",
  storage: "Storage pit", firepit: "Firepit", lookout: "Lookout",
  garden: "Garden plot", bench: "Workbench", kiln: "Kiln",
  wellhouse: "Well-house", chest: "Chest", cookpot: "Cooking pot",
  wall: "Wall", gate: "Gate", forge: "Forge", site: "Found place",
  bed: "Bed of leaves", raft: "Barge", animal: "Animal",
};

// Nearest living companion who can take a pinned order on this thing.
export function pinAssignee(state: SimState, x: number, y: number): ActorState | null {
  let best: ActorState | null = null;
  let bestDist = Infinity;
  for (const a of state.actors.slice(1)) {
    if (a.dead || a.fate === "deserted") continue;
    const d = Math.hypot(a.x - x, a.y - y);
    if (d < bestDist) { best = a; bestDist = d; }
  }
  return best;
}

export function thingInspector(state: SimState, id: number): Inspector | null {
  const e = state.entities.find((x) => x.id === id);
  if (!e) return null;
  const actions = actionsFor(e.kind, {
    lit: e.lit, species: e.species, item: e.item,
    dogFollowing: state.dog.following, dogTamed: state.dog.state === "tamed",
    hut: e.hut, cap: e.cap, ins: e.ins, level: e.level,
    planted: e.plantedStep >= 0,
    ripe: e.plantedStep >= 0 && state.step >= e.doneStep,
    looted: e.looted, hull: e.hull, size: e.size,
  });
  const assignee = pinAssignee(state, e.x, e.y);
  const title = (e.kind === "animal" || e.kind === "site") && e.species
    ? e.species[0]?.toUpperCase() + e.species.slice(1)
    : KIND_NAMES[e.kind] ?? e.kind;
  return {
    title,
    subtitle: assignee
      ? `Pin an order — nearest hand: ${assignee.name}`
      : "No companion to pin an order on",
    lines: [
      e.kind === "campfire" || e.kind === "firepit"
        ? (e.lit ? "Lit" : "Unlit") : `At ${Math.floor(e.x)}, ${Math.floor(e.y)}`,
    ],
    verbs: assignee ? actions.flatMap((act): InspectorVerb[] => [
      { id: `pin-${act.action}`, label: `Pin: ${act.label}`,
        route: "delegate", action: act.action, target: e.id },
      { id: `queue-${act.action}`, label: `Queue: ${act.label}`,
        route: "queueJob", action: act.action, target: e.id },
    ]) : [],
    gap: assignee
      ? "Pinned orders are a stub list in C-1; the task list (C-2) owns them. Delegate may still be refused — the refusal shows in the feed."
      : "No companions yet: delegate/queueJob need one, and the host cannot be ordered (C-4 gap).",
  };
}

export function inspectorFor(state: SimState, sel: ColonySelection): Inspector | null {
  return sel.kind === "person"
    ? personInspector(state, sel.id) : thingInspector(state, sel.id);
}
