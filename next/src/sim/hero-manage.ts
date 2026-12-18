// The hero as manager (todo #15): left alone, he splits the party's
// work instead of letting everyone pile onto one job. On the manage
// beat he finds the needs nobody is covering (food, wood, water,
// stones, in that order) and delegates each to a free companion.
// His stats set how well: `leading` decides how many hand-outs a
// beat he can juggle (span), and a strong leader (>= 3.5) matches
// the job to each companion's skill where a weak one just hands
// them out in order. Delegation goes through the normal persuasion
// gate, so a resentful companion can still refuse. Deterministic;
// no state of its own (the beat is a step modulus).

import { clamp, leading } from "../rules/bonds.ts";
import { LENDING } from "../rules/companions.ts";
import { waterCap } from "../rules/items.ts";
import type { SimEvent } from "./events.ts";
import { partyCount, partyFood, skillOf } from "./party-decide.ts";
import { applyDelegate } from "./party-orders.ts";
import type { NeedClass } from "./party-split.ts";
import { CLASS_OF, holdersOf } from "./party-split.ts";
import { heroPerson } from "./relations.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf, livingParty } from "./state.ts";

export const MANAGE_BEAT = 100; // steps between hand-outs (5 s)
export const SKILLED_LEADER = 3.5; // leading at which he matches skills

const ACTS: Readonly<Record<NeedClass, readonly string[]>> = {
  food: ["forage", "fish", "hunt"], wood: ["chop"], water: ["fill"], stones: ["gather"],
};

// Classes the party is short of, most pressing first (same
// thresholds as the Work branch in party-decide.ts).
export function shortClasses(state: SimState): NeedClass[] {
  const party = livingParty(state);
  const out: NeedClass[] = [];
  if (partyFood(state) < party.length * 2) out.push("food");
  if (partyCount(state, "wood") < party.length * 4) out.push("wood");
  if (party.some((a) => waterCap(a.inv) > a.water.clean + a.water.dirty)) out.push("water");
  if (partyCount(state, "stones") < 4) out.push("stones");
  return out;
}

// How many hand-outs one beat: leading 1..5.5 maps to 1..3.
export const manageSpan = (lead: number): number => clamp(Math.round(lead) - 1, 1, 3);

// Free to be given work: awake, not guarding, nothing queued or
// ordered, not waiting out a refusal; idle, lending a hand, or on
// a job of a class someone else already holds.
function isFree(state: SimState, c: ActorState): boolean {
  if (c.dead || c.asleep || c.fate === "deserted" || c.stance === "guard") return false;
  if (c.queue.length > 0 || state.step < c.askWaitStep) return false;
  const task = c.task;
  if (!task) return true;
  if (task.ordered) return false;
  if (task.act === "wait" || task.reason === LENDING) return true;
  const cls = CLASS_OF[task.act];
  return cls !== undefined && holdersOf(state, c, cls) > 0;
}

// Hand out work for this beat. Returns how many companions took a job.
export function heroManages(
  state: SimState, _hero: ActorState, events: SimEvent[],
): number {
  const lead = leading(heroPerson(state));
  const span = manageSpan(lead);
  const skilled = lead >= SKILLED_LEADER;
  const crew = companionsOf(state).filter((c) => isFree(state, c));
  let given = 0;
  for (const cls of shortClasses(state)) {
    if (given >= span || !crew.length) break;
    if (holdersOf(state, null, cls) > 0) continue;
    const acts = ACTS[cls];
    const pairs = crew.flatMap((c) => acts.map((act, i) => ({
      c, act, i, skill: skilled ? skillOf(c, act) : 0,
    }))).sort((a, b) => b.skill - a.skill || a.c.id - b.c.id || a.i - b.i);
    for (const { c, act } of pairs) {
      if (state.step < c.askWaitStep) continue; // refused just now
      applyDelegate(state, c, act, {}, events);
      if (c.task?.act === act) {
        crew.splice(crew.indexOf(c), 1);
        given += 1;
        break;
      }
    }
  }
  return given;
}
