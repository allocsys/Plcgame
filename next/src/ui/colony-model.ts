// Colony model (colony-plan.md §3/§6): pure state -> person cards
// and selection inspector. No DOM; app/colony.ts renders it. C-3:
// inspector verbs are pinned orders (sim/colony.ts pinColonyOrder),
// host included -- colonists pull pinned rows in the shared loop.
// Queue clearing still rides the old command (companions only).
import { moodBand } from "../rules/bonds.ts";
import { actionsFor } from "../rules/entities.ts";
import { LOW } from "../rules/needs.ts";
import { nightPresetOf, rosterPhase } from "../sim/colony-night.ts";
import { taskLabel } from "../sim/party-ai.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { actorColour } from "./party-model.ts";
import {
  hostModel, isHost, residueChip, signChip,
} from "./colony-host-model.ts";
import { gateOpen } from "./colony-defence-model.ts";
import { FRIEND_BOND } from "../rules/daimon.ts";
import { itemDef } from "../rules/items.ts";
import { PERK_INFO, perkOffer } from "../rules/levels.ts";
import { POT_INGREDIENTS, POT_SIZE, potDish } from "../rules/pot.ts";
import { CHEST_SLOTS, chestCounts, chestSlotsUsed, inReach } from "../sim/chest.ts";
import type { Command } from "../sim/commands.ts";
import { riteReason } from "../sim/daimon-wants.ts";
import { potReady } from "../sim/pot.ts";
import { actIcon } from "./colony-tasks-model.ts";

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
  // C-4 host state, host card only: takeover / offer / signs.
  taken: boolean; offer: boolean; signs: string | null;
  // Former host still carrying the voice's residue: "◉ 8".
  residue: string | null;
  // C-5: on watch right now (roster phase watch, awake).
  watch: boolean;
}

export function personCards(state: SimState): PersonCard[] {
  const host = hostModel(state);
  return state.actors
    .filter((a) => !a.dead && a.fate !== "deserted")
    .slice(0, COLONY_CAP)
    .map((a) => {
      const mine = isHost(state, a.id);
      const watch = !a.asleep && rosterPhase(state, a) === "watch";
      return {
        id: a.id, name: a.name, colour: actorColour(a),
        glyph: mine && host?.slip ? "◉" : watch ? "👁" : statusGlyph(a),
        mood: moodBand(a.mood).kind,
        host: mine, warning: worstNeed(a) < LOW,
        doing: mine && host?.slip ? host.slip.label
          : watch ? `on watch — ${doingOf(a)}` : doingOf(a),
        taken: mine && !!host?.slip, offer: mine && !!host?.offer,
        signs: mine ? signChip(host) : null,
        residue: residueChip(a, state.step)?.label ?? null, watch,
      };
    });
}

export interface InspectorVerb {
  id: string; label: string; // short: icon + a word or two, no "Pin:"
  icon: string; detail?: string; // detail = aria/title long form
  // pin = pinColonyOrder row; clearQueue = old command, companions
  // only; command = a direct sim command (C-7: panel verbs moved here).
  route: "pin" | "clearQueue" | "command";
  action?: string; target?: number; command?: Command;
}

// Short verb words by act; full label rides in detail.
const SHORT_VERB: Record<string, string> = {
  chop: "Chop", forage: "Forage", fish: "Fish", hunt: "Hunt",
  gather: "Stones", dig: "Dig clay", drink: "Drink", fill: "Fill",
  fire: "Light", stoke: "Stoke", cook: "Cook", boil: "Boil",
  checktrap: "Check trap", feeddog: "Feed", dogstay: "Stay",
  dogfollow: "Follow", sleep: "Sleep", hut: "Upgrade hut",
  expand: "Expand", insulate: "Insulate", collect: "Collect",
  dry: "Dry fish", stash: "Stash", retrieve: "Fetch", climb: "Climb",
  harvest: "Harvest", plant: "Plant", closegate: "Shut gate",
};
export const shortVerb = (act: string, label: string): string =>
  SHORT_VERB[act] ?? label;

// Acts jobForAct cannot pull (no ACT_KINDS entry, no actionDef):
// pinning them would only ever glyph "!", so no verb is offered.
const UNPINNABLE = new Set(["enlarge", "inspect", "launch", "raft"]);
export const pinnable = (act: string): boolean => !UNPINNABLE.has(act);

export interface NeedChip {
  icon: string; label: string; value: number; low: boolean;
}

export interface Inspector {
  title: string; subtitle: string; lines: string[];
  chips: NeedChip[]; // person: 4 needs, icon + number
  pills: string[]; // carry/queue/stance, thing state: one wrap row
  verbs: InspectorVerb[]; gap: string | null;
}

const PERSON_VERBS: [string, string][] = [
  ["chop", "Chop"], ["forage", "Forage"], ["fish", "Fish"],
  ["hunt", "Hunt"], ["gather", "Stones"],
];
const NEED_CHIPS: [keyof ActorState["needs"], string][] = [
  ["hunger", "🍞"], ["thirst", "💧"], ["warmth", "🔥"], ["energy", "☾"],
];

