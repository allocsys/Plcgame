// HUD model (plan.md 12.15, S2-T6): pure functions from sim state and
// events to what the phone HUD shows. No DOM here -- ui/hud.ts renders
// this, and tests drive it without a browser. The world never pauses
// for any of it (plan.md 2.3); there is no lock to model.
import { buildStoryMemory } from "../director/memory.ts";
import { ITEMS, itemDef, waterCap } from "../rules/items.ts";
import type { ItemDef } from "../rules/items.ts";
import type { NeedsState } from "../rules/needs.ts";
import { LOW } from "../rules/needs.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { WEATHER, seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import type { SimEvent } from "../sim/events.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { useAction } from "../sim/validate.ts";
import { toolDef } from "../rules/tools.ts";
import { garmentDef } from "../rules/gear.ts";
import { taskLabel } from "../sim/party-ai.ts";
import { stripFeedTag } from "./feed-tag.ts";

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
  repair: "Mending", search: "Searching", hut: "Upgrading to a hut",
  expand: "Expanding the tent", insulate: "Insulating the tent",
  storage: "Digging a storage pit", stash: "Stashing food",
  retrieve: "Fetching stored food", firepit: "Ringing a firepit",
  hearth: "Upgrading the fireplace", lookout: "Raising a lookout",
  climb: "Climbing the lookout", garden: "Clearing a garden plot",
  bench: "Building a workbench", kiln: "Building a kiln", wellhouse: "Building a well-house", mill: "Building a mill", rack: "Building a drying rack", chest: "Building a chest", wall: "Building a wall", gate: "Hanging a gate", well: "Digging a well", forge: "Raising a forge", cookpot: "Setting a cooking pot",
  plant: "Planting the garden", harvest: "Harvesting the garden",
  inspect: "Looking it over",
};

export interface ActionModel {
  label: string;
  // 0..1 for the progress ring, null when there is nothing to ring.
  progress: number | null;
  // The stop button shows (and wakes a sleeper).
  canStop: boolean;
  sleeping: boolean;
}

// Hero autonomy (#8): every hero command clears actor.task, so a task
// on the hero is always his own idle choice. Say what and why; Stop
// (any tap) hands control straight back. A bare "wait" is just idle.
const autoTask = (actor: ActorState): ActorState["task"] =>
  actor.kind !== "companion" && actor.task && actor.task.act !== "wait" ? actor.task : null;

