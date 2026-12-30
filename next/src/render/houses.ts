// Village houses (plan.md 19, HM-1): scenery read from the generator's
// layout, so no sim state, warmth, collision or save changes. The forge
// village has real shelter entities and is left alone.

import { genVillage } from "../rules/village-gen.ts";
import type { Rect, VillageLayout } from "../rules/village-gen.ts";
import type { SimState } from "../sim/state.ts";
import { householdHas } from "../sim/village-tools.ts";
import type { Point } from "./iso.ts";
import { type Ctx, ell, line, poly } from "./paint.ts";
import { doorProps, roofRows, sunShadow, warmWindow } from "./sunlight.ts";

const NONE: readonly Rect[] = [];
const cache = new WeakMap<string[], VillageLayout | null>();

// The layout of the map in view: the home village only, matched against
// the generator so other maps (forge, old island saves) get none.
export function homeLayout(state: SimState): VillageLayout | null {
  const rows = state.world.tiles;
  if (state.trip?.atForge) return null;
  let found = cache.get(rows);
  if (found === undefined) {
    const made = genVillage(state.seed, state.world.width, state.world.height);
    found = made.rows.join("/") === rows.join("/") ? made.layout : null;
    cache.set(rows, found);
  }
  return found;
}

export function homeHouses(state: SimState): readonly Rect[] {
  return homeLayout(state)?.houses ?? NONE;
}

// HM-3: the chapel stands on the first clear 2x2 patch beside the well.
const CHAPEL_SPOTS: readonly [number, number][] = [
  [-4, -4], [3, -4], [-5, -1], [4, -1], [-4, 3], [3, 3],
];

export function chapelPlot(rows: readonly string[], layout: VillageLayout): Rect | null {
  const { well, houses, fields } = layout;
  for (const [dx, dy] of CHAPEL_SPOTS) {
    const at: Rect = { x: well.x + dx, y: well.y + dy, w: 2, h: 2 };
    const open = [0, 1].every((a) => [0, 1].every((b) => {
      const code = rows[at.y + b]?.[at.x + a];
      return code === "G" || code === "S";
    }));
    const clear = [...houses, ...fields].every((o) =>
      at.x + at.w <= o.x || o.x + o.w <= at.x || at.y + at.h <= o.y || o.y + o.h <= at.y);
    if (open && clear) return at;
  }
  return null;
}

export interface Plot extends Rect {
  chapel?: boolean;
  clock?: boolean; // the household's clock shows on the chapel tower
  press?: boolean; // the shed that holds the printing press
}

// Every scenery building of the home village in this era.
export function homeScenery(state: SimState): readonly Plot[] {
  const layout = homeLayout(state);
  if (!layout) return NONE;
  if (state.parasite.era.index < 1) return layout.houses;
  const chapel = chapelPlot(state.world.tiles, layout);
  const clock = householdHas(state, "clock");
  const built: Plot[] = chapel ? [...layout.houses, { ...chapel, chapel: true, clock }] : [...layout.houses];
  // The press shed takes the next clear patch beside the well.
  const shed = householdHas(state, "press")
    ? chapelPlot(state.world.tiles, { ...layout, houses: built }) : null;
  if (shed) built.push({ ...shed, press: true });
  return built;
}

// Early medieval: wattle walls under a steep thatch. p is the ground
// point at the middle of the 2x2 footprint.
export function paintHouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 10;
  sunShadow(x, p.x, p.y + 2 * s, s, 27, 12, 0.28, 14);
  poly(x, [q(-22, 0), q(0, 11), q(0, 11 - wall), q(-22, -wall)], "#a9825a");
  poly(x, [q(0, 11), q(22, 0), q(22, -wall), q(0, 11 - wall)], "#8a6a44");
  for (const dx of [-17, -11, -5]) {
    const base = 11 + dx / 2;
    line(x, q(dx, base), q(dx, base - wall), "rgba(80,56,30,.55)", 0.9 * s);
  }
  poly(x, [q(8, 7), q(14, 4), q(14, -4), q(8, -1)], "#4a3220"); // door
  warmWindow(x, [q(-15, -1), q(-11, 1), q(-11, -5), q(-15, -7)], s); // hearth glow
  doorProps(x, q, s, 0);
  // thatch: back, front slope, then the end hip
  poly(x, [q(-25, -wall), q(0, -wall - 13), q(25, -wall), q(8, -27), q(-8, -35)], "#8f7440");
  poly(x, [q(-25, -wall), q(0, 13 - wall), q(8, -27), q(-8, -35)], "#c9a86a");
  poly(x, [q(0, 13 - wall), q(25, -wall), q(8, -27)], "#a8844e");
  roofRows(x, q(-25, -wall), q(0, 13 - wall), q(-8, -35), q(8, -27), s, "rgba(110,82,40,.5)");
  roofRows(x, q(0, 13 - wall), q(25, -wall), q(8, -27), q(8, -27), s, "rgba(90,66,32,.45)", 2);
  ell(x, p.x - 9 * s, p.y - 24 * s, 4.4 * s, 1.8 * s, "rgba(105,140,70,.45)"); // moss
  line(x, q(-8, -35), q(8, -27), "#6f5a30", 2.4 * s); // ridge cap
}

