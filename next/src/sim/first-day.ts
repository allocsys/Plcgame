// The first day (plan.md section 9): the kin in the house asks for help
// with one thing at a time, and the daimon stays silent until night.
// Each ask ends when the player has done it, or already had. No RNG.
import { FIRST_ASKS, type FirstAsk, type FirstDay } from "../rules/first-day.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { colonyOn } from "./colony-roster.ts";

export { FIRST_ASKS };
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

export const ASK_LINES: Readonly<Record<FirstAsk, string>> = {
  move: "Come out to me, will you? (Drag the lower left to walk.)",
  chop: "We are short of wood. Fell us some? (Tap a tree.)",
  fire: "The hearth is cold. Get it going? (Tap the hearth.)",
  eat: "Eat something, you look thin. (Open the Bag and use some food.)",
  sleep: "Get some rest, I will keep watch. (Tap yourself, then Sleep.)",
};
export const FIRST_WORDS = "\"You are cold. I could help with that. I am in here with you.\"";

const WALKED = 3; // tiles
const MEAL = 3; // hunger gained in one step

export function startFirstDay(state: SimState): void {
  const hero = state.actors[0];
  if (!hero || !state.newPlay || state.actors.length < 2) return;
  state.firstDay = { ask: 0, said: -1, x: hero.x, y: hero.y, wood: hero.inv.wood ?? 0, hunger: hero.needs.hunger, spoke: false };
}

// The kin who asks, while one is alive.
const asker = (state: SimState): ActorState | undefined => state.actors.slice(1).find((a) => !a.dead);

function done(state: SimState, hero: ActorState, day: FirstDay, ask: FirstAsk): boolean {
  switch (ask) {
    case "move": return Math.hypot(hero.x - day.x, hero.y - day.y) >= WALKED;
    case "chop": return (hero.inv.wood ?? 0) > day.wood;
    case "fire": return state.entities.some((e) => e.kind === "campfire" && e.lit);
    case "eat": return hero.needs.hunger - day.hunger >= MEAL;
    case "sleep": return hero.asleep;
  }
}

// The line to keep on screen, or "" when nothing is being asked.
export function firstDayText(state: SimState): string {
  const day = state.firstDay;
  const ask = day ? FIRST_ASKS[day.ask] : undefined;
  const kin = asker(state);
  return ask && kin ? `${kin.name}: ${ASK_LINES[ask]}` : "";
}

// The daimon has not yet broken its silence.
export const daimonSilent = (state: SimState): boolean => state.firstDay?.spoke === false;

export function updateFirstDay(state: SimState, events: SimEvent[]): void {
  if (colonyOn(state)) return; // colony asks live in colony-start.ts
  const day = state.firstDay;
  const hero = state.actors[0];
  if (!day || !hero || hero.dead) return;
  if (!day.spoke && isNightAtStep(state.step)) {
    day.spoke = true;
    events.push({ type: "note", actor: hero.id, text: FIRST_WORDS });
  }
  const ask = FIRST_ASKS[day.ask];
  if (ask && done(state, hero, day, ask)) {
    day.ask += 1;
    if (ask === "move") day.wood = hero.inv.wood ?? 0;
  }
  day.hunger = hero.needs.hunger;
  const next = FIRST_ASKS[day.ask];
  const kin = asker(state);
  if (next && kin && day.said !== day.ask) {
    day.said = day.ask;
    events.push({ type: "note", actor: kin.id, text: firstDayText(state) });
  }
}
