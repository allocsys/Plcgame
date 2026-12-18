// Drying, curing, raft and rescue numbers, ported from
// engine/items/food.js + spoilage.js (racks), acts-escape.js
// (salt/cure), engine/items/raft.js, engine/world/ship.js and
// engine/actors/rescue.js (S6-T1 part B). Pure: the sim owns
// entities, rolls and endings; weather/seed facts arrive as
// plain inputs. Durations in old ticks unless named Steps.

import { ADRIFT_CAUSE } from "./adrift.ts";
import { clamp } from "./bonds.ts";
import { FOOD, itemDef } from "./items.ts";
import { seeded } from "./weather.ts";

// ---- Drying racks and salt curing ----
export const DRY_TICKS = 24; // a day on the rack at rate 1
export const SMOKE_TICKS = 8; // beside a fire, three times as fast
export const RACK_BATCH_MAX = 4; // batches hanging on one rack
export const SALT_YIELD = 2; // salt from one seawater boil
export const CURE_PER_SALT = 3; // portions one salt cures
export const cureSaltNeeded = (raw: number): number =>
  raw > 0 ? Math.ceil(raw / CURE_PER_SALT) : 0;

// How fast a hanging batch dries this tick (old tick.js): a fire
// beside the rack smokes it (a firepit half again as fast),
// otherwise the weather's dry rate, doubled by sun on sand,
// capped. Rain and drizzle pause it (dry rate 0).
export function dryRate(opts: {
  weatherDry: number; sunny: boolean; onSand: boolean;
  smokeFire: boolean; firepit: boolean;
}): number {
  if (opts.smokeFire) return (DRY_TICKS / SMOKE_TICKS) * (opts.firepit ? 1.5 : 1);
  return Math.min(2.5, opts.weatherDry * (opts.sunny && opts.onSand ? 2 : 1));
}

// ---- The raft ----
export const RAFT_PARTS = 3; // bench-made parts for a raft of two
export const RAFT_ENLARGE = { raftpart: 2, rope: 1 } as const;
export const RAFT_MEND = { raftpart: 1, rope: 1 } as const;
export const RAFT_CAPACITY: readonly number[] = [0, 2, 3]; // by size
export const raftCapacity = (size: number): number =>
  RAFT_CAPACITY[size === 2 ? 2 : 1] as number;
export const RAFT_SEA: Readonly<Record<string, number>> = {
  calm: 0.5, clear: 0.45, overcast: 0.4, heat: 0.4, cold: 0.35,
  fog: 0.3, drizzle: 0.3, rain: 0.18, storm: 0.05, thunder: 0.05,
};
const RAFT_LOST: Readonly<Record<string, number>> = {
  storm: 0.35, thunder: 0.35, rain: 0.2, drizzle: 0.12, fog: 0.12,
};

// Ready food and clean water in one pack, each capped (the
// voyage takes at most 4 of each, as it always has).
export function packSupplies(
  inv: Readonly<Record<string, number>>, cleanWater: number, cap = 4,
): { food: number; water: number } {
  const food = FOOD.filter((k) => !itemDef(k)?.eat?.cooksTo)
    .reduce((n, k) => n + Math.max(0, inv[k] ?? 0), 0);
  return { food: Math.min(cap, food), water: Math.min(cap, Math.max(0, cleanWater)) };
}

// Odds for a departure (old raftOdds): sea, supplies aboard,
// hull, load; an enlarged raft earns a little back.
export function raftOdds(opts: {
  weather: string; hull: number; size: number;
  supplies: number; boarded: number;
}): number {
  const sea = RAFT_SEA[opts.weather] ?? 0.4;
  const supplies = clamp(opts.supplies, 0, 8);
  const load = Math.max(1, opts.boarded);
  const loadFactor = 1 - 0.04 * Math.max(0, load - 1) + (opts.size === 2 ? 0.03 : 0);
  return clamp((sea + 0.03 * supplies) *
    (0.5 + 0.5 * clamp(opts.hull, 0, 100) / 100) * loadFactor, 0.02, 0.85);
}
export const raftLostOdds = (weather: string, supplies: number): number =>
  clamp((RAFT_LOST[weather] ?? 0.08) - 0.01 * clamp(supplies, 0, 8), 0.02, 0.5);

// ---- Ships, signal fires and the mirror ----
export const ESCAPE_SIGNALS = 3; // seen signals on three days
export const SHIP_ODDS = 0.35; // a ship passes about one day in three
export const SAIL_NOTE = "A sail shows far out on the horizon.";

// Ships pass from the world seed, never on days 1-2 (old shipDay,
// same seeded stream so the schedule reads identically).
export const shipDay = (seed: number, day: number): boolean =>
  day > 2 && seeded((Number.isInteger(seed) ? seed : 1) * 3571 + day * 92821 + 5)() < SHIP_ODDS;
export const nextShipIn = (seed: number, day: number, within = 21): number | null => {
  for (let d = 0; d <= within; d++) if (shipDay(seed, day + d)) return d;
  return null;
};

export interface ShipHint {
  today: boolean; inDays: number | null; sure: boolean; text: string;
}
// The castaway's reading of the schedule: only as good as his
// intuition (a lookout sharpens it to exact), rolled once from
// seed+day so it holds still all day (old shipHint).
export function shipHint(opts: {
  seed: number; day: number; intuition: number; lookout: boolean;
}): ShipHint {
  const truth = nextShipIn(opts.seed, opts.day);
  if (truth === 0) {
    return { today: true, inDays: 0, sure: true,
      text: "A sail is in sight today: a ship is passing." };
  }
  const sharp = opts.intuition >= 5 || opts.lookout;
  const spread = sharp ? 0 : opts.intuition >= 3 ? 1 : 2;
  const err = spread
    ? Math.floor(seeded((Number.isInteger(opts.seed) ? opts.seed : 1) * 7919 +
        opts.day * 104729 + 3)() * (2 * spread + 1)) - spread
    : 0;
  const inDays = truth === null ? null : Math.max(1, truth + err);
  return { today: false, inDays, sure: sharp,
    text: inDays === null ? "No sail is expected for a good while."
      : `A ship is expected in ~${inDays} day${inDays > 1 ? "s" : ""}` +
        (sharp ? " (read from the horizon signs)." : `, give or take ${spread}.`) };
}