// High medieval (HM-2): taller plaster walls in a timber frame under a
// steep tiled roof.
export function paintTimberHouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 17;
  const beam = "#5a3d26";
  sunShadow(x, p.x, p.y + 2 * s, s, 27, 12, 0.28, 16);
  poly(x, [q(-21, 0), q(0, 10.5), q(0, 10.5 - wall), q(-21, -wall)], "#e3d6b8");
  poly(x, [q(0, 10.5), q(21, 0), q(21, -wall), q(0, 10.5 - wall)], "#c2b496");
  for (const dx of [-21, -14, -7, 0, 7, 14, 21]) {
    const base = 10.5 - Math.abs(dx) / 2;
    line(x, q(dx, base), q(dx, base - wall), beam, 1.2 * s);
  }
  for (const h of [0, 8.5, wall]) {
    line(x, q(-21, -h), q(0, 10.5 - h), beam, 1.2 * s);
    line(x, q(0, 10.5 - h), q(21, -h), beam, 1.2 * s);
  }
  line(x, q(-14, -5), q(-7, -5), beam, 1 * s); // braces
  line(x, q(-14, 3.5 - 8.5), q(-7, 7 - wall), beam, 1 * s);
  poly(x, [q(8, 6.5), q(13, 4), q(13, -5), q(8, -2.5)], "#4a3220"); // door
  warmWindow(x, [q(-18.5, -9.5), q(-14.5, -7.5), q(-14.5, -13.5), q(-18.5, -15.5)], s);
  warmWindow(x, [q(15, -4.5), q(18, -6), q(18, -11), q(15, -9.5)], s);
  doorProps(x, q, s, 1);
  poly(x, [q(-24, -wall), q(0, -wall - 12), q(24, -wall), q(7, -34), q(-7, -41)], "#7d3f30");
  poly(x, [q(-24, -wall), q(0, 12 - wall), q(7, -34), q(-7, -41)], "#b35a42");
  poly(x, [q(0, 12 - wall), q(24, -wall), q(7, -34)], "#984a37");
  roofRows(x, q(-24, -wall), q(0, 12 - wall), q(-7, -41), q(7, -34), s, "rgba(80,30,22,.55)", 4);
  roofRows(x, q(0, 12 - wall), q(24, -wall), q(7, -34), q(7, -34), s, "rgba(70,26,18,.5)", 3);
  line(x, q(-7, -41), q(7, -34), "#5d2c22", 2.4 * s); // ridge tiles
}

// HM-3: a small stone chapel, one tall window and a cross on the gable.
export function paintChapel(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 16;
  sunShadow(x, p.x, p.y + 2 * s, s, 25, 11, 0.28, 15);
  poly(x, [q(-18, 0), q(0, 9), q(0, 9 - wall), q(-9, -wall - 14), q(-18, -wall)], "#b9b4a8");
  poly(x, [q(0, 9), q(21, -1.5), q(21, -1.5 - wall), q(0, 9 - wall)], "#928d82");
  poly(x, [q(-12, 3), q(-6, 6), q(-6, -3), q(-9, -7), q(-12, -6)], "#4a3220"); // door
  warmWindow(x, [q(9, -3), q(12, -4.5), q(12, -11), q(10.5, -12.5), q(9, -9.5)], s);
  poly(x, [q(9.8, -6.4), q(11.2, -7.1), q(11.2, -9.6), q(9.8, -8.9)], "rgba(194,84,63,.75)"); // stained pane
  for (const dx of [-17, -14]) { // gravestones in the churchyard grass
    poly(x, [q(dx, 4.6), q(dx + 2.2, 5.6), q(dx + 2.2, 1.6), q(dx + 1.1, 0.6), q(dx, 1.6)], "#a8a294");
  }
  poly(x, [q(-9, -wall - 14), q(12, -wall - 24), q(21, -wall - 1.5), q(0, 9 - wall)], "#5f6370");
  roofRows(x, q(0, 9 - wall), q(21, -wall - 1.5), q(-9, -wall - 14), q(12, -wall - 24), s, "rgba(30,34,44,.5)", 3);
  line(x, q(-18, -wall), q(-9, -wall - 14), "#6d685f", 1.4 * s);
  line(x, q(-9, -wall - 14), q(0, 9 - wall), "#6d685f", 1.4 * s);
  line(x, q(-9, -wall - 14), q(12, -wall - 24), "#454955", 2 * s);
  line(x, q(-9, -wall - 13), q(-9, -wall - 21), "#e3d6b8", 1.4 * s);
  line(x, q(-11.5, -wall - 18), q(-6.5, -wall - 18), "#e3d6b8", 1.4 * s);
}