// C-7: verbs the deleted talk/daimon/perk panels owned, now on
// the person inspector. Talk's delegate/stance/propose/dismiss/
// counter already live in the party sheet; these had no other home.
function panelVerbs(state: SimState, a: ActorState, host: boolean): InspectorVerb[] {
  const cmd = (id: string, icon: string, label: string,
    command: Command, detail?: string): InspectorVerb =>
    ({ id, icon, label, detail, route: "command", command });
  const verbs: InspectorVerb[] = [];
  if (host) {
    for (const perk of perkOffer(a.growth) ?? []) {
      verbs.push(cmd(`perk-${perk}`, "✨", PERK_INFO[perk].name,
        { kind: "perk", actor: a.id, perk },
        `Perk: ${PERK_INFO[perk].name} — ${PERK_INFO[perk].info}`));
    }
    if (!state.daimon?.slip && !state.daimon?.offer &&
        riteReason(state, a) === null) {
      verbs.push(cmd("rite", "🪣", "Rite · 2🍞",
        { kind: "rite", actor: a.id }, "Rite at the well (2 food)"));
    }
    return verbs;
  }
  const hero = state.actors[0];
  const told = !!state.daimon?.seen?.[a.id]?.told;
  if (hero && !told && a.rel.bond >= FRIEND_BOND) {
    verbs.push(cmd("tell-voice", "👁", "Tell voice",
      { kind: "answerDaimon", actor: hero.id, answer: "truth", to: a.id },
      "Tell them about the voice"));
  }
  const rival = state.parasite.rival;
  if (rival.host === a.id && !rival.gone && rival.known) {
    if (!rival.asked) verbs.push(cmd("rival-ask", "❓", "Ask",
      { kind: "rival", action: "ask" }, "Ask what's wrong"));
    else {
      verbs.push(cmd("rival-rite", "🪣", "Rite · 2🍞",
        { kind: "rival", action: "rite" }, "Rite at the well (2 food)"));
      verbs.push(cmd("rival-feed", "🟣", "Let it take",
        { kind: "rival", action: "feed" }, "Let your daimon take it"));
    }
  }
  if (state.parasite.purger.hunter === a.id) {
    verbs.push(cmd("purger-reassure", "💬", "Reassure",
      { kind: "purger", action: "reassure" }, "Say you are fine"));
    verbs.push(cmd("purger-cloud", "🌫", "Make forget",
      { kind: "purger", action: "cloud" },
      "Let your daimon make them forget"));
  }
  return verbs;
}

