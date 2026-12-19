// Branches in the sim (plan.md 8c, P7f-4): the voice walks a path at
// level 3, 6 or 9 (command `branch`). Picks are kept from host to host;
// a rebirth (sim/host-change.ts) earns one change. The numbers and the
// effects live in rules/branches.ts, and each effect is read where it
// bites (nudge, signs, overshadow, hive, echoes, infection). No RNG.
import { BRANCH_LEVELS, pick, pickRefusal } from "../rules/branches.ts";
import type { Branch } from "../rules/branches.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

const NAME: Readonly<Record<Branch, string>> = {
  whisperer: "the Whisperer", puppeteer: "the Puppeteer", scholar: "the Scholar", chorus: "the Chorus",
};

// Returns a reject reason, or null when the path was taken.
export function applyBranch(state: SimState, tier: number, branch: Branch, events: SimEvent[]): string | null {
  const parasite = state.parasite;
  const why = pickRefusal(parasite.branches, parasite.level, tier, branch);
  if (why) return why;
  const changed = (parasite.branches.picks[tier] ?? null) !== null;
  pick(parasite.branches, tier, branch);
  const host = state.actors[0];
  if (host) {
    events.push({ type: "note", actor: host.id, text: changed
      ? `The voice turns from its old path and walks ${NAME[branch]}'s instead (level ${BRANCH_LEVELS[tier]}).`
      : `The voice settles into ${NAME[branch]}'s path (level ${BRANCH_LEVELS[tier]}).` });
  }
  return null;
}
