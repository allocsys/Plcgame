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
export const DORMANT_WAKE_STEPS = 5 * STEP_HZ;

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
// taint's residue, one more host. No roll, no shock. A stranger
// who just arrived is not aged by the years slept through.
function wakeInto(
  state: SimState, target: ActorState, events: SimEvent[], newcomer = false,
): void {
  const fallen = hostOf(state);
  promoteActor(state, target, events);
  const slept = rollDormantYears(state.seed, state.parasite.hosts);
  if (fallen) enterHost(state, target, fallen, false, events, slept, newcomer);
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

// Where a stranger surfaces with no surfacing site left: the
// camp (lit fire, else shelter), else where the tale began.
// Dormancy must never be a dead end (validate-2).
function fallbackSpot(state: SimState): { x: number; y: number } {
  const fire = state.entities.find((e) => e.kind === "campfire" && e.lit) ??
    state.entities.find((e) => e.kind === "campfire");
  const shelter = state.entities.find((e) => e.kind === "shelter");
  const at = fire ?? shelter;
  return at ? { x: at.x, y: at.y }
    : { x: state.world.start[0] + 0.5, y: state.world.start[1] + 0.5 };
}

// Runs every step while dormant (called from sim/adrift.ts).
// A living visitor/colonist wakes it first -- one near a
// surfacing site if there is one, else the living person
// nearest a site (validate-2: a stranger used to be spawned
// over the heads of the living household). A stranger comes
// only when nobody lives, at a site or the fallback camp.
export function updateDormant(state: SimState, events: SimEvent[]): void {
  const adrift = state.parasite.adrift;
  const dormant = adrift?.dormant;
  if (!adrift || !dormant) return;
  if (state.step - adrift.sinceStep < DORMANT_WAKE_STEPS) return;
  const sites = surfaceSites(state);
  const living = livingParty(state);
  if (living.length) {
    const nearSite = (a: ActorState): number => sites.length
      ? Math.min(...sites.map((site) => Math.hypot(a.x - site.x, a.y - site.y)))
      : 0;
    const next = visitor(state, sites) ??
      [...living].sort((a, b) => nearSite(a) - nearSite(b) || a.id - b.id)[0] as ActorState;
    wakeInto(state, next, events);
    wardTillDawn(state, next, events);
    return;
  }
  const candidate = generateCandidate(() => nextFloat(state), state.actors.map((a) => a.name));
  const spot = besideSpot(state, sites[0] ?? fallbackSpot(state));
  const stranger = addCompanion(state, candidate, spot.x, spot.y, "follow", events);
  if (!stranger) return; // cap with nobody living cannot happen; stay dormant
  wakeInto(state, stranger, events, true);
  wardTillDawn(state, stranger, events);
}
