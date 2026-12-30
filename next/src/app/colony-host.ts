// C-4 host voice strip + night roster picker, rendered inside
// the person inspector (app/colony.ts). Offer/resist/answer ride
// actor = colony.hostId; the answer row is shared with the kin
// ask alert detail (app/colony-alerts.ts) so both send the same
// answerDaimon command.
import { nightPresetOf, setNightPreset } from "../sim/colony-night.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import type { HostModel } from "../ui/colony-host-model.ts";
import { ROSTER_PRESETS } from "../ui/colony-tasks-model.ts";

type Send = (command: Command) => void;
type Notice = (text: string) => void;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Truth / lie / silence for a witness asking the host.
export function answerRow(hostId: number, hostName: string,
  send: Send, notice: Notice): HTMLElement {
  const answers = el("div", "colony-verbs");
  for (const [answer, label] of [["truth", "Tell the truth"],
    ["lie", "Make something up"], ["silence", "Say nothing"]] as const) {
    const b = el("button", "colony-verb", label);
    b.type = "button";
    b.addEventListener("click", () => {
      send({ kind: "answerDaimon", actor: hostId, answer });
      notice(`${hostName} answers through the voice.`);
    });
    answers.append(b);
  }
  return answers;
}

// C-4 host voice: offer/resist/answer, actor = colony.hostId.
export function hostPanel(host: HostModel, send: Send,
  notice: Notice): HTMLElement | null {
  // Voice strip is special: violet, compact, relevant only --
  // offer, takeover, a question, or a witness about to ask.
  const relevant = host.offer || host.slip || host.asking ||
    host.witnesses.some((w) => w.willAsk);
  if (!relevant) return null;
  const panel = el("div", `colony-host${host.slip ? " taken" : ""}`);
  if (host.line) panel.append(el("p", "colony-host-line", host.line));
  if (host.offer) {
    const take = el("button", "colony-host-act", host.offer.label);
    take.type = "button";
    take.style.setProperty("--ring", `${Math.round(host.offer.share * 360)}deg`);
    take.addEventListener("click", () => {
      send({ kind: "accept", actor: host.hostId });
      notice(`${host.name} takes it.`);
    });
    panel.append(take);
  }
  if (host.slip) {
    const resist = el("button", "colony-host-act resist",
      host.slip.resisting ? "Resisting…" : "Hold to resist");
    resist.type = "button";
    resist.style.setProperty("--ring", `${Math.round(host.slip.ring * 360)}deg`);
    const hold = (on: boolean): void =>
      send({ kind: "resist", actor: host.hostId, held: on });
    resist.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      resist.setPointerCapture(e.pointerId);
      hold(true);
    });
    for (const type of ["pointerup", "pointercancel"]) {
      resist.addEventListener(type, () => hold(false));
    }
    panel.append(resist);
  }
  if (host.witnesses.some((w) => w.willAsk || w.told)) {
    const chips = el("div", "colony-witnesses");
    chips.setAttribute("aria-label", "Witness signs");
    for (const w of host.witnesses.filter((x) => x.willAsk || x.told)) {
      const chip = el("span",
        `colony-witness${w.willAsk ? " ask" : ""}`,
        `${w.name} ◉${w.signs} · ${w.stance}` +
        `${w.told ? " · told" : ""}` +
        `${w.willAsk ? " · will ask" : ""}`);
      chip.title = `Belief: ${w.mundane} mundane, ${w.uncanny} uncanny`;
      chips.append(chip);
    }
    panel.append(chips);
  }
  if (host.asking) {
    panel.append(el("p", "colony-host-ask",
      `${host.asking.name} asks ${host.name} what is happening to them.`));
    panel.append(answerRow(host.hostId, host.name, send, notice));
  }
  if (!host.commandsLive) {
    panel.append(el("p", "colony-gap",
      "Host is not the old hero actor: offer/resist/answer are " +
      "wired to hostId but the sim host takeover is not landed yet."));
  }
  return panel;
}

export function rosterPicker(state: SimState, actorId: number,
  notice: Notice, refresh: () => void): HTMLElement {
  const wrap = el("div", "colony-roster-picker");
  wrap.setAttribute("aria-label", "Night roster");
  wrap.append(el("span", "colony-roster-label", "☾"));
  const current = nightPresetOf(state, actorId);
  for (const preset of ROSTER_PRESETS) {
    const pick = el("button",
      `colony-pick${current === preset.id ? " active" : ""}`, preset.label);
    pick.type = "button";
    pick.title = preset.hint;
    pick.setAttribute("aria-pressed", String(current === preset.id));
    pick.addEventListener("click", () => {
      if (setNightPreset(state, actorId, preset.id)) {
        notice(`Night roster: ${preset.label.toLowerCase()}.`);
        refresh();
      }
    });
    wrap.append(pick);
  }
  return wrap;
}

