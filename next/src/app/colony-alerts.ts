// Alert icons v2 rail (top-left under the clock): 44px
// kind-group icons, worst first, red danger / amber warn, count
// badge, +N overflow, kin ask pill, all-quiet check. Tap expands
// ONE explanatory detail (replaces any other); each alert in it
// tap-jumps the camera. Grouping: ui/colony-alerts-model.ts.
import { alertRail, kinAsk } from "../ui/colony-alerts-model.ts";
import type { AlertGroup, KinAsk } from "../ui/colony-alerts-model.ts";
import { EMPTY_ALERTS } from "../ui/colony-onboarding-model.ts";
import type { ColonyAlert } from "../ui/colony-tasks-model.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { answerRow } from "./colony-host.ts";

export interface ColonyAlertsUi {
  update(state: SimState, shown: ColonyAlert[], unlocked: boolean): void;
  closeDetail(): void;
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

export function createColonyAlertsUi(
  root: HTMLElement,
  notice: (text: string) => void,
  jumpTo: (x: number, y: number) => void,
  send: (command: Command) => void = () => undefined,
): ColonyAlertsUi {
  // At most one detail expanded: group key | "overflow" | "kin".
  let expanded: string | null = null;
  let signature = "";
  let last: [SimState, ColonyAlert[], boolean] | null = null;
  const alerts = el("div", "colony-alerts");
  alerts.setAttribute("aria-label", "Alerts");
  root.append(alerts);

  function update(state: SimState, shown: ColonyAlert[],
    unlocked: boolean): void {
    last = [state, shown, unlocked];
    const kin: KinAsk | null = unlocked ? kinAsk(state) : null;
    const next = JSON.stringify([shown, kin, expanded, unlocked]);
    if (next === signature) return;
    signature = next;
    const rail = alertRail(shown);
    const all = [...rail.groups, ...rail.overflow];
    if (expanded && expanded !== "overflow" && expanded !== "kin"
      && !all.some((g) => g.key === expanded)) expanded = null;
    if (expanded === "overflow" && !rail.overflow.length) expanded = null;
    if (expanded === "kin" && !kin) expanded = null;
    const repaint = (): void => {
      signature = "";
      if (last) update(...last);
    };
    const toggle = (key: string): void => {
      expanded = expanded === key ? null : key;
      repaint();
    };
    const jump = (x: number, y: number, message: string): void => {
      expanded = null;
      jumpTo(x, y); notice(message); repaint();
    };
    const iconBtn = (group: AlertGroup): HTMLButtonElement => {
      const node = button(
        `colony-alert-icon ${group.severity}` +
        `${expanded === group.key ? " active" : ""}`, "",
        `${group.label}: ${group.count} alert(s). ` +
        `${group.alerts[0]?.message ?? ""} Tap for detail.`,
        () => toggle(group.key));
      node.append(el("span", "colony-alert-emoji", group.icon));
      if (group.count > 1) {
        node.append(el("span", "colony-alert-count", String(group.count)));
      }
      node.setAttribute("aria-expanded", String(expanded === group.key));
      node.title = group.label;
      return node;
    };
    const jumpBtn = (alert: ColonyAlert): HTMLButtonElement => button(
      `colony-alert-jump ${alert.severity}`,
      `${alert.kind === "residue" ? "◉ residue · "
        : alert.kind === "belief" ? "👁 belief · " : ""}` +
      `${alert.message} Tap to look →`,
      `Alert: ${alert.message} Tap to jump camera there.`,
      () => jump(alert.x, alert.y, alert.message));
    const detail = (title: string, rows: HTMLElement[]): HTMLElement => {
      const box = el("section", "colony-alert-detail");
      box.setAttribute("aria-label", title);
      const head = el("div", "colony-alert-detail-head");
      head.append(el("strong", "colony-alert-detail-title", title),
        button("colony-close", "Close", "Close alert detail",
          () => toggle(expanded ?? "")));
      box.append(head, ...rows);
      return box;
    };
    const nodes: HTMLElement[] = rail.groups.map(iconBtn);
    if (rail.overflow.length) {
      const more = button(
        "colony-alert-icon overflow " +
        (rail.overflow.some((g) => g.severity === "danger")
          ? "danger" : "warn") +
        (expanded === "overflow" ? " active" : ""),
        `+${rail.overflowCount}`,
        `${rail.overflowCount} more alert(s): ` +
        `${rail.overflow.map((g) => g.label).join(", ")}. Tap for detail.`,
        () => toggle("overflow"));
      more.setAttribute("aria-expanded", String(expanded === "overflow"));
      nodes.push(more);
    }
    if (kin) {
      const pill = button(
        `colony-kin-ask${expanded === "kin" ? " active" : ""}`,
        `💬 ${kin.name} asks`, `${kin.message} Tap for detail.`,
        () => toggle("kin"));
      pill.setAttribute("aria-expanded", String(expanded === "kin"));
      nodes.push(pill);
    }
    if (rail.quiet && !kin && unlocked) {
      const quiet = el("span", "colony-alert-quiet", "✓");
      quiet.title = EMPTY_ALERTS;
      quiet.setAttribute("aria-label", EMPTY_ALERTS);
      quiet.setAttribute("role", "img");
      nodes.push(quiet);
    }
    const openGroup = all.find((g) => g.key === expanded);
    if (openGroup) {
      nodes.push(detail(
        `${openGroup.icon} ${openGroup.label} (${openGroup.count})`,
        openGroup.alerts.map(jumpBtn)));
    } else if (expanded === "overflow") {
      nodes.push(detail("More alerts", rail.overflow.flatMap((g) => [
        el("p", "colony-alert-detail-sub", `${g.icon} ${g.label} (${g.count})`),
        ...g.alerts.map(jumpBtn),
      ])));
    } else if (expanded === "kin" && kin) {
      // Answer here, not only on the host card: same answerDaimon
      // command (actor = hostId) the host strip sends.
      const rows: HTMLElement[] = [
        el("p", "colony-line", kin.message),
        answerRow(kin.hostId, kin.host, send, notice),
        button("colony-alert-jump kin", "Tap to look →",
          `${kin.message} Tap to jump camera there.`,
          () => jump(kin.x, kin.y, kin.message)),
      ];
      if (!kin.commandsLive) {
        rows.push(el("p", "colony-gap",
          "Host is not the old hero actor: answers are wired to " +
          "hostId but the sim host takeover is not landed yet."));
      }
      nodes.push(detail(`💬 ${kin.name} asks`, rows));
    }
    // Live repaint preserves the open detail's scroll.
    const detailScroll =
      alerts.querySelector(".colony-alert-detail")?.scrollTop ?? 0;
    alerts.replaceChildren(...nodes);
    const openDetail = alerts.querySelector(".colony-alert-detail");
    if (openDetail) openDetail.scrollTop = detailScroll;
  }

  return {
    update,
    get detailOpen() { return expanded !== null; },
    closeDetail: () => {
      if (!expanded) return;
      expanded = null; signature = "";
      if (last) update(...last);
    },
  };
}
