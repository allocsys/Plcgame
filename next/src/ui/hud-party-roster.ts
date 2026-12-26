// The Party sheet's roster (UI redesign): one row per companion with a
// need pip strip and a one-line task; tapping a row opens it (one at a
// time) to show needs, relationship, and the orders grouped as Stance,
// Give a job, Voice and Together, with Send away as a small link. An
// Everyone row holds rations and group jobs. DOM only; every button
// issues a sim command and the world never pauses.
import { RATIONS, RATION_LABELS } from "../rules/conduct.ts";
import type { Command } from "../sim/commands.ts";
import type { CompanionSheet } from "./party-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

export const STANCE_LABEL: Record<string, string> = {
  follow: "Follow", work: "Work", guard: "Guard",
};

// Which row is open: a companion id, "all" (Everyone), "none" (the player
// closed them), or null for the default.
export type PartyFocus = number | "all" | "none";
export interface PartyView {
  focus: PartyFocus | null;
}

// Companions whose "why" line is open (tapped on their job line).
const explained = new Set<number>();

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The open row: the player's choice, else the first companion with a low
// need, else the first companion.
export function openRow(view: PartyView, companions: CompanionSheet[]): PartyFocus {
  const f = view.focus;
  if (f === "all" || f === "none") return f;
  if (f !== null && companions.some((row) => row.id === f)) return f;
  const needy = companions.find((row) => row.bars.some((bar) => bar.state !== "ok"));
  return needy?.id ?? companions[0]?.id ?? "none";
}

function grid(buttons: HTMLButtonElement[]): HTMLElement {
  const box = el("div", "hud-grid");
  box.append(...buttons);
  return box;
}

function group(label: string, content: HTMLElement): HTMLElement {
  const box = el("div", "hud-roster-group");
  box.append(el("p", "hud-roster-label", label), content);
  return box;
}

function stanceSwitch(
  current: string, onPick: (stance: "follow" | "work" | "guard") => void,
): HTMLElement {
  const seg = el("div", "hud-seg");
  for (const stance of ["follow", "work", "guard"] as const) {
    const button = el("button", "hud-seg-btn", STANCE_LABEL[stance]);
    button.type = "button";
    button.classList.toggle("active", current === stance);
    button.addEventListener("click", () => { if (current !== stance) onPick(stance); });
    seg.append(button);
  }
  return seg;
}

function head(row: CompanionSheet, open: boolean, onToggle: () => void): HTMLElement {
  const button = el("button", "hud-roster-head");
  button.type = "button";
  button.setAttribute("aria-expanded", String(open));
  const avatar = el("span", "hud-party-avatar", row.initial);
  avatar.style.borderColor = row.colour;
  const text = el("span", "hud-roster-text");
  const name = el("span", "hud-roster-name", row.name);
  name.append(el("span", "hud-roster-role", ` \u00b7 ${row.role}`));
  text.append(name, el("span", "hud-row-sub hud-roster-doing",
    row.doing + (row.queue.length ? ` \u00b7 ${row.queue.length} queued` : "")));
  const pips = el("span", "hud-pips");
  for (const bar of row.bars) {
    const pip = el("i", "hud-pip");
    pip.dataset.state = bar.state;
    pip.title = `${bar.label} ${bar.value}`;
    pips.append(pip);
  }
  button.append(avatar, text, pips, el("span", "hud-vgroup-chev"));
  button.addEventListener("click", onToggle);
  return button;
}

function needsBlock(row: CompanionSheet): HTMLElement {
  const bars = el("div", "hud-party-bars");
  for (const bar of row.bars) {
    const line = el("div", "hud-party-bar");
    line.dataset.state = bar.state;
    const track = el("span", "hud-party-bar-track");
    const fill = el("span", "hud-party-bar-fill");
    fill.style.width = `${Math.round(bar.value)}%`;
    track.append(fill);
    line.append(el("span", "hud-party-bar-label", bar.label), track);
    bars.append(line);
  }
  return bars;
}

function relBlock(row: CompanionSheet): HTMLElement {
  const box = el("div", "hud-roster-rel");
  for (const [label, value] of [
    ["Bond", row.bond], ["Respect", row.respect], ["Grievance", row.grievance], ["Mood", row.mood],
  ] as const) {
    const cell = el("div", "hud-roster-cell");
    cell.append(el("span", "hud-roster-label", label), el("span", "hud-roster-value", value));
    box.append(cell);
  }
  return box;
}

