// The voice with no one to reach waits in the ground (plan.md section
// 15, "No host found"; RESCUE-3). Replaces the fade ending and the
// nobody-left ending: nothing ends, the world keeps running. It wakes
// in the first living person near a place where daimones surface; if
// nobody lives, a stranger comes to the place after a seeded wait.
// The state is ParasiteState.adrift.dormant, numbers in rules/dormant.ts.
import { generateCandidate } from "../rules/companions.ts";
import {
  SURFACE_SPECIES, WAKE_RANGE, sleepOver, strangerStep,
} from "../rules/dormant.ts";
import { rollDormantYears } from "../rules/era.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { addCompanion, besideSpot, promoteActor } from "./companions.ts";
import { leaveDog } from "./dog-host.ts";
import type { SimEvent } from "./events.ts";
import { enterHost } from "./host-change.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { hostOf } from "./colony-roster.ts";
import { livingParty } from "./state.ts";
import { XP_LEAP } from "../rules/adrift.ts";

// New play does not make the player wait (plan.md section 10): a few
// seconds to read what happened, then a stranger. The years still pass.
export const NEW_PLAY_WAKE_STEPS = 5 * STEP_HZ;

export const isDormant = (state: SimState): boolean => !!state.parasite.adrift?.dormant;

// Places where daimones surface (the village's well, mine and cave; old island saves keep their spring).
export const surfaceSites = (state: SimState): EntityState[] =>
  state.entities.filter((e) => e.kind === "site" && SURFACE_SPECIES.includes(e.species ?? ""));

// The voice goes dormant. One roll, always drawn, fixes when a
// stranger would come. Adrift or not, the window and the dog's lifeboat
// are over.
export function enterDormant(state: SimState, events: SimEvent[]): void {
  const parasite = state.parasite;
  if (parasite.adrift?.dormant) return;
  const sinceStep = state.step;
  parasite.adrift = { sinceStep, dormant: { strangerAt: strangerStep(sinceStep, nextFloat(state)) } };
  leaveDog(state);
  events.push({ type: "note", actor: hostOf(state)?.id ?? null,
    text: "No one is left to take the voice. It sinks into the ground and waits." });
}

// The first living person within reach of a surfacing site, or null.
function visitor(state: SimState, sites: EntityState[]): ActorState | null {
  for (const actor of livingParty(state)) {
    if (sites.some((s) => Math.hypot(actor.x - s.x, actor.y - s.y) <= WAKE_RANGE)) return actor;
  }
  return null;
}

// Wakes into `target`: promoted to the front, a fresh mind with the
// taint's residue, one more host. No roll, no shock.
function wakeInto(state: SimState, target: ActorState, events: SimEvent[]): void {
  const fallen = hostOf(state);
  promoteActor(state, target, events);
  const slept = rollDormantYears(state.seed, state.parasite.hosts);
  if (fallen) enterHost(state, target, fallen, false, events, slept);
  delete state.firstDay; // the first day was the first host's
  state.parasite.adrift = null;
  state.parasite.hosts += 1;
  earnXp(state, XP_LEAP, events);
  events.push({ type: "note", actor: target.id,
    text: `Something stirs in the ground. The voice wakes in ${target.name}.` });
}

// Waking at night with empty hands would be a second death.
function wardTillDawn(state: SimState, actor: ActorState, events: SimEvent[]): void {
  if (!isNightAtStep(state.step)) return;
  let dawn = state.step;
  while (isNightAtStep(dawn)) dawn += STEP_HZ;
  actor.wardedUntilStep = dawn;
  events.push({ type: "note", actor: actor.id, text: "\"I will keep the dark off you until morning.\"" });
}

// Runs every step while dormant (called from sim/adrift.ts).
export function updateDormant(state: SimState, events: SimEvent[]): void {
  const adrift = state.parasite.adrift;
  const dormant = adrift?.dormant;
  if (!adrift || !dormant) return;
  const soon = state.newPlay === true;
  if (soon ? state.step - adrift.sinceStep < NEW_PLAY_WAKE_STEPS : !sleepOver(adrift.sinceStep, state.step)) return;
  const sites = surfaceSites(state);
  const near = soon ? null : visitor(state, sites);
  if (near) { wakeInto(state, near, events); return; }
  const site = sites[0];
  if (!site || (!soon && (livingParty(state).length > 0 || state.step < dormant.strangerAt))) return;
  const candidate = generateCandidate(() => nextFloat(state), state.actors.map((a) => a.name));
  const spot = besideSpot(state, site);
  const stranger = addCompanion(state, candidate, spot.x, spot.y, "follow", events);
  // A full party leaves no room for a stranger: one of them wakes it.
  const next = stranger ?? (soon ? livingParty(state)[0] : undefined);
  if (!next) return;
  wakeInto(state, next, events);
  if (soon) wardTillDawn(state, next, events);
}
