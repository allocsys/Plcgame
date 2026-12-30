// Colony chrome (colony-plan.md §3): speed + clock, person cards,
// one compact inspector sheet (replaces, ≤55dvh), task list +
// alerts. Inspector pins are real rows via pinColonyOrder.
import { pinColonyOrder } from "../sim/colony.ts";
import { nightPresetOf } from "../sim/colony-night.ts";
import { hostPanel, rosterPicker } from "./colony-host.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { clockModel } from "../ui/model.ts";
import { hostModel } from "../ui/colony-host-model.ts";
import {
  inspectorFor, personCards, pinAssignee,
} from "../ui/colony-model.ts";
import type { ColonySelection, InspectorVerb } from "../ui/colony-model.ts";
import { alertBoard, taskRows } from "../ui/colony-tasks-model.ts";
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
  // Inspector, Work or alert detail up: escape/discovery yield.
  readonly panelOpen: boolean;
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
    () => { select(null); onOpenPanel(); }, send);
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

  let signature = "";
  let sheetSelKey = "";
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

    const cardsLeft = cards.scrollLeft;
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
        `${card.signs ? `, witness signs ${card.signs}` : ""}` +
        `${card.residue ? `, voice residue ${card.residue}` : ""}`);
      const dot = el("span", "colony-dot");
      dot.style.background = card.colour;
      const mood = el("span", "colony-mood",
        card.taken ? "taken" : card.offer ? "offer"
          : card.watch ? "watch" : card.mood);
      button.append(dot,
        el("span", "colony-card-name", card.host ? `${card.name} ★` : card.name),
        el("span", "colony-glyph", card.glyph), mood);
      if (card.signs) button.append(el("span", "colony-signs", card.signs));
      else if (card.residue) {
        const chip = el("span", "colony-signs residue", card.residue);
        chip.title = "Still carries the voice's residue";
        button.append(chip);
      }
      button.addEventListener("click", () => select({ kind: "person", id: card.id }));
      return button;
    }));
    cards.scrollLeft = cardsLeft;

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
        ? hostPanel(host, send, notice) : null;
      if (voice) body.push(voice);
      body.push(rosterPicker(state, selection.id, notice,
        () => { signature = ""; update(state); }));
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
    // Live repaint preserves scroll for the same selection; a new
    // selection starts at the top. No pause.
    const selKey = selection ? `${selection.kind}:${selection.id}` : "";
    const scrollTop = selKey === sheetSelKey ? sheetBody.scrollTop : 0;
    sheetSelKey = selKey;
    sheetBody.replaceChildren(...body);
    sheetBody.scrollTop = Math.min(scrollTop,
      Math.max(0, sheetBody.scrollHeight - sheetBody.clientHeight));
  }

  function select(sel: ColonySelection | null): void {
    if (sel) { tasks.close(); onOpenPanel(); }
    selection = sel;
    signature = "";
    if (lastState) update(lastState);
  }

  return { update, select, openTasks: () => tasks.open(),
    closePanels: () => { tasks.close(); select(null); },
    get panelOpen() {
      return selection !== null || tasks.isOpen || tasks.detailOpen;
    },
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
