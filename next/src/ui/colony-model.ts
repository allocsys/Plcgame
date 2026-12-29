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
import { hostModel, isHost, signChip } from "./colony-host-model.ts";
import { gateOpen } from "./colony-defence-model.ts";
import { FRIEND_BOND } from "../rules/daimon.ts";
import { itemDef } from "../rules/items.ts";
import { PERK_INFO, perkOffer } from "../rules/levels.ts";
import { POT_INGREDIENTS, POT_SIZE, potDish } from "../rules/pot.ts";
import { CHEST_SLOTS, chestCounts, chestSlotsUsed, inReach } from "../sim/chest.ts";
import type { Command } from "../sim/commands.ts";
import { riteReason } from "../sim/daimon-wants.ts";
import { potReady } from "../sim/pot.ts";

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
        signs: mine ? signChip(host) : null, watch,
      };
    });
}

export interface InspectorVerb {
  id: string; label: string;
  // pin = pinColonyOrder row; clearQueue = old command, companions
  // only; command = a direct sim command (C-7: panel verbs moved here).
  route: "pin" | "clearQueue" | "command";
  action?: string; target?: number; command?: Command;
}

// Acts jobForAct cannot pull (no ACT_KINDS entry, no actionDef):
// pinning them would only ever glyph "!", so no verb is offered.
const UNPINNABLE = new Set(["enlarge", "inspect", "launch", "raft"]);
export const pinnable = (act: string): boolean => !UNPINNABLE.has(act);

export interface Inspector {
  title: string; subtitle: string; lines: string[];
  verbs: InspectorVerb[]; gap: string | null;
}

const PERSON_VERBS: [string, string][] = [
  ["chop", "Chop"], ["forage", "Forage"], ["fish", "Fish"],
  ["hunt", "Hunt"], ["gather", "Gather stones"],
];

// C-7: verbs the deleted talk/daimon/perk panels owned, now on
// the person inspector. Talk's delegate/stance/propose/dismiss/
// counter already live in the party sheet; these had no other home.
function panelVerbs(state: SimState, a: ActorState, host: boolean): InspectorVerb[] {
  const cmd = (id: string, label: string, command: Command): InspectorVerb =>
    ({ id, label, route: "command", command });
  const verbs: InspectorVerb[] = [];
  if (host) {
    for (const perk of perkOffer(a.growth) ?? []) {
      verbs.push(cmd(`perk-${perk}`,
        `Perk: ${PERK_INFO[perk].name} — ${PERK_INFO[perk].info}`,
        { kind: "perk", actor: a.id, perk }));
    }
    if (!state.daimon?.slip && !state.daimon?.offer &&
        riteReason(state, a) === null) {
      verbs.push(cmd("rite", "Rite at the well (2 food)",
        { kind: "rite", actor: a.id }));
    }
    return verbs;
  }
  const hero = state.actors[0];
  const told = !!state.daimon?.seen?.[a.id]?.told;
  if (hero && !told && a.rel.bond >= FRIEND_BOND) {
    verbs.push(cmd("tell-voice", "Tell them about the voice",
      { kind: "answerDaimon", actor: hero.id, answer: "truth", to: a.id }));
  }
  const rival = state.parasite.rival;
  if (rival.host === a.id && !rival.gone && rival.known) {
    if (!rival.asked) verbs.push(cmd("rival-ask", "Ask what's wrong",
      { kind: "rival", action: "ask" }));
    else {
      verbs.push(cmd("rival-rite", "Rite at the well (2 food)",
        { kind: "rival", action: "rite" }));
      verbs.push(cmd("rival-feed", "Let your daimon take it",
        { kind: "rival", action: "feed" }));
    }
  }
  if (state.parasite.purger.hunter === a.id) {
    verbs.push(cmd("purger-reassure", "Say you are fine",
      { kind: "purger", action: "reassure" }));
    verbs.push(cmd("purger-cloud", "Let your daimon make them forget",
      { kind: "purger", action: "cloud" }));
  }
  return verbs;
}

