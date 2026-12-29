// First-day naming (colony-plan.md C-6): household, host, voice.
// Blank fields keep the defaults. DOM only.

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createCreationSheet(
  onDone: (household: string, name: string, voice: string) => void,
): { element: HTMLElement; show(): void } {
  const root = el("div", "hud-create");
  root.hidden = true;
  const card = el("div", "hud-end-card hud-create-card");
  const household = el("input", "hud-seed");
  household.placeholder = "Name the household";
  household.maxLength = 30;
  household.setAttribute("aria-label", "Household name");
  const name = el("input", "hud-seed");
  name.placeholder = "Name the host";
  name.maxLength = 30;
  name.setAttribute("aria-label", "Host name");
  const voice = el("input", "hud-seed");
  voice.placeholder = "Name the voice";
  voice.maxLength = 30;
  voice.setAttribute("aria-label", "Daimon name");
  const begin = el("button", "hud-row-btn", "Begin");
  begin.type = "button";
  const done = (): void => { root.hidden = true; onDone(household.value, name.value, voice.value); };
  begin.addEventListener("click", done);
  household.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); });
  name.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); });
  voice.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); });
  card.append(el("h2", "hud-end-title", "Whose head do you live in?"), household, name, voice, begin);
  root.append(card);
  return { element: root, show(): void { root.hidden = false; } };
}
