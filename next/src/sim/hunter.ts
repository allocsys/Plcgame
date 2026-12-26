// The purger in new play (plan.md RW-8). A companion who has seen two
// signs of the daimon and was not told starts to watch, then turns the
// others, then tries to drive it out some night when the host is close.
// Truth, reassurance or the daimon's forgetting end it. No RNG. The old
// hunt over carriers stays in sim/purger.ts.
import { FRIEND_BOND, HOLD_FLOOR, HOLD_MAX, TALK_RANGE } from "../rules/daimon.ts";
import { isInfected } from "../rules/infection.ts";
import { addStrain } from "../rules/mind.ts";
import { XP_AT } from "../rules/parasite.ts";
import type { PurgerAction } from "../rules/purger.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { daimonOf } from "./daimon-state.ts";
import type { SimEvent } from "./events.ts";
import { hardness } from "./hardness.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

export const HUNT_SIGNS = 2; // signs seen before one takes it up
export const READY = 3; // the stage at which he acts
export const PURGE_STRAIN = 30;
export const PURGE_HOLD = 15;
export const PURGE_XP_SHARE = 0.1;
export const TURN_LOSS = 6; // bond the others lose when he talks
export const TURN_FLOOR = 10;
export const REASSURE_BOND = 40;
export const CLOUD_HOLD = 15;
export const REST_DAYS = 3;
const PURGE_RANGE = 3;

const say = (state: SimState, events: SimEvent[], text: string): void => {
  const hero = state.actors[0];
  if (hero) events.push({ type: "note", actor: hero.id, text });
};

const apart = (a: ActorState, b: ActorState): number => Math.hypot(a.x - b.x, a.y - b.y);

const hunterOf = (state: SimState): ActorState | undefined =>
  companionsOf(state).find((a) => a.id === state.parasite.purger.hunter);

// The hunt is over; nobody takes it up again for a while.
function stop(state: SimState): void {
  const purger = state.parasite.purger;
  const seen = purger.hunter === null ? undefined : state.daimon?.seen?.[purger.hunter];
  if (seen) seen.signs = 0;
  purger.hunter = null;
  purger.heat = 0;
  purger.known = false;
  purger.restUntil = state.step;
  purger.restDay = dayAtStep(state.step) + REST_DAYS;
}

function purge(state: SimState, hero: ActorState, hunter: ActorState, events: SimEvent[]): void {
  const hard = hardness(state, hero);
  addStrain(hero.mind, PURGE_STRAIN * hard);
  const daimon = daimonOf(state);
  daimon.hold = Math.max(HOLD_FLOOR, daimon.hold - PURGE_HOLD);
  // The voice loses some of what it learned, never a level.
  const floor = XP_AT[state.parasite.level - 1] ?? 0;
  state.parasite.xp = Math.max(floor, state.parasite.xp * (1 - PURGE_XP_SHARE * hard));
  hunter.rel.bond = Math.max(0, hunter.rel.bond - TURN_LOSS);
  say(state, events, `${hunter.name} holds you down and prays over you until something in your head screams.`);
  stop(state);
}

export function updateHunter(state: SimState, events: SimEvent[]): void {
  const purger = state.parasite.purger;
  const hero = state.actors[0];
  if (state.step % 20 !== 0 || !hero || hero.dead || state.parasite.adrift) return;
  const day = dayAtStep(state.step);
  // A new host is a new story.
  if (purger.hostNo !== state.parasite.hosts) {
    purger.hostNo = state.parasite.hosts;
    purger.hunter = null;
    purger.heat = 0;
    delete purger.restDay;
  }
  const hunter = hunterOf(state);
  if (!hunter) {
    purger.hunter = null;
    purger.heat = 0;
    if (day < (purger.restDay ?? 0)) return;
    const next = companionsOf(state).find((a) => {
      const seen = state.daimon?.seen?.[a.id];
      return !!seen && !seen.told && seen.signs >= HUNT_SIGNS && !isInfected(a.mind.infection);
    });
    if (!next) return;
    purger.hunter = next.id;
    purger.heat = 1;
    purger.known = true;
    purger.huntDay = day;
    say(state, events, `${next.name} has started watching you. Talk to them before this goes further.`);
    return;
  }
  if (state.daimon?.seen?.[hunter.id]?.told) {
    say(state, events, `${hunter.name} knows the truth now, and stops hunting.`);
    stop(state);
    return;
  }
  if (purger.huntDay !== day && purger.heat < READY) {
    purger.huntDay = day;
    purger.heat += 1;
    if (purger.heat === 2) {
      for (const mate of companionsOf(state)) {
        if (mate === hunter || mate.rel.bond <= TURN_FLOOR) continue;
        mate.rel.bond = Math.max(TURN_FLOOR, mate.rel.bond - TURN_LOSS);
      }
      say(state, events, `${hunter.name} has been talking to the others about you.`);
    } else {
      say(state, events, `${hunter.name} is gathering salt and candles. Do not be near them after dark.`);
    }
  }
  if (purger.heat >= READY && isNightAtStep(state.step) && apart(hero, hunter) <= PURGE_RANGE) {
    purge(state, hero, hunter, events);
  }
}

// The player's answers, from the talk menu. Returns a refusal, or null.
export function answerHunter(state: SimState, action: PurgerAction, events: SimEvent[]): string | null {
  const hero = state.actors[0];
  const hunter = hunterOf(state);
  if (!hero || hero.dead || !hunter) return "nobody is hunting you";
  if (apart(hero, hunter) > TALK_RANGE) return "come closer";
  if (action === "reassure") {
    if (hunter.rel.bond < REASSURE_BOND) return `${hunter.name} does not believe you. Earn more trust first`;
    say(state, events, `${hunter.name} wants to believe you, and lets it rest.`);
  } else if (action === "cloud") {
    const daimon = daimonOf(state);
    daimon.hold = Math.min(HOLD_MAX, daimon.hold + CLOUD_HOLD * hardness(state, hero));
    say(state, events, `Your daimon reaches out. ${hunter.name} blinks, and cannot say why they were worried.`);
  } else return "there is no such answer";
  stop(state);
  return null;
}
