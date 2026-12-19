// The Whisper brain DOM (WHEEL-1). Root: the host's hub with three lobes
// round it. Tap a lobe and its things sit on a ring, the hub turning into
// a Back that never moves. A node's arc is the chance he takes it now, the
// number inside is the strain it costs; tapping one explains it and offers
// the whisper. The world keeps running behind it. DOM only.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { brainModel } from "./brain-model.ts";
import type { BrainLobe, BrainModel, BrainNode, LobeId } from "./brain-model.ts";

export interface BrainView {
  readonly element: HTMLElement;
  readonly isOpen: boolean;
  open(state: SimState): void;
  close(): void;
  update(state: SimState): void;
}

const NS = "http://www.w3.org/2000/svg";
const HUB = { x: 190, y: 200 };
const LOBE_AT: Readonly<Record<LobeId, { x: number; y: number }>> = {
  insight: { x: 190, y: 92 }, gift: { x: 96, y: 262 }, hunch: { x: 284, y: 262 },
};
const RING = 122;
const NODE_R = 25;
const ARC = 2 * Math.PI * NODE_R;

function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function label(x: number, y: number, cls: string, text: string): SVGElement {
  return svg("text", { x, y, class: cls, "text-anchor": "middle", "dominant-baseline": "central" }, text);
}

