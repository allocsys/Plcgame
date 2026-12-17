import "@fontsource/alegreya/600.css";
import "@fontsource/alegreya/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./style.css";

import { DEFAULT_CONFIG } from "../director/config.ts";
import { createDirectorWiring } from "./director-wiring.ts";
import { playEventSounds, selectPlatform } from "../platform/index.ts";
import type { Camera, Point } from "../render/iso.ts";
import { screenToTile, toScreen } from "../render/iso.ts";
import { up } from "../render/paint.ts";
import { actionsFor } from "../rules/entities.ts";
import type { Command } from "../sim/commands.ts";
import { rawCount } from "../sim/inventory.ts";
import type { ActorSnapshot } from "../render/interpolate.ts";
import type { FrameInfo } from "../render/renderer.ts";
import { Renderer } from "../render/renderer.ts";
import { createCommandQueue, drainCommands, enqueueCommand } from "../sim/commands.ts";
import { hashState } from "../sim/hash.ts";
import { serializeSave } from "../sim/save.ts";
import {
  SAVE_FAILED_NOTICE, SAVE_RECOVERED_NOTICE, bootFromParams, createAutosave, discardSave,
  restorePrevious,
} from "./autosave.ts";
import { timeScaleFor } from "../sim/sleep.ts";
import type { SimState } from "../sim/state.ts";
import { createState } from "../sim/state.ts";
import { step } from "../sim/step.ts";
import { attachInput } from "./input.ts";
import { loadMute, setMute } from "./mute.ts";
import { createLoopState, frameAdvance, pauseLoop, resumeLoop } from "./loop-controller.ts";
import { createCampScenario, createNightScenario, createPartyScenario, createRaftScenario, createSleepScenario, createWalkScenario, createWeatherScenario } from "./scenario.ts";
import { createHud } from "../ui/hud.ts";
import { companionWheel, entityWheel, selfWheel } from "../ui/wheel-model.ts";
function snapshotActors(
  state: ReturnType<typeof createState>,
  snap: Record<number, ActorSnapshot>,
): Record<number, ActorSnapshot> {
  for (const actor of state.actors) {
    const existing = snap[actor.id];
    if (existing) {
      existing.x = actor.x;
      existing.y = actor.y;
      existing.facing = actor.facing;
    } else {
      snap[actor.id] = { x: actor.x, y: actor.y, facing: actor.facing };
    }
  }
  return snap;
}