// The signal mirror: sun flashed at a passing ship from high
// ground. Clear daytime only, one attempt a day; a seen flash
// counts like a seen signal fire (old mirrorSky/mirrorOdds).
const MIRROR_SKY: Readonly<Record<string, number>> = { heat: 0.6, clear: 0.55, calm: 0.5 };
export const mirrorSky = (weather: string, night: boolean): boolean =>
  Object.hasOwn(MIRROR_SKY, weather) && !night;
export const mirrorOdds = (opts: {
  weather: string; night: boolean; lookout: boolean; craftingLevel: number;
}): number => mirrorSky(opts.weather, opts.night)
  ? clamp((MIRROR_SKY[opts.weather] as number) +
      (opts.lookout ? 0.15 : 0) + 0.02 * opts.craftingLevel, 0.1, 0.85)
  : 0;

// ---- The rescue boat window (party) ----
// The boat waits half a day; it usually has room for all but
// one, sometimes for everyone. Boarding reach is the signal
// point and its neighbours (Manhattan 2, as the old game).
export const RESCUE = { waitTicks: 12, fullChance: 0.35, gather: 2 } as const;
export const RAFT_GATHER = 2;

// ---- Endings ----
export type EndingVia = "signal" | "flash" | "raft" | "death";
export interface EndingState {
  via: EndingVia;
  // Day the tale ended and the cause line for the end screen.
  day: number;
  cause: string;
  boarded: string[]; // names who got away (hero first)
  left: string[]; // living names left on the island
  deserted: string[];
  died: { name: string; cause: string }[];
  dog: boolean; // the dog got away too
  // What the voice made of the run (plan.md 8a). Absent on endings
  // saved before the parasite existed; the end screen then skips it.
  voice?: { level: number; hosts: number };
}
export function cleanEnding(value: unknown): EndingState | null {
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  const names = (v: unknown): string[] => Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  return {
    via: ["signal", "flash", "raft", "death"].includes(o.via as string)
      ? o.via as EndingVia : "signal",
    day: Number.isInteger(o.day) && (o.day as number) > 0 ? o.day as number : 1,
    cause: typeof o.cause === "string" ? o.cause.slice(0, 120) : "rescued",
    boarded: names(o.boarded), left: names(o.left), deserted: names(o.deserted),
    died: Array.isArray(o.died) ? o.died
      .filter((d): d is { name: string; cause: string } =>
        !!d && typeof d === "object" &&
        typeof (d as { name: unknown }).name === "string")
      .map((d) => ({ name: d.name, cause: typeof d.cause === "string" ? d.cause : "died" }))
      .slice(0, 8) : [],
    dog: o.dog === true,
    ...cleanVoice(o.voice),
  };
}
function cleanVoice(value: unknown): { voice?: { level: number; hosts: number } } {
  if (!value || typeof value !== "object") return {};
  const v = value as Record<string, unknown>;
  const whole = (n: unknown): number | null =>
    typeof n === "number" && Number.isInteger(n) && n >= 1 ? Math.min(n, 99) : null;
  const level = whole(v.level);
  const hosts = whole(v.hosts);
  return level !== null && hosts !== null ? { voice: { level, hosts } } : {};
}
// The end-screen wording (old story/events.js endText, party
// form): who boarded, who stayed, who died, the dog.
export function endingText(ending: EndingState): { title: string; lines: string[] } {
  const join = (list: string[]): string =>
    list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  const faded = ending.via === "death" && ending.cause === ADRIFT_CAUSE;
  const title = faded ? "The voice fades"
    : ending.via === "death" ? "The island keeps you"
    : ending.via === "raft" ? "Rescued by raft" : "Rescued";
  const lines: string[] = [];
  if (faded) {
    lines.push(`Day ${ending.day}: the host was gone and no head was found in time. The voice thinned out and was still.`);
  } else if (ending.via === "death") {
    lines.push(`Day ${ending.day}: ${ending.cause}.`);
  } else if (ending.via === "raft") {
    lines.push(`Day ${ending.day}: the raft made it. A ship's lookout spotted the sail, and ${join(ending.boarded) || "you"} came home.`);
  } else {
    lines.push(`Day ${ending.day}: the third ${ending.via === "flash" ? "flash" : "signal"} was seen, and the boat took ${join(ending.boarded) || "you"} off the island.`);
  }
  if (ending.dog) lines.push("The dog scrambled aboard too, and never left your side again.");
  if (ending.left.length) {
    lines.push(`${join(ending.left)} ${ending.left.length > 1 ? "were" : "was"} left behind on the island.`);
  }
  if (ending.deserted.length) {
    lines.push(`${join(ending.deserted)} had already walked out of camp, and the island kept their secret.`);
  }
  for (const d of ending.died) lines.push(`${d.name} ${d.cause}.`);
  if (ending.voice) {
    const { level, hosts } = ending.voice;
    lines.push(`The voice ended at level ${level}, having worn ${hosts} host${hosts > 1 ? "s" : ""} in ${ending.day} day${ending.day > 1 ? "s" : ""}.`);
  }
  return { title, lines };
}
