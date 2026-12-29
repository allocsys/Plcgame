// The daimon's saved state (plan.md section 7).
import {
  FLIGHT_SPEED, FRIEND_BOND, FRIEND_HOLD, FRIEND_PER_DAY, FRIEND_STRAIN, HOLD_FLOOR, HOLD_MAX, HOLD_START,
  type BoostKind, type Daimon, type SparedNeed, type WantKind,
} from "../rules/daimon.ts";
import { addStrain } from "../rules/mind.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { hostOf, isHost } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";

export type { Daimon };

export const daimonOf = (state: SimState): Daimon => (state.daimon ??= { hold: HOLD_START });

// Silent until it first speaks on the colony first day.
export const daimonSilent = (state: SimState): boolean =>
  state.colony.firstDay?.spoke === false;

export const boosted = (state: SimState, actor: ActorState, kind: BoostKind): boolean =>
  isHost(state, actor) &&
  state.daimon?.boost?.kind === kind && state.step < state.daimon.boost.until;

// Flight: the pace the daimon gives his legs, or null for his own.
export const fleetSpeed = (state: SimState, actor: ActorState): number | null =>
  boosted(state, actor, "flight") ? FLIGHT_SPEED : null;

// The takeover of his senses or words that is running now, if any.
export const distortion = (state: SimState): "sly" | "warm" | "rot" | "words" | "landmark" | null => {
  const slip = state.daimon?.slip;
  if (!slip || state.step < slip.start) return null;
  return slip.kind === "sly" || slip.kind === "warm" || slip.kind === "rot" || slip.kind === "words" || slip.kind === "landmark" ? slip.kind : null;
};

// Endure: the need that cannot hurt him for now.
export const sparedNeed = (state: SimState, actor: ActorState): SparedNeed | null => {
  const spare = isHost(state, actor) ? state.daimon?.spare : undefined;
  return spare && state.step < spare.until ? spare.need : null;
};

// A meal or a talk with a trusted friend, at most three times a day.
export function relieve(state: SimState, friend: ActorState): void {
  const hero = hostOf(state);
  const daimon = state.daimon;
  if (!hero || !daimon || friend === hero || friend.rel.bond < FRIEND_BOND) return;
  const day = dayAtStep(state.step);
  if (daimon.friendDay !== day) {
    daimon.friendDay = day;
    daimon.friendCount = 0;
  }
  if ((daimon.friendCount ?? 0) >= FRIEND_PER_DAY) return;
  daimon.friendCount = (daimon.friendCount ?? 0) + 1;
  daimon.hold = Math.max(HOLD_FLOOR, daimon.hold - FRIEND_HOLD);
  addStrain(hero.mind, -FRIEND_STRAIN);
}

// Save backfill: an offer, a boost or a slip does not outlive the session.
export function cleanDaimon(value: unknown): Daimon | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const daimon: Daimon = { hold: Math.min(HOLD_MAX, Math.max(HOLD_FLOOR, num(raw.hold) ?? HOLD_START)) };
  for (const key of ["offerAt", "urgentDay", "refused", "quietUntil", "slipAt", "slept", "seenDay", "friendDay", "friendCount", "wantAt", "spiteUntil", "riteDay"] as const) {
    const n = num(raw[key]);
    if (n !== undefined) daimon[key] = n;
  }
  const spare = raw.spare as { need?: unknown; until?: unknown } | undefined;
  const until = num(spare?.until);
  if (until !== undefined && ["hunger", "thirst", "energy", "warmth"].includes(spare!.need as string)) {
    daimon.spare = { need: spare!.need as SparedNeed, until }; // two game hours is worth keeping
  }
  if (raw.freeOffer === true) daimon.freeOffer = true;
  const want = raw.want as Record<string, unknown> | undefined;
  const due = num(want?.until);
  if (due !== undefined && ["cave", "hoard", "shun", "build"].includes(want!.kind as string)) {
    daimon.want = { kind: want!.kind as WantKind, until: due, ...(want!.broken === true ? { broken: true } : {}) };
    for (const key of ["who", "had"] as const) {
      const n = num(want![key]);
      if (n !== undefined) daimon.want[key] = n;
    }
  }
  if (typeof raw.night === "string") daimon.night = raw.night;
  if (typeof raw.seen === "object" && raw.seen !== null) {
    daimon.seen = {};
    for (const [id, entry] of Object.entries(raw.seen as Record<string, Record<string, unknown>>)) {
      // E-2 belief counters ride along; old saves have none and
      // beliefOf reads their signs as Uncanny (rules/belief.ts).
      const count = (v: unknown): number | undefined => {
        const n = num(v);
        return n === undefined ? undefined : Math.min(12, Math.max(0, Math.floor(n)));
      };
      daimon.seen[id] = {
        signs: Math.max(0, num(entry?.signs) ?? 0),
        ...(entry?.told === true ? { told: true } : {}),
        mundane: count(entry?.mundane) ?? 0,
        uncanny: count(entry?.uncanny) ?? Math.min(12, Math.max(0, num(entry?.signs) ?? 0)),
        ...(num(entry?.gossipDay) !== undefined ? { gossipDay: num(entry?.gossipDay) } : {}),
      };
    }
  }
  return daimon;
}

// A takeover running (or warned) on this actor: the decision
// loop stands down, the daimon's job stands (C-4).
export const takeoverOn = (state: SimState, actor: ActorState): boolean =>
  isHost(state, actor) && state.daimon?.slip !== undefined &&
  state.step < state.daimon.slip.until;
