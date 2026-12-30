// Colony C-3 task list + alerts (colony-plan.md §3): left-edge tab
// opens the list; alert icons v2 rail top-left under the clock,
// tap expands one explanatory detail, tap again jumps the camera.
// Every edit goes through sim/colony.ts commands (add/pin/stock
// plus C-4 removeColonyTask/reorderColonyTask/setColonyPriority)
// so rows persist in sim state/save — no direct state edits.
// C-5: Defence section (place wall/gate, gate states, watch).
import {
  addColonyTask, colonyRows, removeColonyTask, reorderColonyTask,
  setColonyPriority, setStockTarget,
} from "../sim/colony.ts";
import { defenceView } from "../ui/colony-defence-model.ts";
import { setNightPreset } from "../sim/colony-night.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import {
  ROSTER_PRESETS, STOCK_GOODS, TASK_VERBS, alertBoard, recruitView,
  restoredScrollTop, rosterRows, scrollAnchor, stockCover, stockRows,
  taskRows,
} from "../ui/colony-tasks-model.ts";
import type { ScrollRow } from "../ui/colony-tasks-model.ts";
import type { StockGood } from "../ui/colony-tasks-model.ts";
import { EMPTY_ALERTS, EMPTY_TASKS } from "../ui/colony-onboarding-model.ts";
import { kinAsk } from "../ui/colony-alerts-model.ts";
import { createColonyAlertsUi } from "./colony-alerts.ts";
import type { PanelUnlocks } from "../ui/colony-onboarding-model.ts";

export interface ColonyTasksUi {
  update(state: SimState): void;
  open(): void;
  close(): void;
  // C-6 prep progressive unlock (onboarding stages).
  setUnlocks(unlocks: PanelUnlocks): void;
  // Sim danger lock (colony-night speedHeld): chrome holds 1x.
  readonly speedHeld: boolean;
  readonly isOpen: boolean;
  readonly detailOpen: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string, label: string,
  onClick: () => void): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.addEventListener("click", onClick);
  return node;
}

// Priorities as rank steps so reorder/add/remove stay unambiguous;
// pinned rows keep 999 and always sit on top for their person.
function renumber(state: SimState): void {
  const rows = colonyRows(state).filter((r) => r.pinnedTo === undefined);
  rows.forEach((row, i) =>
    setColonyPriority(state, row.id, (rows.length - i) * 10));
}

