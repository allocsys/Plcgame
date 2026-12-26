// The sheet and target keys of section 4: I bag, C craft, P people,
// Esc closes or opens the menu, Tab picks the next target.
import type { Hud } from "../ui/hud.ts";

export function attachHotkeys(hud: Hud, hooks: { nextTarget(): void; closePanels(): boolean }): void {
  window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const sheet = ({ KeyI: "bag", KeyC: "craft", KeyP: "party" } as const)[e.code as "KeyI"];
    if (sheet) hud.openSheet(hud.sheet === sheet ? null : sheet);
    else if (e.code === "Escape") {
      hud.closeWheel();
      if (!hooks.closePanels()) hud.openSheet(hud.sheet ? null : "menu");
    } else if (e.code === "Tab") {
      e.preventDefault();
      hooks.nextTarget();
    }
  });
}