function detail(
  row: CompanionSheet, onCommand: (command: Command) => void, rowButton: RowButton,
): HTMLElement {
  const box = el("div", "hud-roster-detail");
  const act = (command: Command) => () => onCommand(command);
  const wide = (label: string, command: Command): HTMLButtonElement => rowButton(label, act(command));
  box.append(el("p", "hud-row-sub", row.detail), el("p", "hud-row-sub", row.stats));
  box.append(needsBlock(row), relBlock(row));
  const chips = el("p", "hud-party-chips");
  chips.append(el("span", "hud-chip hud-chip-role", row.role),
    ...row.traits.map((trait) => el("span", "hud-chip", trait)));
  box.append(chips);
  const doing = el("button", "hud-party-doing-line",
    `${STANCE_LABEL[row.stance] ?? row.stance} \u2014 ${row.doing}` +
    (row.queue.length ? ` \u00b7 queued: ${row.queue.join(", ")}` : ""));
  doing.type = "button";
  const why = el("p", "hud-party-why", row.why);
  why.hidden = !explained.has(row.id);
  doing.addEventListener("click", () => {
    if (explained.has(row.id)) explained.delete(row.id); else explained.add(row.id);
    why.hidden = !explained.has(row.id);
  });
  box.append(doing, why);
  if (row.queue.length) box.append(grid([wide("Clear queue", { kind: "clearQueue", actor: row.id })]));
  if (row.reaction) box.append(el("p", "hud-party-reaction", row.reaction));
  if (row.counter) {
    box.append(grid([wide(`Accept counter: ${row.counter}`, { kind: "acceptCounter", actor: row.id })]));
  }
  const hand = row.whisper;
  if (hand) {
    const take = (order: Command): Command => ({ kind: "overshadow", actor: row.id, order });
    const orders = [wide("Come to me", take({ kind: "moveTo", actor: row.id, x: hand.x, y: hand.y }))];
    if (row.stokeFire !== null) {
      orders.push(wide("Feed the fire",
        take({ kind: "interact", actor: row.id, target: row.stokeFire, action: "stoke" })));
    }
    box.append(group("Overshadow (no asking)", grid(orders)));
  }
  box.append(group("Stance", stanceSwitch(row.stance,
    (stance) => onCommand({ kind: "stance", actor: row.id, stance }))));
  const jobs = [
    wide("Chop", { kind: "delegate", actor: row.id, action: "chop" }),
    wide("Forage", { kind: "delegate", actor: row.id, action: "forage" }),
    wide("Queue fish", { kind: "delegate", actor: row.id, action: "fish", queue: true }),
    wide("Hunt", { kind: "delegate", actor: row.id, action: "hunt" }),
    ...(row.scout.out
      ? [wide("Call back", { kind: "stop", actor: row.id })]
      : row.scout.sites.map((site) => wide(site.label,
        { kind: "delegate", actor: row.id, action: "search", target: site.id }))),
    wide("Split off", { kind: "split", actor: row.id }),
  ];
  box.append(group("Give a job", grid(jobs)));
  box.append(group("Together", grid([
    wide("Share food", { kind: "propose", actor: row.id, proposal: "feed" }),
    wide("Ask to share", { kind: "propose", actor: row.id, proposal: "share" }),
  ])));
  const dismiss = el("button", "hud-roster-away", "Send away");
  dismiss.type = "button";
  dismiss.addEventListener("click", () => {
    if (dismiss.dataset.armed) {
      onCommand({ kind: "dismiss", actor: row.id });
    } else {
      dismiss.dataset.armed = "1";
      dismiss.textContent = "Send them away? Tap again";
    }
  });
  box.append(dismiss);
  return box;
}

// The Everyone row: ration policy and orders for the whole party.
function everyone(
  ration: string, asksVoice: boolean, heroId: () => number,
  onCommand: (command: Command) => void, rowButton: RowButton,
): HTMLElement {
  const box = el("div", "hud-roster-detail");
  if (asksVoice) {
    box.append(el("p", "hud-row-sub",
      "He asks the voice how to share. Stay silent and he keeps the last policy."));
  }
  const seg = el("div", "hud-seg");
  for (const policy of RATIONS) {
    const button = el("button", "hud-seg-btn", RATION_LABELS[policy]);
    button.type = "button";
    button.classList.toggle("active", ration === policy);
    button.addEventListener("click", () => {
      if (ration !== policy) onCommand({ kind: "ration", actor: heroId(), policy });
    });
    seg.append(button);
  }
  box.append(group("Rations", seg));
  box.append(group("Everyone", grid([
    rowButton("Chop together", () => onCommand({ kind: "delegateAll", actor: heroId(), action: "chop" })),
    rowButton("Forage together", () => onCommand({ kind: "delegateAll", actor: heroId(), action: "forage" })),
  ])));
  return box;
}

export interface RosterArgs {
  body: HTMLElement;
  companions: CompanionSheet[];
  ration: string;
  rationLabel: string;
  asksVoice: boolean;
  heroId: () => number;
  onCommand: (command: Command) => void;
  rowButton: RowButton;
  view: PartyView;
  onFocus: (focus: PartyFocus) => void;
}

export function renderRoster(a: RosterArgs): void {
  const open = openRow(a.view, a.companions);
  for (const row of a.companions) {
    const isOpen = open === row.id;
    const item = el("div", "hud-roster-item");
    item.append(head(row, isOpen, () => a.onFocus(isOpen ? "none" : row.id)));
    if (isOpen) item.append(detail(row, a.onCommand, a.rowButton));
    a.body.append(item);
  }
  const isOpen = open === "all";
  const item = el("div", "hud-roster-item");
  const button = el("button", "hud-roster-head");
  button.type = "button";
  button.setAttribute("aria-expanded", String(isOpen));
  const text = el("span", "hud-roster-text");
  text.append(el("span", "hud-roster-name", "Everyone"),
    el("span", "hud-row-sub", `Rations: ${a.rationLabel}${a.asksVoice ? " \u00b7 he asks the voice" : ""}`));
  button.append(text, el("span", "hud-vgroup-chev"));
  button.addEventListener("click", () => a.onFocus(isOpen ? "none" : "all"));
  item.append(button);
  if (isOpen) item.append(everyone(a.ration, a.asksVoice, a.heroId, a.onCommand, a.rowButton));
  a.body.append(item);
}
