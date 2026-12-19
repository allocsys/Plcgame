// Bottom tab bar (MENU-5): one icon over a short label per sheet so six
// tabs fit a phone width, a lit tab for the open sheet, a gold cue for
// the lesson and a red dot when a sheet has something waiting. DOM
// only; hud.ts decides what a tap does.

export interface TabSpec {
  name: string;
  label: string;
}

export interface Tabs {
  readonly element: HTMLElement;
  setActive(name: string | null): void;
  setCue(name: string, on: boolean): void;
  setBadge(name: string, on: boolean): void;
}

const GLYPH: Readonly<Record<string, string>> = {
  bag: "\u{1F392}",
  craft: "\u{1F528}",
  party: "\u{1F465}",
  voice: "\u{1F4AD}",
  journal: "\u{1F4D3}",
  menu: "\u2630",
};

export function createTabs(specs: readonly TabSpec[], onTap: (name: string) => void): Tabs {
  const element = document.createElement("nav");
  element.className = "hud-bottom";
  const buttons = new Map<string, HTMLButtonElement>();
  for (const { name, label } of specs) {
    const button = document.createElement("button");
    button.className = "hud-tab";
    button.type = "button";
    button.setAttribute("aria-label", label);
    const glyph = document.createElement("span");
    glyph.className = "hud-tab-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = GLYPH[name] ?? "";
    const text = document.createElement("span");
    text.className = "hud-tab-label";
    text.textContent = label;
    button.append(glyph, text);
    button.addEventListener("click", () => onTap(name));
    element.append(button);
    buttons.set(name, button);
  }
  return {
    element,
    setActive(name) {
      for (const [tab, button] of buttons) button.classList.toggle("active", tab === name);
    },
    setCue(name, on) { buttons.get(name)?.classList.toggle("cue", on); },
    setBadge(name, on) { buttons.get(name)?.classList.toggle("badge", on); },
  };
}