export function personInspector(state: SimState, id: number): Inspector | null {
  const a = state.actors.find((x) => x.id === id);
  if (!a) return null;
  const host = isHost(state, a.id);
  const needs = (["hunger", "thirst", "warmth", "energy"] as const)
    .map((k) => `${k} ${Math.round(a.needs[k])}`).join(" · ");
  const queue = a.queue.map((j) =>
    j.kind === "rest" ? "rest" : j.kind === "go" ? "walk" : taskLabel(j.action));
  const inCap = state.actors.filter(
    (x) => !x.dead && x.fate !== "deserted").slice(0, COLONY_CAP)
    .some((x) => x.id === a.id);
  const verbs: InspectorVerb[] = !inCap || a.dead ? [] : [
    ...PERSON_VERBS.map(([action, label]): InspectorVerb =>
      ({ id: `pin-${action}`, label: `Pin: ${label}`, route: "pin", action })),
    ...(a.queue.length && !host
      ? [{ id: "clear", label: "Clear queue", route: "clearQueue" } as InspectorVerb]
      : []),
    ...panelVerbs(state, a, host),
  ];
  return {
    title: host ? `${a.name} ★ host` : a.name,
    subtitle: `${statusGlyph(a)} ${doingOf(a)} · mood ${moodBand(a.mood).kind}`,
    lines: [
      `Night roster: ${nightPresetOf(state, a.id)} (now: ${rosterPhase(state, a)})`,
      needs,
      queue.length ? `Queued: ${queue.join(", ")}` : "Queue empty",
      `Stance ${a.stance} · carry ${Object.entries(a.inv)
        .filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "nothing"}`,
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
      id: `pin-${act.action}`, label: `Pin: ${act.label}`,
      route: "pin", action: act.action, target: e.id,
    })) : [];
  // C-7: chest/pot panel verbs. Commands act for the nearest
  // hand and the sim still requires reach, so say so when far.
  const extraLines: string[] = [];
  if (assignee && e.kind === "chest") {
    const stored = chestCounts(e);
    extraLines.push(`Chest ${chestSlotsUsed(e)}/${CHEST_SLOTS}: ` +
      (Object.entries(stored).filter(([, n]) => n > 0)
        .map(([item, n]) => `${itemDef(item)?.name ?? item} ×${n}`)
        .join(", ") || "empty"));
    for (const [item, n] of Object.entries(stored)) {
      if (n > 0 && itemDef(item)) verbs.push({ id: `take-${item}`,
        label: `Take ${itemDef(item)?.name} ×${n}`, route: "command",
        command: { kind: "chestTake", actor: assignee.id, target: e.id, item } });
    }
    for (const [item, n] of Object.entries(assignee.inv)) {
      if (n > 0 && itemDef(item)) verbs.push({ id: `put-${item}`,
        label: `Store ${itemDef(item)?.name} ×${n} (${assignee.name})`,
        route: "command",
        command: { kind: "chestPut", actor: assignee.id, target: e.id, item } });
    }
    if (!inReach(assignee, e)) extraLines.push(
      `${assignee.name} must walk up to the chest first.`);
  }
  if (assignee && e.kind === "cookpot") {
    const held = e.stored[0];
    if (held) {
      extraLines.push(potReady(state, e)
        ? `${itemDef(held.item)?.name ?? held.item} is ready.`
        : `${itemDef(held.item)?.name ?? held.item} is cooking.`);
      if (potReady(state, e)) verbs.push({ id: "pot-take",
        label: `Take ${itemDef(held.item)?.name ?? held.item}`,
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
        verbs.push({ id: "pot-cook",
          label: `Cook ${picked.map((i) => itemDef(i)?.name ?? i).join(" + ")}` +
            (dish ? ` → ${itemDef(dish.item)?.name ?? dish.item}` : ""),
          route: "command",
          command: { kind: "potCook", actor: assignee.id, target: e.id,
            items: picked } });
      } else extraLines.push(
        `${assignee.name} carries ${picked.length}/${POT_SIZE} pot ingredients.`);
    }
    if (!inReach(assignee, e)) extraLines.push(
      `${assignee.name} must walk up to the pot first.`);
  }
  if (gate && assignee) {
    verbs.unshift({ id: "pin-closegate", label: "Pin: Close the gate",
      route: "pin", action: "closegate", target: e.id });
  }
  return {
    title,
    subtitle: assignee
      ? `Pin an order — nearest hand: ${assignee.name}`
      : "Nobody here to pin an order on",
    lines: [
      e.kind === "campfire" || e.kind === "firepit"
        ? (e.lit ? "Lit" : "Unlit")
        : gate !== null
          ? (gate ? "OPEN — beasts may pass until someone shuts it."
            : "Shut — people pass, beasts do not.")
          : e.kind === "wall" ? "Nothing walks through it."
          : `At ${Math.floor(e.x)}, ${Math.floor(e.y)}`,
      ...extraLines,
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