export function createColonyTasksUi(
  root: HTMLElement,
  notice: (text: string) => void,
  jumpTo: (x: number, y: number) => void,
  onPlace: (recipe: string) => void = () => undefined,
  onOpen: () => void = () => undefined,
  send: (command: Command) => void = () => undefined,
): ColonyTasksUi {
  let open = false;
  let lastState: SimState | null = null;
  let signature = "";
  let speedHeld = false;
  let unlocks: PanelUnlocks =
    { cards: true, tasks: true, alerts: true, roster: true };

  const tab = button("colony-tasks-tab", "☰ Work", "Open task list", () => {
    open = !open;
    if (open) onOpen();
    signature = "";
    if (lastState) update(lastState);
  });
  const alertsUi = createColonyAlertsUi(root, notice, jumpTo, send);
  const panel = el("section", "colony-tasks");
  panel.hidden = true;
  panel.setAttribute("aria-label", "Task list");
  // Persistent head/body (like inspector sheetBody): repainting
  // into the same scrolling body keeps scroll alive; a fresh
  // body per paint reset scrollTop to 0 on every live update.
  const head = el("div", "colony-tasks-head");
  head.append(el("strong", "colony-tasks-title", "Work"),
    button("colony-close", "Close", "Close task list", () => {
      open = false; signature = "";
      if (lastState) update(lastState);
    }));
  const body = el("div", "colony-tasks-body");
  panel.append(head, body);
  root.append(tab, panel);

  const edit = (fn: (state: SimState) => void): void => {
    if (!lastState) return;
    fn(lastState);
    signature = "";
    update(lastState);
  };

  const move = (id: number, dir: -1 | 1): void => edit((state) => {
    // Pinned rows (999) always sit on top; never swap into them.
    const rows = colonyRows(state);
    const neighbour = rows[rows.findIndex((r) => r.id === id) + dir];
    if (!neighbour || neighbour.pinnedTo !== undefined) return;
    if (reorderColonyTask(state, id, dir)) renumber(state);
  });

  const remove = (id: number): void => edit((state) => {
    if (removeColonyTask(state, id)) {
      renumber(state);
      notice("Task removed.");
    }
  });

  const stockStep = (good: StockGood, delta: number): void => edit((state) => {
    const colony = state.colony;
    if (!colony) return;
    const row = colony.tasks.find(
      (r) => r.stockItem === good.item && r.pinnedTo === undefined);
    const current = colony.targets[good.item] ?? 0;
    const next = Math.max(0, Math.min(99, current + delta));
    if (next === 0) {
      if (row) removeColonyTask(state, row.id);
      renumber(state);
      notice(`${good.label} stock target cleared.`);
      return;
    }
    setStockTarget(state, good.act, good.item, next, row?.priority ?? 1);
    renumber(state);
    notice(`Keep ${next} ${good.label.toLowerCase()} in packs.`);
  });

  const scrollRows = (): ScrollRow[] =>
    [...body.children].map((node, i) => {
      const n = node as HTMLElement;
      return { key: n.dataset.key ?? `#${i}`,
        top: n.offsetTop, height: n.offsetHeight };
    });

  function paintPanel(state: SimState): void {
    const nodes: HTMLElement[] = [];
    const push = (node: HTMLElement, key: string): void => {
      node.dataset.key = key;
      nodes.push(node);
    };
    const rows = taskRows(state);
    if (!rows.length) {
      push(el("p", "colony-empty", EMPTY_TASKS), "empty");
    }
    // Stock pill: − target + (26px steppers, hit area in CSS).
    const pill = (good: StockGood, target: number | null): HTMLElement => {
      const node = el("span", "colony-stock-pill");
      node.append(
        button("colony-pill-step", "−", `Lower ${good.label} target`,
          () => stockStep(good, -1)),
        el("span", "colony-pill-target", String(target ?? 0)),
        button("colony-pill-step", "+", `Raise ${good.label} target`,
          () => stockStep(good, 1)),
      );
      return node;
    };
    for (const row of rows) {
      const node = el("div",
        `colony-task${row.glyph === "!" ? " blocked" : ""}` +
        `${row.glyph === "✓" ? " done" : ""}`);
      node.title = `${row.title} — ${row.detail}`;
      const main = el("div", "colony-task-main");
      const title = el("span", "colony-task-title", row.title);
      title.append(el("span", "colony-task-glyph", ` ${row.glyph}`));
      main.append(title, el("span", "colony-task-detail",
        !row.stock && row.glyph === "!"
          ? `${row.detail} — ${row.reason}` : row.detail));
      node.append(
        el("span", "colony-task-rank", String(row.rank)),
        el("span", "colony-task-icon", row.icon),
        main,
      );
      if (row.stock) {
        const good = STOCK_GOODS.find((g) => g.item === row.stock?.item);
        if (good) node.append(pill(good, row.stock.target));
      }
      const tools = el("div", "colony-task-tools");
      if (!row.pinnedTo) {
        tools.append(
          button("colony-tool", "↑", `Move ${row.title} up`, () => move(row.id, -1)),
          button("colony-tool", "↓", `Move ${row.title} down`, () => move(row.id, 1)),
        );
      }
      tools.append(button("colony-tool danger", "✕",
        `Remove ${row.title}`, () => remove(row.id)));
      node.append(tools);
      push(node, `task-${row.id}`);
    }

    push(el("h3", "colony-tasks-sub", "Add work"), "sub-add");
    const verbs = el("div", "colony-verbs");
    for (const verb of TASK_VERBS) {
      verbs.append(button("colony-verb", verb.label, `Add task: ${verb.label}`,
        () => edit((s) => {
          addColonyTask(s, verb.act, 1);
          renumber(s);
          notice(`${verb.label} added to the list.`);
        })));
    }
    push(verbs, "add-verbs");

    push(el("h3", "colony-tasks-sub", "Stock targets"), "sub-stock");
    const cover = stockCover(state);
    push(el("p", "colony-line",
      `Food covers about ${Number.isFinite(cover.days) ? cover.days.toFixed(1) : "many"} day(s) ` +
      `for ${cover.heads} mouth(s) — targets keep the rest coming.`), "cover");
    for (const good of stockRows(state)) {
      const node = el("div", "colony-stock");
      node.title = `${good.label} — ${good.current} in packs` +
        (good.target === null ? "" : ` / keep ${good.target}`);
      const label = el("span", "colony-stock-label",
        `${good.label} · ${good.current} in packs`);
      if (good.coverDays !== null) {
        label.append(el("span", "colony-cover",
          ` · ${good.coverDays.toFixed(1)}d`));
      }
      node.append(label, pill(good, good.target));
      push(node, `stock-${good.item}`);
    }
    // C-5 defence: place wall/gate (ghost preview, nearest hand
    // builds), gate states, watch roster, noise gap.
    const defence = defenceView(state);
    push(el("h3", "colony-tasks-sub", "Defence"), "sub-defence");
    push(el("p", "colony-line", defence.headline), "defence-head");
    const build = el("div", "colony-verbs");
    for (const [recipe, label] of [["wall", "🧱 Place wall · 2 wood"],
      ["gate", "🚪 Place gate · 4 wood"]] as const) {
      build.append(button("colony-verb", label, `${label}: pick a tile`,
        () => { open = false; signature = ""; onPlace(recipe); }));
    }
    push(build, "build");
    for (const gate of defence.gates) {
      push(button(
        `colony-gate${gate.open ? " open" : ""}`,
        `${gate.open ? "⚠ " : ""}${gate.label} — tap to look`,
        `${gate.label}. Tap to jump camera there.`,
        () => { jumpTo(gate.x, gate.y); notice(gate.label); }),
        `gate-${gate.x}-${gate.y}`);
    }
    push(el("p", "colony-line", defence.watchers.length
      ? `Watch: ${defence.watchers.map((w) =>
          `${w.name}${w.onWatchNow ? " 👁 on watch now" : w.awake ? " (awake)" : " (asleep)"}`).join(" · ")}`
      : "Watch: nobody on the watch roster — set one below."), "watch");
    push(el("p", "colony-gap",
      "Noise: the sim does not track household noise yet, so no " +
      "indicator — it lands with the C-5 defence sim."), "noise-gap");
    push(el("h3", "colony-tasks-sub", "Night roster"), "sub-roster");
    if (!unlocks.roster) {
      push(el("p", "colony-empty",
        "🔒 The night roster unlocks later on day one — " +
        "finish the short tour first."), "roster-gated");
    }
    for (const row of unlocks.roster ? rosterRows(state) : []) {
      const node = el("div", "colony-roster");
      node.append(el("span", "colony-roster-name",
        `${row.name}${row.asleep ? " ☾" : ""} · ${row.phase}`));
      const picker = el("div", "colony-roster-picker");
      for (const preset of ROSTER_PRESETS) {
        const pick = button(
          `colony-pick${row.preset === preset.id ? " active" : ""}`,
          preset.label,
          `${row.name}: ${preset.label} — ${preset.hint}`,
          () => edit((s) => {
            if (setNightPreset(s, row.id, preset.id)) {
              notice(`${row.name} on ${preset.label.toLowerCase()} roster.`);
            }
          }));
        pick.setAttribute("aria-pressed", String(row.preset === preset.id));
        picker.append(pick);
      }
      node.append(picker);
      push(node, `roster-${row.id}`);
    }

    const recruit = recruitView(state);
    push(el("h3", "colony-tasks-sub", "Recruitment"), "sub-recruit");
    push(el("p", "colony-line",
      `${recruit.canRecruit ? "✓ " : ""}${recruit.headline}`), "recruit-head");
    push(el("p", "colony-line", recruit.detail), "recruit-detail");
    // Live repaint, same body: preserve scroll via anchor row.
    const anchor = scrollAnchor(scrollRows(), body.scrollTop);
    body.replaceChildren(...nodes);
    body.scrollTop = restoredScrollTop(
      anchor, scrollRows(), body.scrollHeight - body.clientHeight);
  }

  function update(state: SimState): void {
    lastState = state;
    const board = alertBoard(state);
    speedHeld = board.speedHeld;
    const alertModel = board.alerts;
    const next = JSON.stringify([open, unlocks, taskRows(state),
      stockRows(state),
      board, unlocks.alerts ? kinAsk(state) : null,
      open ? rosterRows(state) : null,
      open ? recruitView(state) : null,
      open ? defenceView(state) : null]);
    if (next === signature) return;
    signature = next;
    tab.disabled = !unlocks.tasks;
    tab.classList.toggle("gated", !unlocks.tasks);
    tab.textContent = !unlocks.tasks ? "🔒 Work"
      : alertModel.length ? `☰ Work !${alertModel.length}` : "☰ Work";
    tab.setAttribute("aria-expanded", String(open));
    tab.title = unlocks.tasks ? "" : "Unlocks during the day-one tour";
    // Alerts stay hidden until their tour stage — except danger,
    // which always breaks through.
    const shownAlerts = unlocks.alerts ? alertModel
      : alertModel.filter((a) => a.severity === "danger");
    if (open) alertsUi.closeDetail(); // panels replace, never stack
    alertsUi.update(state, shownAlerts, unlocks.alerts);
    panel.hidden = !open;
    if (open) paintPanel(state);
  }

  return {
    update,
    open: () => { open = true; onOpen(); signature = ""; if (lastState) update(lastState); },
    close: () => {
      alertsUi.closeDetail();
      if (!open) return;
      open = false; signature = "";
      if (lastState) update(lastState);
    },
    setUnlocks: (next: PanelUnlocks) => {
      unlocks = next;
      if (!next.tasks) open = false;
      signature = "";
      if (lastState) update(lastState);
    },
    get speedHeld() { return speedHeld; },
    get isOpen() { return open; },
    get detailOpen() { return alertsUi.detailOpen; },
  };
}