async function main(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement | null;
  const hudRoot = document.getElementById("hud");
  if (!canvas || !hudRoot) return;

  const params = new URLSearchParams(location.search);
  const platform = selectPlatform();
  const scenarioName = params.get("scenario");
  const inScenario = ["walk", "sleep", "weather", "night", "party", "camp", "raft"].includes(scenarioName ?? "");

  // ?seed= only seeds a new island; a stored save always loads (#246).
  const boot = await bootFromParams(platform.storage, params, inScenario);
  const state: SimState = boot.state;
  await loadMute(platform.storage, platform.audio);
  const loadNotice = boot.notice;
  const saveBlocked = boot.saveBlocked;
  const freshGame = boot.freshGame; // creation sheet on a new island (S6-T1 part B)
  const heroId = (): number => state.actors[0]?.id ?? 0; // takeover-safe
  const queue = createCommandQueue(); const renderer = new Renderer(canvas);
  renderer.adapt = params.get("adapt") !== "0";
  const scenario = scenarioName === "walk" ? createWalkScenario(state)
    : scenarioName === "sleep" ? createSleepScenario(state)
    : scenarioName === "weather" ? createWeatherScenario(state)
    : scenarioName === "night" ? createNightScenario(state)
    : scenarioName === "party" ? createPartyScenario(state)
    : scenarioName === "camp" ? createCampScenario(state)
    : scenarioName === "raft" ? createRaftScenario(state) : null;
  const wiring = inScenario ? null : await createDirectorWiring({
    storage: platform.storage, getState: () => state,
    visibility: platform.lifecycle,
    enqueue: (command) => enqueueCommand(queue, command) });
  const director = wiring?.controller ?? null;

  const autosave = createAutosave({
    storage: platform.storage, getState: () => state,
    blocked: saveBlocked, scenario: inScenario, startMs: performance.now(),
    onWriteFailure: () => hud.notice(SAVE_FAILED_NOTICE),
    onWriteRecovered: () => hud.notice(SAVE_RECOVERED_NOTICE),
  });
  const saveNow = (): void => { autosave.saveNow(); };
  const hud = createHud(hudRoot, heroId, {
    onCommand: (command) => {
      enqueueCommand(queue, command);
      platform.haptics.tap();
    },
    onNewGame: (seed) => {
      autosave.saveNow(); autosave.stop(); // back up the latest, then no more writes
      void discardSave(platform.storage).then(() => {
        const url = new URL(location.href);
        url.searchParams.delete("new");
        if (seed === null) url.searchParams.delete("seed");
        else url.searchParams.set("seed", String(seed));
        location.href = url.toString();
      });
    },
    soundMuted: () => platform.audio.isMuted(), onMute: (m) => setMute(platform.storage, platform.audio, m),
    backupAvailable: () => boot.hasBackup,
    onRestore: () => {
      autosave.saveNow(); autosave.stop();
      void restorePrevious(platform.storage).then((ok) => {
        if (!ok) { autosave.resume(); hud.notice("No readable previous run to restore."); return; }
        const url = new URL(location.href);
        url.searchParams.delete("new");
        url.searchParams.delete("seed");
        location.href = url.toString();
      });
    },
    onFollow: () => setManual(null),
    directorConfig: () => wiring?.config() ?? DEFAULT_CONFIG,
    onDirectorConfig: (config) => wiring?.setConfig(config),
    onSay: (text) => director?.say(text),
    onCreateCharacter: (sheet) => {
      if (sheet) enqueueCommand(queue, { kind: "createCharacter", actor: heroId(), sheet });
      resumeLoop(loop);
    },
  });
  if (loadNotice) hud.notice(loadNotice);

  let manual: Camera | null = null; let lastFrame: FrameInfo | null = null;
  const prev = snapshotActors(state, {});
  const loop = createLoopState();
  if (freshGame && !inScenario) { pauseLoop(loop); hud.showCreation(); }
  let hudAt = 0;

  const setManual = (cam: Camera | null): void => {
    manual = cam;
    hud.setFollowVisible(cam !== null);
    hud.closeWheel(); // the world moved under the wheel
  };

  // within a thumb's radius, front-most winning near-ties. Pick
  // centres sit where the thing is drawn (a tree's canopy, not its
  const PICK_LIFT: Record<string, number> = {
    tree: 12, bush: 4, rocks: 6, water: 0, swamp: 2, campfire: 4, item: 3, animal: 4,
    trap: 3, dog: 5, shelter: 8, rack: 6, storage: 2, firepit: 3,
    lookout: 14, garden: 2, bench: 5, site: 6, bed: 3, raft: 6,
  };
  const PICK_RADIUS_PX = 40;
  const pickEntity = (point: Point): number | null => {
    if (!lastFrame) return null;
    const { cam, view } = lastFrame;
    let best: number | null = null;
    let bestDist = PICK_RADIUS_PX;
    let bestDepth = -1;
    for (const entity of state.entities) {
      if (entity.kind === "animal" && entity.animalMode === "gone") continue;
      if (entity.kind === "predator") continue; // not tappable; run or find fire
      if (entity.kind === "site" && !entity.seen) continue; // unfound
      const p = toScreen(view, entity.x, entity.y);
      const lift = up(state.world.tiles, Math.floor(entity.x), Math.floor(entity.y)) +
        (PICK_LIFT[entity.kind] ?? 0);
      const sx = p.x * cam.zoom + cam.tx;
      const sy = (p.y - lift) * cam.zoom + cam.ty;
      const dist = Math.hypot(sx - point.x, sy - point.y);
      const depth = entity.x + entity.y;
      if (dist < bestDist - 6 || (dist <= bestDist && depth > bestDepth)) {
        if (dist <= PICK_RADIUS_PX) {
          best = entity.id;
          bestDist = Math.min(bestDist, dist);
          bestDepth = depth;
        }
      }
    }
    return best;
  };

  // Actors are picked tighter than things (a thumb near the hero still
  // walks); the hero and companions open their wheel on a tap.
  const PICK_ACTOR_PX = 34;
  const pickActor = (point: Point): number | null => {
    if (!lastFrame) return null;
    const { cam, view } = lastFrame;
    let best: number | null = null;
    let bestDist = PICK_ACTOR_PX;
    for (const actor of state.actors) {
      if (actor.fate === "deserted") continue;
      const p = toScreen(view, actor.x, actor.y);
      const lift = up(state.world.tiles, Math.floor(actor.x), Math.floor(actor.y)) + 10;
      const sx = p.x * cam.zoom + cam.tx;
      const sy = (p.y - lift) * cam.zoom + cam.ty;
      const dist = Math.hypot(sx - point.x, sy - point.y);
      if (dist <= bestDist) {
        best = actor.id;
        bestDist = dist;
      }
    }
    return best;
  };

  const KIND_NAMES: Record<string, string> = {
    tree: "Trees", bush: "Berry bush", rocks: "Rocks", water: "Water",
    swamp: "Swamp", campfire: "Campfire", item: "On the ground",
    trap: "Trap", dog: "Dog", shelter: "Shelter", rack: "Drying rack",
    storage: "Storage pit", firepit: "Firepit", lookout: "Lookout",
    garden: "Garden plot", bench: "Workbench", site: "Found place",
    bed: "Bed of leaves", raft: "Raft",
  };

  // The long-press menu: the entity's actions (obvious first), each a
  // button issuing an interact order with that action. The world
  const showEntityWheel = (entityId: number, point: Point): void => {
    const entity = state.entities.find((e) => e.id === entityId);
    const hero = state.actors[0];
    if (!entity || !hero) return;
    const actions = actionsFor(entity.kind, {
      lit: entity.lit,
      hasRaw: rawCount(hero) > 0,
      hasDirtyWater: hero.water.dirty > 0,
      item: entity.item,
      species: entity.species,
      dogFollowing: state.dog.following,
      dogTamed: state.dog.state === "tamed",
      hut: entity.hut, cap: entity.cap, ins: entity.ins,
      level: entity.level,
      planted: entity.plantedStep >= 0,
      ripe: entity.plantedStep >= 0 && state.step >= entity.doneStep,
      looted: entity.looted,
      dryingReady: entity.drying.some((b) => state.step >= b.doneStep),
      dryingCount: entity.drying.length,
      hull: entity.hull, size: entity.size,
    });
    if (!actions.length) return;
    const title = (entity.kind === "animal" || entity.kind === "site") && entity.species
      ? entity.species[0]?.toUpperCase() + entity.species.slice(1)
      : entity.kind === "shelter" && entity.hut ? "Hut"
      : KIND_NAMES[entity.kind] ?? entity.kind;
    hud.openWheel(entityWheel(title, actions, heroId(), entityId), point);
  };

  const showActorWheel = (actorId: number, point: Point): void => {
    const actor = state.actors.find((a) => a.id === actorId);
    if (!actor) return;
    hud.openWheel(actor === state.actors[0] ? selfWheel(actor) : companionWheel(actor), point);
  };

  const resize = (): void =>
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);

  attachInput(canvas, {
    getFrame: () => lastFrame,
    getManual: () => manual,
    onTap: (point) => {
      if (!lastFrame) return;
      hud.closeWheel();
      const actorId = pickActor(point);
      if (actorId !== null) {
        // Tap yourself or a companion: the radial wheel (todo #7).
        showActorWheel(actorId, point);
        platform.haptics.tap();
        return;
      }
      const entityId = pickEntity(point);
      if (entityId !== null) {
        // Tap a thing: walk to it and do the obvious action (11.14).
        enqueueCommand(queue, { kind: "interact", actor: heroId(), target: entityId });
      } else {
        const target = screenToTile(lastFrame.cam, lastFrame.view, point.x, point.y);
        enqueueCommand(queue, { kind: "moveTo", actor: heroId(), x: target.x, y: target.y });
      }
      platform.haptics.tap();
    },
    onLongPress: (point) => {
      const entityId = pickEntity(point);
      if (entityId !== null) {
        showEntityWheel(entityId, point);
        platform.haptics.tap();
      }
    },
    onManual: setManual,
    onGestureStart: () => platform.audio.unlock(),
  });

  // Solo lifecycle (plan.md 6.10): hidden pauses and autosaves (6.9),
  // showing resumes with no time jump.
  if (!platform.lifecycle.isVisible()) pauseLoop(loop);
  platform.lifecycle.onChange((visible) => {
    if (visible) resumeLoop(loop);
    else {
      pauseLoop(loop);
      saveNow();
    }
  });

  const SIM_SAMPLES = 8192;
  const simStepMs = new Float64Array(SIM_SAMPLES);
  const drawMs = new Float64Array(SIM_SAMPLES);
  let simSampleCount = 0; let drawSampleCount = 0;
  // Lowest pixel ratio since boot (never reset): adaptive resolution
  // dropping at any point means the full-resolution draw missed frames.
  let minRatio = Number.POSITIVE_INFINITY;

  const frame = (nowMs: number): void => {
    requestAnimationFrame(frame);
    // All asleep: time runs fast as more fixed steps per real second
    // (plan.md 12.16); the scale is read before the frame's steps.
    const scale = timeScaleFor(state);
    const { steps, alpha } = frameAdvance(loop, nowMs, scale);
    if (scenario) {
      const command = scenario.nextCommand(state);
      if (command) enqueueCommand(queue, command);
    }
    const frameEvents: ReturnType<typeof step> | null = director ? [] : null;
    for (let n = 0; n < steps; n++) {
      snapshotActors(state, prev);
      const started = performance.now();
      const events = step(state, n === 0 ? drainCommands(queue) : []);
      simStepMs[simSampleCount % SIM_SAMPLES] = performance.now() - started;
      simSampleCount += 1;
      if (events.length) { hud.pushEvents(events); playEventSounds(platform.audio, events, heroId()); }
      frameEvents?.push(...events);
    }
    director?.tick(frameEvents ?? []); // never blocks; beats land as commands
    autosave.tick(nowMs); // every 30 s (plan.md 11.6)
    const drawStarted = performance.now();
    lastFrame = renderer.draw({
      prev,
      curr: state,
      alpha,
      manual,
      time: nowMs / 1000,
    });
    drawMs[drawSampleCount % SIM_SAMPLES] = performance.now() - drawStarted;
    drawSampleCount += 1;
    minRatio = Math.min(minRatio, renderer.ratio);
    // HUD a few times a second, never per frame (plan.md 9.1); event
    // messages update it at once through pushEvents above.
    if (nowMs - hudAt > 250) {
      hudAt = nowMs;
      hud.update(state, timeScaleFor(state));
    }
  };
  hud.update(state, timeScaleFor(state));
  requestAnimationFrame(frame);

  // Debug/perf handle (read-only).
  const debug = {
    get step() { return state.step; }, get seed() { return state.seed; },
    hero: () => {
      const hero = state.actors[0];
      return hero
        ? {
            x: hero.x, y: hero.y, order: hero.order?.kind ?? null,
            action: hero.action?.actionId ?? null,
            progress: hero.action ? hero.action.progressSteps / hero.action.totalSteps : null,
            inv: { ...hero.inv }, water: { ...hero.water },
            asleep: hero.asleep, needs: { ...hero.needs },
          }
        : null;
    },
    entities: (kind?: string) => state.entities.filter((e) => !kind || e.kind === kind)
      .map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, lit: e.lit, fuelSteps: e.fuelSteps, signal: e.signal, hull: e.hull, size: e.size })),
    party: () => state.actors.map((a) => ({ id: a.id, name: a.name, kind: a.kind,
      stance: a.stance, queue: a.queue.length, x: a.x, y: a.y, dead: a.dead,
      task: a.task ? `${a.task.act} — ${a.task.reason}` : null })),
    command: (command: Command): void => enqueueCommand(queue, command),
    director: () => ({
      pending: director?.pending ?? false,
      beats: state.director.beats.map((b) => ({ id: b.id, kind: b.kind, fireStep: b.fireStep })),
      journal: state.director.journal.map((entry) => entry.text),
      calls: { day: state.director.callDay, dawn: state.director.dawnCalls, event: state.director.eventCalls },
      // Config status only -- the key never leaves storage.
      config: wiring ? { ...wiring.config(), key: undefined,
        hasKey: wiring.config().key.length > 0 } : null,
    }),
    hash: () => hashState(state), timeScale: () => timeScaleFor(state),
    openSheet: (name: "bag" | "craft" | "party" | "journal" | "menu" | null) => hud.openSheet(name),
    saveText: () => serializeSave(state),
    escape: () => ({ over: state.escape.over, ending: state.escape.ending,
      signals: state.escape.signalDays, rescue: state.escape.rescue }),
    perf: {
      // Sim step durations since the last reset, oldest first.
      simStepMs: (): number[] => {
        const count = Math.min(simSampleCount, SIM_SAMPLES);
        const out: number[] = [];
        for (let i = 0; i < count; i++) {
          out.push(simStepMs[(simSampleCount - count + i) % SIM_SAMPLES] as number);
        }
        return out;
      },
      // Renderer.draw durations since the last reset (JS-side only; raster
      // and compositing happen after it returns).
      drawMs: (): number[] => {
        const count = Math.min(drawSampleCount, SIM_SAMPLES);
        const out: number[] = [];
        for (let i = 0; i < count; i++) {
          out.push(drawMs[(drawSampleCount - count + i) % SIM_SAMPLES] as number);
        }
        return out;
      },
      reset: (): void => { simSampleCount = 0; drawSampleCount = 0; },
      // Pixel ratio now and the lowest since boot.
      pixelRatio: (): { now: number; min: number } => ({ now: renderer.ratio, min: minRatio }),
    },
  };
  (window as unknown as { __plcgame: typeof debug }).__plcgame = debug;
}
void main();