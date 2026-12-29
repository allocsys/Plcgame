// Colony C-1 chrome (colony-plan.md §3): speed + clock top centre,
// person cards along the bottom, and one selection inspector sheet
// that replaces (never stacks) and caps at ~55dvh. DOM only; orders
// leave as existing delegate/queueJob/clearQueue commands.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { clockModel } from "../ui/model.ts";
import {
  inspectorFor, personCards, pinAssignee,
} from "../ui/colony-model.ts";
import type { ColonySelection, InspectorVerb } from "../ui/colony-model.ts";
import "./colony.css";

export type ColonySpeed = 0 | 1 | 3;

export interface ColonyUi {
  update(state: SimState): void;
  select(sel: ColonySelection | null): void;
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
): ColonyUi {
  document.body.classList.add("colony");
  let selection: ColonySelection | null = null;
  let speed: ColonySpeed = 1;
  let lastState: SimState | null = null;
  const pins: string[] = []; // C-1 stub; C-2 task list owns pinned orders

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
  const paintSpeed = (): void => {
    for (const [value, button] of speedButtons) {
      button.classList.toggle("active", value === speed);
      button.setAttribute("aria-pressed", String(value === speed));
    }
  };
  paintSpeed();

  const cards = el("div", "colony-cards");
  cards.setAttribute("aria-label", "People");

  const sheet = el("section", "colony-inspector");
  sheet.hidden = true;
  const sheetHead = el("div", "colony-inspector-head");
  const sheetTitle = el("strong", "colony-inspector-title");
  const sheetClose = el("button", "colony-close", "Close");
  sheetClose.type = "button";
  sheetClose.addEventListener("click", () => select(null));
  sheetHead.append(sheetTitle, sheetClose);
  const sheetBody = el("div", "colony-inspector-body");
  sheet.append(sheetHead, sheetBody);
  root.append(bar, cards, sheet);

  function runVerb(state: SimState, verb: InspectorVerb): void {
    if (!selection || !verb.route) return;
    let actor: number | null = null;
    if (selection.kind === "person") actor = selection.id;
    else {
      const e = state.entities.find((x) => x.id === selection?.id);
      actor = e ? pinAssignee(state, e.x, e.y)?.id ?? null : null;
    }
    if (actor === null) { notice("Nobody can take that order yet."); return; }
    if (verb.route === "delegate" && verb.action) {
      send({ kind: "delegate", actor, action: verb.action, target: verb.target });
    } else if (verb.route === "queueJob") {
      send({ kind: "queueJob", actor, action: verb.action, target: verb.target, rest: verb.rest });
    } else if (verb.route === "clearQueue") {
      send({ kind: "clearQueue", actor });
    }
    const who = state.actors.find((a) => a.id === actor)?.name ?? "Someone";
    pins.unshift(`${verb.label.replace(/^(Pin|Queue): /, "")} — ${who}`);
    pins.splice(4);
    notice(`${verb.label} → ${who}`);
    signature = ""; // repaint with the pin stub updated
    if (lastState) update(lastState);
  }

  let signature = "";
  function update(state: SimState): void {
    lastState = state;
    const model = clockModel(state.step, 1, state.seed);
    const clockText = `Day ${model.day} · ${model.time}`;
    if (clock.textContent !== clockText) clock.textContent = clockText;
    const cardModel = personCards(state);
    const inspector = selection ? inspectorFor(state, selection) : null;
    if (selection && !inspector) selection = null;
    const next = JSON.stringify([cardModel, selection, inspector, pins]);
    if (next === signature) return;
    signature = next;

    cards.replaceChildren(...cardModel.map((card) => {
      const button = el("button",
        `colony-card${card.warning ? " warning" : ""}` +
        `${selection?.kind === "person" && selection.id === card.id ? " selected" : ""}`);
      button.type = "button";
      button.title = card.doing;
      button.setAttribute("aria-label",
        `${card.name}${card.host ? ", host" : ""}, ${card.doing}, mood ${card.mood}`);
      const dot = el("span", "colony-dot");
      dot.style.background = card.colour;
      button.append(dot,
        el("span", "colony-card-name", card.host ? `${card.name} ★` : card.name),
        el("span", "colony-glyph", card.glyph),
        el("span", "colony-mood", card.mood));
      button.addEventListener("click", () => select({ kind: "person", id: card.id }));
      return button;
    }));

    sheet.hidden = !inspector;
    if (!inspector) return;
    sheetTitle.textContent = inspector.title;
    const body: HTMLElement[] = [
      el("p", "colony-sub", inspector.subtitle),
      ...inspector.lines.map((line) => el("p", "colony-line", line)),
    ];
    if (pins.length) body.push(el("p", "colony-line", `Pinned (stub): ${pins.join(" · ")}`));
    if (inspector.verbs.length) {
      const verbs = el("div", "colony-verbs");
      for (const verb of inspector.verbs) {
        const button = el("button", "colony-verb", verb.label);
        button.type = "button";
        button.addEventListener("click", () => { if (lastState) runVerb(lastState, verb); });
        verbs.append(button);
      }
      body.push(verbs);
    }
    if (inspector.gap) body.push(el("p", "colony-gap", inspector.gap));
    sheetBody.replaceChildren(...body);
  }

  function select(sel: ColonySelection | null): void {
    selection = sel;
    signature = "";
    if (lastState) update(lastState);
  }

  return { update, select, get selection() { return selection; }, get speed() { return speed; } };
}

// Flag helpers (kept here so main.ts stays under the size cap).
export async function colonyEnabled(
  storage: { get(key: string): unknown }, params: URLSearchParams, direct: boolean,
): Promise<boolean> {
  const param = params.get("colony");
  if (!direct) return false;
  if (param !== null) return param === "1";
  return await Promise.resolve(storage.get("plcgame.colony")).catch(() => null) === "1";
}

export function colonyToggle(
  storage: { set(key: string, value: string): unknown }, saveNow: () => void,
): (on: boolean) => void {
  return (on) => {
    saveNow();
    void Promise.resolve(storage.set("plcgame.colony", on ? "1" : "0"))
      .catch(() => undefined).then(() => {
        const url = new URL(location.href);
        url.searchParams.delete("colony");
        location.href = url.toString();
      });
  };
}

// Tap = select; double-tap a person centres the free camera on them.
export function createColonyTap(deps: {
  ui: ColonyUi;
  pickActor(point: { x: number; y: number }): number | null;
  pickEntity(point: { x: number; y: number }): number | null;
  centreOn(actorId: number): void;
  closeWheel(): void;
  tap(): void;
}): (point: { x: number; y: number }) => void {
  let lastActor: number | null = null;
  let lastAt = 0;
  return (point) => {
    deps.closeWheel();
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