// Renaissance (RN-4): brick ground floor, plaster above, glazed windows
// and a chimney.
export function paintBrickHouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 18;
  sunShadow(x, p.x, p.y + 2 * s, s, 27, 12, 0.28, 17);
  poly(x, [q(-21, 0), q(0, 10.5), q(0, 10.5 - wall), q(-21, -wall)], "#eadfc4");
  poly(x, [q(0, 10.5), q(21, 0), q(21, -wall), q(0, 10.5 - wall)], "#cbbd9e");
  poly(x, [q(-21, 0), q(0, 10.5), q(0, 1.5), q(-21, -9)], "#a85440");
  poly(x, [q(0, 10.5), q(21, 0), q(21, -9), q(0, 1.5)], "#8a4434");
  for (const h of [3, 6]) {
    line(x, q(-21, -h), q(0, 10.5 - h), "rgba(230,200,170,.45)", 0.6 * s);
    line(x, q(0, 10.5 - h), q(21, -h), "rgba(230,200,170,.45)", 0.6 * s);
  }
  poly(x, [q(8, 6.5), q(13, 4), q(13, -4), q(10.5, -4), q(8, -1.5)], "#4a3220"); // door
  for (const dx of [-17, -9, 15]) { // glazed above, lamplit below
    const base = 10.5 - Math.abs(dx) / 2 - 11;
    const lean = dx < 0 ? 2 : -2;
    const pane = [q(dx - 2, base - lean / 2), q(dx + 2, base + lean / 2),
      q(dx + 2, base + lean / 2 - 5), q(dx - 2, base - lean / 2 - 5)];
    if (dx === -17) warmWindow(x, pane, s);
    else poly(x, pane, "#8fb6cc");
    line(x, q(dx, base), q(dx, base - 5), "#f1ead8", 0.7 * s);
    line(x, q(dx - 2, base - lean / 2 - 2.5), q(dx + 2, base + lean / 2 - 2.5), "#f1ead8", 0.6 * s);
  }
  warmWindow(x, [q(-15, 0.5), q(-11, 2.5), q(-11, -3.5), q(-15, -5.5)], s);
  doorProps(x, q, s, 2);
  poly(x, [q(-24, -wall), q(0, -wall - 11), q(24, -wall), q(7, -34), q(-7, -41)], "#4f5665");
  poly(x, [q(-24, -wall), q(0, 12 - wall), q(7, -34), q(-7, -41)], "#7a8294");
  poly(x, [q(0, 12 - wall), q(24, -wall), q(7, -34)], "#656d7f");
  roofRows(x, q(-24, -wall), q(0, 12 - wall), q(-7, -41), q(7, -34), s, "rgba(36,42,54,.55)", 4);
  roofRows(x, q(0, 12 - wall), q(24, -wall), q(7, -34), q(7, -34), s, "rgba(30,36,46,.5)", 3);
  line(x, q(-7, -41), q(7, -34), "#3c4250", 2.4 * s);
  poly(x, [q(9, -29), q(13, -27), q(13, -40), q(9, -42)], "#8a4434"); // chimney
  poly(x, [q(9.6, -40.6), q(12.4, -39.2), q(12.4, -42.6), q(9.6, -44)], "#6e382c"); // pot
  ell(x, p.x + 11 * s, p.y - 43.4 * s, 1.3 * s, 0.6 * s, "#2e2a24"); // soot
}

