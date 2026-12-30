// Colony task list (colony-plan.md C-2): work is declared, not
// performed. Rows carry priority and an optional stock target;
// colonists (host included, cap 6) pull the top feasible row in
// the shared decision loop (party-decide.ts). A pinned order is a
// row bound to one person and beats the list for them; the old
// per-person queue still beats both. Refusals are recorded on the
// row with a reason. Deterministic: no rng, no clock.
import { itemDef } from "../rules/items.ts";
import { countOf, rawCount } from "./inventory.ts";
import { jobForAct, type Job } from "./party-ai.ts";
import type {
  ActorId, ActorState, ColonyState, ColonyTask, SimState,
} from "./state.ts";
import { livingParty } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

export const COLONY_CAP = 6;
const REFUSAL_COOLDOWN = 600; // steps before the same person is asked again
const LIST_SCORE = 90; // under queue/pinned 92 and urgent needs, over routine

export { colonists, hostOf, isHost, rosterJob, rosterPhase } from "./colony-roster.ts";
export { alarmOn, closeGate, colonyDefenceView, colonyNoise, defenceJob,
  defenceShare, noiseOfAct, openGates, perimeterShut, raiseAlarm,
  watchers, NOISE_BY_ACT, QUIET_ACTS } from "./colony-defence.ts";
import { colonists, storedCountOf } from "./colony-roster.ts";
import { campHome } from "./colony-defence.ts";
import { daylightAtStep } from "../rules/weather.ts";
export { colonyHostView, feasibleTakeovers } from "./colony-host.ts";

// Host chosen at start (plan §8); they self-serve through the
// same loop as companions from here on.
export function startColony(state: SimState, hostId?: ActorId): ColonyState {
  const host = state.actors.find((a) => a.id === hostId) ?? state.actors[0];
  state.colony = {
    cap: COLONY_CAP, hostId: host?.id ?? 0,
    tasks: [], targets: {}, nextTaskId: 1,
    // Begun, asks already done: the manager/test entry point.
    firstDay: { ask: 4, said: -1, spoke: true, wood: 0, food: 0 },
  };
  return state.colony;
}

function ensure(state: SimState): ColonyState {
  return state.colony;
}

export function addColonyTask(
  state: SimState, act: string, priority: number,
  opts: { item?: string; target?: number; pinnedTo?: ActorId;
    stockItem?: string; stockTarget?: number } = {},
): ColonyTask {
  const colony = ensure(state);
  const row: ColonyTask = {
    id: colony.nextTaskId++, act, priority, claimedBy: null,
    glyph: "…", reason: "waiting", refusals: [], ...opts,
  };
  colony.tasks.push(row);
  return row;
}

// A pinned direct order ("chop this oak"): top priority, one person.
export function pinColonyOrder(
  state: SimState, actor: ActorId, act: string, target?: number,
): ColonyTask {
  return addColonyTask(state, act, 999, { pinnedTo: actor, target });
}

// Stock target: keep `target` of `item` in packs + storage by
// doing `act`; the row reads done and nobody pulls it once met.
// (E-1: stashing to a pit used to hide stock from the list, so
// the row pulled forever and recruitment saw empty stores.)
export function setStockTarget(
  state: SimState, act: string, item: string, target: number, priority = 5,
): ColonyTask {
  const colony = ensure(state);
  colony.targets[item] = target;
  const row = colony.tasks.find((t) => t.stockItem === item && !t.pinnedTo);
  if (row) { row.act = act; row.stockTarget = target; row.priority = priority; return row; }
  return addColonyTask(state, act, priority, { stockItem: item, stockTarget: target });
}

// Packs + pits + chests (shared stored helper, colony-roster).
export const stockOf = (state: SimState, item: string): number =>
  livingParty(state).reduce((n, a) => n + countOf(a, item), 0) +
  storedCountOf(state, item);

const targetMet = (state: SimState, row: ColonyTask): boolean =>
  row.stockItem !== undefined && row.stockTarget !== undefined &&
  stockOf(state, row.stockItem) >= row.stockTarget;

// Why this person says no right now, or null. Needs outscore the
// list anyway; this is the refusal the row can explain.
export function refusalReason(actor: ActorState): string | null {
  if (actor.mood < 25) return "too low in spirits";
  if (actor.needs.energy < 18) return "worn out";
  if (actor.needs.hunger < 20) return "needs food first";
  if (actor.needs.thirst < 20) return "needs a drink first";
  if (actor.injury > 0) return "hurt";
  return null;
}

