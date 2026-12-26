// The talk menu (plan.md section 8): tap a companion to ask a job of them,
// set how they stand by you, share, or tell them about the voice. Each
// button is an ordinary sim command; answers arrive as notes.
import { FRIEND_BOND, TALK_RANGE } from "../rules/daimon.ts";
import type { Command } from "../sim/commands.ts";
import type { ActorState, SimState } from "../sim/state.ts";

export interface TalkPanelHooks {
  state(): SimState;
  send(command: Command): void;
  notice(text: string): void;
}

export function createTalkPanel(root: HTMLElement, hooks: TalkPanelHooks) {
  const panel = document.createElement("div");
  panel.className = "talk-panel";
  panel.hidden = true;
  root.append(panel);
  let open: number | null = null;
  let shown = "";

  const close = (): void => { open = null; shown = ""; panel.hidden = true; };
  const button = (label: string, press: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", press);
    return b;
  };
  const near = (a: ActorState, b: ActorState): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= TALK_RANGE;

  const update = (): void => {
    if (open === null) return;
    const state = hooks.state();
    const hero = state.actors[0];
    const mate = state.actors.find((a) => a.id === open);
    if (!hero || hero.dead || !mate || mate.dead || mate.fate === "deserted" || !near(hero, mate)) return close();
    const told = !!state.daimon?.seen?.[mate.id]?.told;
    const canTell = !told && mate.rel.bond >= FRIEND_BOND;
    const rival = state.parasite.rival;
    const other = rival.host === mate.id && !rival.gone && rival.known;
    const hunting = state.parasite.purger.hunter === mate.id;
    const key = JSON.stringify([mate.id, mate.stance, mate.counter, canTell, other, rival.asked, hunting]);
    if (key === shown) return;
    shown = key;
    const id = mate.id;
    const ask = (label: string, command: Command) => button(label, () => hooks.send(command));
    const title = document.createElement("strong");
    title.textContent = mate.name;
    const items: HTMLElement[] = [title];
    if (mate.counter) items.push(ask("Accept their counter-offer", { kind: "acceptCounter", actor: id }));
    for (const [label, action] of [["Chop wood", "chop"], ["Forage", "forage"], ["Fish", "fish"], ["Cook", "cook"]] as const) {
      items.push(ask(label, { kind: "delegate", actor: id, action }));
    }
    for (const stance of ["follow", "work", "guard"] as const) {
      const b = ask(stance === "follow" ? "Follow me" : stance === "work" ? "Work" : "Guard me",
        { kind: "stance", actor: id, stance });
      b.classList.toggle("active", mate.stance === stance);
      items.push(b);
    }
    items.push(ask("Share my food", { kind: "propose", actor: id, proposal: "feed" }),
      ask("Ask for food", { kind: "propose", actor: id, proposal: "share" }));
    if (canTell) items.push(ask("Tell them about the voice",
      { kind: "answerDaimon", actor: hero.id, answer: "truth", to: id }));
    if (other && !rival.asked) items.push(ask("Ask what's wrong", { kind: "rival", action: "ask" }));
    if (other && rival.asked) items.push(ask("Rite at the well (2 food)", { kind: "rival", action: "rite" }),
      ask("Let your daimon take it", { kind: "rival", action: "feed" }));
    if (hunting) items.push(ask("Say you are fine", { kind: "purger", action: "reassure" }),
      ask("Let your daimon make them forget", { kind: "purger", action: "cloud" }));
    const away = button("Send away", () => {
      if (away.dataset.armed) { hooks.send({ kind: "dismiss", actor: id }); close(); return; }
      away.dataset.armed = "1";
      away.textContent = "Tap again to send away";
    });
    items.push(away, button("Close", close));
    panel.replaceChildren(...items);
  };

  return {
    // True when the tapped actor is a companion (the menu is theirs).
    tap(id: number): boolean {
      const state = hooks.state();
      const hero = state.actors[0];
      const mate = state.actors.find((a) => a.id === id);
      if (!hero || !mate || mate === hero || mate.dead) return false;
      if (!near(hero, mate)) hooks.notice(`Come closer to talk to ${mate.name}.`);
      else {
        open = id;
        shown = "";
        panel.hidden = false;
        update();
      }
      return true;
    },
    close,
    update,
  };
}
