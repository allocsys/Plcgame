// Shared left icon rail for the bag, craft and party sheets (todo #24,
// variant C). Each tab is an icon over a short label with an optional
// count badge; the active one is lit. Pure DOM, no state of its own:
// the sheet keeps the active id and rebuilds the rail when it changes.

export interface RailTab {
  id: string;
  label: string;
  glyph: string;
  // Small count on the corner (e.g. how many recipes are ready).
  badge?: number;
  // Red badge and ring: something here needs attention.
  alert?: boolean;
}

export function createRail(
  tabs: RailTab[],
  active: string,
  onPick: (id: string) => void,
): HTMLElement {
  const rail = document.createElement("nav");
  rail.className = "hud-rail";
  for (const tab of tabs) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hud-rail-tab";
    button.classList.toggle("active", tab.id === active);
    button.classList.toggle("alert", tab.alert === true);
    button.setAttribute("aria-label", tab.label);
    const glyph = document.createElement("span");
    glyph.className = "hud-rail-glyph";
    glyph.textContent = tab.glyph;
    const label = document.createElement("span");
    label.className = "hud-rail-label";
    label.textContent = tab.label;
    button.append(glyph, label);
    if (tab.badge !== undefined && tab.badge > 0) {
      const badge = document.createElement("span");
      badge.className = "hud-rail-badge";
      badge.textContent = String(tab.badge);
      button.append(badge);
    }
    button.addEventListener("click", () => onPick(tab.id));
    rail.append(button);
  }
  return rail;
}
