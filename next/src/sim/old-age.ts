// The voice wears its host out (PACE-AGE): once a game hour, a host past his
// seeded span is struck down, through the same death road as any other
// cause (sim/needs.ts reads deathCause "age"). Skipped while the voice is
// adrift or the host is already dead. No RNG.
import { WORN_OUT_NOTE, wornOut } from "../rules/old-age.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { hostOf } from "./colony-roster.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

export function updateOldAge(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = hostOf(state); // hostId authoritative, not actors[0]
  if (!host || host.dead || state.parasite.adrift) return;
  const echo = state.parasite.echo;
  if (echo.host !== host.id) return; // not counted yet (sim/echo-bank.ts runs hourly)
  if (!wornOut(state.seed, host.id, echo.since, state.step)) return;
  host.deathCause = "age";
  host.needs.hp = 0;
  events.push({ type: "note", actor: host.id, text: WORN_OUT_NOTE });
}
