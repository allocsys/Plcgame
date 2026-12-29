// What the daimon wants for itself, and the weekly rite that pushes it back
// (plan.md section 7). Doing a want is never forced: letting it lapse is a no.
import { hardness } from "./hardness.ts";
import * as D from "../rules/daimon.ts";
import { addStrain } from "../rules/mind.ts";
import { STEPS_PER_DAY, dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { daimonOf, relieve, type Daimon } from "./daimon-state.ts";
import type { SimEvent } from "./events.ts";
import { bestFood, removeItem } from "./inventory.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import { hostOthers, isHost } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";
import { PLAIN_BUILDS } from "./validate-build.ts";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};
const siteOf = (state: SimState, species: string) =>
  state.entities.find((e) => e.kind === "site" && e.species === species);
const near = (a: { x: number; y: number }, b: { x: number; y: number }, range: number): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) <= range;
const builtCount = (state: SimState): number =>
  state.entities.filter((e) => PLAIN_BUILDS.includes(e.kind)).length;

export function wantText(state: SimState, want: D.Want): string {
  if (want.kind === "cave") return "Go to the cave after dark.";
  if (want.kind === "build") return "Raise something new.";
  if (want.kind === "hoard") return "Keep your food. Share none of it.";
  const who = state.actors.find((a) => a.id === want.who);
  return `Give ${who?.name ?? "them"} nothing.`;
}

// A meal shared by hand: it eases its grip, and may spite a want.
export function shared(state: SimState, friend: ActorState): void {
  const want = state.newPlay ? state.daimon?.want : undefined;
  if (want && (want.kind === "hoard" || (want.kind === "shun" && want.who === friend.id))) want.broken = true;
  relieve(state, friend);
}

function choose(state: SimState): D.Want | null {
  const mates = hostOthers(state);
  const kinds: D.WantKind[] = ["build"];
  if (siteOf(state, "cave")) kinds.push("cave");
  if (mates.length) kinds.push("hoard", "shun");
  const kind = kinds[Math.floor(nextFloat(state) * kinds.length)]!;
  const want: D.Want = { kind, until: state.step + D.WANT_STEPS };
  if (kind === "build") want.had = builtCount(state);
  if (kind === "shun") want.who = mates[Math.floor(nextFloat(state) * mates.length)]!.id;
  return want;
}

function met(state: SimState, hero: ActorState, want: D.Want): boolean {
  if (want.kind === "cave") {
    const cave = siteOf(state, "cave");
    return !!cave && isNightAtStep(state.step) && near(hero, cave, D.WANT_REACH);
  }
  if (want.kind === "build") return builtCount(state) > (want.had ?? 0);
  return state.step >= want.until; // holding back the whole time
}

function scheduleNext(state: SimState, daimon: Daimon): void {
  const { min, spread } = D.WANT_GAP_DAYS;
  const days = min + Math.floor(nextFloat(state) * spread);
  daimon.wantAt = state.step + days * STEPS_PER_DAY;
}

export function updateWants(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const daimon = daimonOf(state);
  const want = daimon.want;
  if (!want) {
    if (state.step % 20 !== 0 || hero.asleep || dayAtStep(state.step) <= D.SAFE_DAYS) return;
    if (state.step < (daimon.wantAt ?? 0)) return;
    const next = choose(state);
    if (!next) return;
    daimon.want = next;
    note(events, hero, `"I want something. ${wantText(state, next)}"`);
    return;
  }
  const done = !want.broken && met(state, hero, want);
  if (!done && !want.broken && state.step < want.until) return;
  delete daimon.want;
  scheduleNext(state, daimon);
  if (done) {
    daimon.hold = Math.min(D.HOLD_MAX, daimon.hold + D.WANT_HOLD * hardness(state, hero));
    daimon.freeOffer = true;
    delete daimon.offerAt; // it pays at once
    earnXp(state, D.WANT_XP, events);
    note(events, hero, "\"Good. Ask, and it is yours.\"");
  } else {
    daimon.spiteUntil = state.step + D.SPITE_STEPS;
    note(events, hero, "\"You will not. I will remember that.\"");
  }
}

export const spiteful = (state: SimState): boolean => state.step < (state.daimon?.spiteUntil ?? 0);

// Why the rite cannot be held here and now, or null.
export function riteReason(state: SimState, hero: ActorState): string | null {
  if (!state.newPlay || !isHost(state, hero)) return "there is no rite for them";
  const well = siteOf(state, "well");
  if (!well || !near(hero, well, D.RITE_REACH)) return "stand by the well";
  const last = state.daimon?.riteDay;
  if (last !== undefined && dayAtStep(state.step) - last < D.RITE_DAYS) return "the well has heard you this week";
  return foodCount(hero) < D.RITE_FOOD ? `you need ${D.RITE_FOOD} food to give` : null;
}

function foodCount(hero: ActorState): number {
  let n = 0;
  const pack = { ...hero, inv: { ...hero.inv }, stacks: hero.stacks.map((s) => ({ ...s })) };
  for (; n < D.RITE_FOOD; n++) {
    const food = bestFood(pack);
    if (!food) break;
    removeItem(pack, food, 1, [], false);
  }
  return n;
}

export function holdRite(state: SimState, hero: ActorState, events: SimEvent[]): string | null {
  const why = riteReason(state, hero);
  if (why) return why;
  for (let n = 0; n < D.RITE_FOOD; n++) removeItem(hero, bestFood(hero)!, 1, events, false);
  const daimon = daimonOf(state);
  daimon.riteDay = dayAtStep(state.step);
  daimon.hold = Math.max(D.HOLD_FLOOR, daimon.hold - D.RITE_HOLD);
  addStrain(hero.mind, D.RITE_STRAIN);
  note(events, hero, "You give the well its food. The voice draws back, hissing.");
  return null;
}