const refusedRecently = (state: SimState, row: ColonyTask, actor: ActorState): boolean =>
  row.refusals.some((r) => r.actor === actor.id &&
    state.step - r.step < REFUSAL_COOLDOWN);

// Rows in pull order with glyph/reason refreshed (sim data for
// Beta's list UI; probing feasibility is read-only jobForAct).
const sortedTasks = (state: SimState): ColonyTask[] =>
  [...state.colony.tasks].sort((a, b) =>
    b.priority - a.priority || a.id - b.id);

// Why an unpinned row is standing by design (mirrors the pull
// conditions), or null when it should be pulling. E-1: these
// used to read plain "waiting" all night / with a fed fire.
function standbyReason(
  state: SimState, row: ColonyTask,
): { glyph: "…" | "!"; reason: string } | null {
  if (row.pinnedTo !== undefined) return null;
  if (daylightAtStep(state.step) < 0.35 &&
      !["fire", "stoke", "cook", "boil", "eat", "drink"].includes(row.act)) {
    return { glyph: "…", reason: "waits for dawn" };
  }
  const lit = entitiesOfKind(state, "campfire").find((e) => e.lit);
  if (row.act === "fire" && lit) {
    return { glyph: "…", reason: "the fire is already lit" };
  }
  if (row.act === "stoke" && !lit) {
    return { glyph: "!", reason: "no lit fire to stoke" };
  }
  if (row.act === "stoke" && lit && lit.fuelSteps > 6000) {
    return { glyph: "…", reason: "the fire is fed" };
  }
  if (row.act === "cook" &&
      !colonists(state).some((a) => rawCount(a) > 0)) {
    return { glyph: "!", reason: "no raw food to cook" };
  }
  return null;
}

// A claim stands only while the claimant is actually on that
// row's job. Pulled jobs carry the row id (jobForAct may turn
// fire into stoke/goto/chop, so act alone cannot tell); an
// unstamped task (old save) must match act and named target.
// A claimant busy elsewhere leaves the row free (validate-2).
export function claimStands(state: SimState, row: ColonyTask): boolean {
  if (row.claimedBy === null) return false;
  const task = colonists(state).find((a) => a.id === row.claimedBy)?.task;
  if (!task) return false;
  if (task.colonyRow !== undefined) return task.colonyRow === row.id;
  return task.act === row.act &&
    (row.target === undefined || task.target === row.target);
}
// Drop this person's claims (their assignment failed to start).
export function releaseColonyClaim(state: SimState, actor: ActorId): void {
  for (const row of state.colony.tasks) {
    if (row.claimedBy === actor) row.claimedBy = null;
  }
}

export function colonyRows(state: SimState): ColonyTask[] {
  const colony = state.colony;
  const rows = sortedTasks(state);
  const folks = colonists(state);
  for (const row of rows) {
    // A claim not backed by that job is stale, not under way.
    if (row.claimedBy !== null && !claimStands(state, row)) {
      row.claimedBy = null;
    }
    if (targetMet(state, row)) {
      row.glyph = "✓"; row.reason = `${row.stockItem} stock met`;
      continue;
    }
    if (row.claimedBy !== null) {
      row.glyph = "…"; row.reason = "under way";
      continue;
    }
    const standby = standbyReason(state, row);
    if (standby) { row.glyph = standby.glyph; row.reason = standby.reason; continue; }
    const pool = row.pinnedTo === undefined ? folks
      : folks.filter((a) => a.id === row.pinnedTo);
    if (row.pinnedTo !== undefined && !pool.length) {
      const gone = state.actors.find((a) => a.id === row.pinnedTo);
      row.glyph = "!";
      row.reason = gone ? `pinned to ${gone.name}, who is gone`
        : "pinned to someone who is gone";
      continue;
    }
    if (pool.some((a) => !a.asleep && !refusalReason(a) &&
        jobForAct(state, a, row.act, LIST_SCORE, "", row))) {
      row.glyph = "…"; row.reason = "waiting";
      continue;
    }
    row.glyph = "!";
    const awake = pool.filter((a) => !a.asleep);
    if (!awake.length) {
      row.reason = row.pinnedTo === undefined ? "everyone is asleep"
        : `${pool[0]?.name} is asleep`;
    } else {
      const refusing = awake.find((a) => refusalReason(a));
      row.reason = refusing
        ? `${refusing.name}: ${refusalReason(refusing)}`
        : "nobody can do this here";
    }
  }
  return rows;
}

