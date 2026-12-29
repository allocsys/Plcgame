import "@fontsource/alegreya/600.css"; import "@fontsource/alegreya/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./style.css";

// Installable PWA on the web; skipped in Capacitor (file://).
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

import { DEFAULT_CONFIG } from "../director/config.ts";
import { createDirectorWiring } from "./director-wiring.ts";
import { playEventSounds, selectPlatform } from "../platform/index.ts";
import type { Camera, Point } from "../render/iso.ts";
import type { Command } from "../sim/commands.ts";
import { snapshotActors } from "../render/interpolate.ts";
import type { FrameInfo } from "../render/renderer.ts";
import { Renderer } from "../render/renderer.ts";
import { createCommandQueue, drainCommands, enqueueCommand } from "../sim/commands.ts";
import { createPerkPanel } from "./perk-panel.ts";
import { createChestPanel } from "./chest-panel.ts";
import { createPotPanel } from "./pot-panel.ts";
import { createPlacing } from "./placing.ts";
import { isPlaceable } from "../sim/place.ts";
import { rolledSheet } from "../rules/rolled-sheet.ts";
import { hashState } from "../sim/hash.ts";
import { serializeSave } from "../sim/save.ts";
import { SAVE_FAILED_NOTICE, SAVE_RECOVERED_NOTICE, bootFromParams, createAutosave,
  discardSave, restorePrevious } from "./autosave.ts";
import { timeScaleFor } from "../sim/sleep.ts";
import type { SimState } from "../sim/state.ts";
import { createState } from "../sim/state.ts";
import { enterNewPlay } from "../sim/enter-play.ts";
import { step } from "../sim/step.ts";
import { attachInput } from "./input.ts";
import { attachKeys, createStick, inStickZone } from "./controls.ts";
import { createActionButton } from "./action-button.ts";
import { createFightButtons } from "./fight-buttons.ts";
import { attachHotkeys } from "./hotkeys.ts";
import { createPrefs } from "./prefs.ts";
import { createSlotBar } from "./slot-bar.ts";
import { createSneakButton } from "./sneak-button.ts";
import { createDaimonPanel } from "./daimon-panel.ts";
import { createTalkPanel } from "./talk-panel.ts";
import { loadMute, setMute } from "./mute.ts";
import { createLoopState, frameAdvance, pauseLoop, resumeLoop } from "./loop-controller.ts";
import { createCampScenario, createNightScenario, createPartyScenario, createForgeScenario, createRaftScenario, createSleepScenario, createWalkScenario, createWeatherScenario } from "./scenario.ts";
import { createHud } from "../ui/hud.ts"; import { companionWheel, selfWheel } from "../ui/wheel-model.ts";
import { entityWheelFor, pickActorAt, pickEntityAt } from "./pick.ts";
import { colonyEnabled, colonyToggle, createColonyTap, createColonyUi } from "./colony.ts";
import { pinAssignee } from "../ui/colony-model.ts";
import { clampCam, toScreen } from "../render/iso.ts";

