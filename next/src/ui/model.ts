// HUD model (plan.md 12.15, S2-T6): pure functions from sim state and
// events to what the phone HUD shows. No DOM here -- ui/hud.ts renders
// this, and tests drive it without a browser. The world never pauses
// for any of it (plan.md 2.3); there is no lock to model.
import { WOOD } from "../rules/fire.ts";
import { ITEMS, RECIPES, itemDef, recipeNeeds, waterCap } from "../rules/items.ts";
import type { NeedsState } from "../rules/needs.ts";
import { LOW } from "../rules/needs.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { WEATHER, seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import type { SimEvent } from "../sim/events.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { craftAction, useAction, validateAction } from "../sim/validate.ts";
import { PARTY_CAP, candidatePool } from "../rules/companions.ts";
import { taskLabel } from "../sim/party-ai.ts";

// ---- Top line: day, clock, weather, speed mark ----

// The day starts at 06:00 (the old game's dawn); weather and season
// are the real derived sky (S3-T1).
const START_MINUTES = 6 * 60;

export interface ClockModel {
  day: number;
  time: string;
  weather: string;
  // "x8" while time runs fast (all asleep), else null.
  speedMark: string | null;
}

export function clockModel(stepCount: number, timeScale: number, seed = 1): ClockModel {
  const day = Math.floor(stepCount / STEPS_PER_DAY) + 1;
  const minutes =
    (START_MINUTES + ((stepCount % STEPS_PER_DAY) / STEPS_PER_DAY) * 24 * 60) % (24 * 60);
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(Math.floor(minutes % 60)).padStart(2, "0");
  return {
    day,
    time: `${hh}:${mm}`,
    weather: `${seasonAtStep(stepCount)} · ${WEATHER[weatherCodeAtStep(seed, stepCount)].name}`,
    speedMark: timeScale > 1 ? `x${timeScale}` : null,
  };
}

// ---- Need bars ----

export type NeedBarState = "ok" | "low" | "critical";

export interface NeedBar {
  id: string;
  label: string;
  // 0..100 fill.
  value: number;
  state: NeedBarState;
}

function barState(value: number): NeedBarState {
  if (value <= 0) return "critical";
  if (value < LOW) return "low";
  return "ok";
}

export function needBars(needs: NeedsState): NeedBar[] {
  const hp = needs.maxHp > 0 ? (needs.hp / needs.maxHp) * 100 : 0;
  const rows: [string, string, number][] = [
    ["hp", "Health", hp],
    ["hunger", "Food", needs.hunger],
    ["thirst", "Water", needs.thirst],
    ["warmth", "Warmth", needs.warmth],
    ["energy", "Energy", needs.energy],
  ];
  return rows.map(([id, label, raw]) => {
    const value = Math.max(0, Math.min(100, raw));
    return { id, label, value, state: id === "hp" && value <= 25 && value > 0 ? "low" : barState(value) };
  });
}

// ---- Current action ----

const ACTION_LABELS: Record<string, string> = {
  drink: "Drinking", eat: "Eating", stoke: "Stoking the fire", fill: "Filling containers",
  forage: "Foraging", gather: "Gathering stones", dig: "Digging clay", boil: "Boiling water",
  cook: "Cooking", chop: "Chopping wood", fish: "Fishing", fire: "Lighting a fire",
  hunt: "Hunting", shelter: "Building a shelter", make: "Making", pickup: "Picking up",
  light: "Lighting a torch", treat: "Treating illness",
  settrap: "Setting a trap", checktrap: "Checking the trap", wear: "Getting dressed",
  feeddog: "Feeding the dog", dogstay: "Telling the dog to stay",
  dogfollow: "Calling the dog",
};

export interface ActionModel {
  label: string;
  // 0..1 for the progress ring, null when there is nothing to ring.
  progress: number | null;
  // The stop button shows (and wakes a sleeper).
  canStop: boolean;
  sleeping: boolean;
}

export function actionModel(actor: ActorState): ActionModel | null {
  if (actor.dead) return { label: "Dead", progress: null, canStop: false, sleeping: false };
  if (actor.asleep) {
    return {
      label: actor.order?.kind === "sleep" ? "Sleeping" : "Collapsed",
      progress: null,
      canStop: true,
      sleeping: true,
    };
  }
  if (actor.action) {
    const base = ACTION_LABELS[actor.action.actionId] ?? actor.action.actionId;
    const item = actor.action.item ? itemDef(actor.action.item)?.name : undefined;
    return {
      label: item && actor.action.actionId !== "eat" ? `${base} ${item.toLowerCase()}` : base,
      progress:
        actor.action.totalSteps > 0
          ? Math.max(0, Math.min(1, actor.action.progressSteps / actor.action.totalSteps))
          : null,
      canStop: true,
      sleeping: false,
    };
  }
  if (actor.order?.kind === "moveTo" || actor.order?.kind === "interact") {
    return { label: "Walking", progress: null, canStop: true, sleeping: false };
  }
  return null;
}