// Task-list commands for Beta's list UI (C-4).
export function removeColonyTask(state: SimState, id: number): boolean {

  const at = state.colony.tasks.findIndex((t) => t.id === id);
  if (at < 0) return false;
  const [row] = state.colony.tasks.splice(at, 1);
  if (row?.stockItem && !state.colony.tasks.some((t) => t.stockItem === row.stockItem)) {
    delete state.colony.targets[row.stockItem];
  }
  return true;
}
export function setColonyPriority(state: SimState, id: number, priority: number): boolean {
  const row = state.colony.tasks.find((t) => t.id === id);
  if (!row || !Number.isFinite(priority)) return false;
  row.priority = priority;
  return true;
}
// Move a row one place in pull order (dir -1 up, +1 down) by
// swapping priorities with its neighbour; equal priorities
// nudge past. False at the ends.
export function reorderColonyTask(state: SimState, id: number, dir: -1 | 1): boolean {
  const rows = colonyRows(state);
  const at = rows.findIndex((t) => t.id === id);
  const other = rows[at + dir];
  if (at < 0 || !other) return false;
  const row = rows[at]!;
  if (row.priority === other.priority) row.priority += dir < 0 ? 1 : -1;
  else [row.priority, other.priority] = [other.priority, row.priority];
  return true;
}

// Save cleaning (sim/save.ts): absent/junk/disabled old saves
// migrate to a fresh colony for the hero (host), keeping any
// list/roster/name a disabled colony had. migratedStep stamps
// a save that was not already colony, so boot can seed/skip asks.
export function cleanColony(value: unknown, hostId: number, actorIds?: number[], step = 0): ColonyState {
  const fresh = (): ColonyState => ({
    cap: COLONY_CAP, hostId, tasks: [], targets: {}, nextTaskId: 1,
    migratedStep: step,
  });
  if (!value || typeof value !== "object") return fresh();
  const c = value as ColonyState & { enabled?: unknown };
  if (!Array.isArray(c.tasks)) return fresh();
  const wasColony = c.enabled !== false; // absent = post-flip save
  delete c.enabled;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  // E-1: junk cap/ids/claims used to survive cleaning (cap 99
  // broke the cap-6 colonist slice; duplicate ids broke remove).
  // Validate-2: the cap is not a setting, it is forced to 6.
  c.cap = COLONY_CAP;
  if (!num(c.hostId) || (actorIds && !actorIds.includes(c.hostId))) c.hostId = hostId;
  c.tasks = c.tasks.filter((t) => t && typeof t.act === "string" && num(t.priority));
  const seenIds = new Set<number>();
  let maxId = 0;
  for (const t of c.tasks) {
    if (!num(t.id) || seenIds.has(t.id)) t.id = ++maxId;
    seenIds.add(t.id);
    maxId = Math.max(maxId, t.id);
    t.refusals = (Array.isArray(t.refusals) ? t.refusals : [])
      .filter((r) => r && num(r.actor) && typeof r.reason === "string" &&
        num(r.step)).slice(-12);
    if (!num(t.claimedBy) || (actorIds && !actorIds.includes(t.claimedBy))) {
      t.claimedBy = null;
    }
    if (t.pinnedTo !== undefined &&
        (!num(t.pinnedTo) || (actorIds && !actorIds.includes(t.pinnedTo)))) {
      delete t.pinnedTo;
    }
    // Stock rows name a real item and a sane whole target, or
    // they are plain rows: an unknown item can never be met
    // and would pull forever (validate-2).
    if (t.stockItem !== undefined &&
        (typeof t.stockItem !== "string" || !itemDef(t.stockItem))) {
      delete t.stockItem;
      delete t.stockTarget;
    }
    if (t.stockTarget !== undefined) {
      if (!num(t.stockTarget) || t.stockTarget < 0 || t.stockItem === undefined) {
        delete t.stockTarget;
      } else t.stockTarget = Math.min(9999, Math.floor(t.stockTarget));
    }
    if (t.target !== undefined && !num(t.target)) delete t.target;
  }
  // One unpinned stock row per item (setStockTarget's shape):
  // duplicates from a junk save would double-pull the same good.
  const stockSeen = new Set<string>();
  c.tasks = c.tasks.filter((t) => {
    if (t.stockItem === undefined || t.pinnedTo !== undefined) return true;
    if (stockSeen.has(t.stockItem)) return false;
    stockSeen.add(t.stockItem);
    return true;
  });
  // Targets are derived from the rows, never trusted as saved:
  // a target with no row (or a row with another number) is a lie
  // the list UI would repeat (validate-2).
  c.targets = {};
  for (const t of c.tasks) {
    if (t.stockItem !== undefined && t.stockTarget !== undefined &&
        t.pinnedTo === undefined) c.targets[t.stockItem] = t.stockTarget;
  }
  if (!num(c.nextTaskId) || c.nextTaskId <= maxId) c.nextTaskId = maxId + 1;
  // C-3 roster: keep only known presets; junk/absent = dusk.
  c.roster = Object.fromEntries(Object.entries(c.roster ?? {})
    .filter(([, v]) => v === "dusk" || v === "watch" || v === "threshold"));
  if (!Object.keys(c.roster).length) delete c.roster;
  // C-5 defence: junk/absent = no alarm, no dark hits yet.
  if (!c.defence || !num(c.defence.alarmUntilStep) || !num(c.defence.darkHits)) {
    delete c.defence;
  }
  // C-6 prep: names/asks/guard junk drops; absent = unstarted.
  if (typeof c.name !== "string" || !c.name.trim()) delete c.name;
  else c.name = c.name.trim().slice(0, 30);
  const fd = c.firstDay;
  if (!fd || !num(fd.ask) || !num(fd.said) || !num(fd.wood) || !num(fd.food)) {
    delete c.firstDay;
  } else fd.spoke = fd.spoke === true;
  if (c.attritionGuard !== true) delete c.attritionGuard;
  // A begun post-flip colony save is a real game (recruitment
  // guard); a migrated/disabled one gets the mark at boot.
  if (wasColony && c.firstDay) c.realGame = true;
  else if (c.realGame !== true) delete c.realGame;
  if (!wasColony) { delete c.attritionGuard; c.migratedStep = step; }
  else if (!num(c.migratedStep)) delete c.migratedStep;
  return c;
}

