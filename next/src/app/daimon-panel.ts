// The daimon on screen (plan.md sections 7 and 9): one button that shows only
// with an offer or a slip (tap or Q accepts, hold or R resists), a creeping
// frame for its hold, a pulse for strain. No numbers.
import { OFFER_RING, type OfferKind } from "../rules/daimon.ts";
import type { AudioAdapter, HapticsAdapter } from "../platform/types.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { plainLabel, screenDistortion } from "../render/comfort.ts";
import { riteReason, wantText } from "../sim/daimon-wants.ts";

const TAKE: Readonly<Record<OfferKind, string>> = {
  strength: "Take its strength", sight: "Take its sight", flight: "Take its legs",
  endure: "Let it bear this", knowing: "Take its knowing", tongue: "Take its tongue",
};

export interface DaimonHooks {
  state(): SimState;
  send(command: Command): void;
  audio: AudioAdapter;
  haptics: HapticsAdapter;
}

export function createDaimonPanel(root: HTMLElement, hooks: DaimonHooks) {
  const edge = document.createElement("div");
  const strain = document.createElement("div");
  const button = document.createElement("button");
  edge.className = "daimon-edge";
  strain.className = "daimon-strain";
  button.className = "daimon-button";
  button.type = "button";
  button.hidden = true;
  const plain = document.createElement("div");
  plain.className = "daimon-want";
  plain.hidden = true;
  const ask = document.createElement("div");
  ask.className = "daimon-ask";
  ask.hidden = true;
  const question = document.createElement("strong");
  ask.append(question);
  const want = document.createElement("div");
  want.className = "daimon-want";
  want.hidden = true;
  const rite = document.createElement("button");
  rite.className = "daimon-rite";
  rite.type = "button";
  rite.textContent = "Rite at the well (2 food)";
  rite.hidden = true;
  rite.addEventListener("click", () => hooks.send({ kind: "rite", actor: actor() }));
  root.append(edge, strain, button, ask, want, rite, plain);
  let asked = -1;
  let held = false;
  let seen = "";
  let shown = "";

  const actor = (): number => hooks.state().actors[0]!.id;
  const resist = (on: boolean): void => {
    if (held === on) return;
    held = on;
    hooks.send({ kind: "resist", actor: actor(), held: on });
  };
  const press = (): void => {
    const daimon = hooks.state().daimon;
    if (daimon?.slip) resist(true);
    else if (daimon?.offer) {
      hooks.send({ kind: "accept", actor: actor() });
      hooks.haptics.tap();
    }
  };
  button.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    press();
  });
  for (const type of ["pointerup", "pointercancel"]) button.addEventListener(type, () => resist(false));
  window.addEventListener("keydown", (e) => {
    if ((e.code !== "KeyQ" && e.code !== "KeyR") || e.repeat || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const daimon = hooks.state().daimon;
    if (e.code === "KeyQ" ? !daimon?.offer || !!daimon.slip : !daimon?.slip) return;
    e.preventDefault();
    press();
  });
  window.addEventListener("keyup", (e) => { if (e.code === "KeyR") resist(false); });
  window.addEventListener("blur", () => resist(false));

  for (const [answer, label] of [["truth", "Tell the truth"], ["lie", "Make something up"], ["silence", "Say nothing"]] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", () => hooks.send({ kind: "answerDaimon", actor: actor(), answer }));
    ask.append(b);
  }

  // A new offer or slip is announced once, by sound and touch.
  const announce = (key: string, sound: string, ms: number): void => {
    if (key === seen) return;
    seen = key;
    if (!key) return;
    void hooks.audio.play(sound);
    hooks.haptics.buzz(ms);
  };

  return {
    update(): void {
      const state = hooks.state();
      const daimon = state.daimon;
      const hero = state.actors[0];
      const slip = daimon?.slip;
      const offer = slip ? undefined : daimon?.offer;
      edge.style.opacity = String(Math.max(0, ((daimon?.hold ?? 0) - 25) / 75));
      edge.classList.toggle("warning", !!slip);
      edge.dataset.feel = screenDistortion(state) ?? "";
      const note = plainLabel(state);
      plain.hidden = !note;
      if (plain.textContent !== note) plain.textContent = note;
      strain.hidden = !daimon || !hero || hero.mind.strain < 60;
      if (slip) announce(`slip ${slip.start}`, "danger", 200);
      else if (daimon?.breakAt !== undefined) announce(`break ${daimon.breakAt}`, "danger", 500);
      else announce(offer ? `offer ${offer.until}` : "", "notice", offer?.loud ? 200 : 40);
      button.classList.toggle("loud", !!offer?.loud);
      const asking = daimon?.asking;
      ask.hidden = !asking;
      if (asking && asking.until !== asked) {
        asked = asking.until;
        const who = state.actors.find((a) => a.id === asking.who);
        question.textContent = `${who?.name ?? "Someone"} asks what is happening to you.`;
      }
      if (!slip) held = false; // the sim has already let go
      want.hidden = !daimon?.want;
      if (daimon?.want) {
        const text = `${state.daimonName ?? "It"} wants: ${wantText(state, daimon.want)}`;
        if (want.textContent !== text) want.textContent = text;
      }
      rite.hidden = !hero || !!slip || !!offer || riteReason(state, hero) !== null;
      button.hidden = !slip && !offer;
      if (button.hidden) return;
      const label = slip ? "Hold to resist" : TAKE[offer!.kind];
      if (label !== shown) button.textContent = shown = label;
      const share = slip ? slip.ring : Math.max(0, (offer!.until - state.step) / OFFER_RING);
      button.style.setProperty("--ring", `${Math.round(share * 360)}deg`);
    },
  };
}