// ---- Bag ----

export interface BagRow {
  item: string;
  name: string;
  count: number;
  // "Eat" / "Light" / "Treat" when the item has a direct use.
  useLabel: string | null;
}

export interface BagModel {
  rows: BagRow[];
  water: { clean: number; dirty: number; cap: number };
}

const USE_LABELS: Record<string, string> = {
  eat: "Eat", light: "Light", treat: "Treat", wear: "Wear", settrap: "Set trap",
};

export function bagModel(actor: ActorState): BagModel {
  const rows: BagRow[] = [];
  for (const [item, def] of Object.entries(ITEMS)) {
    const count = actor.inv[item] ?? 0;
    if (count <= 0) continue;
    const use = useAction(item);
    rows.push({ item, name: def.name, count, useLabel: use ? (USE_LABELS[use.action] ?? "Use") : null });
  }
  // Worn garments and held gear show too (S3-T3).
  for (const slot of ["body", "head"] as const) {
    const worn = actor.worn[slot];
    if (worn) rows.push({ item: worn, name: `${itemDef(worn)?.name ?? worn} (worn)`, count: 1, useLabel: null });
  }
  for (const [tool, uses] of Object.entries(actor.tools)) {
    if (uses > 0) rows.push({ item: tool, name: `${itemDef(tool)?.name ?? tool} (${uses} uses)`, count: 1, useLabel: null });
  }
  // Anything carried that the table does not know still shows.
  for (const [item, count] of Object.entries(actor.inv)) {
    if (count > 0 && !itemDef(item)) rows.push({ item, name: item, count, useLabel: null });
  }
  return {
    rows,
    water: { clean: actor.water.clean, dirty: actor.water.dirty, cap: waterCap(actor.inv) },
  };
}

// ---- Craft panel: ready first, costs and refusals spelled out ----

export interface CraftRow {
  recipe: string;
  name: string;
  costText: string;
  ready: boolean;
  // Why not, when not ready (the sim's own refusal reason).
  note: string | null;
}

function costText(cost: Record<string, number>): string {
  return Object.entries(cost)
    .map(([item, n]) => `${n} ${itemDef(item)?.name.toLowerCase() ?? item}`)
    .join(" + ");
}

export function craftModel(state: SimState, actor: ActorState): CraftRow[] {
  const entries: { recipe: string; name: string; cost: Record<string, number> }[] = [
    { recipe: "campfire", name: "Campfire", cost: { wood: WOOD.fire } },
  ];
  for (const [item, def] of Object.entries(ITEMS)) {
    if (def.make) entries.push({ recipe: item, name: def.name, cost: def.make });
  }
  for (const [recipe, def] of Object.entries(RECIPES)) {
    entries.push({ recipe, name: def.name, cost: recipeNeeds(actor.inv, recipe) ?? {} });
  }
  const rows = entries.map((entry, index) => {
    const craft = craftAction(entry.recipe);
    const reason = craft
      ? validateAction(state, actor, craft.action, undefined, craft.item)
      : "unknown recipe";
    return {
      index,
      row: {
        recipe: entry.recipe,
        name: entry.name,
        costText: costText(entry.cost),
        ready: reason === null,
        note: reason,
      } satisfies CraftRow,
    };
  });
  // Ready first, table order within each group.
  rows.sort((a, b) => Number(b.row.ready) - Number(a.row.ready) || a.index - b.index);
  return rows.map((r) => r.row);
}

// Dog status for the party sheet (S3-T4).
export function dogModel(state: SimState): string | null {
  const dog = state.dog;
  if (!dog.seen || dog.state === "dead") return null;
  if (dog.state === "gone") return `${dog.name} has left camp.`;
  const belly = dog.hunger < 20 ? "hungry" : dog.hunger < 45 ? "peckish" : "fed";
  const bond = dog.state === "tamed"
    ? dog.following ? "following you" : "staying put"
    : `trust ${Math.round(dog.trust)}/90 — feed him to win him over`;
  return `${dog.state === "wild" ? "A wild dog" : dog.name}: ${belly}, ${bond}${dog.injury ? ", hurt" : ""}.`;
}

// ---- Party strip and sheet (Slice 4 minimal; full sheets S4-T4) ----

export interface PartyRow {
  id: number;
  name: string;
  stance: string;
  // What they are about: task label + reason, or their state.
  doing: string;
  queueCount: number;
  // Worst need 0..100, for the strip's warning colour.
  worstNeed: number;
  progress: number | null;
  dead: boolean;
}

