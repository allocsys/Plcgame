// Party strip (left edge) and the minimal party sheet (Slice 4):
// who is with you, their stance and current job, stance and quick
// delegation buttons, the starting candidate pool and a waiting
// newcomer. Full companion sheets are S4-T4. DOM only; every
// button issues a sim command, the world never pauses.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { candidateModel, dogModel, newcomerModel, partyModel } from "./model.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const STANCE_LABEL: Record<string, string> = {
  follow: "Follow", work: "Work", guard: "Guard",
};

// One chip per companion: name, stance, what they are doing, queue
// depth, and a worst-need warning colour. Rebuilt only when the
// rendered signature changes (the caller caches it).
export function partyStripSignature(state: SimState): string {
  return JSON.stringify(partyModel(state).map((row) => [
    row.id, row.name, row.stance, row.doing, row.queueCount,
    Math.round(row.worstNeed / 10), row.dead,
  ]));
}

export function renderPartyStrip(root: HTMLElement, state: SimState): void {
  const rows = partyModel(state);
  root.replaceChildren();
  root.hidden = rows.length === 0;
  for (const row of rows) {
    const chip = el("div", "hud-party-chip");
    chip.dataset.state = row.dead ? "dead" : row.worstNeed < 20 ? "low" : "ok";
    const head = el("div", "hud-party-head");
    head.append(
      el("span", "hud-party-name", row.name),
      el("span", "hud-party-stance", STANCE_LABEL[row.stance] ?? row.stance),
    );
    chip.append(head, el("div", "hud-party-doing",
      row.doing + (row.queueCount ? ` · ${row.queueCount} queued` : "")));
    root.append(chip);
  }
}

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

export function partySheetSignature(state: SimState): string {
  return JSON.stringify([
    partyModel(state), candidateModel(state), newcomerModel(state), dogModel(state),
  ]);
}

export function renderPartySheet(
  body: HTMLElement,
  state: SimState,
  heroId: () => number,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const hero = state.actors[0];
  const rows = partyModel(state);
  if (hero?.dead && rows.every((row) => row.dead)) {
    body.append(el("p", "hud-empty", "The party is gone. Start a new game from Menu."));
  }
  for (const row of rows) {
    const div = el("div", "hud-row hud-party-row");
    const main = el("span", "hud-row-main", `${row.name} · ${STANCE_LABEL[row.stance] ?? row.stance}`);
    main.append(el("span", "hud-row-sub",
      row.doing + (row.queueCount ? ` · ${row.queueCount} queued` : "")));
    div.append(main);
    if (!row.dead) {
      const buttons = el("div", "hud-party-buttons");
      for (const stance of ["follow", "work", "guard"] as const) {
        buttons.append(rowButton(STANCE_LABEL[stance] as string,
          () => onCommand({ kind: "stance", actor: row.id, stance }),
          row.stance === stance));
      }
      buttons.append(rowButton("Chop",
        () => onCommand({ kind: "delegate", actor: row.id, action: "chop" })));
      buttons.append(rowButton("Forage",
        () => onCommand({ kind: "delegate", actor: row.id, action: "forage" })));
      buttons.append(rowButton("Queue fish",
        () => onCommand({ kind: "delegate", actor: row.id, action: "fish", queue: true })));
      div.append(buttons);
    }
    body.append(div);
  }
  if (rows.some((row) => !row.dead)) {
    const div = el("div", "hud-row");
    div.append(el("span", "hud-row-main", "Everyone"));
    div.append(rowButton("Chop together",
      () => onCommand({ kind: "delegateAll", actor: heroId(), action: "chop" })));
    div.append(rowButton("Forage together",
      () => onCommand({ kind: "delegateAll", actor: heroId(), action: "forage" })));
    body.append(div);
  }
  const newcomer = newcomerModel(state);
  if (newcomer) {
    const div = el("div", "hud-row");
    const main = el("span", "hud-row-main", newcomer.name);
    main.append(el("span", "hud-row-sub", newcomer.detail));
    div.append(main);
    div.append(rowButton("Invite", () => onCommand({ kind: "invite", actor: heroId() })));
    div.append(rowButton("Turn away",
      () => onCommand({ kind: "dismissNewcomer", actor: heroId() })));
    body.append(div);
  }
  const candidates = candidateModel(state);
  if (candidates.length && candidates.some((c) => !c.joined)) {
    body.append(el("p", "hud-empty",
      "Castaways who washed up with you. Invite up to two to join the party."));
    for (const candidate of candidates) {
      const div = el("div", "hud-row");
      const main = el("span", "hud-row-main", candidate.name);
      main.append(el("span", "hud-row-sub", candidate.detail));
      div.append(main);
      div.append(rowButton(candidate.joined ? "Joined" : "Invite",
        () => onCommand({ kind: "recruit", actor: heroId(), candidate: candidate.index }),
        !candidate.canInvite));
      body.append(div);
    }
  }
  const dog = dogModel(state);
  if (dog) {
    body.append(el("p", "hud-empty", dog));
    const dogEnt = state.entities.find((e) => e.kind === "dog");
    if (dogEnt && state.dog.state !== "gone" && state.dog.state !== "dead") {
      const div = el("div", "hud-row");
      div.append(rowButton("Feed the dog", () => onCommand(
        { kind: "interact", actor: heroId(), target: dogEnt.id, action: "feeddog" })));
      if (state.dog.state === "tamed") {
        div.append(rowButton(state.dog.following ? "Stay" : "Follow", () => onCommand(
          { kind: "interact", actor: heroId(), target: dogEnt.id,
            action: state.dog.following ? "dogstay" : "dogfollow" })));
      }
      body.append(div);
    }
  }
  if (!rows.length && !newcomer && !candidates.length && !dog) {
    body.append(el("p", "hud-empty", "Just you, for now."));
  }
}
