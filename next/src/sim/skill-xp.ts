// Skill xp earned outside the action table's own `trains` (todo #17): a
// skill that can only be trained by doing something its own level makes
// unlikely is a chicken-and-egg trap (fighting needs fights, but a hero
// without it always flees). These side doors break the loops.
import type { SkillName } from "../rules/actions.ts";
import { skillLevelFromXp } from "../rules/actions.ts";
import type { SimEvent } from "./events.ts";
import { grantMood } from "./mood.ts";
import type { ActorState, SimState } from "./state.ts";

export function trainSkill(
  state: SimState, actor: ActorState, skill: SkillName, xp: number, events: SimEvent[],
): void {
  const before = skillLevelFromXp(actor.skillXp[skill]);
  actor.skillXp[skill] = (actor.skillXp[skill] ?? 0) + xp;
  if (skillLevelFromXp(actor.skillXp[skill]) > before) {
    grantMood(state, actor, "inspired", events);
  }
}
