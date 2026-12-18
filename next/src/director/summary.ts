// Summary builder (plan.md 6.8, S5-T1/T4 groundwork): state ->
// the compact, capped DirectorSummary a director plans from. The
// cap is on the serialized size, so a huge pack, long names or a
// chatty event feed can never bloat a provider prompt: recent
// events drop first, then stock lines, then names shorten.

import { FOOD } from "../rules/items.ts";
import { stageOf } from "../rules/mind.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { WEATHER, seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import type { SimState } from "../sim/state.ts";
import { livingParty } from "../sim/state.ts";
import { buildStoryMemory } from "./memory.ts";
import type { DirectorReason, DirectorSummary } from "./types.ts";

export const SUMMARY_MAX_CHARS = 2200;
export const SUMMARY_MAX_RECENT = 8;
export const SUMMARY_MAX_STOCKS = 12;
const RECENT_LINE_MAX = 120;

export interface SummaryOptions {
  reason: DirectorReason;
  bigEvent?: string;
  recentEvents?: readonly string[];
}

const round = (value: number): number => Math.round(value);

// The host is close to noticing the voice (stage 3 or more) and has not
// settled how he stands toward it: worth asking for his discovery lines.
function discoveryNear(state: SimState): boolean {
  const host = state.actors[0];
  if (!host || host.dead) return false;
  const { path, suspicion } = host.mind;
  return (path === "none" || path === "hostile") && stageOf(suspicion) >= 3;
}

export function buildSummary(state: SimState, options: SummaryOptions): DirectorSummary {
  const weather = weatherCodeAtStep(state.seed, state.step);
  const party = livingParty(state);
  const totals = new Map<string, number>();
  for (const actor of state.actors) {
    if (actor.dead) continue;
    for (const [item, count] of Object.entries(actor.inv)) {
      if (count > 0) totals.set(item, (totals.get(item) ?? 0) + count);
    }
  }
  const stocks: Record<string, number> = {};
  for (const [item, count] of [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, SUMMARY_MAX_STOCKS)) {
    stocks[item] = count;
  }
  const summary: DirectorSummary = {
    version: 1,
    reason: options.reason,
    ...(options.bigEvent ? { bigEvent: options.bigEvent.slice(0, 40) } : {}),
    seed: state.seed,
    day: dayAtStep(state.step),
    step: state.step,
    season: seasonAtStep(state.step),
    weather,
    weatherSign: WEATHER[weather].sign,
    partySize: party.length,
    party: state.actors.slice(0, 6).map((actor) => ({
      name: actor.name.slice(0, 40),
      mood: round(actor.mood),
      hunger: round(actor.needs.hunger),
      thirst: round(actor.needs.thirst),
      warmth: round(actor.needs.warmth),
      energy: round(actor.needs.energy),
      hp: round(actor.needs.hp),
      asleep: actor.asleep,
      dead: actor.dead,
    })),
    stocks,
    foodTotal: FOOD.reduce((sum, item) => sum + (totals.get(item) ?? 0), 0),
    newcomerWaiting: state.newcomer !== null,
    ...(discoveryNear(state) ? { discoveryNear: true as const } : {}),
    dog: state.dog.state,
    fireLit: state.entities.some((entity) => entity.kind === "campfire" && entity.lit),
    shipSightings: state.director?.shipSightings ?? 0,
    recentEvents: (options.recentEvents ?? [])
      .slice(-SUMMARY_MAX_RECENT)
      .map((line) => line.slice(0, RECENT_LINE_MAX)),
    memory: buildStoryMemory(state).line || undefined,
  };
  // Enforce the serialized cap, cheapest information first.
  while (JSON.stringify(summary).length > SUMMARY_MAX_CHARS) {
    if (summary.recentEvents.length) {
      summary.recentEvents.shift();
      continue;
    }
    if (summary.memory && summary.memory.length > 120) {
      summary.memory = summary.memory.slice(0, Math.floor(summary.memory.length / 2));
      continue;
    }
    const stockKeys = Object.keys(summary.stocks);
    if (stockKeys.length > 3) {
      delete summary.stocks[stockKeys[stockKeys.length - 1] as string];
      continue;
    }
    const longName = summary.party.find((member) => member.name.length > 8);
    if (longName) {
      longName.name = longName.name.slice(0, 8);
      continue;
    }
    if (summary.party.length > 1) {
      summary.party.pop();
      continue;
    }
    summary.weatherSign = summary.weatherSign.slice(0, 24);
    break;
  }
  return summary;
}
