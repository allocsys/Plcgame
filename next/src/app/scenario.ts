// Scripted scenarios selected by URL (plan.md 12.9): ?scenario=walk keeps
// the hero walking between far-apart passable tiles so the performance
// gate (S1-T9) and screenshots exercise movement, pathfinding and the
// follow camera without a finger on the screen. ?scenario=sleep orders
// sleep so the gate covers the all-asleep speed-up (12.16). Deterministic
// for a given island: targets are derived from the tile grid alone.
import { sail } from "../sim/trip.ts";
import { passable } from "../rules/terrain.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { weatherOfDay } from "../rules/weather.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { allocateId, makeEntity } from "../sim/state.ts";
import { recruitCandidate } from "../sim/companions.ts";

export interface WalkTarget {
  x: number;
  y: number;
}

// The passable tile centre nearest to a grid point, searching outward in
// rings. Null only when the island has no passable tile at all.
export function nearestPassable(state: SimState, gx: number, gy: number): WalkTarget | null {
  const { width, height } = state.world;
  const cx = Math.max(0, Math.min(width - 1, Math.round(gx)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(gy)));
  for (let ring = 0; ring <= Math.max(width, height); ring++) {
    let best: WalkTarget | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let j = cy - ring; j <= cy + ring; j++) {
      for (let i = cx - ring; i <= cx + ring; i++) {
        if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== ring) continue;
        if (!passable(state.world, i, j)) continue;
        const d = Math.hypot(i - gx, j - gy);
        if (d < bestDist) {
          bestDist = d;
          best = { x: i + 0.5, y: j + 0.5 };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

// Four spread-out walking targets: near the island's land corners, so the
// hero crosses the island instead of pacing one beach.
export function walkTargets(state: SimState): WalkTarget[] {
  const { width, height } = state.world;
  const probes: [number, number][] = [
    [width * 0.15, height * 0.15],
    [width * 0.85, height * 0.2],
    [width * 0.8, height * 0.85],
    [width * 0.2, height * 0.8],
  ];
  const targets: WalkTarget[] = [];
  for (const [gx, gy] of probes) {
    const target = nearestPassable(state, gx, gy);
    if (target && !targets.some((t) => t.x === target.x && t.y === target.y)) targets.push(target);
  }
  return targets;
}

export interface WalkScenario {
  // The next moveTo to enqueue, or null while the hero is still walking.
  // Call once per frame; it issues a new leg whenever the hero is idle,
  // and re-issues periodically if a leg somehow stalls.
  nextCommand(state: SimState): Command | null;
}

// Re-issue a leg at most this often (sim steps) even if the hero looks
// busy, so a failed path cannot stall the scenario forever.
const REISSUE_STEPS = 600; // 30 s at 20 steps/s

export function createWalkScenario(state: SimState): WalkScenario {
  const targets = walkTargets(state);
  let next = 0;
  let lastIssuedStep = -REISSUE_STEPS;
  return {
    nextCommand(current) {
      const hero = current.actors[0];
      if (!hero || !targets.length) return null;
      const idle = hero.order === null;
      if (!idle && current.step - lastIssuedStep < REISSUE_STEPS) return null;
      const target = targets[next % targets.length] as WalkTarget;
      next += 1;
      lastIssuedStep = current.step;
      return { kind: "moveTo", actor: hero.id, x: target.x, y: target.y };
    },
  };
}

// Perf/screenshot fixture (S3-T5): jump the clock to the first
// rainy or stormy day for this seed, mid-morning, needs topped up,
// then walk as ?scenario=walk does -- rain streaks, weather tint,
// wetness and fleeing animals all live under the gate.
export function createWeatherScenario(state: SimState): WalkScenario {
  let day = 2;
  for (; day < 120; day++) {
    const code = weatherOfDay(state.seed, day);
    if (code === "rain" || code === "storm" || code === "thunder") break;
  }
  state.step = (day - 1) * STEPS_PER_DAY + 2 * STEPS_PER_OLD_TICK;
  const hero = state.actors[0];
  if (hero) {
    hero.needs.hunger = 95;
    hero.needs.thirst = 95;
    hero.needs.warmth = 95;
    hero.needs.energy = 95;
  }
  return createWalkScenario(state);
}

export interface SleepScenario {
  nextCommand(state: SimState): Command | null;
}

// Perf fixture: the hero starts tired (set once here, scenario only --
// normal play never edits state outside the sim) so one sleep order
// runs at SLEEP_TIME_SCALE for longer than the gate's 60 s. If they
// wake rested or critical, sleep is ordered again.
export function createSleepScenario(state: SimState): SleepScenario {
  const hero = state.actors[0];
  if (hero) {
    hero.needs.energy = 5;
    hero.needs.hunger = 95;
    hero.needs.thirst = 95;
    hero.needs.warmth = 95;
  }
  return {
    nextCommand(current) {
      const actor = current.actors[0];
      if (!actor || actor.dead || actor.asleep) return null;
      return { kind: "sleep", actor: actor.id };
    },
  };
}

// Perf/screenshot fixture (S3-T5): a predator night -- day 5 after
// dark, sign already seen, raw meat in the pack (draws it), a tamed
// dog following, a snare set and a hide coat worn, hero walking
// legs so chase/flee, dog trot and night rendering all run live.
export function createNightScenario(state: SimState): WalkScenario {
  state.step = 4 * STEPS_PER_DAY + 17 * STEPS_PER_OLD_TICK; // day 5, 23:00
  state.predators.signDay = 3;
  state.predators.met = true;
  const hero = state.actors[0];
  if (hero) {
    hero.needs.hunger = 95;
    hero.needs.thirst = 95;
    hero.needs.warmth = 95;
    hero.needs.energy = 95;
    hero.inv.meat = 2;
    hero.worn.body = "hidecoat";
    hero.gearWear.hidecoat = 960;
    hero.tools.spear = 20;
    const dog = makeEntity(allocateId(state), "dog", hero.x + 1, hero.y + 0.5);
    state.entities.push(dog);
    state.dog = { ...state.dog, state: "tamed", trust: 95, hunger: 80, seen: true, following: true };
    const trap = makeEntity(allocateId(state), "trap",
      Math.floor(hero.x) + 0.5, Math.floor(hero.y) + 1.5);
    trap.species = "snare";
    trap.setStep = state.step - 12 * STEPS_PER_OLD_TICK;
    trap.usesLeft = 6;
    state.entities.push(trap);
    // A hunter already closing in, so the first frames show it.
    const spot = nearestPassable(state, hero.x + 4, hero.y + 2);
    if (spot) {
      const predator = makeEntity(allocateId(state), "predator", spot.x, spot.y);
      predator.animalMode = "chase";
      state.entities.push(predator);
    }
  }
  return createWalkScenario(state);
}

// Perf/screenshot fixture (Slice 4, S4-T5): a full party -- hero
// walking legs, one companion working the camp, one following and
// lending a hand -- with a lit campfire, queued jobs, food to
// share under need rationing and varied bond/mood, so relations,
// mood and the party sheet all run live. The frame budget must
// hold with everyone deciding, pathing and acting in parallel;
// the perf gate also opens the party sheet for this scenario.
export function createPartyScenario(state: SimState): WalkScenario {
  const hero = state.actors[0];
  if (hero) {
    hero.needs.hunger = 95;
    hero.needs.thirst = 95;
    hero.needs.warmth = 95;
    hero.needs.energy = 95;
    hero.inv.wood = 6;
    hero.inv.berries = 6;
    const fire = makeEntity(allocateId(state), "campfire", hero.x, hero.y);
    fire.lit = true;
    fire.fuelSteps = 5000;
    state.entities.push(fire);
  }
  // Recruit through the sim's own join path (fixture only; normal
  // play recruits from the Party sheet): one works, one follows.
  const events: never[] = [];
  recruitCandidate(state, 0, events);
  recruitCandidate(state, 1, events);
  const [worker, follower] = state.actors.slice(1);
  state.ration = "need";
  if (worker) {
    worker.stance = "work";
    worker.inv.wood = 4;
    worker.inv.berries = 2;
    worker.needs.hunger = 70;
    worker.needs.thirst = 70;
    worker.queue = [{ kind: "do", action: "chop" }, { kind: "do", action: "forage" }];
    worker.rel.bond = 68;
    worker.mood = 70;
  }
  if (follower) {
    follower.stance = "follow";
    follower.needs.hunger = 55;
    follower.needs.thirst = 80;
    follower.queue = [{ kind: "do", action: "fish" }];
    follower.rel.grievance = 10;
    follower.mood = 45;
  }
  return createWalkScenario(state);
}

// Perf/screenshot fixture (S6-T1): a built camp around the hero
// -- hut with wings and insulation, bench, storage, garden,
// lookout, rack, stone fireplace with a lit fire, and the three
// sites found -- so building/site painting runs under the gate.
export function createCampScenario(state: SimState): WalkScenario {
  const hero = state.actors[0];
  if (hero) {
    // A grassy clearing, so the camp reads on screen.
    outer: for (let y = 3; y < state.world.height - 3; y++) {
      for (let x = 3; x < state.world.width - 3; x++) {
        const clear = [[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[2,0],[-2,0]]
          .every(([a, b]) => "GH".includes(state.world.tiles[y + (b ?? 0)]?.[x + (a ?? 0)] ?? ""));
        if (clear) { hero.x = x + 0.5; hero.y = y + 0.5; break outer; }
      }
    }
    hero.needs.hunger = 95;
    hero.needs.thirst = 95;
    hero.needs.warmth = 95;
    hero.needs.energy = 95;
    hero.inv.wood = 10;
    hero.inv.berries = 6;
    hero.tools.axe = 30;
    hero.tools.hammer = 30;
    const spots: [string, number, number][] = [
      ["shelter", -1, -1], ["bench", 1, -1], ["storage", -2, 0],
      ["garden", 2, 0], ["lookout", -1, 2], ["rack", 1, 2],
      ["firepit", 0, 1],
    ];
    for (const [kind, dx, dy] of spots) {
      const spot = nearestPassable(state, hero.x + dx, hero.y + dy);
      if (!spot) continue;
      const entity = makeEntity(allocateId(state), kind, spot.x, spot.y);
      if (kind === "shelter") { entity.hut = true; entity.cap = 3; entity.ins = 2; }
      if (kind === "firepit") entity.level = 3;
      if (kind === "garden") {
        entity.plantedStep = state.step;
        entity.doneStep = state.step; // ripe, berries showing
      }
      if (kind === "storage") {
        entity.stored.push({ item: "berries", count: 4,
          stockedStep: state.step, storedStep: state.step });
      }
      state.entities.push(entity);
    }
    const fire = makeEntity(allocateId(state), "campfire", hero.x, hero.y + 1);
    fire.lit = true;
    fire.fuelSteps = 9000;
    fire.level = 3;
    state.entities.push(fire);
    for (const entity of state.entities) {
      if (entity.kind === "site") entity.seen = true;
    }
  }
  // Pace the camp, not the island: painting stays on screen.
  const home = hero ? { x: hero.x, y: hero.y } : { x: 0, y: 0 };
  let leg = 0;
  let last = -600;
  return {
    nextCommand(current) {
      const actor = current.actors[0];
      if (!actor) return null;
      if (actor.order !== null && current.step - last < 600) return null;
      last = current.step;
      leg += 1;
      return { kind: "moveTo", actor: actor.id,
        x: home.x + (leg % 2 ? 1 : -1), y: home.y };
    },
  };
}

// Raft scenario (S6-T1 part B screenshot): shore camp with a
// sound enlarged raft, bed, rack of drying food, a lit signal
// fire and two signals already seen.
export function createRaftScenario(state: SimState): WalkScenario {
  const hero = state.actors[0];
  if (hero) {
    outer: for (let y = 2; y < state.world.height - 2; y++) {
      for (let x = 2; x < state.world.width - 2; x++) {
        const shore = state.world.tiles[y]?.[x] === "S" &&
          [[0,1],[0,-1],[1,0],[-1,0]].some(([a,b]) =>
            state.world.tiles[y + (b ?? 0)]?.[x + (a ?? 0)] === "W");
        if (shore) { hero.x = x + 0.5; hero.y = y + 0.5; break outer; }
      }
    }
    hero.needs.hunger = 95; hero.needs.thirst = 95;
    hero.needs.warmth = 95; hero.needs.energy = 95;
    hero.inv.dried = 4; hero.inv.salt = 2;
    hero.water.clean = 4;
    hero.mood = 72;
    const raft = makeEntity(allocateId(state), "raft", hero.x + 1, hero.y);
    raft.hull = 100; raft.size = 2;
    const bed = makeEntity(allocateId(state), "bed", hero.x - 1, hero.y + 1);
    const rack = makeEntity(allocateId(state), "rack", hero.x - 1, hero.y - 1);
    rack.drying.push(
      { kind: "meat", count: 2, doneStep: state.step - 10 },
      { kind: "fish", count: 3, doneStep: state.step + 9000 });
    const shelter = makeEntity(allocateId(state), "shelter", hero.x, hero.y - 2);
    shelter.hut = true; shelter.cap = 3; shelter.ins = 1;
    const fire = makeEntity(allocateId(state), "campfire", hero.x + 1, hero.y - 2);
    fire.lit = true; fire.fuelSteps = 20000;
    state.entities.push(raft, bed, rack, shelter, fire);
    state.escape.milestones = [
      { kind: "fire", day: 1 }, { kind: "shelter", day: 2 },
      { kind: "raft", day: 6 },
    ];
    state.step = 6 * STEPS_PER_DAY + 4000; // day 7 morning-ish
  }
  return { nextCommand: () => null };
}

// The forge village up the river (plan.md 18), to look at it before the
// barge is playable: ?scenario=forge.
export function createForgeScenario(state: SimState): WalkScenario {
  sail(state);
  return { nextCommand: () => null };
}
