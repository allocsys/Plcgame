// Overshadow (plan.md 8c, P7e-2): the voice takes a carrier, or a
// Partner host, and gives him a plain order straight away, with no
// accept or resist. The first order pays focus, adds suspicion and
// starts a short hold; follow-up orders to the same man while the hold
// lasts are free. When it lets go he remembers a blackout gap and pays
// strain. The numbers live in rules/overshadow.ts. No RNG here.
import { spendFocus } from "../rules/focus.ts";
import { effectsOf } from "../rules/branches.ts";
import { HUNT_SIGNS } from "./hunter.ts";
import { isCarrier } from "../rules/infection.ts";
import { daimonOf } from "./daimon-state.ts";
import { witnessBelief } from "./daimon-people.ts";
import { addStrain } from "../rules/mind.ts";
import {
  OVERSHADOW_FOCUS, OVERSHADOW_STEPS, OVERSHADOW_STRAIN, OVERSHADOW_SUSPICION,
  overshadowOrder, overshadowRefusal,
} from "../rules/overshadow.ts";
import type { SimEvent } from "./events.ts";
import { gainSuspicion } from "./parasite.ts";
import type { SimState } from "./state.ts";
import { colonyBegun, companionsOf, findActor } from "./state.ts";

const WATCH_RANGE = 5; // tiles, as for a takeover (plan.md 8)

// In a begun colony a companion who sees it gets a sign about the host.
function witnessed(state: SimState, man: { id: number; x: number; y: number }): void {

  for (const watcher of companionsOf(state)) {
    if (watcher.id === man.id || watcher.dead || watcher.asleep) continue;
    if (Math.hypot(watcher.x - man.x, watcher.y - man.y) > WATCH_RANGE) continue;
    const seen = (daimonOf(state).seen ??= {})[watcher.id] ??= { signs: 0 };
    if (!seen.told && seen.signs < HUNT_SIGNS) { seen.signs += 1; witnessBelief(state, watcher, "uncanny"); }
  }
}

// True while the voice holds this man.
export function holding(state: SimState, who: number): boolean {
  const hold = state.parasite.overshadow;
  return hold !== null && hold.actor === who && state.step < hold.until;
}

// Checks and pays for taking `target` to give him `order`. Returns a
// reject reason, or null when the order may go ahead (the caller then
// applies it as an ordinary direct command).
export function beginOvershadow(
  state: SimState, target: number, order: { kind: string; actor?: unknown }, events: SimEvent[],
): string | null {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return "the voice has no host";
  const man = findActor(state, target);
  if (!man || man.dead) return "there is nobody there";
  if (!overshadowOrder(order.kind) || order.actor !== target) return "the voice can only give him a plain order";
  const hold = parasite.overshadow;
  const already = holding(state, target);
  if (hold && !already && state.step < hold.until) return "the voice already holds someone";
  const refusal = overshadowRefusal({
    carrier: man !== host && isCarrier(man.mind.infection),
    hero: man === host,
    partner: host.mind.path === "partner",
    focus: parasite.focus,
    sinceLast: parasite.lastOvershadow === null ? null : state.step - parasite.lastOvershadow,
    holding: already,
  });
  if (refusal) return refusal;
  if (!already) {
    spendFocus(parasite, OVERSHADOW_FOCUS);
    parasite.lastOvershadow = state.step;
    parasite.overshadow = { actor: target, until: state.step + Math.round(OVERSHADOW_STEPS * effectsOf(parasite.branches, parasite.level).overshadow) };
    if (colonyBegun(state)) witnessed(state, man);
    else gainSuspicion(state, man.mind, OVERSHADOW_SUSPICION);
    events.push({ type: "note", actor: man.id, text: `${man.name} moves like a puppet on strings.` });
  }
  return null;
}

// Per step: when the hold runs out he comes to, remembers a gap and
// pays strain. A hold on someone who died, or with no host, just ends.
export function updateOvershadow(state: SimState, events: SimEvent[]): void {
  const hold = state.parasite.overshadow;
  if (!hold) return;
  const man = findActor(state, hold.actor);
  const host = state.actors[0];
  const gone = !man || man.dead || !host || host.dead || state.parasite.adrift;
  if (!gone && state.step < hold.until) return;
  state.parasite.overshadow = null;
  if (gone) return;
  addStrain(man.mind, OVERSHADOW_STRAIN);
  events.push({ type: "note", actor: man.id,
    text: `${man.name} comes to with a gap in his memory and a pounding head.` });
}
