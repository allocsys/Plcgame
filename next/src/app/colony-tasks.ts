// Colony C-3 task list + alerts (colony-plan.md §3): left-edge tab
// opens the list; alert cards sit top-left, tap jumps the camera.
// Edits go through sim/colony.ts mutators (addColonyTask,
// setStockTarget) so rows persist in sim state/save. Remove and
// reorder have no sim API yet, so those two edit the task array
// directly here — flagged for Charlie, no sim files touched.
import {
  addColonyTask, colonyRows, setStockTarget, startColony,
} from "../sim/colony.ts";
import { setNightPreset } from "../sim/colony-night.ts";
import type { SimState } from "../sim/state.ts";
import {
  ROSTER_PRESETS, STOCK_GOODS, TASK_VERBS, alertBoard, recruitView,
  rosterRows, stockRows, taskRows,
} from "../ui/colony-tasks-model.ts";
import type { StockGood } from "../ui/colony-tasks-model.ts";

export interface ColonyTasksUi {
  update(state: SimState): void;
  open(): void;
  // Sim danger lock (colony-night speedHeld): chrome holds 1x.
  readonly speedHeld: boolean;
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

// Colony flag is on (this UI only exists then): make sure the sim
// list exists and is enabled, preserving rows from an old save.
function ensureColony(state: SimState): void {
  if (!state.colony) startColony(state);
  else state.colony.enabled = true;
}

// Priorities as rank steps so reorder/add/remove stay unambiguous;
// pinned rows keep 999 and always sit on top for their person.
function renumber(state: SimState): void {
  const rows = colonyRows(state).filter((r) => r.pinnedTo === undefined);
  rows.forEach((row, i) => { row.priority = (rows.length - i) * 10; });
}

export function createColonyTasksUi(
  root: HTMLElement,
  notice: (text: string) => void,
  jumpTo: (x: number, y: number) => void,
): ColonyTasksUi {
  let open = false;
  let lastState: SimState | null = null;
  let signature = "";
  let speedHeld = false;

  const tab = button("colony-tasks-tab", "☰ Work", "Open task list", () => {
    open = !open;
    signature = "";
    if (lastState) update(lastState);
  });
  const alerts = el("div", "colony-alerts");
  alerts.setAttribute("aria-label", "Alerts");
  const panel = el("section", "colony-tasks");
  panel.hidden = true;
  panel.setAttribute("aria-label", "Task list");
  root.append(alerts, tab, panel);

  const edit = (fn: (state: SimState) => void): void => {
    if (!lastState) return;
    ensureColony(lastState);
    fn(lastState);
    signature = "";
    update(lastState);
  };

  const move = (id: number, dir: -1 | 1): void => edit((state) => {
    const rows = colonyRows(state).filter((r) => r.pinnedTo === undefined);
    const i = rows.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    const a = rows[i] as typeof rows[number];
    rows[i] = rows[j] as typeof rows[number];
    rows[j] = a;
    rows.forEach((row, k) => { row.priority = (rows.length - k) * 10; });
  });

  const remove = (id: number): void => edit((state) => {
    const colony = state.colony;
    if (!colony) return;
    const row = colony.tasks.find((r) => r.id === id);
    colony.tasks = colony.tasks.filter((r) => r.id !== id);
    if (row?.stockItem && row.pinnedTo === undefined) {
      delete colony.targets[row.stockItem];
    }
    renumber(state);
    notice("Task removed.");
  });

  const stockStep = (good: StockGood, delta: number): void => edit((state) => {
    const colony = state.colony;
    if (!colony) return;
    const row = colony.tasks.find(
      (r) => r.stockItem === good.item && r.pinnedTo === undefined);
    const current = colony.targets[good.item] ?? 0;
    const next = Math.max(0, Math.min(99, current + delta));
    if (next === 0) {
      colony.tasks = colony.tasks.filter((r) => r !== row);
      delete colony.targets[good.item];
      renumber(state);
      notice(`${good.label} stock target cleared.`);
      return;
    }
    setStockTarget(state, good.act, good.item, next, row?.priority ?? 1);
    renumber(state);
    notice(`Keep ${next} ${good.label.toLowerCase()} in packs.`);
  });

  function paintPanel(state: SimState): void {
    const head = el("div", "colony-tasks-head");
    head.append(el("strong", "colony-tasks-title", "Work"),
      button("colony-close", "Close", "Close task list", () => {
        open = false; signature = ""; update(state);
      }));
    const body = el("div", "colony-tasks-body");
    const rows = taskRows(state);
    if (!rows.length) {
      body.append(el("p", "colony-line",
        "No work declared. Add a job or a stock target below — " +
        "people pull from the top of the list."));
    }
    for (const row of rows) {
      const node = el("div",
        `colony-task${row.glyph === "!" ? " blocked" : ""}` +
        `${row.glyph === "✓" ? " done" : ""}`);
      node.append(
        el("span", "colony-task-rank", String(row.rank)),
        el("span", "colony-task-icon", row.icon),
      );
      const main = el("div", "colony-task-main");
      main.append(el("span", "colony-task-title", row.title),
        el("span", "colony-task-detail",
          row.glyph === "!" ? `${row.detail} — ${row.reason}` : row.detail));
      node.append(main, el("span", "colony-task-glyph", row.glyph));
      const tools = el("div", "colony-task-tools");
      if (!row.pinnedTo) {
        tools.append(
          button("colony-tool", "↑", `Move ${row.title} up`, () => move(row.id, -1)),
          button("colony-tool", "↓", `Move ${row.title} down`, () => move(row.id, 1)),
        );
      }
      if (row.stock) {
        const good = STOCK_GOODS.find((g) => g.item === row.stock?.item);
        if (good) tools.append(
          button("colony-tool", "−", `Lower ${good.label} target`,
            () => stockStep(good, -1)),
          button("colony-tool", "+", `Raise ${good.label} target`,
            () => stockStep(good, 1)),
        );
      }
      tools.append(button("colony-tool danger", "✕",
        `Remove ${row.title}`, () => remove(row.id)));
      node.append(tools);
      body.append(node);
    }

    body.append(el("h3", "colony-tasks-sub", "Add work"));
    const verbs = el("div", "colony-verbs");
    for (const verb of TASK_VERBS) {
      verbs.append(button("colony-verb", verb.label, `Add task: ${verb.label}`,
        () => edit((s) => {
          addColonyTask(s, verb.act, 1);
          renumber(s);
          notice(`${verb.label} added to the list.`);
        })));
    }
    body.append(verbs);

    body.append(el("h3", "colony-tasks-sub", "Stock targets"));
    for (const good of stockRows(state)) {
      const node = el("div", "colony-stock");
      node.append(el("span", "colony-stock-label",
        `${good.label} — ${good.current} in packs` +
        (good.target === null ? "" : ` / keep ${good.target}`)));
      node.append(
        button("colony-tool", "−", `Lower ${good.label} target`,
          () => stockStep(good, -1)),
        button("colony-tool", "+", `Raise ${good.label} target`,
          () => stockStep(good, 1)),
      );
      body.append(node);
    }
    body.append(el("h3", "colony-tasks-sub", "Night roster"));
    for (const row of rosterRows(state)) {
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
      body.append(node);
    }

    const recruit = recruitView(state);
    body.append(el("h3", "colony-tasks-sub", "Recruitment"));
    body.append(el("p", "colony-line",
      `${recruit.canRecruit ? "✓ " : ""}${recruit.headline}`));
    body.append(el("p", "colony-line", recruit.detail));
    panel.replaceChildren(head, body);
  }

  function update(state: SimState): void {
    lastState = state;
    ensureColony(state);
    const board = alertBoard(state);
    speedHeld = board.speedHeld;
    const alertModel = board.alerts;
    const next = JSON.stringify([open, taskRows(state), stockRows(state),
      board, open ? rosterRows(state) : null,
      open ? recruitView(state) : null]);
    if (next === signature) return;
    signature = next;
    tab.textContent = alertModel.length ? `☰ Work !${alertModel.length}` : "☰ Work";
    tab.setAttribute("aria-expanded", String(open));
    alerts.replaceChildren(...alertModel.slice(0, 3).map((alert) => {
      const card = button(
        `colony-alert${alert.severity === "danger" ? " danger" : ""}`, "",
        `Alert: ${alert.message} Tap to jump camera there.`,
        () => { jumpTo(alert.x, alert.y); notice(alert.message); });
      card.append(el("span", "colony-alert-glyph", alert.glyph),
        el("span", "colony-alert-text", alert.message));
      return card;
    }));
    if (alertModel.length > 3) {
      alerts.append(button("colony-alert more", `+${alertModel.length - 3} more alerts`,
        "Open task list to see all alerts", () => {
          open = true; signature = ""; update(state);
        }));
    }
    panel.hidden = !open;
    alerts.hidden = open;
    if (open) paintPanel(state);
  }

  return {
    update,
    open: () => { open = true; signature = ""; if (lastState) update(lastState); },
    get speedHeld() { return speedHeld; },
  };
}
