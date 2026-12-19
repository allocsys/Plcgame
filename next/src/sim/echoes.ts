// Echoes in the sim (plan.md 8c, P7f-1): the voice moves into a new host
// and he wakes with a dim share of the old host's skills. One line says
// the biggest one, as a sudden hunch. Numbers live in rules/echoes.ts.
// No RNG here.
import { effectsOf } from "../rules/branches.ts";
import { echoes } from "../rules/echoes.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Lifts `to`'s skills from `from`'s. `from` is the host the voice just
// left (dead, expelled or overthrown). Returns the skills that rose.
export function applyEchoes(
  state: SimState, from: ActorState, to: ActorState, handOver: boolean, events: SimEvent[],
): string[] {
  const scale = effectsOf(state.parasite.branches, state.parasite.level).echo;
  const lifts = echoes(from.skillXp, to.skillXp, state.parasite.level, handOver, scale);
  for (const lift of lifts) to.skillXp[lift.skill] = lift.xp;
  const best = lifts[0];
  if (best) {
    events.push({ type: "note", actor: to.id,
      text: `A memory that is not his own stirs: he knows more of ${best.skill} than he should.` });
  }
  return lifts.map((l) => l.skill);
}
