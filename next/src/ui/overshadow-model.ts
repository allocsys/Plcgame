// The overshadow buttons (plan.md 8c, P7e-2): the voice takes a carrier
// (or a Partner host) for a few seconds and gives him a plain order.
// Mirrors beginOvershadow in sim/overshadow.ts (it never decides: the sim
// re-validates the command). Pure: state in, plain data out.
import { carrierCap, isCarrier } from "../rules/infection.ts";
import { OVERSHADOW_FOCUS, overshadowRefusal } from "../rules/overshadow.ts";
import type { Command } from "../sim/commands.ts";
import { holding } from "../sim/overshadow.ts";
import type { SimState } from "../sim/state.ts";

export interface OvershadowOrder {
  id: string;
  label: string;
  command: Command;
}

export interface OvershadowTarget {
  id: number;
  name: string;
  host: boolean; // the host himself, only on the Partner path
  taken: boolean; // the voice holds him now: orders are free
  reason: string | null; // why he cannot be taken now, null when he can
  orders: OvershadowOrder[];
}

export interface OvershadowModel {
  visible: boolean; // there is someone it can reach, or soon will be
  targets: OvershadowTarget[];
  cost: number; // focus the first order costs
  blocked: string | null; // a reason that holds for everyone
}

export function overshadowModel(state: SimState): OvershadowModel {
  const host = state.actors[0];
  const parasite = state.parasite;
  const cost = OVERSHADOW_FOCUS;
  if (!host || host.dead || parasite.adrift) {
    return { visible: false, targets: [], cost, blocked: "the voice has no host" };
  }
  const partner = host.mind.path === "partner";
  const sinceLast = parasite.lastOvershadow === null ? null : state.step - parasite.lastOvershadow;
  const hold = parasite.overshadow;
  const targets: OvershadowTarget[] = [];
  for (const man of state.actors) {
    const isHost = man === host;
    if (man.dead || man.fate === "rescued" || man.fate === "deserted") continue;
    if (isHost ? !partner : !isCarrier(man.mind.infection)) continue;
    const taken = holding(state, man.id);
    const other = hold !== null && !taken && state.step < hold.until;
    const reason = other ? "the voice already holds someone" : overshadowRefusal({
      carrier: !isHost && isCarrier(man.mind.infection), hero: isHost, partner,
      focus: parasite.focus, sinceLast, holding: taken,
    });
    const orders: OvershadowOrder[] = [];
    if (!isHost) {
      orders.push({
        id: "come", label: "Come to me",
        command: { kind: "overshadow", actor: man.id,
          order: { kind: "moveTo", actor: man.id, x: Math.round(host.x), y: Math.round(host.y) } },
      });
    }
    orders.push({
      id: "stop", label: "Stop",
      command: { kind: "overshadow", actor: man.id, order: { kind: "stop", actor: man.id } },
    });
    targets.push({ id: man.id, name: man.name, host: isHost, taken, reason, orders });
  }
  return { visible: targets.length > 0 || carrierCap(parasite.level) > 0, targets, cost, blocked: null };
}