function div(className: string, text?: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function percent(chance: number): string {
  return `${Math.round(chance * 100)}%`;
}

export function createBrain(onCommand: (command: Command) => void): BrainView {
  const layer = div("hud-brain");
  layer.hidden = true;
  const card = div("hud-brain-card");
  const stage = document.createElementNS(NS, "svg");
  stage.setAttribute("viewBox", "0 0 380 400");
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-label", "Whisper: what the voice can plant in his mind");
  const info = div("hud-brain-info");
  card.append(stage, info);
  layer.append(card);

  let open = false;
  let model: BrainModel = { strain: 0, band: "clear", lobes: [] };
  let lobeId: LobeId | null = null;
  let nodeId: string | null = null;
  let signature = "";

  const close = (): void => {
    open = false;
    layer.hidden = true;
    lobeId = null;
    nodeId = null;
    signature = "";
  };
  layer.addEventListener("pointerdown", (e) => {
    if (e.target === layer) { e.preventDefault(); close(); }
  });
  layer.addEventListener("contextmenu", (e) => e.preventDefault());

  const lobe = (): BrainLobe | undefined => model.lobes.find((l) => l.id === lobeId);

  function chips(node: BrainNode): HTMLElement {
    const row = div("hud-brain-chips");
    const texts = [`Takes it ${percent(node.chance)}`, `Strain +${node.strain}`, `Suspicion +${node.suspicion}`];
    if (node.want) texts.push(node.want[0]?.toUpperCase() + node.want.slice(1));
    for (const text of texts) row.append(div("hud-brain-chip", text));
    return row;
  }

  function drawInfo(): void {
    info.replaceChildren();
    const current = lobe();
    if (!current) {
      info.append(div("hud-brain-line", "Tap a lobe: skills, stats or ideas the voice can plant. He finds them as his own."));
      info.append(div("hud-brain-sub", `His strain: ${model.strain} of 100`));
      return;
    }
    const node = current.nodes.find((n) => n.id === nodeId);
    if (!node) {
      info.append(div("hud-brain-line", current.barred ?? "Tap one. The arc is his chance of taking it, the number is the strain."));
      return;
    }
    info.append(div("hud-brain-name", node.label), div("hud-brain-line", node.line), chips(node));
    if (current.barred) {
      info.append(div("hud-brain-sub", current.barred));
      return;
    }
    const go = document.createElement("button");
    go.type = "button";
    go.className = "hud-pill hud-brain-go";
    go.textContent = "Whisper it";
    go.addEventListener("click", () => { onCommand(node.command); close(); });
    info.append(go);
  }

  function drawRoot(): void {
    for (const l of model.lobes) {
      const at = LOBE_AT[l.id];
      stage.append(svg("line", { x1: HUB.x, y1: HUB.y, x2: at.x, y2: at.y, class: "brain-link" }));
    }
    for (const l of model.lobes) {
      const at = LOBE_AT[l.id];
      const g = svg("g", { class: `brain-lobe ${l.id}${l.barred ? " barred" : ""}`, role: "button", tabindex: 0, "aria-label": `${l.name}: ${l.sub}` });
      g.append(svg("circle", { cx: at.x, cy: at.y, r: 50, class: "body" }));
      g.append(label(at.x, at.y - 8, "name", l.name), label(at.x, at.y + 12, "sub", l.sub));
      g.addEventListener("click", () => { lobeId = l.id; nodeId = null; draw(); });
      stage.append(g);
    }
    const hub = svg("g", { class: "brain-hub" });
    hub.append(svg("circle", { cx: HUB.x, cy: HUB.y, r: 30, class: "body" }));
    hub.append(label(HUB.x, HUB.y - 7, "name", "Host"), label(HUB.x, HUB.y + 11, "sub", `strain ${model.strain}`));
    stage.append(hub);
  }

  function drawRing(current: BrainLobe): void {
    stage.append(label(190, 20, "name", `${current.name} \u00b7 ${current.sub}`));
    const count = current.nodes.length;
    const spot = (i: number): { x: number; y: number } => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, count);
      return { x: Math.round(HUB.x + Math.cos(a) * RING), y: Math.round(HUB.y + Math.sin(a) * RING) };
    };
    current.nodes.forEach((_, i) => {
      const p = spot(i);
      stage.append(svg("line", { x1: HUB.x, y1: HUB.y, x2: p.x, y2: p.y, class: "brain-link" }));
    });
    current.nodes.forEach((node, i) => {
      const p = spot(i);
      const g = svg("g", { class: `brain-node ${current.id}${current.barred ? " barred" : ""}`, role: "button", tabindex: 0, "aria-label": `${node.label}: ${percent(node.chance)} chance, strain ${node.strain}` });
      g.append(svg("circle", { cx: p.x, cy: p.y, r: NODE_R, class: "body" }));
      g.append(svg("circle", {
        cx: p.x, cy: p.y, r: NODE_R, class: "arc",
        "stroke-dasharray": `${(node.chance * ARC).toFixed(1)} ${ARC.toFixed(1)}`,
        transform: `rotate(-90 ${p.x} ${p.y})`,
      }));
      if (node.id === nodeId) g.append(svg("circle", { cx: p.x, cy: p.y, r: NODE_R + 6, class: "pick" }));
      g.append(label(p.x, p.y, "num", String(node.strain)), label(p.x, p.y + 43, "sub", node.label));
      g.addEventListener("click", () => { nodeId = node.id; draw(); });
      stage.append(g);
    });
    const back = svg("g", { class: "brain-hub back", role: "button", tabindex: 0, "aria-label": "Back to the host" });
    back.append(svg("circle", { cx: HUB.x, cy: HUB.y, r: 30, class: "body" }));
    back.append(label(HUB.x, HUB.y - 7, "name", "Back"), label(HUB.x, HUB.y + 11, "sub", "to Host"));
    back.addEventListener("click", () => { lobeId = null; nodeId = null; draw(); });
    stage.append(back);
  }

  function draw(): void {
    stage.replaceChildren(svg("ellipse", { cx: 190, cy: 196, rx: 172, ry: 178, class: "brain-rim" }));
    const current = lobe();
    if (current) drawRing(current);
    else drawRoot();
    drawInfo();
  }

  function refresh(state: SimState): void {
    model = brainModel(state);
    if (model.lobes.length === 0) { close(); return; }
    const next = JSON.stringify([model, lobeId, nodeId]);
    if (next === signature) return;
    signature = next;
    draw();
  }

  return {
    element: layer,
    get isOpen() { return open; },
    open(state) {
      open = true;
      lobeId = null;
      nodeId = null;
      signature = "";
      layer.hidden = false;
      refresh(state);
    },
    close,
    update(state) { if (open) refresh(state); },
  };
}