export function actionModel(actor: ActorState): ActionModel | null {
  if (actor.dead) return { label: "Dead", progress: null, canStop: false, sleeping: false };
  const auto = autoTask(actor);
  if (actor.asleep) {
    return {
      label: auto ? `Resting — ${auto.reason}`
        : actor.order?.kind === "sleep" ? "Sleeping" : "Collapsed",
      progress: null,
      canStop: true,
      sleeping: true,
    };
  }
  if (auto) {
    const { action } = actor;
    return {
      label: `${taskLabel(auto.act).replace(/^./, (c) => c.toUpperCase())} — ${auto.reason}`,
      progress: action && action.totalSteps > 0
        ? Math.max(0, Math.min(1, action.progressSteps / action.totalSteps)) : null,
      canStop: true,
      sleeping: false,
    };
  }
  if (actor.action) {
    const base = ACTION_LABELS[actor.action.actionId] ?? actor.action.actionId;
    const item = actor.action.item
      ? itemDef(actor.action.item)?.name ?? toolDef(actor.action.item)?.name ??
        garmentDef(actor.action.item)?.name
      : undefined;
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

// Rail tabs of the bag sheet (todo #24, variant C).
export type BagGroup = "food" | "materials" | "tools" | "worn";

export const BAG_GROUPS: { id: BagGroup; label: string; glyph: string }[] = [
  { id: "food", label: "Food", glyph: "\u{1F356}" },
  { id: "materials", label: "Materials", glyph: "\u{1FAB5}" },
  { id: "tools", label: "Tools", glyph: "\u{1F527}" },
  { id: "worn", label: "Worn", glyph: "\u{1F9E5}" },
];

export interface BagRow {
  item: string;
  name: string;
  count: number;
  // "Eat" / "Light" / "Treat" when the item has a direct use.
  useLabel: string | null;
  group: BagGroup;
  // The name without any (worn) / (N uses) suffix, and that suffix as a line.
  title: string;
  sub: string | null;
}

// Carried things that are used rather than spent as materials.
const TOOLISH = new Set([
  "arrows", "spear", "snare", "fishtrap", "torch", "medicine",
  "flask", "pot", "shell",
]);

function itemBagGroup(item: string, useAction: string | undefined): BagGroup {
  const def = itemDef(item);
  if (def?.eat) return "food";
  if (useAction === "wear") return "worn";
  if (TOOLISH.has(item) || def?.holds) return "tools";
  return "materials";
}

function itemSub(def: ItemDef): string | null {
  if (!def.eat) return null;
  return def.eat.cooksTo ? `+${def.eat.gain} food · raw, cook first` : `+${def.eat.gain} food`;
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
    rows.push({
      item, name: def.name, count, useLabel: use ? (USE_LABELS[use.action] ?? "Use") : null,
      group: itemBagGroup(item, use?.action), title: def.name, sub: itemSub(def),
    });
  }
  // Worn garments and held gear show too (S3-T3).
  for (const slot of ["body", "head"] as const) {
    const worn = actor.worn[slot];
    if (worn) {
      const title = itemDef(worn)?.name ?? garmentDef(worn)?.name ?? worn;
      rows.push({ item: worn, name: `${itemDef(worn)?.name ?? worn} (worn)`, count: 1, useLabel: null, group: "worn", title, sub: "worn" });
    }
  }
  for (const [tool, uses] of Object.entries(actor.tools)) {
    const title = toolDef(tool)?.name ?? itemDef(tool)?.name ?? tool;
    if (uses > 0) rows.push({ item: tool, name: `${title} (${uses} uses)`, count: 1, useLabel: null, group: "tools", title, sub: `${uses} uses` });
    else if (uses === 0) rows.push({ item: tool, name: `${toolDef(tool)?.name ?? tool} (broken)`, count: 1, useLabel: null, group: "tools", title, sub: "broken" });
  }
  // Anything carried that the table does not know still shows.
  for (const [item, count] of Object.entries(actor.inv)) {
    if (count > 0 && !itemDef(item)) rows.push({ item, name: item, count, useLabel: null, group: "materials", title: item, sub: null });
  }
  return {
    rows,
    water: { clean: actor.water.clean, dirty: actor.water.dirty, cap: waterCap(actor.inv) },
  };
}

export { craftModel } from "./craft-model.ts";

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

// Party strip/sheet models live in ui/party-model.ts (S4-T4);
// re-exported here for existing callers.
export { candidateModel, newcomerModel, partyModel } from "./party-model.ts";
export type { CandidateRow, PartyRow } from "./party-model.ts";

// ---- Message feed ----

export const FEED_CAP = 30;
export const FEED_VISIBLE = 2;

export function pushMessage(feed: string[], text: string): string[] {
  const next = [...feed, text];
  return next.length > FEED_CAP ? next.slice(next.length - FEED_CAP) : next;
}

export function visibleMessages(feed: string[]): string[] {
  return feed.slice(-FEED_VISIBLE);
}

// Journal sheet (Slice 5): the director's narration journal from
// sim state (persisted in the save), newest first, with the
// ephemeral message feed after it. Narration never blocks play;
// it just lands here and in the feed when it arrives/fires.
export function journalModel(state: SimState, feed: string[]): string[] {
  const journal = state.director?.journal ?? [];
  // Rolling story memory (S5-T4) heads the journal: the same
  // capped line the director prompt carries.
  const memory = buildStoryMemory(state).line;
  const entries = [...journal].reverse()
    .map((entry) => `Day ${entry.day} — ${entry.text}`);
  // Narration lands in both the journal and the feed; show it once.
  const journaled = new Set(journal.map((entry) => entry.text));
  const rest = [...feed].reverse().map((line) => stripFeedTag(line))
    .filter((line) => !journaled.has(line));
  return [...(memory ? [`Memory: ${memory}`] : []), ...entries, ...rest];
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
export function eventMessage(event: SimEvent, state?: SimState): string | null {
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
    case "actorDied": {
      const who = state?.actors.find((a) => a.id === event.actor);
      const why = event.cause === "age" ? "worn out" : event.cause === "dark" ? "taken in the dark" : event.cause === "wolf" ? "killed by the wolf" : event.cause === "boar" ? "gored by a boar" : event.cause;
      return who && who !== state?.actors[0]
        ? `${who.name} died (${why}).` : `You died (${why}).`;
    }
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
    case "proposalAnswered":
      return null; // the note beside it says the answer and why
    case "companionLeft":
      return `${event.name} has left the party.`;
    case "rationSet":
      return null;
    case "jobQueued":
      return null;
    case "tookOver":
      return `You are ${event.name} now. The party carries on.`;
    case "actionCompleted":
      return event.action === "drink" ? "You drink." : null;
    // Director narration (Slice 5): shown when it arrives/fires,
    // never blocking. Scheduling/drops/expiry stay off the feed.
    case "narration":
      return event.text;
    case "beatFired":
      return event.narration || null;
    case "beatScheduled":
    case "beatDropped":
    case "beatExpired":
    case "directorCall":
      return null;
    default:
      return null;
  }
}
