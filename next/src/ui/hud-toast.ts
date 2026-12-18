// Short messages above the bottom bar: they fade 3 s after the
// last change. DOM is written only when the lines change.

import { parseFeedTag } from "./feed-tag.ts";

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
        const tag = parseFeedTag(line);
        if (!tag) {
          node.textContent = line;
          return node;
        }
        node.style.borderLeft = `3px solid ${tag.colour}`;
        if (tag.name) {
          const who = document.createElement("span");
          who.className = "hud-message-who";
          who.style.color = tag.colour;
          who.textContent = tag.name;
          node.append(who, ` ${tag.text}`);
        } else node.textContent = tag.text;
        return node;
      }));
      element.classList.remove("faded");
      clearTimeout(timer);
      timer = setTimeout(() => element.classList.add("faded"), FADE_MS);
    },
  };
}
