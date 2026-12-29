// Colony C-3 task list + alerts (colony-plan.md §3): left-edge tab
// opens the list; alert cards sit top-left, tap jumps the camera.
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
import type { SimState } from "../sim/state.ts";
import {
  ROSTER_PRESETS, STOCK_GOODS, TASK_VERBS, alertBoard, recruitView,
  rosterRows, stockCover, stockRows, taskRows,
} from "../ui/colony-tasks-model.ts";
import type { StockGood } from "../ui/colony-tasks-model.ts";
import { EMPTY_ALERTS, EMPTY_TASKS } from "../ui/colony-onboarding-model.ts";
import type { PanelUnlocks } from "../ui/colony-onboarding-model.ts";

export interface ColonyTasksUi {
  update(state: SimState): void;
  open(): void;
  close(): void;
  // C-6 prep progressive unlock (onboarding stages).
  setUnlocks(unlocks: PanelUnlocks): void;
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
  const alerts = el("div", "colony-alerts");
  alerts.setAttribute("aria-label", "Alerts");
  const panel = el("section", "colony-tasks");
  panel.hidden = true;
  panel.setAttribute("aria-label", "Task list");
  root.append(alerts, tab, panel);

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

  function paintPanel(state: SimState): void {
    const head = el("div", "colony-tasks-head");
    head.append(el("strong", "colony-tasks-title", "Work"),
      button("colony-close", "Close", "Close task list", () => {
        open = false; signature = ""; update(state);
      }));
    const body = el("div", "colony-tasks-body");
    const rows = taskRows(state);
    if (!rows.length) {
      body.append(el("p", "colony-empty", EMPTY_TASKS));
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
    const cover = stockCover(state);
    body.append(el("p", "colony-line",
      `Food covers about ${Number.isFinite(cover.days) ? cover.days.toFixed(1) : "many"} day(s) ` +
      `for ${cover.heads} mouth(s) — targets keep the rest coming.`));
    for (const good of stockRows(state)) {
      const node = el("div", "colony-stock");
      const label = el("span", "colony-stock-label",
        `${good.label} — ${good.current} in packs` +
        (good.target === null ? "" : ` / keep ${good.target}`));
      if (good.coverDays !== null) {
        label.append(el("span", "colony-cover",
          ` · ${good.coverDays.toFixed(1)}d cover`));
      }
      node.append(label);
      node.append(
        button("colony-tool", "−", `Lower ${good.label} target`,
          () => stockStep(good, -1)),
        button("colony-tool", "+", `Raise ${good.label} target`,
          () => stockStep(good, 1)),
      );
      body.append(node);
    }
    // C-5 defence: place wall/gate (ghost preview, nearest hand
    // builds), gate states, watch roster, noise gap.
    const defence = defenceView(state);
    body.append(el("h3", "colony-tasks-sub", "Defence"));
    body.append(el("p", "colony-line", defence.headline));
    const build = el("div", "colony-verbs");
    for (const [recipe, label] of [["wall", "🧱 Place wall · 2 wood"],
      ["gate", "🚪 Place gate · 4 wood"]] as const) {
      build.append(button("colony-verb", label, `${label}: pick a tile`,
        () => { open = false; signature = ""; onPlace(recipe); }));
    }
    body.append(build);
    for (const gate of defence.gates) {
      body.append(button(
        `colony-gate${gate.open ? " open" : ""}`,
        `${gate.open ? "⚠ " : ""}${gate.label} — tap to look`,
        `${gate.label}. Tap to jump camera there.`,
        () => { jumpTo(gate.x, gate.y); notice(gate.label); }));
    }
    body.append(el("p", "colony-line", defence.watchers.length
      ? `Watch: ${defence.watchers.map((w) =>
          `${w.name}${w.onWatchNow ? " 👁 on watch now" : w.awake ? " (awake)" : " (asleep)"}`).join(" · ")}`
      : "Watch: nobody on the watch roster — set one below."));
    body.append(el("p", "colony-gap",
      "Noise: the sim does not track household noise yet, so no " +
      "indicator — it lands with the C-5 defence sim."));
    body.append(el("h3", "colony-tasks-sub", "Night roster"));
    if (!unlocks.roster) {
      body.append(el("p", "colony-empty",
        "🔒 The night roster unlocks later on day one — " +
        "finish the short tour first."));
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
    const board = alertBoard(state);
    speedHeld = board.speedHeld;
    const alertModel = board.alerts;
    const next = JSON.stringify([open, unlocks, taskRows(state),
      stockRows(state),
      board, open ? rosterRows(state) : null,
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
    alerts.replaceChildren(...shownAlerts.slice(0, 3).map((alert) => {
      const card = button(
        `colony-alert${alert.severity === "danger" ? " danger" : ""}`, "",
        `Alert: ${alert.message} Tap to jump camera there.`,
        () => { jumpTo(alert.x, alert.y); notice(alert.message); });
      card.append(el("span", "colony-alert-glyph", alert.glyph),
        el("span", "colony-alert-text", alert.message));
      return card;
    }));
    if (shownAlerts.length > 3) {
      alerts.append(button("colony-alert more", `+${shownAlerts.length - 3} more alerts`,
        "Open task list to see all alerts", () => {
          open = true; onOpen(); signature = ""; update(state);
        }));
    }
    if (unlocks.alerts && !alertModel.length) {
      alerts.append(el("p", "colony-alerts-empty", EMPTY_ALERTS));
    }
    panel.hidden = !open;
    alerts.hidden = open;
    if (open) paintPanel(state);
  }

  return {
    update,
    open: () => { open = true; onOpen(); signature = ""; if (lastState) update(lastState); },
    close: () => { if (!open) return; open = false; signature = ""; if (lastState) update(lastState); },
    setUnlocks: (next: PanelUnlocks) => {
      unlocks = next;
      if (!next.tasks) open = false;
      signature = "";
      if (lastState) update(lastState);
    },
    get speedHeld() { return speedHeld; },
  };
}
