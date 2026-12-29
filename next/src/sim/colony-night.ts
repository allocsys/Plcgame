// Colony C-3 alerts (colony-plan.md): explanatory cards derived
// read-only from state; Beta renders, tap jumps camera to x/y.
// Roster/recruitment rules are in colony-roster.ts, re-exported
// here so Beta has one import surface.
import { daylightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { tickOfDayAtStep } from "../rules/time-scale.ts";
import { colonyRows, colonists, stockOf } from "./colony.ts";
import {
  bedPlaces, colonyOn, nightPresetOf, nightWindows, rosterPhase,
} from "./colony-roster.ts";
import { alarmOn, colonyNoise, openGates, watchers } from "./colony-defence.ts";
import type { ActorId, ActorState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";
import { beliefOf } from "../rules/belief.ts";
import { residueOf } from "./host-residue.ts";
import { coverLine, foodCover } from "./stock-forecast.ts";

export * from "./colony-roster.ts";

// ---- Alerts -------------------------------------------------------
// One card per problem, naming who, what job, what's missing
// (plan pillar 4). x/y is where Beta jumps the camera.
export type AlertKind =
  | "blocked" | "low-stock" | "needs" | "no-bed" | "fire" | "night" | "danger"
  | "noise" | "gate" | "alarm" // C-5 defence cards
  | "cover" | "belief" | "residue"; // E-2 mechanics cards
export interface ColonyAlert {
  kind: AlertKind; severity: "warn" | "danger";
  who: { id: ActorId; name: string } | null;
  job: string; missing: string; message: string;
  x: number; y: number;
}
export interface ColonyAlertBoard {
  alerts: ColonyAlert[]; danger: boolean; speedHeld: boolean; night: boolean;
}

// Danger = a predator near the household or a storm overhead;
// the plan holds speed to 1x while it lasts (Beta enforces,
// sim only flags). Read-only.
export function colonyDanger(state: SimState): boolean {
  if (!colonyOn(state)) return false;
  // E-1: the comment always said storm counts; it never did.
  const code = weatherCodeAtStep(state.seed, state.step);
  if (code === "storm" || code === "thunder") return true;
  const folks = colonists(state);
  return entitiesOfKind(state, "predator").some((e) =>
    e.animalMode !== "flee" &&
    folks.some((a) => Math.hypot(a.x - e.x, a.y - e.y) <= 8));
}

const NEED_FLOOR = 25;
export function colonyAlerts(state: SimState): ColonyAlertBoard {
  const night = daylightAtStep(state.step) < 0.35;
  const danger = colonyDanger(state);
  const board: ColonyAlertBoard = {
    alerts: [], danger, speedHeld: danger, night,
  };
  if (!colonyOn(state)) return board;
  const folks = colonists(state);
  const push = (a: ColonyAlert): void => { board.alerts.push(a); };
  const at = (a: ActorState): { x: number; y: number } => ({ x: a.x, y: a.y });
  const who = (a: ActorState): { id: ActorId; name: string } =>
    ({ id: a.id, name: a.name });

  const noise = colonyNoise(state);
  const loudest = [...noise.sources].sort((a, b) => b.noise - a.noise)[0];
  if (danger) {
    const host = folks[0];
    const code = weatherCodeAtStep(state.seed, state.step);
    const storm = code === "storm" || code === "thunder";
    push({ kind: "danger", severity: "danger", who: null,
      job: "keep the fire up", missing: "safety",
      message: (storm ? "A storm is overhead; speed held at 1x."
        : "A predator is near the household; speed held at 1x.") +
        (loudest ? ` The ${loudest.act} noise may have drawn it.` : "") +
        (openGates(state).length ? " The gate stands open." : "") +
        (watchers(state).length ? "" : " Nobody is on watch."),
      ...(host ? at(host) : { x: 0, y: 0 }) });
  }
  // C-5: noise, open gate and alarm explain themselves before dark.
  const h0 = tickOfDayAtStep(state.step);
  const w0 = nightWindows(state);
  if ((night || h0 >= w0.duskFrom - 2) && noise.level === "loud" && loudest) {
    push({ kind: "noise", severity: "warn", who: loudest.who,
      job: loudest.act, missing: "quiet",
      message: `${loudest.who ? `${loudest.who.name}'s ` : "The "}${loudest.act} ` +
        `is loud (noise ${noise.total}); quiet work draws fewer threats.`,
      x: loudest.x, y: loudest.y });
  }
  for (const gate of openGates(state)) {
    if (night || h0 >= w0.duskFrom - 2) {
      push({ kind: "gate", severity: night ? "danger" : "warn", who: null,
        job: "shut the gate", missing: "a shut gate",
        message: "The gate stands open; beasts can walk in.",
        x: gate.x, y: gate.y });
    }
  }
  if (alarmOn(state)) {
    push({ kind: "alarm", severity: "danger", who: null,
      job: "watch", missing: "safety",
      message: folks.some((a) => !a.asleep &&
          nightPresetOf(state, a.id) === "threshold")
        ? "Alarm raised; the early risers are up."
        : "Alarm raised; nobody woke — set a threshold sleeper.",
      ...(folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
  }
  // Blocked rows and low stock, from the C-2 list itself.
  for (const row of colonyRows(state)) {
    if (row.glyph === "!") {
      const pinned = folks.find((a) => a.id === row.pinnedTo);
      push({ kind: "blocked", severity: "warn",
        who: pinned ? who(pinned) : null, job: row.act,
        missing: row.reason,
        message: `${pinned ? `${pinned.name}: ` : ""}${row.act} is blocked — ${row.reason}.`,
        ...(pinned ? at(pinned) : folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
    }
    if (row.stockItem && row.stockTarget) {
      const have = stockOf(state, row.stockItem);
      if (have < row.stockTarget) {
        push({ kind: "low-stock", severity: "warn", who: null,
          job: row.act, missing: `${row.stockTarget - have} ${row.stockItem}`,
          message: `${row.stockItem} is ${have}/${row.stockTarget}; ${row.act} to restock.`,
          ...(folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
      }
    }
  }
  // E-2 days-of-cover: food in packs and stores against the
  // household's daily hunger, explained in the card itself.
  const cover = foodCover(state);
  if (cover.band !== "ok" && cover.heads > 0) {
    push({ kind: "cover", severity: cover.band === "danger" ? "danger" : "warn",
      who: null, job: "forage", missing: "food cover",
      message: `${coverLine(cover)} Forage, fish or hunt before it runs out.`,
      ...(folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
  }
  // E-2 belief/residue: who is convinced, and who still carries
  // the voice's hangover after a leap.
  for (const a of folks) {
    const seen = state.daimon?.seen?.[a.id];
    const belief = beliefOf(seen);
    if (seen && !seen.told && belief.stance === "uncanny") {
      push({ kind: "belief", severity: "warn", who: who(a),
        job: "talk", missing: "an explanation",
        message: `${a.name} believes something uncanny rides the host ` +
          `(uncanny ${belief.uncanny}, mundane ${belief.mundane}). ` +
          `Gossip spreads it; an explanation, or the truth, settles it.`,
        ...at(a) });
    }
    const residue = residueOf(a);
    if (residue) {
      push({ kind: "residue", severity: "warn", who: who(a),
        job: "rest", missing: "time",
        message: `${a.name} still carries the voice's residue ` +
          `(strength ${residue.strength}): souring, talking, and harder ` +
          `for the voice to re-enter until it fades.`,
        ...at(a) });
    }
  }
  // Needs: one card per person, worst need named.
  for (const a of folks) {
    const needs: [string, number, string][] = [
      ["hunger", a.needs.hunger, "food"], ["thirst", a.needs.thirst, "a drink"],
      ["energy", a.needs.energy, "sleep"], ["warmth", a.needs.warmth, "warmth"],
    ];
    const worst = needs.sort((p, q) => p[1] - q[1])[0] as [string, number, string];
    if (a.injury > 0 || worst[1] < NEED_FLOOR) {
      const missing = a.injury > 0 ? "treatment" : worst[2];
      push({ kind: "needs", severity: worst[1] < 10 ? "danger" : "warn",
        who: who(a), job: a.task?.act ?? "rest", missing,
        message: `${a.name} needs ${missing} (${a.injury > 0 ? "hurt" : `${worst[0]} ${Math.round(worst[1])}`}).`,
        ...at(a) });
    }
  }
  // Beds and fire, judged before dark so Beta can warn at dusk.
  const h = tickOfDayAtStep(state.step);
  const w = nightWindows(state);
  if (h >= w.duskFrom - 2) {
    const places = bedPlaces(state);
    if (places < folks.length) {
      const rough = folks[places] as ActorState;
      push({ kind: "no-bed", severity: "warn", who: who(rough),
        job: "bed", missing: `${folks.length - places} bed place(s)`,
        message: `${folks.length} colonists, ${places} bed place(s) — ${rough.name} sleeps rough.`,
        ...at(rough) });
    }
    const lit = entitiesOfKind(state, "campfire").filter((e) => e.lit);
    // Fires burn in parallel: the longest-lived one is the cover,
    // not the sum (E-1: two dying fires read as one fed fire).
    const fuel = lit.reduce((n, e) => Math.max(n, e.fuelSteps), 0);
    const nightSteps = (24 - w.nightFrom) * 750;
    if (!lit.length || fuel < nightSteps) {
      push({ kind: "fire", severity: night ? "danger" : "warn", who: null,
        job: lit.length ? "stoke" : "fire", missing: "firewood",
        message: lit.length
          ? "The fire will not last the night; stoke it before dark."
          : "No lit fire for the night.",
        ...(lit[0] ? { x: lit[0].x, y: lit[0].y }
          : folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
    }
  }
  if (night && folks.length > 1 &&
      !folks.some((a) => !a.asleep && rosterPhase(state, a) === "watch")) {
    push({ kind: "night", severity: "warn", who: null,
      job: "watch", missing: "a watcher",
      message: "Night, and nobody is on watch.",
      ...(folks[0] ? at(folks[0]) : { x: 0, y: 0 }) });
  }
  board.alerts.sort((p, q) =>
    (p.severity === q.severity ? 0 : p.severity === "danger" ? -1 : 1));
  return board;
}