// The next list job for one colonist, or null. Records refusals
// and claims; pinned rows score as orders, list rows under them.
export function pullColonyJob(state: SimState, actor: ActorState): Job | null {
  if (actor.asleep || actor.dead) return null; // E-1: asleep never pulls
  if (!colonists(state).some((a) => a.id === actor.id)) return null;
  // Sorted rows directly: colonyRows probes every row for every
  // colonist (UI glyphs); a pull only probes for this actor.
  for (const row of sortedTasks(state)) {
    if (row.pinnedTo !== undefined && row.pinnedTo !== actor.id) continue;
    if (targetMet(state, row)) continue;
    if (row.claimedBy !== null && row.claimedBy !== actor.id &&
        claimStands(state, row)) continue;
    if (refusedRecently(state, row, actor)) continue;
    const no = refusalReason(actor);
    if (no) {
      // One entry per person, capped: refusals are an explanation,
      // not a log that grows for the whole save (E-1).
      row.refusals = row.refusals.filter((r) => r.actor !== actor.id);
      row.refusals.push({ actor: actor.id, reason: no, step: state.step });
      row.refusals = row.refusals.slice(-12);
      continue;
    }
    // Standing fire rows are conditional: a lit, fed fire or an
    // empty raw pack means nobody pulls (else goto-fire loops).
    const lit = entitiesOfKind(state, "campfire").find((e) => e.lit);
    // Night list: outdoor work waits for dawn (pinned orders and
    // hearth work still pull); the dark hunts anyone out there.
    if (!row.pinnedTo && daylightAtStep(state.step) < 0.35 &&
        !["fire", "stoke", "cook", "boil", "eat", "drink"].includes(row.act)) continue;
    if (!row.pinnedTo && ((row.act === "fire" && lit) ||
        (row.act === "stoke" && (!lit || lit.fuelSteps > 6000)) ||
        (row.act === "cook" && rawCount(actor) === 0))) continue;
    const pinned = row.pinnedTo === actor.id;
    const job = jobForAct(state, actor, row.act,
      pinned ? 92 : LIST_SCORE,
      pinned ? "as you asked" : "from the task list",
      { target: row.target, item: row.item, ordered: pinned,
        ...(pinned ? {} : { near: campHome(state), range: 14 }) });
    if (!job) { row.glyph = "!"; row.reason = "nobody can do this here"; continue; }
    job.colonyRow = row.id;
    row.claimedBy = actor.id;
    row.glyph = "…"; row.reason = "under way";
    return job;
  }
  return null;
}
