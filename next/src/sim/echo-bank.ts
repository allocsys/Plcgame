// The voice banks what its host learns (ECHOES-1): once a game hour it
// counts the xp the current host gained in each echo domain since the last
// count and banks a share (rules/echo-bank.ts). A new host is counted from
// his own skills at that moment, so what an echo lifted on arrival (or what
// the previous host had) is never banked twice. Skipped while the voice is
// adrift or the host is dead. No RNG: same state, same bank.

import { ECHO_DOMAINS, bankGain } from "../rules/echo-bank.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { hostOf } from "./colony-roster.ts";
import { foldEchoFood } from "./echo-use.ts";
import type { SimState } from "./state.ts";

export function updateEchoBank(state: SimState): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = hostOf(state); // hostId authoritative, not actors[0]
  if (!host || host.dead || state.parasite.adrift) return;
  const echo = state.parasite.echo;
  if (echo.host !== host.id) {
    echo.host = host.id;
    echo.since = state.step;
    echo.seen = {};
    for (const domain of ECHO_DOMAINS) echo.seen[domain] = host.skillXp[domain] ?? 0;
    return;
  }
  for (const domain of ECHO_DOMAINS) {
    const now = host.skillXp[domain] ?? 0;
    const delta = now - (echo.seen[domain] ?? 0);
    echo.seen[domain] = now;
    const gain = bankGain(echo.skills[domain] ?? 0, delta);
    if (gain > 0) echo.skills[domain] = (echo.skills[domain] ?? 0) + gain;
  }
  foldEchoFood(state, host); // and what he learned about food (ECHOES-2)
}
