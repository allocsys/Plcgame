// Fallback table (plan.md 6.8, S5-T2): built-in beats by day,
// season and conditions, used when there is no key, no network, a
// late/failed/malformed provider call, or a big event after the
// day's reserve is spent. The game is fully playable on this
// alone. Deterministic from the summary (seed + day + reason +
// conditions): the same morning always tells the same story, so
// replays and tests match. No clocks, no ambient randomness.

import { duskStep } from "../rules/beats.ts";
import { seeded } from "../rules/weather.ts";
import type { BeatBatch, BeatInput, Director, DirectorSummary } from "./types.ts";

const DAWN_LINES: Record<string, string[]> = {
  spring: [
    "Dawn, and the island is greening at the edges.",
    "Birdsong first, then light. Spring is doing its work.",
  ],
  summer: [
    "Dawn comes hot and bright; the sea is flat glass.",
    "Another long summer day. Shade will matter by noon.",
  ],
  autumn: [
    "A thin autumn dawn. The year is turning; stores matter now.",
    "Mist on the water, leaves down. Autumn keeps its accounts.",
  ],
  winter: [
    "A late, pale winter dawn. Every hour of light is borrowed.",
    "Cold light, short day. Winter does not negotiate.",
  ],
};

const MIGRATION_BY_SEASON: Record<string, string[]> = {
  spring: ["bird", "deer", "crab"],
  summer: ["fish", "bird", "turtle"],
  autumn: ["deer", "boar", "goat"],
  winter: ["goat", "boar", "fish"],
};

const DREAM_LINES = [
  "In sleep, a door stands open somewhere warm. Waking is the hard part.",
  "A dream of rain on a roof that no longer exists.",
  "Someone in the dream is cooking, and laughing, just out of sight.",
];

function pick<T>(rows: readonly T[], roll: number): T {
  return rows[Math.min(rows.length - 1, Math.floor(roll * rows.length))] as T;
}

function dawnBatch(summary: DirectorSummary, rolls: number[]): BeatBatch {
  const [rLine, rPick, rNew, rShip, rDream] = rolls as [number, number, number, number, number];
  const lines = DAWN_LINES[summary.season] ?? DAWN_LINES.spring as string[];
  const beforeDusk = summary.step < duskStep(summary.day);
  const dusk = { kind: "dusk", day: summary.day };
  const beats: BeatInput[] = [
    // The day's omen at dusk (or now, if the call landed late):
    // the engine fills in tomorrow's real sign when it fires.
    { kind: "weatherOmen", trigger: beforeDusk ? dusk : { kind: "now" } },
  ];
  const hungry = summary.foodTotal < Math.max(2, summary.partySize * 2);
  if (hungry) {
    beats.push({
      kind: "resourceWindfall", trigger: { kind: "now" },
      params: { item: summary.season === "winter" ? "fish" : "berries", count: 3 },
      narration: "Luck at the shore: food within reach, as if left there.",
    });
  } else {
    const species = pick(MIGRATION_BY_SEASON[summary.season] ?? ["deer"], rPick);
    beats.push({
      kind: "animalMigration", trigger: beforeDusk ? dusk : { kind: "now" },
      params: { species, count: 2 },
    });
  }
  // A newcomer is a maybe, never a promise: the engine rolls the
  // arrival chance when the beat fires.
  if (summary.day >= 3 && summary.partySize < 3 && !summary.newcomerWaiting &&
      rNew < (summary.season === "winter" ? 0.15 : 0.35)) {
    beats.push({
      kind: "newcomerArrival", trigger: beforeDusk ? dusk : { kind: "now" },
      params: { arrival: "ashore" },
    });
  } else if (summary.day >= 5 && rShip < 0.18) {
    beats.push({
      kind: "shipSighting", trigger: beforeDusk ? dusk : { kind: "now" },
      params: { distance: "far" },
    });
  }
  const lowMood = summary.party.some((member) => !member.dead && member.mood < 55);
  if (lowMood || rDream < 0.4) {
    beats.push({
      kind: "dream", trigger: beforeDusk ? dusk : { kind: "now" },
      params: { intensity: lowMood ? "vivid" : "faint" },
      narration: pick(DREAM_LINES, rDream),
    });
  }
  return { beats, narration: pick(lines, rLine) };
}

function bigEventBatch(summary: DirectorSummary, rolls: number[]): BeatBatch {
  const [rLine, rPick] = rolls as [number, number];
  const what = summary.bigEvent ?? "event";
  const lines: Record<string, string> = {
    death: "The island goes quiet around an absence.",
    takeover: "Someone has to keep the fire. Someone does.",
    newcomer: "A new face changes every plan, a little.",
    discovery: "The island gives up one of its secrets.",
    ship: "A sail, and then only sea again. Hope is a ration too.",
    event: "Something has changed. The day bends around it.",
  };
  const beats: BeatInput[] = [
    {
      kind: "dream", trigger: { kind: "now" }, params: { intensity: "vivid" },
      narration: pick(DREAM_LINES, rLine),
    },
  ];
  if (summary.foodTotal < Math.max(2, summary.partySize * 2)) {
    beats.push({
      kind: "resourceWindfall", trigger: { kind: "now" },
      params: { item: "berries", count: 2 },
      narration: "Small luck, arriving exactly when it is needed.",
    });
  } else if (summary.step < duskStep(summary.day)) {
    beats.push({ kind: "weatherOmen", trigger: { kind: "dusk", day: summary.day } });
  } else {
    const species = pick(MIGRATION_BY_SEASON[summary.season] ?? ["deer"], rPick);
    beats.push({
      kind: "animalMigration", trigger: { kind: "now" },
      params: { species, count: 1 },
    });
  }
  return { beats, narration: lines[what] ?? lines.event };
}

export function fallbackBatch(summary: DirectorSummary): BeatBatch {
  const rng = seeded(
    summary.seed * 2654435761 + summary.day * 40503 +
    (summary.reason === "dawn" ? 17 : 7919),
  );
  const rolls = [rng(), rng(), rng(), rng(), rng()];
  return summary.reason === "dawn"
    ? dawnBatch(summary, rolls)
    : bigEventBatch(summary, rolls);
}

// The fallback table behind the Director interface: with no
// provider configured this is the director, and the game plays
// fully offline (plan.md 6.8).
export const fallbackDirector: Director = {
  name: "fallback",
  plan(summary: DirectorSummary): Promise<BeatBatch> {
    return Promise.resolve(fallbackBatch(summary));
  },
};
