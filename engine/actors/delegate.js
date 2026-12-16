// Group delegation (todo #6): a list of jobs shared out across the companions.
// Each job is offered to the best-placed one first (least already lined up,
// then skill, then how well off they are); if they will not take it, the next
// is asked. A second job for the same companion goes into their queue. Every
// offer is the ordinary persuasion roll, so nobody is ordered about for free.
import Ch from "../character/character.js";
import { ACT_SKILL } from "../planning/party.js";
import { actorName, aliveActors } from "./actor.js";
import { makeProposal, persuade } from "./talk.js";

const load = a => (a.queue?.length || 0) + (a.order ? 1 : 0) + (a.task?.ordered ? 1 : 0);
const skill = (a, act) => ACT_SKILL[act] ? Ch.levelOf(a.xp?.[ACT_SKILL[act]]) : 0;
const worst = a => Math.min(a.hunger ?? 80, a.thirst ?? 80, a.warmth ?? 80, a.energy ?? 80);

export const rankFor = (crew, act) => [...crew].sort((a, b) =>
  load(a) - load(b) || skill(b, act) - skill(a, act) || worst(b) - worst(a) || a.id - b.id);

// Returns one entry per job: { act, id, name, result, queued }; id is null when nobody took it.
export function shareOutJobs(s, acts, rng) {
  const crew = aliveActors(s).slice(1);
  return acts.map(act => {
    for (const a of rankFor(crew, act)) {
      const queued = load(a) > 0;
      const result = persuade(s, a, makeProposal("do", { act, queue: queued, risk: act === "hunt" ? 0.45 : 0.2 }), rng);
      if (result.outcome === "accept") return { act, id: a.id, name: actorName(a), result, queued };
    }
    return { act, id: null, name: null, result: null, queued: false };
  });
}
