// Colony C-5 night defence (colony-plan.md): walls/gate/watch,
// noise, alarm. Sim only; Beta reads colonyDefenceView and the
import { WOOD } from "../rules/fire.ts";
import { tickOfDayAtStep } from "../rules/time-scale.ts";
import { wallKey } from "../rules/terrain.ts";
import { daylightAtStep, isNightAtStep } from "../rules/weather.ts";
import { coverFor } from "./camp.ts";
import { nearLitFire } from "./context.ts";
import { colonyOn, colonists, nightPresetOf, nightWindows, rosterPhase } from "./colony-roster.ts";
import type { SimEvent } from "./events.ts";
import { countOf } from "./inventory.ts";
import { wakeForDanger } from "./sleep.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";
export const NOISE_BY_ACT: Readonly<Record<string, number>> = {
  chop: 3, gather: 2, dig: 2, hunt: 2, make: 3, repair: 3, shelter: 3, hut: 3, expand: 3, insulate: 3, storage: 3, firepit: 3, hearth: 3, lookout: 3,
  garden: 3, bench: 3, kiln: 4, wellhouse: 3, mill: 4, wall: 3, gate: 3, well: 3, forge: 4, chest: 3, cookpot: 3, rack: 3, bed: 3, raft: 3,
  enlarge: 3, launch: 3, fire: 2, cook: 1, boil: 1, salt: 1 };
export const QUIET_ACTS: readonly string[] = ["forage", "fish", "eat", "drink", "fill", "stoke", "treat", "sleep", "wait", "goto", "stash",
  "retrieve", "collect", "dry", "cure", "plant", "harvest", "checktrap", "search", "climb"];
export const noiseOfAct = (act: string): number => NOISE_BY_ACT[act] ?? 0;
export interface NoiseSource {
  kind: "work" | "craft" | "fire"; act: string; noise: number;
  who: { id: number; name: string } | null; x: number; y: number;
}
export interface ColonyNoise {
  total: number; level: "quiet" | "stirring" | "loud";
  sources: NoiseSource[]; threatShare: number; // odds multiplier
}
const CRAFT = new Set(["make", "repair", "forge", "kiln", "mill"]);
export function colonyNoise(state: SimState): ColonyNoise {
  const sources: NoiseSource[] = [];
  if (colonyOn(state)) {
    for (const a of colonists(state)) {
      const act = a.action?.actionId;
      const noise = act ? noiseOfAct(act) : 0;
      if (act && noise > 0) {
        sources.push({
          kind: act === "fire" || act === "cook" || act === "boil" ? "fire" : CRAFT.has(act) ? "craft" : "work",
          act, noise, who: { id: a.id, name: a.name }, x: a.x, y: a.y, });
      }
    }
    const folks = colonists(state);
    for (const e of entitiesOfKind(state, "campfire")) {
      if (!e.lit) continue;
      if (!folks.some((a) => Math.hypot(a.x - e.x, a.y - e.y) <= 12)) continue;
      sources.push({ kind: "fire", act: "campfire", noise: 1, who: null, x: e.x, y: e.y });
    }
  }
  const total = sources.reduce((n, s) => n + s.noise, 0);
  return {
    total, sources, level: total >= 6 ? "loud" : total >= 3 ? "stirring" : "quiet", threatShare: 1 + Math.min(1, total * 0.12), };
}
export const gatesOf = (state: SimState): EntityState[] => entitiesOfKind(state, "gate").slice();
export const wallsOf = (state: SimState): EntityState[] => entitiesOfKind(state, "wall").slice();
export const openGates = (state: SimState): EntityState[] => gatesOf(state).filter((e) => e.open);
export const perimeterShut = (state: SimState): boolean => colonyOn(state) && wallsOf(state).length + gatesOf(state).length >= 4 &&
  openGates(state).length === 0;
export const watchers = (state: SimState): ActorState[] => colonyOn(state)
    ? colonists(state).filter((a) => !a.asleep && rosterPhase(state, a) === "watch") : [];
