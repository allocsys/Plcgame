// Colony chrome (colony-plan.md §3): speed + clock, person cards,
// one compact inspector sheet (replaces, ≤55dvh), task list +
// alerts. Inspector pins are real rows via pinColonyOrder.
import { pinColonyOrder } from "../sim/colony.ts";
import { nightPresetOf, setNightPreset } from "../sim/colony-night.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { clockModel } from "../ui/model.ts";
import { hostModel } from "../ui/colony-host-model.ts";
import type { HostModel } from "../ui/colony-host-model.ts";
import {
  inspectorFor, personCards, pinAssignee,
} from "../ui/colony-model.ts";
import type { ColonySelection, InspectorVerb } from "../ui/colony-model.ts";
import { ROSTER_PRESETS, alertBoard, taskRows } from "../ui/colony-tasks-model.ts";
import {
  dawnSummary, nightSnapshot, type DawnSummary, type NightSnapshot,
} from "../ui/colony-defence-model.ts";
import { createColonyTasksUi } from "./colony-tasks.ts";
import { createColonyOnboarding } from "./colony-onboarding.ts";
import "./colony.css";

export type ColonySpeed = 0 | 1 | 3;

export interface ColonyUi {
  update(state: SimState): void;
  select(sel: ColonySelection | null): void;
  openTasks(): void;
  closePanels(): void;
  readonly selection: ColonySelection | null;
  readonly speed: ColonySpeed;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createColonyUi(
  root: HTMLElement,
  send: (command: Command) => void,
  notice: (text: string) => void,
  jumpTo: (x: number, y: number) => void = () => undefined,
  onPlace: (recipe: string) => void = () => undefined,
  onOpenPanel: () => void = () => undefined,
): ColonyUi {
  document.body.classList.add("colony");
  let selection: ColonySelection | null = null;
  let speed: ColonySpeed = 1;
  let lastState: SimState | null = null;
  const tasks = createColonyTasksUi(root, notice, jumpTo, onPlace,
    () => { select(null); onOpenPanel(); });
  // C-5 dawn card: snapshot at nightfall, summary at dawn.
  let nightSnap: NightSnapshot | null = null;
  let dawn: DawnSummary | null = null;
  const dawnCard = el("section", "colony-dawn");
  dawnCard.hidden = true;
  dawnCard.setAttribute("aria-label", "Dawn summary");
  root.append(dawnCard);

  const bar = el("div", "colony-bar");
  const clock = el("span", "colony-clock");
  bar.append(clock);
  const speedButtons = new Map<ColonySpeed, HTMLButtonElement>();
  for (const [value, label] of [[0, "⏸"], [1, "1×"], [3, "3×"]] as [ColonySpeed, string][]) {
    const button = el("button", "colony-speed", label);
    button.type = "button";
    button.setAttribute("aria-label", value === 0 ? "Pause" : `Speed ${value} times`);
    button.addEventListener("click", () => { speed = value; paintSpeed(); });
    speedButtons.set(value, button);
    bar.append(button);
  }
  // Danger holds speed at 1x (sim speedHeld): chosen speed is
  // kept and resumes when danger passes; 3x is disabled meanwhile.
  let held = false;
  const paintSpeed = (): void => {
    for (const [value, button] of speedButtons) {
      const effective = held && speed === 3 ? 1 : speed;
      button.classList.toggle("active", value === effective);
      button.setAttribute("aria-pressed", String(value === effective));
      button.disabled = held && value === 3;
      button.title = held && value === 3
        ? "Danger — speed held at 1×" : "";
    }
    bar.classList.toggle("held", held);
  };
  paintSpeed();

  const cards = el("div", "colony-cards");
  cards.setAttribute("aria-label", "People");

  const sheet = el("section", "colony-inspector");
  sheet.hidden = true;
  const sheetHead = el("div", "colony-inspector-head");
  const sheetTitle = el("strong", "colony-inspector-title");
  const sheetClose = el("button", "colony-close", "✕");
  sheetClose.type = "button";
  sheetClose.setAttribute("aria-label", "Close inspector");
  sheetClose.addEventListener("click", () => select(null));
  sheetHead.append(sheetTitle, sheetClose);
  const sheetBody = el("div", "colony-inspector-body");
  sheet.append(sheetHead, sheetBody);
  root.append(bar, cards, sheet);
  // C-6 prep: first-day onboarding + progressive panel unlock.
  const onboard = createColonyOnboarding(root, () => {
    tasks.setUnlocks(onboard.unlocks);
    cards.classList.toggle("gated", !onboard.unlocks.cards);
  });

  function runVerb(state: SimState, verb: InspectorVerb): void {
    if (!selection) return;
    let actor: number | null = null;
    if (selection.kind === "person") actor = selection.id;
    else {
      const e = state.entities.find((x) => x.id === selection?.id);
      actor = e ? pinAssignee(state, e.x, e.y)?.id ?? null : null;
    }
    if (actor === null) { notice("Nobody can take that order yet."); return; }
    const who = state.actors.find((a) => a.id === actor)?.name ?? "Someone";
    if (verb.route === "pin" && verb.action) {
      if (!state.colony) tasks.update(state); // ensure sim list exists
      pinColonyOrder(state, actor, verb.action, verb.target);
      notice(`${verb.icon} ${verb.label} → ${who}`);
    } else if (verb.route === "command" && verb.command) {
      send(verb.command);
      notice(verb.detail ?? verb.label);
    } else if (verb.route === "clearQueue") {
      send({ kind: "clearQueue", actor });
      notice(`Queue cleared → ${who}`);
    }
    signature = "";
    if (lastState) update(lastState);
  }

  // C-4 host voice: offer/resist/answer, actor = colony.hostId.
  function hostPanel(host: HostModel): HTMLElement | null {
    // Voice strip is special: violet, compact, relevant only --
    // offer, takeover, a question, or a witness about to ask.
    const relevant = host.offer || host.slip || host.asking ||
      host.witnesses.some((w) => w.willAsk);
    if (!relevant) return null;
    const panel = el("div", `colony-host${host.slip ? " taken" : ""}`);
    if (host.line) panel.append(el("p", "colony-host-line", host.line));
    if (host.offer) {
      const take = el("button", "colony-host-act", host.offer.label);
      take.type = "button";
      take.style.setProperty("--ring", `${Math.round(host.offer.share * 360)}deg`);
      take.addEventListener("click", () => {
        send({ kind: "accept", actor: host.hostId });
        notice(`${host.name} takes it.`);
      });
      panel.append(take);
    }
    if (host.slip) {
      const resist = el("button", "colony-host-act resist",
        host.slip.resisting ? "Resisting…" : "Hold to resist");
      resist.type = "button";
      resist.style.setProperty("--ring", `${Math.round(host.slip.ring * 360)}deg`);
      const hold = (on: boolean): void =>
        send({ kind: "resist", actor: host.hostId, held: on });
      resist.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        resist.setPointerCapture(e.pointerId);
        hold(true);
      });
      for (const type of ["pointerup", "pointercancel"]) {
        resist.addEventListener(type, () => hold(false));
      }
      panel.append(resist);
    }
    if (host.witnesses.some((w) => w.willAsk || w.told)) {
      const chips = el("div", "colony-witnesses");
      chips.setAttribute("aria-label", "Witness signs");
      for (const w of host.witnesses.filter((x) => x.willAsk || x.told)) {
        const chip = el("span",
          `colony-witness${w.willAsk ? " ask" : ""}`,
          `${w.name} ◉${w.signs} · ${w.stance}` +
          `${w.told ? " · told" : ""}` +
          `${w.willAsk ? " · will ask" : ""}`);
        chip.title = `Belief: ${w.mundane} mundane, ${w.uncanny} uncanny`;
        chips.append(chip);
      }
      panel.append(chips);
    }
    if (host.asking) {
      panel.append(el("p", "colony-host-ask",
        `${host.asking.name} asks ${host.name} what is happening to them.`));
      const answers = el("div", "colony-verbs");
      for (const [answer, label] of [["truth", "Tell the truth"],
        ["lie", "Make something up"], ["silence", "Say nothing"]] as const) {
        const b = el("button", "colony-verb", label);
        b.type = "button";
        b.addEventListener("click", () => {
          send({ kind: "answerDaimon", actor: host.hostId, answer });
          notice(`${host.name} answers through the voice.`);
        });
        answers.append(b);
      }
      panel.append(answers);
    }
    if (!host.commandsLive) {
      panel.append(el("p", "colony-gap",
        "Host is not the old hero actor: offer/resist/answer are " +
        "wired to hostId but the sim host takeover is not landed yet."));
    }
    return panel;
  }

  function rosterPicker(state: SimState, actorId: number): HTMLElement {
    const wrap = el("div", "colony-roster-picker");
    wrap.setAttribute("aria-label", "Night roster");
    wrap.append(el("span", "colony-roster-label", "☾"));
    const current = nightPresetOf(state, actorId);
    for (const preset of ROSTER_PRESETS) {
      const pick = el("button",
        `colony-pick${current === preset.id ? " active" : ""}`, preset.label);
      pick.type = "button";
      pick.title = preset.hint;
      pick.setAttribute("aria-pressed", String(current === preset.id));
      pick.addEventListener("click", () => {
        if (setNightPreset(state, actorId, preset.id)) {
          notice(`Night roster: ${preset.label.toLowerCase()}.`);
          signature = "";
          update(state);
        }
      });
      wrap.append(pick);
    }
    return wrap;
  }

  let signature = "";
  function update(state: SimState): void {
    lastState = state;
    onboard.update(state);
    const model = clockModel(state.step, 1, state.seed);
    const clockText = `Day ${model.day} · ${model.time}`;
    if (clock.textContent !== clockText) clock.textContent = clockText;
    const cardModel = personCards(state);
    const inspector = selection ? inspectorFor(state, selection) : null;
    if (selection && !inspector) selection = null;
    tasks.update(state);
    if (tasks.speedHeld !== held) { held = tasks.speedHeld; paintSpeed(); }
    const night = alertBoard(state).night;
    if (night && !nightSnap) nightSnap = nightSnapshot(state);
    if (!night && nightSnap) {
      dawn = dawnSummary(nightSnap, state);
      nightSnap = null;
      signature = "";
    }
    dawnCard.hidden = !dawn;
    if (dawn && dawnCard.dataset.shown !== dawn.lines.join("|")) {
      dawnCard.dataset.shown = dawn.lines.join("|");
      const close = el("button", "colony-close", "Close");
      close.type = "button";
      close.addEventListener("click", () => {
        dawn = null; dawnCard.hidden = true;
      });
      dawnCard.replaceChildren(
        el("strong", "colony-dawn-title", `🌅 ${dawn.title}`),
        ...dawn.lines.map((line) => el("p", "colony-line", line)), close);
    }
    const host = hostModel(state);
    const pinned = taskRows(state).filter((r) => r.pinnedTo);
    const next = JSON.stringify([cardModel, selection, inspector, pinned,
      host, selection?.kind === "person"
        ? nightPresetOf(state, selection.id) : null]);
    if (next === signature) return;
    signature = next;

    cards.replaceChildren(...cardModel.map((card) => {
      const button = el("button",
        `colony-card${card.warning ? " warning" : ""}` +
        `${card.taken ? " taken" : ""}${card.offer ? " offer" : ""}` +
        `${card.watch ? " watch" : ""}` +
        `${selection?.kind === "person" && selection.id === card.id ? " selected" : ""}`);
      button.type = "button";
      button.title = card.doing;
      button.setAttribute("aria-label",
        `${card.name}${card.host ? ", host" : ""}` +
        `${card.taken ? ", taken over" : ""}${card.offer ? ", daimon offer" : ""}` +
        `${card.watch ? ", on watch" : ""}` +
        `, ${card.doing}, mood ${card.mood}` +
        `${card.signs ? `, witness signs ${card.signs}` : ""}`);
      const dot = el("span", "colony-dot");
      dot.style.background = card.colour;
      const mood = el("span", "colony-mood",
        card.taken ? "taken" : card.offer ? "offer"
          : card.watch ? "watch" : card.mood);
      button.append(dot,
        el("span", "colony-card-name", card.host ? `${card.name} ★` : card.name),
        el("span", "colony-glyph", card.glyph), mood);
      if (card.signs) button.append(el("span", "colony-signs", card.signs));
      button.addEventListener("click", () => select({ kind: "person", id: card.id }));
      return button;
    }));

    sheet.hidden = !inspector;
    if (!inspector) return;
    sheetTitle.textContent = inspector.title;
    const body: HTMLElement[] = [el("p", "colony-sub", inspector.subtitle)];
    if (inspector.chips.length) {
      const row = el("div", "colony-chips");
      for (const chip of inspector.chips) {
        const node = el("span",
          `colony-chip${chip.low ? " low" : ""}`,
          `${chip.icon} ${chip.value}`);
        node.title = `${chip.label} ${chip.value}`;
        node.setAttribute("aria-label", `${chip.label} ${chip.value}`);
        row.append(node);
      }
      body.push(row);
    }
    if (inspector.pills.length) {
      const row = el("div", "colony-pills");
      for (const pill of inspector.pills) {
        row.append(el("span", "colony-pill", pill));
      }
      body.push(row);
    }
    body.push(...inspector.lines.map((line) => el("p", "colony-line", line)));
    if (selection?.kind === "person") {
      const voice = host && host.hostId === selection.id
        ? hostPanel(host) : null;
      if (voice) body.push(voice);
      body.push(rosterPicker(state, selection.id));
    }
    const mine = selection?.kind === "person"
      ? pinned.filter((r) => r.pinnedTo ===
          state.actors.find((a) => a.id === selection?.id)?.name)
      : pinned;
    if (mine.length) {
      const row = el("div", "colony-pills");
      for (const r of mine) row.append(el("span", "colony-pill pinned",
        `📌 ${r.glyph} ${r.title} — ${r.pinnedTo}`));
      body.push(row);
    }
    if (inspector.verbs.length) {
      const verbs = el("div", "colony-verbs");
      for (const verb of inspector.verbs) {
        const button = el("button",
          `colony-verb${verb.route === "clearQueue" ? " clear" : ""}`,
          `${verb.icon} ${verb.label}`);
        button.type = "button";
        button.title = verb.detail ?? verb.label;
        button.setAttribute("aria-label", verb.detail ?? verb.label);
        button.addEventListener("click", () => { if (lastState) runVerb(lastState, verb); });
        verbs.append(button);
      }
      body.push(verbs);
    }
    if (inspector.gap) body.push(el("p", "colony-gap", inspector.gap));
    sheetBody.replaceChildren(...body);
  }

  function select(sel: ColonySelection | null): void {
    if (sel) { tasks.close(); onOpenPanel(); }
    selection = sel;
    signature = "";
    if (lastState) update(lastState);
  }

  return { update, select, openTasks: () => tasks.open(),
    closePanels: () => { tasks.close(); select(null); },
    get selection() { return selection; },
    get speed() { return held && speed === 3 ? 1 : speed; } };
}

// Tap = select; double-tap a person centres the free camera on them.
export function createColonyTap(deps: {
  ui: ColonyUi;
  pickActor(point: { x: number; y: number }): number | null;
  pickEntity(point: { x: number; y: number }): number | null;
  centreOn(actorId: number): void;
  tap(): void;
}): (point: { x: number; y: number }) => void {
  let lastActor: number | null = null;
  let lastAt = 0;
  return (point) => {
    const actorId = deps.pickActor(point);
    const now = performance.now();
    if (actorId !== null && lastActor === actorId && now - lastAt < 400) {
      deps.centreOn(actorId);
    }
    lastActor = actorId; lastAt = now;
    if (actorId !== null) deps.ui.select({ kind: "person", id: actorId });
    else {
      const entityId = deps.pickEntity(point);
      deps.ui.select(entityId !== null ? { kind: "thing", id: entityId } : null);
    }
    deps.tap();
  };
}