// Renaissance chapel: a bell tower stands at its side, with a clock face
// once the household has a clock.
export function paintTowerChapel(x: Ctx, p: Point, s: number, clock = false): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  paintChapel(x, p, s);
  poly(x, [q(8, 3), q(16, 7), q(16, -34), q(8, -38)], "#b9b4a8");
  poly(x, [q(16, 7), q(23, 3.5), q(23, -37.5), q(16, -34)], "#928d82");
  warmWindow(x, [q(10, -29), q(14, -27), q(14, -33), q(12, -35), q(10, -33)], s);
  poly(x, [q(7, -38), q(15.5, -54), q(16, -34)], "#7a8294");
  poly(x, [q(16, -34), q(15.5, -54), q(24, -38)], "#4f5665");
  if (clock) {
    ell(x, p.x + 12 * s, p.y - 18 * s, 3.4 * s, 4 * s, "#3c3428");
    ell(x, p.x + 12 * s, p.y - 18 * s, 2.7 * s, 3.3 * s, "#f1ead8");
    line(x, q(12, -18), q(12, -20.6), "#2b2a30", 0.7 * s);
    line(x, q(12, -18), q(13.8, -17.1), "#2b2a30", 0.7 * s);
  }
}

// Renaissance (RN-3): an open shed with the printing press under it.
export function paintPressShed(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2 * s, s, 23, 10, 0.28, 10);
  for (const [dx, dy] of [[-18, 0], [0, -9], [18, 0]] as const) line(x, q(dx, dy), q(dx, dy - 15), "#5a3d26", 1.6 * s);
  poly(x, [q(-7, 2), q(0, 5.5), q(7, 2), q(0, -1.5)], "#6b4a2e"); // press bed
  line(x, q(-5, 1), q(-5, -10), "#7d5836", 1.6 * s);
  line(x, q(5, 1), q(5, -10), "#7d5836", 1.6 * s);
  line(x, q(-6, -10), q(6, -10), "#7d5836", 2 * s);
  line(x, q(0, -10), q(0, -2), "#5d5850", 1.8 * s); // screw
  poly(x, [q(-3, 1), q(0, 2.5), q(3, 1), q(0, -0.5)], "#f1ead8"); // sheet
  line(x, q(0, 9), q(0, -5), "#5a3d26", 1.6 * s);
  poly(x, [q(-13, 5.4), q(-9, 7.2), q(-9, 4.4), q(-13, 2.6)], "#f1ead8"); // paper stack
  line(x, q(-13, 4), q(-9, 5.8), "rgba(120,110,90,.6)", 0.6 * s);
  poly(x, [q(11, 6), q(14.6, 6), q(14.2, 2), q(11.4, 2)], "#3b3f44"); // ink barrel
  poly(x, [q(-21, -15), q(0, -26), q(21, -15), q(0, -5)], "#8a5a32");
  poly(x, [q(-21, -15), q(0, -26), q(0, -5)], "#a06d40");
  roofRows(x, q(-21, -15), q(0, -5), q(0, -26), q(0, -26), s, "rgba(70,44,20,.5)", 2);
}

// Sprite box in world units around the footprint middle.
const W = 76; // room for the south-east cast shadow and door props
const H = 72;
const OX = 34;
const OY = 56;
const sprites = new Map<string, HTMLCanvasElement>();

const LOOKS = [paintHouse, paintTimberHouse, paintBrickHouse] as const;

export function drawHouse(
  x: Ctx, p: Point, s: number, bakeScale: number, era: number, plot?: Plot,
): void {
  const level = Math.max(0, Math.min(2, era));
  const chapel = !!plot?.chapel;
  const paint = plot?.press ? paintPressShed
    : !chapel ? LOOKS[level]!
    : level < 2 ? paintChapel
    : (c: Ctx, at: Point, size: number): void => paintTowerChapel(c, at, size, plot?.clock);
  const bake = Math.min(4, Math.max(1, Math.ceil(bakeScale * 2) / 2));
  const key = `${level}|${chapel ? 1 : 0}|${plot?.clock ? 1 : 0}|${plot?.press ? 1 : 0}|${s.toFixed(2)}|${bake.toFixed(2)}`;
  let sprite = sprites.get(key);
  if (!sprite) {
    if (sprites.size > 12) sprites.clear();
    sprite = document.createElement("canvas");
    sprite.width = Math.ceil(W * s * bake);
    sprite.height = Math.ceil(H * s * bake);
    const sx = sprite.getContext("2d");
    if (!sx) { paint(x, p, s); return; }
    sx.setTransform(bake, 0, 0, bake, 0, 0);
    paint(sx, { x: OX * s, y: OY * s }, s);
    sprites.set(key, sprite);
  }
  x.drawImage(sprite, p.x - OX * s, p.y - OY * s, W * s, H * s);
}
