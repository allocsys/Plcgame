// The barge crossing (plan.md 18): the whole household sails between home
// and the forge village on one roll against the sea odds. A bad crossing
// costs cargo, health and hull and leaves them on the bank they left; it
// never kills and never wrecks the barge. Started by the launch action.

import { raftOdds } from "../rules/escape.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";
import { raftEntity } from "./escape.ts";
import type { SimEvent } from "./events.ts";
import { countOf, removeItem } from "./inventory.ts";
import { grantMood } from "./mood.ts";
import { nextFloat } from "./rng.ts";
import type { SimState } from "./state.ts";
import { livingParty } from "./state.ts";
import { atForge, sail } from "./trip.ts";
import { raftLoad, takeSupplies } from "./voyage.ts";

export const BARGE_DAMAGE = 35;
export const BARGE_HULL_FLOOR = 20; // always fit to limp home
export const RIVER_BONUS = 0.25; // a river is kinder than the open sea
const CARGO = ["ore", "iron", "wood"] as const;

// Chance of getting across right now, with what the packs hold.
export function bargeOdds(state: SimState): { odds: number; supplies: number } {
  const barge = raftEntity(state);
  const boarded = livingParty(state);
  const supplies = raftLoad(boarded).score;
  if (!barge) return { odds: 0, supplies };
  const sea = raftOdds({ weather: weatherCodeAtStep(state.seed, state.step),
    hull: barge.hull, size: barge.size, supplies, boarded: boarded.length });
  return { odds: Math.min(0.95, sea + RIVER_BONUS), supplies };
}

export function crossBarge(state: SimState, events: SimEvent[]): boolean {
  const barge = raftEntity(state);
  const boarded = livingParty(state);
  if (!barge || !boarded.length) return false;
  const load = raftLoad(boarded);
  const weather = weatherCodeAtStep(state.seed, state.step);
  const { odds } = bargeOdds(state);
  takeSupplies(state, { load, boarded }, events);
  const note = (text: string): void => { events.push({ type: "note", actor: null, text }); };
  if (nextFloat(state) < odds) {
    sail(state);
    note(atForge(state)
      ? "The barge ties up below the forge village."
      : "The barge brings the household home.");
    return true;
  }
  barge.hull = Math.max(BARGE_HULL_FLOOR, barge.hull - BARGE_DAMAGE);
  for (const a of boarded) {
    for (const item of CARGO) {
      const lost = Math.ceil(countOf(a, item) / 2);
      if (lost) removeItem(a, item, lost, events, false);
    }
    a.wet = 100;
    a.needs.warmth = Math.max(0, a.needs.warmth - 20);
    if (a.injury < 2) a.injury += 1;
    grantMood(state, a, "sore", events);
    grantMood(state, a, "chilled", events);
  }
  note(`The ${weather} river turns the barge back. Cargo is lost and everyone is soaked.`);
  return false;
}