export const alarmOn = (state: SimState): boolean => colonyOn(state) && (state.colony?.defence?.alarmUntilStep ?? 0) > state.step;
export function defenceShare(state: SimState): number {
  if (!colonyOn(state)) return 1;
  let share = colonyNoise(state).threatShare;
  if (watchers(state).length) share *= 0.55;
  if (perimeterShut(state)) share *= 0.7;
  return share;
}
export function closeGate( state: SimState, gateId?: number, actor?: ActorState,
): boolean {
  if (!colonyOn(state)) return false;
  const gate = openGates(state).find((e) => gateId === undefined || e.id === gateId);
  if (!gate) return false;
  if (actor && Math.hypot(actor.x - gate.x, actor.y - gate.y) > 1.6) return false;
  gate.open = false;
  (state.world.walls ??= {})[wallKey(Math.floor(gate.x), Math.floor(gate.y))] = "gate";
  return true;
}
export function raiseAlarm( state: SimState, events: SimEvent[], why: string,
): boolean {
  if (!colonyOn(state) || !state.colony) return false;
  const fresh = !alarmOn(state);
  state.colony.defence = {
    alarmUntilStep: state.step + 1200, darkHits: state.colony.defence?.darkHits ?? 0, };
  let woke = false;
  for (const a of colonists(state)) {
    if (a.asleep && nightPresetOf(state, a.id) === "threshold") {
      woke = wakeForDanger(state, a.id, events) || woke;
    }
  }
  if (fresh) {
    const watcher = watchers(state)[0];
    // E-1: with no threshold sleeper nobody woke; say so.
    events.push({ type: "note", actor: watcher?.id ?? colonists(state)[0]?.id ?? null,
      text: `Alarm: ${why}. ${woke ? "The early risers are up."
        : "No early riser to wake — set a threshold sleeper."}` });
  }
  return woke;
}
export function campHome(state: SimState): { x: number; y: number } {
  const fires = entitiesOfKind(state, "campfire");
  const fire = fires.find((e) => e.lit) ?? fires[0];
  if (fire) return { x: fire.x, y: fire.y };
  const shelter = entitiesOfKind(state, "shelter")[0];
  if (shelter) return { x: shelter.x, y: shelter.y };
  return { x: state.world.start[0] + 0.5, y: state.world.start[1] + 0.5 };
}
const safeToSleep = (state: SimState, a: ActorState): boolean => nearLitFire(state, a.x, a.y, 3) !== null || coverFor(state, a).hut;
export interface DefenceJob {
  act: string; score: number; reason: string;
  x?: number; y?: number; target?: number;
}
export function defenceJob(state: SimState, actor: ActorState): DefenceJob | null {
  if (!colonyOn(state) || actor.asleep || actor.dead) return null;
  const phase = rosterPhase(state, actor);
  const h = tickOfDayAtStep(state.step);
  const w = nightWindows(state);
  const dawn = h >= w.dawnFrom - 1 || h < 2;
  const gate = openGates(state)
    .sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) - Math.hypot(b.x - actor.x, b.y - actor.y))[0];
  if (gate && (phase === "watch" || dawn || h >= w.duskFrom - 2)) {
    return { act: "goto", score: phase === "watch" || dawn ? 96 : 94, reason: "shut the gate", x: gate.x, y: gate.y, target: gate.id };
  }
  if (phase === "sleep" && !safeToSleep(state, actor)) {
    const home = campHome(state);
    if (Math.hypot(actor.x - home.x, actor.y - home.y) <= 3) {
      if (countOf(actor, "wood") >= WOOD.fire) {
        return { act: "fire", score: 96, reason: "relight the hearth", x: home.x, y: home.y };
      }
      const tree = entitiesOfKind(state, "tree").slice().sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) -
          Math.hypot(b.x - actor.x, b.y - actor.y))[0];
      if (tree) return { act: "chop", score: 96, reason: "firewood before sleep", target: tree.id };
    }
    return { act: "goto", score: 96, reason: "home before dark", x: home.x, y: home.y };
  }
  if (phase === "watch") {
    const beast = entitiesOfKind(state, "predator").find((e) => e.animalMode !== "flee" && Math.hypot(e.x - actor.x, e.y - actor.y) <= 12);
    if (beast) {
      return { act: "goto", score: 97, reason: "on watch, facing the beast", x: beast.x, y: beast.y, target: beast.id };
    }
  }
  if (h >= w.duskFrom - 1) {
    const home = campHome(state);
    if (!safeToSleep(state, actor)) {
      return { act: "goto", score: 93, reason: "in before dark", x: home.x, y: home.y };
    }
    if (phase !== "watch") {
      return { act: "wait", score: 93, reason: "in for the night" };
    }
    if (Math.hypot(actor.x - home.x, actor.y - home.y) > 6) {
      return { act: "goto", score: 88, reason: "on watch, back to camp", x: home.x, y: home.y };
    }
  }
  return null;
}
export function updateDefence(state: SimState, events: SimEvent[]): void {
  if (!colonyOn(state)) return;
  const slip = state.daimon?.slip;
  const takeoverGate = slip?.kind === "gate" && state.step >= slip.start && state.step < slip.until;
  if (!takeoverGate) {
    const h = tickOfDayAtStep(state.step);
    const w = nightWindows(state);
    const dawn = h >= w.dawnFrom - 1 || h < 2;
    for (const gate of openGates(state)) {
      const closer = colonists(state).find((a) => !a.asleep && Math.hypot(a.x - gate.x, a.y - gate.y) <= 1.6 &&
        (rosterPhase(state, a) === "watch" || dawn || h >= w.duskFrom - 2));
      if (closer && closeGate(state, gate.id, closer)) {
        events.push({ type: "note", actor: closer.id, text: `${closer.name} shuts the gate for the night.` });
      }
    }
  }
  const beast = entitiesOfKind(state, "predator").find((e) => e.animalMode !== "flee");
  if (beast && watchers(state).some((a) => Math.hypot(a.x - beast.x, a.y - beast.y) <= 10)) {
    raiseAlarm(state, events, "the watch has seen a predator");
  }
}
export interface ColonyDefenceView {
  colony: boolean; night: boolean; noise: ColonyNoise;
  walls: number; gates: { id: number; x: number; y: number; open: boolean }[];
  perimeterShut: boolean; watchers: { id: number; name: string }[];
  alarm: boolean; defenceShare: number;
  home: { x: number; y: number };
}
export function colonyDefenceView(state: SimState): ColonyDefenceView {
  return {
    colony: colonyOn(state), night: isNightAtStep(state.step) || daylightAtStep(state.step) < 0.35, noise: colonyNoise(state),
    walls: wallsOf(state).length, gates: gatesOf(state).map((e) => ({ id: e.id, x: e.x, y: e.y, open: !!e.open })),
    perimeterShut: perimeterShut(state), watchers: watchers(state).map((a) => ({ id: a.id, name: a.name })), alarm: alarmOn(state),
    defenceShare: defenceShare(state), home: campHome(state), };
}