async function main(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement | null;
  const hudRoot = document.getElementById("hud");
  if (!canvas || !hudRoot) return;

  const params = new URLSearchParams(location.search);
  const platform = selectPlatform();
  const prefs = createPrefs(platform.storage, platform.haptics, (lefty) => hudRoot.classList.toggle("lefty", lefty));
  const scenarioName = params.get("scenario");
  const inScenario = ["walk", "sleep", "weather", "night", "party", "camp", "raft", "forge"].includes(scenarioName ?? "");

  // ?seed= only seeds a new island; a stored save always loads (#246).
  const boot = await bootFromParams(platform.storage, params, inScenario);
  const state: SimState = boot.state;
  // Direct control (plan.md RW-1): the player is the hero. Scripted/perf scenarios keep a passive one.
  if (!inScenario) enterNewPlay(state);
  const direct = !inScenario;
  // Colony flag (colony-plan.md §6 C-1): menu switch, off by default.
  const colony = await colonyEnabled(platform.storage, params, direct);
  if (direct) { state.heroAuto = colony; if (state.colony) state.colony.enabled = colony; } // host self-serves; flag off = sim list off too
  await loadMute(platform.storage, platform.audio);
  const { notice: loadNotice, saveBlocked, freshGame } = boot; // freshGame: creation sheet (S6-T1 part B)
  const heroId = (): number => state.actors[0]?.id ?? 0; // takeover-safe
  const queue = createCommandQueue(); const renderer = new Renderer(canvas);
  const send = (command: Command): void => enqueueCommand(queue, command);
  renderer.adapt = params.get("adapt") !== "0";
  const scenario = scenarioName === "walk" ? createWalkScenario(state)
    : scenarioName === "sleep" ? createSleepScenario(state)
    : scenarioName === "weather" ? createWeatherScenario(state)
    : scenarioName === "night" ? createNightScenario(state)
    : scenarioName === "party" ? createPartyScenario(state)
    : scenarioName === "camp" ? createCampScenario(state)
    : scenarioName === "raft" ? createRaftScenario(state)
    : scenarioName === "forge" ? createForgeScenario(state) : null;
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
      // New play: the player picks the tile before anything is built.
      if (placing && command.kind === "craft" && isPlaceable(command.recipe)) {
        hud.openSheet(null);
        return placing.begin(command.recipe);
      }
      send(command);
      prefs.haptics.tap();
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
    prefRows: () => prefs.rows(),
    colony: () => colony,
    onColony: colonyToggle(platform.storage, () => autosave.saveNow()),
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
    directorConfig: () => wiring?.config() ?? DEFAULT_CONFIG,
    onDirectorConfig: (config) => wiring?.setConfig(config),
    onSay: (text) => director?.say(text),
    onCreateCharacter: (name, voice) => {
      enqueueCommand(queue, { kind: "createCharacter", actor: heroId(), sheet: rolledSheet(state.seed, name), voice });
      resumeLoop(loop);
    },
  });
  if (loadNotice) hud.notice(loadNotice);
  const colonyUi = colony ? createColonyUi(hudRoot, send, (t) => hud.notice(t), (x, y) => centreOnPoint(x, y), (r) => placing?.begin(r)) : null;

  let manual: Camera | null = null; let lastFrame: FrameInfo | null = null;
  // Zoom the follow camera keeps: only pinch and wheel change it, never a recenter.
  let followScale: number | null = null;
  const prev = snapshotActors(state.actors, {});
  const loop = createLoopState();
  if (freshGame && !inScenario) { pauseLoop(loop); hud.showCreation(); }
  let hudAt = 0;

  const setManual = (cam: Camera | null): void => {
    if (cam === null && lastFrame) followScale = lastFrame.cam.zoom;
    manual = cam;
    hud.closeWheel(); // the world moved under the wheel
  };

  const pickEntity = (point: Point): number | null =>
    lastFrame ? pickEntityAt(state, lastFrame, point) : null;
  const pickActor = (point: Point): number | null =>
    lastFrame ? pickActorAt(state, lastFrame, point) : null;

  // Tap a thing: its actions as a radial wheel. The world keeps running
  // while it is open.
  const showEntityWheel = (entityId: number, point: Point): void => {
    const wheel = entityWheelFor(state, entityId, heroId());
    if (wheel) hud.openWheel(wheel, point);
  };

  const showActorWheel = (actorId: number, point: Point): void => {
    const actor = state.actors.find((a) => a.id === actorId);
    if (!actor) return;
    hud.openWheel(actor === state.actors[0] ? selfWheel(actor) : companionWheel(actor), point);
  };

  const resize = (): void =>
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  resize();
  for (const type of ["resize", "orientationchange"]) window.addEventListener(type, resize);

  const steer = (dx: number, dy: number, run: boolean): void => {
    if (state.parasite.adrift) return;
    if (dx || dy) { setManual(null); hud.closeWheel(); }
    enqueueCommand(queue, { kind: "steer", actor: heroId(), dx, dy, run });
  };
  const stick = direct && !colony ? createStick(hudRoot, steer) : null;
  if (direct && !colony) attachKeys(steer);
  const actionButton = direct && !colony ? createActionButton(hudRoot, {
    state: () => state,
    act: (target) => {
      // Id -1: bare ground, sleep where he stands (plan.md section 5).
      if (target.id < 0) send({ kind: "sleep", actor: heroId() });
      else send({ kind: "interact", actor: heroId(), target: target.id, action: target.action });
      prefs.haptics.tap();
    },
    refuse: (reason) => hud.notice(reason),
  }) : null;
  const fight = direct && !colony ? createFightButtons(hudRoot, { state: () => state, act: (kind, heavy) => send({ kind, actor: heroId(), heavy }) }) : null;
  const sneak = direct && !colony ? createSneakButton(hudRoot, { state: () => state, set: (on) => send({ kind: "sneak", actor: heroId(), on }) }) : null;
  const daimon = direct && !colony ? createDaimonPanel(hudRoot, { state: () => state, send, audio: platform.audio, haptics: prefs.haptics }) : null;
  const placing = direct ? createPlacing(hudRoot, { state: () => state, send, builder: colony ? (s, x, y) => pinAssignee(s, x, y) : undefined }) : null;
  const chests = direct && !colony ? createChestPanel(hudRoot, { state: () => state, send, notice: (t) => hud.notice(t) }) : null;
  const pots = direct && !colony ? createPotPanel(hudRoot, { state: () => state, send, notice: (t) => hud.notice(t) }) : null;
  const talk = direct && !colony ? createTalkPanel(hudRoot, { state: () => state, send, notice: (t) => hud.notice(t) }) : null;
  const perks = direct && !colony ? createPerkPanel(hudRoot, { state: () => state, send }) : null;
  const slotBar = direct && !colony ? createSlotBar(hudRoot, { state: () => state, send, notice: (t) => hud.notice(t), actorAt: (p) => pickActor(p) }) : null;
  if (direct && !colony) attachHotkeys(hud, {
    nextTarget: () => actionButton?.next(),
    closePanels: () => {
      talk?.close();
      return [placing?.dismiss(), chests?.dismiss(), pots?.dismiss()].some(Boolean);
    },
  });
  const openWheelAt = (point: Point): void => {
    const actorId = pickActor(point);
    const entityId = actorId === null ? pickEntity(point) : null;
    if (actorId !== null) showActorWheel(actorId, point);
    else if (entityId !== null) showEntityWheel(entityId, point);
    else return;
    prefs.haptics.tap();
  };

  const centreOnPoint = (x: number, y: number): void => {
    if (!lastFrame) return;
    const p = toScreen(lastFrame.view, x, y); const cam = manual ?? lastFrame.cam;
    manual = clampCam({ zoom: cam.zoom, tx: window.innerWidth / 2 - p.x * cam.zoom, ty: window.innerHeight / 2 - p.y * cam.zoom },
      lastFrame.worldWidth, lastFrame.worldHeight, lastFrame.cssWidth, lastFrame.cssHeight);
  };
  const centreOn = (actorId: number): void => { const a = state.actors.find((x) => x.id === actorId); if (a) centreOnPoint(a.x, a.y); };
  const colonyTap = colonyUi ? createColonyTap({ ui: colonyUi, pickActor, pickEntity,
    centreOn, closeWheel: () => hud.closeWheel(), tap: () => prefs.haptics.tap() }) : null;

  attachInput(canvas, {
    ...(stick ? {
      stick: {
        ...stick,
        claims: (p: Point) => inStickZone(prefs.lefty() ? window.innerWidth - p.x : p.x, p.y, window.innerWidth, window.innerHeight)
          && pickActor(p) === null && pickEntity(p) === null,
      },
      onHold: openWheelAt,
    } : {}),
    getFrame: () => lastFrame,
    getManual: () => manual,
    onTap: (point) => {
      if (placing?.active && lastFrame) return placing.tap(point, lastFrame);
      if (colonyTap) return colonyTap(point);
      // Adrift: no host to command; the host-pick panel is the only control.
      if (!lastFrame || state.parasite.adrift) return;
      hud.closeWheel();
      if (placing?.active) return placing.tap(point, lastFrame);
      talk?.close();
      const tapped = talk ? pickActor(point) : null;
      if (tapped !== null && talk!.tap(tapped)) return;
      // A tap on a thing does its usual action; elsewhere it opens a wheel.
      const entityId = direct && pickActor(point) === null ? pickEntity(point) : null;
      if (entityId === null) return openWheelAt(point);
      if (chests?.tap(entityId) || pots?.tap(entityId)) return;
      actionButton?.tap(entityId);
      send({ kind: "interact", actor: heroId(), target: entityId });
      prefs.haptics.tap();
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
    const scale = timeScaleFor(state) * (colonyUi && colonyUi.speed === 3 ? 3 : 1);
    const advanced = frameAdvance(loop, nowMs, scale);
    const steps = colonyUi?.speed === 0 ? 0 : advanced.steps; const alpha = advanced.alpha;
    if (scenario) {
      const command = scenario.nextCommand(state);
      if (command) enqueueCommand(queue, command);
    }
    const frameEvents: ReturnType<typeof step> | null = director ? [] : null;
    state.heroAutoHold = hud.menuOpen; // menus never pause the world, but the hero starts no new job under them
    for (let n = 0; n < steps; n++) {
      snapshotActors(state.actors, prev);
      const started = performance.now();
      const events = step(state, n === 0 ? drainCommands(queue) : []);
      simStepMs[simSampleCount % SIM_SAMPLES] = performance.now() - started;
      simSampleCount += 1;
      if (events.length) { hud.pushEvents(events); playEventSounds(platform.audio, events, heroId()); renderer.corpses.note(events); }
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
      followScale,
      time: nowMs / 1000,
    });
    if (lastFrame) { fight?.update(); sneak?.update(); slotBar?.update(); daimon?.update(); actionButton?.update(lastFrame); placing?.update(lastFrame); chests?.update(); pots?.update(); talk?.update(); perks?.update(); }
    drawMs[drawSampleCount % SIM_SAMPLES] = performance.now() - drawStarted;
    drawSampleCount += 1;
    minRatio = Math.min(minRatio, renderer.ratio);
    // HUD a few times a second, never per frame (plan.md 9.1); event
    // messages update it at once through pushEvents above.
    if (colonyUi && manual === null && lastFrame) manual = lastFrame.cam; // free camera, nobody followed
    if (nowMs - hudAt > 250) {
      hudAt = nowMs;
      hud.update(state, timeScaleFor(state)); colonyUi?.update(state);
    }
  };
  hud.update(state, timeScaleFor(state)); colonyUi?.update(state);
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
      .map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, lit: e.lit, fuelSteps: e.fuelSteps, hull: e.hull, size: e.size })),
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
    colony: colonyUi ? { select: (kind: "person" | "thing", id: number) => colonyUi.select({ kind, id }), openTasks: () => colonyUi.openTasks(), get speed() { return colonyUi.speed; } } : null,
    openSheet: (name: "bag" | "craft" | "party" | "journal" | "menu" | null) => hud.openSheet(name),
    saveText: () => serializeSave(state),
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