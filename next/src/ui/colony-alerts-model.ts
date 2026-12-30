// Alert icons v2: pure grouping of the sim alert board into a
// phone icon rail. One icon per kind-group, worst severity
// first, capped with an overflow count; the explanatory text
// lives in the single expanded detail (app/colony-tasks.ts).
// No DOM. Kinds are Charlie's sim board (sim/colony-night.ts).
import { hostModel } from "./colony-host-model.ts";
import type { ColonyAlert } from "./colony-tasks-model.ts";
import type { SimState } from "../sim/state.ts";

export const ALERT_RAIL_MAX = 5;

export interface AlertGroup {
  key: string; icon: string; label: string;
  severity: "warn" | "danger"; // worst in group: red / amber
  alerts: ColonyAlert[]; count: number;
}
export interface AlertRail {
  groups: AlertGroup[]; // shown, worst first, <= ALERT_RAIL_MAX
  overflow: AlertGroup[]; // the rest, behind the +N icon
  overflowCount: number; // alerts hidden behind overflow
  total: number; quiet: boolean;
}
export interface KinAsk {
  who: number; name: string; host: string;
  // Answering rides the host command (answerDaimon, actor =
  // hostId) exactly as on the host card; commandsLive is the
  // host model's stub-API truth (sim bites only for hero host).
  hostId: number; commandsLive: boolean;
  message: string; x: number; y: number;
}

// Sim kind -> rail group. belief/residue share the uncanny eye,
// danger/alarm share the warning sign; blocked/night keep their
// own so nothing the sim raises is silently dropped.
const GROUP_OF: Record<string, { key: string; icon: string; label: string }> = {
  cover: { key: "food", icon: "🍞", label: "Food cover" },
  fire: { key: "fire", icon: "🔥", label: "Fire" },
  "low-stock": { key: "stock", icon: "📦", label: "Stock low" },
  danger: { key: "danger", icon: "⚠", label: "Danger" },
  alarm: { key: "danger", icon: "⚠", label: "Danger" },
  needs: { key: "needs", icon: "❤", label: "Needs" },
  "no-bed": { key: "bed", icon: "🛏", label: "Beds" },
  gate: { key: "gate", icon: "🚪", label: "Gate" },
  noise: { key: "noise", icon: "🔊", label: "Noise" },
  belief: { key: "uncanny", icon: "👁", label: "Belief" },
  residue: { key: "uncanny", icon: "👁", label: "Belief" },
  blocked: { key: "blocked", icon: "⛔", label: "Blocked work" },
  night: { key: "watch", icon: "☾", label: "Night watch" },
};
// Tie-break inside a severity: threats, then survival, then rest.
const RANK = ["danger", "gate", "food", "fire", "needs", "bed",
  "stock", "blocked", "noise", "watch", "uncanny"];
const rankOf = (key: string): number => {
  const i = RANK.indexOf(key);
  return i < 0 ? RANK.length : i;
};

export function alertRail(alerts: ColonyAlert[]): AlertRail {
  const byKey = new Map<string, AlertGroup>();
  for (const alert of alerts) {
    const spec = GROUP_OF[alert.kind]
      ?? { key: alert.kind, icon: "!", label: alert.kind };
    let group = byKey.get(spec.key);
    if (!group) {
      group = { ...spec, severity: alert.severity, alerts: [], count: 0 };
      byKey.set(spec.key, group);
    }
    group.alerts.push(alert);
    group.count = group.alerts.length;
    if (alert.severity === "danger") group.severity = "danger";
    // Wood is the stock that bites (fire/walls): name it.
    if (spec.key === "stock" && /wood/.test(alert.missing + alert.message)) {
      group.icon = "🪵"; group.label = "Wood low";
    }
    if (spec.key === "fire" && alert.what === "stoke") {
      group.label = "Stoke the fire";
    }
  }
  const sorted = [...byKey.values()].sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === "danger" ? -1 : 1)
    || rankOf(a.key) - rankOf(b.key)
    || b.count - a.count);
  const overflow = sorted.slice(ALERT_RAIL_MAX);
  return {
    groups: sorted.slice(0, ALERT_RAIL_MAX), overflow,
    overflowCount: overflow.reduce((n, g) => n + g.count, 0),
    total: alerts.length, quiet: alerts.length === 0,
  };
}

// Kin ask pill: a witness who has seen enough asks the host
// what is happening (host model owns the prompt; we only point).
export function kinAsk(state: SimState): KinAsk | null {
  const host = hostModel(state);
  if (!host?.asking) return null;
  const asker = state.actors.find((a) => a.id === host.asking?.who);
  return {
    who: host.asking.who, name: host.asking.name, host: host.name,
    hostId: host.hostId, commandsLive: host.commandsLive,
    message: `${host.asking.name} asks ${host.name} what is ` +
      `happening to them.`,
    x: asker?.x ?? 0, y: asker?.y ?? 0,
  };
}
