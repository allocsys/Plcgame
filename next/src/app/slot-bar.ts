// The on-screen slots (plan.md sections 4 and 18): tap to eat or equip,
// drag along the bar to move, onto a companion to give, onto the ground
// to drop. Keys 1-9 tap a slot. DOM only.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { bagLoreModel } from "../ui/bag-lore.ts";
import { iconOf } from "../ui/craft-icons.ts";
import { moveSlot, slotList, type Slot } from "./slots-model.ts";

export interface SlotBarHooks {
  state(): SimState;
  send(command: Command): void;
  notice(text: string): void;
  actorAt(point: { x: number; y: number }): number | null;
}

const DRAG_PX = 12;
const HOLD_MS = 500; // a still press this long splits the stack in half

export function createSlotBar(root: HTMLElement, hooks: SlotBarHooks) {
  const bar = document.createElement("div");
  bar.className = "slot-bar";
  root.append(bar);
  let order: string[] = [];
  let slots: Slot[] = [];
  let shown = "";
  let drag: { key: string; x: number; y: number; at: number } | null = null;
  const splits: Record<string, number[]> = {};

  const tap = (slot: Slot): void => {
    const state = hooks.state();
    const hero = state.actors[0]!;
    if (slot.tool) return hooks.send({ kind: "equip", actor: hero.id, item: slot.item });
    const row = bagLoreModel(state, hero).rows.find((r) => r.item === slot.item);
    if (row?.useLabel) hooks.send({ kind: "use", actor: hero.id, item: slot.item });
    else hooks.notice(row?.title ?? slot.item);
  };

  const split = (slot: Slot): void => {
    const half = Math.floor(slot.count / 2);
    splits[slot.item] = [slot.count - half];
    shown = "";
    hooks.notice(`Split ${slot.item}: ${slot.count - half} and ${half}.`);
  };

  const release = (e: PointerEvent): void => {
    const from = slots.find((s) => s.key === drag?.key);
    const start = drag;
    drag = null;
    if (!from || !start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_PX) {
      return e.timeStamp - start.at >= HOLD_MS && from.count > 1 ? split(from) : tap(from);
    }
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const over = under?.closest<HTMLElement>(".slot");
    if (over?.dataset.key) {
      const onto = slots.find((s) => s.key === over.dataset.key);
      // A part dropped on its own kind joins it again.
      if (onto && onto.key !== from.key && onto.item === from.item) delete splits[from.item];
      else order = moveSlot(slots.map((s) => s.key), from.key, over.dataset.key);
      shown = "";
      return;
    }
    if (from.tool || under?.tagName !== "CANVAS") return;
    const actor = hooks.state().actors[0]!.id;
    const to = hooks.actorAt({ x: e.clientX, y: e.clientY });
    if (to !== null && to !== actor) hooks.send({ kind: "give", actor, item: from.item, to, count: from.count });
    else hooks.send({ kind: "drop", actor, item: from.item, count: from.count });
    delete splits[from.item];
  };

  window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const n = /^Digit([1-9])$/.exec(e.code)?.[1];
    const slot = n ? slots[Number(n) - 1] : undefined;
    if (slot) tap(slot);
  });

  return {
    update(): void {
      const hero = hooks.state().actors[0];
      bar.hidden = !hero || hero.dead;
      if (!hero) return;
      slots = slotList(hero, order, splits);
      const signature = JSON.stringify([slots, hero.hand]);
      if (signature === shown || drag) return;
      shown = signature;
      bar.replaceChildren(...slots.map((slot) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = slot.tool && hero.hand === slot.item ? "slot held" : "slot";
        button.dataset.key = slot.key;
        button.setAttribute("aria-label", slot.item);
        button.textContent = iconOf(slot.item);
        if (slot.count > 1) button.append(Object.assign(document.createElement("small"), { textContent: String(slot.count) }));
        button.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          button.setPointerCapture(e.pointerId);
          drag = { key: slot.key, x: e.clientX, y: e.clientY, at: e.timeStamp };
        });
        button.addEventListener("pointerup", release);
        button.addEventListener("pointercancel", () => { drag = null; });
        return button;
      }));
    },
  };
}
