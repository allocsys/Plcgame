// Short messages above the bottom bar: they fade 3 s after the
// last change. DOM is written only when the lines change.

const FADE_MS = 3000;

export function createToasts(): { element: HTMLElement; show(lines: string[]): void } {
  const element = document.createElement("div");
  element.className = "hud-messages";
  let shown = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    element,
    show(lines) {
      const key = lines.join("\n");
      if (key === shown) return;
      shown = key;
      element.replaceChildren(...lines.map((line) => {
        const node = document.createElement("div");
        node.className = "hud-message";
        node.textContent = line;
        return node;
      }));
      element.classList.remove("faded");
      clearTimeout(timer);
      timer = setTimeout(() => element.classList.add("faded"), FADE_MS);
    },
  };
}