export function personInspector(state: SimState, id: number): Inspector | null {
  const a = state.actors.find((x) => x.id === id);
  if (!a) return null;
  const host = isHost(state, a.id);
  const queue = a.queue.map((j) =>
    j.kind === "rest" ? "rest" : j.kind === "go" ? "walk" : taskLabel(j.action));
  const residue = residueChip(a, state.step);
  const carry = Object.entries(a.inv).filter(([, n]) => n > 0)
    .map(([k, n]) => `${itemDef(k)?.name ?? k} ×${n}`);
  const inCap = state.actors.filter(
    (x) => !x.dead && x.fate !== "deserted").slice(0, COLONY_CAP)
    .some((x) => x.id === a.id);
  const verbs: InspectorVerb[] = !inCap || a.dead ? [] : [
    ...PERSON_VERBS.map(([action, label]): InspectorVerb =>
      ({ id: `pin-${action}`, icon: actIcon(action), label,
        detail: `${label} — pinned order for ${a.name}`,
        route: "pin", action })),
    // Clear queue rides the same verb row, right after the pins.
    ...(a.queue.length && !host
      ? [{ id: "clear", icon: "✕", label: "Clear queue",
          route: "clearQueue" } as InspectorVerb]
      : []),
    ...panelVerbs(state, a, host),
  ];
  return {
    title: host ? `${a.name} ★ host` : a.name,
    subtitle: `${statusGlyph(a)} ${doingOf(a)} · ${moodBand(a.mood).kind}`,
    lines: [],
    chips: NEED_CHIPS.map(([k, icon]) => ({
      icon, label: k, value: Math.round(a.needs[k]),
      low: a.needs[k] < LOW,
    })),
    pills: [
      ...(residue ? [residue.pill] : []),
      `🎒 ${carry.join(" · ") || "empty"}`,
      ...(queue.length ? [`⏳ ${queue.join(", ")}`] : []),
      `stance ${a.stance}`,
      `☾ ${nightPresetOf(state, a.id)} · ${rosterPhase(state, a)}`,
    ],
    verbs,
    gap: !inCap
      ? `Outside the colony cap of ${COLONY_CAP}: pinned orders are never pulled.`
      : host && a.queue.length
        ? "Clear queue rejects the host (companions only); pinned orders still work."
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

// Nearest colonist (host included, cap 6) for a pinned order here.
export function pinAssignee(state: SimState, x: number, y: number): ActorState | null {
  let best: ActorState | null = null;
  let bestDist = Infinity;
  const colonists = state.actors
    .filter((a) => !a.dead && a.fate !== "deserted").slice(0, COLONY_CAP);
  for (const a of colonists) {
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
  // C-5 defence: gate state is presentation the sim already
  // carries (walls record / entity.open); closing it is a pinned
  // order on act "closegate" — Charlie's defence sim owns pulling
  // it, until then the row glyphs "!" and says why.
  const gate = e.kind === "gate" ? gateOpen(state, e) : null;
  const verbs: InspectorVerb[] = assignee ? actions
    .filter((act) => pinnable(act.action))
    .map((act): InspectorVerb => ({
      id: `pin-${act.action}`, icon: actIcon(act.action),
      label: shortVerb(act.action, act.label), detail: act.label,
      route: "pin", action: act.action, target: e.id,
    })) : [];
  // C-7: chest/pot panel verbs. Commands act for the nearest
  // hand and the sim still requires reach, so say so when far.
  const pills: string[] = [];
  if (assignee && e.kind === "chest") {
    const stored = chestCounts(e);
    pills.push(`📦 ${chestSlotsUsed(e)}/${CHEST_SLOTS}`,
      ...(Object.entries(stored).filter(([, n]) => n > 0)
        .map(([item, n]) => `${itemDef(item)?.name ?? item} ×${n}`)));
    for (const [item, n] of Object.entries(stored)) {
      if (n > 0 && itemDef(item)) verbs.push({ id: `take-${item}`,
        icon: "⬆", label: `${itemDef(item)?.name} ×${n}`,
        detail: `Take ${itemDef(item)?.name} ×${n}`, route: "command",
        command: { kind: "chestTake", actor: assignee.id, target: e.id, item } });
    }
    for (const [item, n] of Object.entries(assignee.inv)) {
      if (n > 0 && itemDef(item)) verbs.push({ id: `put-${item}`,
        icon: "⬇", label: `${itemDef(item)?.name} ×${n}`,
        detail: `Store ${itemDef(item)?.name} ×${n} (${assignee.name})`,
        route: "command",
        command: { kind: "chestPut", actor: assignee.id, target: e.id, item } });
    }
    if (!inReach(assignee, e)) pills.push(`⚠ walk up first`);
  }
  if (assignee && e.kind === "cookpot") {
    const held = e.stored[0];
    if (held) {
      pills.push(potReady(state, e)
        ? `🍲 ${itemDef(held.item)?.name ?? held.item} ready`
        : `🍲 ${itemDef(held.item)?.name ?? held.item} cooking`);
      if (potReady(state, e)) verbs.push({ id: "pot-take", icon: "⬆",
        label: itemDef(held.item)?.name ?? held.item,
        detail: `Take ${itemDef(held.item)?.name ?? held.item}`,
        route: "command",
        command: { kind: "potTake", actor: assignee.id, target: e.id } });
    } else {
      const picked: string[] = [];
      for (const item of POT_INGREDIENTS) {
        let left = assignee.inv[item] ?? 0;
        while (left > 0 && picked.length < POT_SIZE) {
          picked.push(item); left -= 1;
        }
      }
      if (picked.length >= POT_SIZE) {
        const dish = potDish(picked);
        verbs.push({ id: "pot-cook", icon: "🍲", label: "Cook",
          detail: `Cook ${picked.map((i) => itemDef(i)?.name ?? i).join(" + ")}` +
            (dish ? ` → ${itemDef(dish.item)?.name ?? dish.item}` : ""),
          route: "command",
          command: { kind: "potCook", actor: assignee.id, target: e.id,
            items: picked } });
      } else pills.push(`🍲 ${picked.length}/${POT_SIZE} ingredients`);
    }
    if (!inReach(assignee, e)) pills.push(`⚠ walk up first`);
  }
  if (gate && assignee) {
    verbs.unshift({ id: "pin-closegate", icon: "🚪", label: "Shut gate",
      detail: "Close the gate",
      route: "pin", action: "closegate", target: e.id });
  }
  return {
    title,
    subtitle: assignee
      ? `✋ nearest hand: ${assignee.name}`
      : "Nobody here to take an order",
    lines: [],
    chips: [],
    pills: [
      ...(e.kind === "campfire" || e.kind === "firepit"
        ? [e.lit ? "🔥 lit" : "○ unlit"]
        : gate !== null
          ? [gate ? "🚪 OPEN — beasts may pass" : "🚪 shut"]
          : e.kind === "wall" ? ["🧱 impassable"] : []),
      ...pills,
    ],
    verbs,
    gap: !assignee
      ? "No living colonist in cap: pinned orders have nobody to pull them."
      : gate
        ? "Close-gate pin is wired; the sim cannot pull \"closegate\" yet (C-5 defence sim)."
        : actions.some((act) => !pinnable(act.action))
          ? `Not pinnable yet: ${actions.filter((act) => !pinnable(act.action))
              .map((act) => act.label).join(", ")} — the sim list cannot pull those acts.`
          : null,
  };
}

export function inspectorFor(state: SimState, sel: ColonySelection): Inspector | null {
  return sel.kind === "person"
    ? personInspector(state, sel.id) : thingInspector(state, sel.id);
}