export function partyModel(state: SimState): PartyRow[] {
  return state.actors.slice(1).map((actor) => ({
    id: actor.id,
    name: actor.name,
    stance: actor.stance,
    doing: actor.dead ? "dead"
      : actor.asleep ? "sleeping"
      : actor.task ? `${taskLabel(actor.task.act)} — ${actor.task.reason}`
      : actor.action ? (ACTION_LABELS[actor.action.actionId] ?? actor.action.actionId)
      : "idle",
    queueCount: actor.queue.length,
    worstNeed: Math.min(
      actor.needs.hunger, actor.needs.thirst, actor.needs.warmth, actor.needs.energy),
    progress: actor.action && actor.action.totalSteps > 0
      ? Math.max(0, Math.min(1, actor.action.progressSteps / actor.action.totalSteps))
      : null,
    dead: actor.dead,
  }));
}

export interface CandidateRow {
  index: number;
  name: string;
  detail: string;
  joined: boolean;
  canInvite: boolean;
}

// The starting pool, offered on day one while the party has room.
export function candidateModel(state: SimState): CandidateRow[] {
  if (state.step >= STEPS_PER_DAY) return [];
  const living = state.actors.filter((a) => !a.dead).length;
  return candidatePool(state.seed).map((candidate, index) => {
    const joined = state.actors.some((a) => a.name === candidate.name);
    return {
      index,
      name: candidate.name,
      detail: [candidate.background, ...candidate.traits].join(" · "),
      joined,
      canInvite: !joined && living < PARTY_CAP,
    };
  });
}

export function newcomerModel(state: SimState): { name: string; detail: string } | null {
  const n = state.newcomer;
  if (!n) return null;
  return {
    name: n.name,
    detail: `${n.background}${n.traits.length ? ` · ${n.traits.join(" · ")}` : ""}` +
      (n.counter ? " — will camp at the edge first" : " — waiting to be invited"),
  };
}

// ---- Message feed ----

export const FEED_CAP = 30;
export const FEED_VISIBLE = 3;

export function pushMessage(feed: string[], text: string): string[] {
  const next = [...feed, text];
  return next.length > FEED_CAP ? next.slice(next.length - FEED_CAP) : next;
}

export function visibleMessages(feed: string[]): string[] {
  return feed.slice(-FEED_VISIBLE);
}

const NEED_LOW_TEXT: Record<string, string> = {
  hunger: "Hungry — find food",
  thirst: "Thirsty — find water",
  warmth: "Cold — find warmth",
  energy: "Exhausted — sleep soon",
};

const WAKE_TEXT: Record<string, string> = {
  rested: "You wake rested.",
  critical: "A pressing need wakes you.",
  danger: "Danger wakes you!",
  order: "You wake.",
  collapseEnd: "You come round, still tired.",
};

// One short line for the feed, or null for events the HUD already
// shows elsewhere (orders, action starts, arrivals).
export function eventMessage(event: SimEvent): string | null {
  switch (event.type) {
    case "itemGained":
      return `+${event.count} ${itemDef(event.item)?.name ?? event.item}`;
    case "itemConsumed":
      return `-${event.count} ${itemDef(event.item)?.name ?? event.item}`;
    case "foodRotted":
      return `${itemDef(event.item)?.name ?? event.item} rotted away`;
    case "needLow":
      return NEED_LOW_TEXT[event.need] ?? null;
    case "collapsed":
      return "Exhaustion drops you where you stand.";
    case "fellAsleep":
      return "You sleep.";
    case "woke":
      return WAKE_TEXT[event.reason] ?? "You wake.";
    case "actorDied":
      return `You died (${event.cause}).`;
    case "actionFailed":
    case "interactFailed":
      return event.reason;
    case "commandRejected":
      return event.reason;
    case "pathFailed":
      return "No way through there.";
    case "fireLit":
      return "The fire catches.";
    case "fireOut":
      return "The fire goes out.";
    case "actorSick":
      return "You feel ill.";
    case "illnessEased":
      return event.illness === 0 ? "The illness passes." : "You feel a little better.";
    case "note":
      return event.text;
    case "newcomerArrived":
      return `${event.name} appeared near the party, watching. Invite them from Party.`;
    case "newcomerLeft":
      return `${event.name} moved on alone.`;
    case "companionJoined":
      return `${event.name} joined the party.`;
    case "companionRefused":
      return event.counter
        ? `${event.name} will camp at the edge first. Invite again to accept.`
        : `${event.name} will not join yet.`;
    case "stanceSet":
      return null;
    case "jobQueued":
      return null;
    case "tookOver":
      return `You are ${event.name} now. The party carries on.`;
    case "actionCompleted":
      return event.action === "drink" ? "You drink." : null;
    default:
      return null;
  }
}
