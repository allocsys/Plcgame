// Parasite growth (plan.md section 8a). The voice earns xp when a
// nudge lands and fits, when a revelation lands, when a day passes
// with a living, well host, and when a Discovery outcome settles.
// No RNG here, so replays and hashes stay stable. Nothing is earned
// for refused or overridden nudges, and none while he is at his
// limit: the nudge entry points already stop at the refuse band, so
// a thought heard there never reaches these calls.
import { effectsOf } from "../rules/branches.ts";
import { STRAIN_REFUSE, addSuspicion } from "../rules/mind.ts";
import { debtAfterDay, sourAfterDay } from "../rules/debt.ts";
import { fadeDreams } from "../rules/dream-nudge.ts";
import { regenFocus } from "../rules/focus.ts";
import { TONE_CHANGE_SUSPICION, canChangeTone, toneOf, toneQuiet } from "../rules/tone.ts";
import { isCarrier, xpUpkeep } from "../rules/infection.ts";
import type { MindState } from "../rules/mind.ts";
import { WELL_HP_SHARE, XP_DAY, addXp, perksAt } from "../rules/parasite.ts";
import { paceFactor } from "../rules/onboarding.ts";
import { suspicionRate } from "../rules/difficulty.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Full carriers the voice holds: each splits its attention (upkeep).
export function carrierCount(state: SimState): number {
  return state.actors.slice(1).filter((a) => !a.dead && isCarrier(a.mind.infection)).length;
}

// Adds xp for the voice and says so when it gains a level. Nothing
// is earned while there is no living host (dead, or adrift).
export function earnXp(state: SimState, amount: number, events: SimEvent[]): void {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  // Each carrier splits the voice's attention, so xp comes slower.
  const carriers = carrierCount(state);
  if (addXp(parasite, amount * xpUpkeep(carriers)) > 0) {
    events.push({ type: "note", actor: host.id, text: `The voice grows stronger. (level ${parasite.level})` });
  }
}

// Once a game hour the pool refills a little, twice as fast while
// the host sleeps (plan.md 8c). Nothing while there is no living host.
export function updateFocus(state: SimState): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  parasite.focus = regenFocus(parasite.focus, parasite.level, host.asleep);
}

// Suspicion a nudge earns, scaled by the quieter perk. Only gains
// pass through here; decay stays in sim/mind.ts.
export function gainSuspicion(state: SimState, mind: MindState, amount: number): void {
  if (amount > 0) {
    const quiet = perksAt(state.parasite.level).quiet * effectsOf(state.parasite.branches, state.parasite.level).quiet;
    addSuspicion(mind, amount * quiet * toneQuiet(state.parasite.tone) * paceFactor(state.parasite.guided, state.step) * suspicionRate(state.parasite.difficulty));
  }
}

// The player picks the voice's tone (command `tone`). Returns a reject
// reason, or null. The first choice is free; a change needs a level
// milestone passed since the last choice and bumps the host's suspicion.
export function applyTone(state: SimState, tone: unknown, events: SimEvent[]): string | null {
  const parasite = state.parasite;
  const host = state.actors[0];
  const next = toneOf(tone);
  if (!next) return "unknown tone";
  if (!host || host.dead || parasite.adrift) return "the voice has no host";
  if (parasite.tone === next) return "that is already the voice's tone";
  const changing = parasite.tone !== null;
  if (!canChangeTone(parasite.tone, parasite.toneAt, parasite.level)) return "the voice cannot change its tone yet";
  parasite.tone = next;
  parasite.toneAt = parasite.level;
  if (changing) {
    addSuspicion(host.mind, TONE_CHANGE_SUSPICION);
    events.push({ type: "note", actor: host.id, text: "Something about the voice feels different." });
  }
  return null;
}

// A day survived with the host alive and well: at least half his
// health, and his head clear enough to listen. Called at noon.
export function parasiteDaily(state: SimState, host: ActorState, events: SimEvent[]): void {
  state.parasite.dreams = fadeDreams(state.parasite.dreams); // dreams look less odd as days pass
  state.parasite.debt = debtAfterDay(state.parasite.debt); // what he owes fades slowly (P7e-3b)
  state.parasite.sour = sourAfterDay(state.parasite.sour);
  const well = host.needs.hp >= host.needs.maxHp * WELL_HP_SHARE && host.mind.strain < STRAIN_REFUSE;
  if (well) earnXp(state, XP_DAY, events);
}
