// Death and takeover (plan.md Companion C6): one place decides what a death
// does to the party. Companions die and stay dead; the hero dying beside a
// living companion hands control to them (promoteNext, fixed actor order);
// game over only when nobody is left on the island. Permadeath is party
// permadeath: each death is permanent, the run locks only when all are dead
// (save/permadeath.js isLocked reads over/escaped, unchanged).
// A party death leaves a grave where they fell (their pack as loot, their
// party-log lines as the journal, a respects lesson — the legacy camp
// machinery, found by walking up to it). A lone hero's death is exactly the
// old game over: no grave here, legacyGame builds that camp for the next
// castaway. Survivors grieve (homesick + the mood losses driver); if the
// hero caused it — an ordered job, or hero-first rations while they starved
// — conduct and grievance say so. The dog stays with whoever leads now.
import Mood from "../character/mood.js";
import Ch from "../character/character.js";
import { dayNum } from "../core/clock.js";
import { GARMENTS, cleanWear } from "../items/clothing.js";
import { cleanTools } from "../items/tools.js";
import { clamp, isInt } from "../core/util.js";
import { actorName, actorView, aliveActors, companionNote, heroOf, promoteNext } from "./actor.js";
import { recordConduct } from "./conduct.js";
import { dogOf, dogPresent } from "./dog.js";
import { partyLogLines, recordParty } from "./party-log.js";

const MAX_CAMPS = 4; // as save/legacy.js; not imported (it would cycle via state)
const lootOf = actor => {
  const gear = [...new Set([...(actor.gear || []),
    ...["body", "head"].map(k => actor.worn?.[k]).filter(Boolean)])]
    .filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
  return { inv: Object.fromEntries(Object.entries(actor.inv || {})
      .filter(([, n]) => isInt(n) && n > 0).map(([k, n]) => [k, clamp(n, 0, 99)])),
    gear, wear: cleanWear(actor.wear, gear), tools: cleanTools(actor) };
};
const bestSkill = actor => Ch.SKILLS.map(k => [k, actor.xp?.[k] || 0]).sort((a, b) => b[1] - a[1])[0][0];

// Was this companion's death the hero's doing? An ordered task they died on,
// or starving/thirsting under hero-first rations while the hero was fed.
export function heroCausedDeath(s, actor, cause, hero) {
  if (!actor || !hero || actor === hero) return false;
  if (actor.task?.ordered) return true;
  if (s.ration !== "heroFirst") return false;
  if (/starved/.test(cause) && (hero.hunger ?? 0) >= 40) return true;
  if (/thirst/.test(cause) && (hero.thirst ?? 0) >= 40) return true;
  return false;
}

function graveFor(s, actor, cause) {
  const journal = partyLogLines(s, 24).filter(l => l.includes(actorName(actor))).slice(-3);
  s.camps = [...(s.camps || []), {
    x: actor.x, y: actor.y, who: actorName(actor), bg: actor.char?.bg || "castaway",
    days: dayNum(s.time), cause, died: s.time,
    journal: journal.length ? journal : [actorName(actor) + " " + cause + " on day " + dayNum(s.time) + "."],
    found: false, party: true, skill: bestSkill(actor), respectsDay: 0,
    loot: lootOf(actor), spoiled: 0
  }].slice(-MAX_CAMPS);
}

// The actor is already at hp 0. Applies grave, grief, conduct, takeover and
// game-over, records party memory, returns log notes. Every note here is
// fully attributed as written (#185): tick must not add its per-companion
// name prefix, or the hero's grief and the cairn line read as the dead
// companion speaking, and survivor lines double-prefix.
export function handleDeath(s, actor, cause, opts = {}) {
  const notes = [], heroBefore = heroOf(s), wasHero = actor === heroBefore;
  const party = Array.isArray(s.actors) && s.actors.length > 1;
  const ordered = !!actor.task?.ordered; // judged before the task is cleared
  actor.hp = 0; actor.deathCause = cause; actor.task = null; actor.order = null; actor.queue = [];
  recordParty(s, "death", actor, actorName(actor) + " " + cause + ".");
  notes.push(wasHero ? "You die: " + cause + "." : actorName(actor) + " dies: " + cause + ".");
  if (party && opts.grave !== false) {
    graveFor(s, actor, cause);
    notes.push("A cairn will mark where " + actorName(actor) + " fell; their pack is with the grave.");
  }
  const survivors = aliveActors(s);
  for (const a of survivors) notes.push(...Mood.grant(actorView(s, a), "homesick")
    .map(n => party && a !== heroBefore ? companionNote(a, n) : n));
  if (party && heroCausedDeath(s, { ...actor, task: ordered ? { ordered: true } : null }, cause, heroBefore)) {
    const targets = survivors.filter(a => a !== heroBefore);
    recordConduct(s, ordered ? "riskyJobCompanion" : "feedSelfFirst", { targets });
    recordParty(s, "conduct", actor, "The party blames " + actorName(heroBefore) + " for " + actorName(actor) + "'s death.");
    notes.push("The party knows whose choices led here. It will not be forgotten.");
  }
  const dog = dogOf(s);
  if (party && dogPresent(s) && dog.state === "tamed")
    notes.push(wasHero && survivors.length
      ? dog.name + " stays with " + actorName(survivors[0]) + ", watching the grave."
      : dog.name + " whines at the grave and will not leave it for a while.");
  if (!survivors.length) {
    s.over = true; s.cause = cause;
    return notes;
  }
  if (wasHero) {
    // Control, the sheet and the strip now read the new hero (actors[0]
    // mirror). Party conduct carries over as the party's memory of being
    // led; promoteNext re-bases the rest's relation on the new leader.
    const next = promoteNext(s);
    if (next) {
      recordParty(s, "takeover", next, actorName(next) + " took over after " + actorName(actor) + " died.");
      notes.push(actorName(next) + " carries on in your place.");
    }
  }
  return notes;
}
