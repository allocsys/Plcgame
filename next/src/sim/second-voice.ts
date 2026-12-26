// The rival in new play (plan.md RW-8): from the second host on, a
// second daimon takes one of the companions unseen. Two clues make it
// known; then the player asks, and either holds the rite at the well
// or feeds it to the daimon. No RNG. The old nudge contests stay in
// sim/rival.ts.
import { FRIEND_BOND, HOLD_MAX, RITE_FOOD, RITE_REACH, TALK_RANGE } from "../rules/daimon.ts";
import { isInfected } from "../rules/infection.ts";
import { FOOD } from "../rules/items.ts";
import { XP_AT } from "../rules/parasite.ts";
import { DRIVEN_MAX, type RivalAction, type RivalAgenda } from "../rules/rival.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { daimonOf } from "./daimon-state.ts";
import { dropBeside } from "./drop.ts";
import type { SimEvent } from "./events.ts";
import { hardness } from "./hardness.ts";
import { bestFood, removeItem } from "./inventory.ts";
import { earnXp } from "./parasite.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

export const CLUES_TO_KNOW = 2;
export const ZEALOT_LOSS = 4; // bond a day
export const ZEALOT_FLOOR = 10;
export const FEED_HOLD = 25;
const DRIVES_TO_END = 2;
const UNEASE_RANGE = 3;

const say = (state: SimState, events: SimEvent[], text: string): void => {
  const hero = state.actors[0];
  if (hero) events.push({ type: "note", actor: hero.id, text });
};

const near = (a: { x: number; y: number }, b: { x: number; y: number }, range: number): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) <= range;

const well = (state: SimState): EntityState | undefined =>
  state.entities.find((e) => e.kind === "site" && e.species === "well");

const hostOf = (state: SimState): ActorState | undefined =>
  companionsOf(state).find((a) => a.id === state.parasite.rival.host);

function clue(state: SimState, events: SimEvent[], text: string): void {
  const rival = state.parasite.rival;
  say(state, events, text);
  rival.clues = (rival.clues ?? 0) + 1;
  if (rival.clues >= CLUES_TO_KNOW) rival.known = true;
}

// A hoarder moves one thing to eat from a chest to a pile by the well.
function hoard(state: SimState): void {
  const to = well(state);
  const chest = state.entities.find((e) => e.kind === "chest" &&
    e.stored.some((s) => s.count > 0 && FOOD.includes(s.item)));
  if (!to || !chest) return;
  const stack = chest.stored.find((s) => s.count > 0 && FOOD.includes(s.item))!;
  const spot = { x: to.x, y: to.y } as ActorState;
  if (!dropBeside(state, spot, stack.item, 1, [{ count: 1, stockedStep: stack.stockedStep }])) return;
  stack.count -= 1;
  chest.stored = chest.stored.filter((s) => s.count > 0);
}

// A zealot talks the others round against the player.
function preach(state: SimState, host: ActorState): void {
  for (const mate of companionsOf(state)) {
    if (mate === host || mate.rel.bond <= ZEALOT_FLOOR) continue;
    mate.rel.bond = Math.max(ZEALOT_FLOOR, mate.rel.bond - ZEALOT_LOSS);
  }
}

export function updateSecondVoice(state: SimState, events: SimEvent[]): void {
  const rival = state.parasite.rival;
  const hero = state.actors[0];
  if (state.step % 20 !== 0 || rival.gone || rival.declined || !hero || hero.dead || state.parasite.adrift) return;
  if (state.parasite.hosts < 2) return;
  const day = dayAtStep(state.step);
  let host = hostOf(state);
  if (!host) {
    host = companionsOf(state).find((a) => !rival.driven.includes(a.id) && !isInfected(a.mind.infection));
    if (!host) return;
    const agenda: RivalAgenda = rival.agenda ?? ((state.seed + state.parasite.hosts) % 2 ? "hoarder" : "zealot");
    Object.assign(rival, { on: true, host: host.id, agenda, known: false, asked: false, clues: 0, deedDay: day });
    delete rival.clueDay;
    delete rival.uneaseDay;
    return; // it arrives unseen
  }
  if (rival.deedDay !== day) {
    rival.deedDay = day;
    if (rival.agenda === "hoarder") hoard(state);
    else preach(state, host);
  }
  if (rival.asked) return;
  if (isNightAtStep(state.step) && rival.clueDay !== day) {
    rival.clueDay = day;
    clue(state, events, `Out by the well, in the dark, you hear ${host.name} muttering.`);
  }
  if (rival.uneaseDay !== day && near(hero, host, UNEASE_RANGE)) {
    rival.uneaseDay = day;
    clue(state, events, `"Not too close. Something else looks out of ${host.name}."`);
  }
}

function leave(state: SimState): void {
  const rival = state.parasite.rival;
  if (rival.host !== null) rival.driven = [...rival.driven, rival.host].slice(-DRIVEN_MAX);
  rival.host = null;
  rival.known = false;
}

function riteBlock(state: SimState, hero: ActorState, host: ActorState): string | null {
  const at = well(state);
  if (!at || !near(hero, at, RITE_REACH) || !near(host, at, RITE_REACH + 1)) return "stand by the well together";
  if (host.rel.bond < FRIEND_BOND) return `${host.name} does not trust you enough`;
  const pack = { ...hero, inv: { ...hero.inv }, stacks: hero.stacks.map((s) => ({ ...s })) };
  for (let n = 0; n < RITE_FOOD; n++) {
    const food = bestFood(pack);
    if (!food) return `you need ${RITE_FOOD} food to give`;
    removeItem(pack, food, 1, [], false);
  }
  return null;
}

// The player's answers, from the talk menu. Returns a refusal, or null.
export function answerSecondVoice(state: SimState, action: RivalAction, events: SimEvent[]): string | null {
  const rival = state.parasite.rival;
  const hero = state.actors[0];
  const host = hostOf(state);
  if (!hero || hero.dead || !host || rival.gone || !rival.known) return "there is no other voice you know of";
  if (!near(hero, host, TALK_RANGE)) return "come closer";
  if (action === "ask") {
    rival.asked = true;
    say(state, events, rival.agenda === "hoarder"
      ? `${host.name}: "It says we will starve. I have been hiding food by the well."`
      : `${host.name}: "It says you are not to be trusted. I have told the others."`);
    return null;
  }
  if (!rival.asked) return "find out what is wrong first";
  if (action === "rite") {
    const why = riteBlock(state, hero, host);
    if (why) return why;
    for (let n = 0; n < RITE_FOOD; n++) removeItem(hero, bestFood(hero)!, 1, events, false);
    leave(state);
    rival.gone = rival.driven.length >= DRIVES_TO_END;
    say(state, events, rival.gone ? "The other voice goes into the well, and stays there."
      : "The other voice tears loose and is gone from sight. It is weaker now.");
    return null;
  }
  if (action !== "feed") return "there is no such answer";
  leave(state);
  rival.gone = true;
  const daimon = daimonOf(state);
  daimon.hold = Math.min(HOLD_MAX, daimon.hold + FEED_HOLD * hardness(state, hero));
  const next = XP_AT[state.parasite.level];
  if (next !== undefined) earnXp(state, next - state.parasite.xp, events);
  say(state, events, "\"Mine.\" Your daimon swallows the other whole, and grows.");
  return null;
}
