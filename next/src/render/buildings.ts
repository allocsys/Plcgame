// Building/site painting (S6-T1): cap/ins/level/planted variants,
// sprite-baked; pennant/bubble move, rest still.

import type { Point } from "./iso.ts";
import { type Ctx, ell, line, poly } from "./paint.ts";
import { drawCrop } from "./garden-crops.ts";
import { drawForge, drawGlass, drawVillage } from "./village-art.ts";
import { roofRows, sunShadow, warmWindow } from "./sunlight.ts";

type P = (dx: number, dy: number) => Point;
const pt = (p: Point, s: number): P =>
  (dx, dy) => ({ x: p.x + dx * s, y: p.y + dy * s });

export interface BuildingLook {
  hut?: boolean;
  cap?: number;
  ins?: number;
  level?: number;
  planted?: boolean;
  ripe?: boolean;
  grain?: boolean;
  looted?: boolean;
  species?: string | null;
  // Drying/raft looks (S6-T1 part B).
  drying?: number;
  dryingReady?: boolean;
  hull?: number;
  size?: number;
  roofed?: boolean; // the well from the high medieval era on (plan.md 19)
}

function pennant(x: Ctx, p: Point, s: number, t: number, top: number, color: string): void {
  const q = pt(p, s);
  const fl = Math.sin(t * 5) * 1.2;
  line(x, q(0, top), q(0, top - 5), "#6b4a2e", 1 * s);
  poly(x, [q(0, top - 5), q(5.4, top - 3.6 + fl * 0.4), q(0, top - 2.2)], color);
}

function drawTent(x: Ctx, p: Point, s: number, t: number, look: BuildingLook): void {
  const q = pt(p, s);
  const cap = look.cap ?? 1;
  const ins = look.ins ?? 0;
  sunShadow(x, p.x, p.y + 2 * s, s, 11 + (cap - 1) * 3.4, 4, 0.3, 8);
  if (cap >= 3) {
    poly(x, [q(-16.5, 3.4), q(-8, 3.4), q(-8, -6.5)], "#b89a6e");
    poly(x, [q(-16.5, 3.4), q(-8, -6.5), q(-13, -6.5)], "#9a7d54");
    poly(x, [q(-13.6, 3.4), q(-11.4, 3.4), q(-12.5, -1.5)], "#3a2e1e");
  }
  poly(x, [q(-10, 3), q(0, 3), q(0, -14)], "#cdb68a");
  poly(x, [q(0, 3), q(10, 3), q(0, -14)], "#a68c62");
  line(x, q(-5, 3), q(0, -14), "rgba(90,70,40,.35)", 0.7 * s);
  line(x, q(5, 3), q(0, -14), "rgba(90,70,40,.35)", 0.7 * s);
  if (cap >= 2) {
    poly(x, [q(8, 3.4), q(16.5, 3.4), q(13, -6.5)], "#8f744c");
    poly(x, [q(8, 3.4), q(13, -6.5), q(8, -6.5)], "#a68c62");
    poly(x, [q(11.4, 3.4), q(13.6, 3.4), q(12.5, -1.5)], "#3a2e1e");
  }
  if (ins >= 1) {
    poly(x, [q(-9.4, 3), q(0, 3), q(0, -9.2), q(-4.6, -9.2)], "#7a4a28");
    poly(x, [q(0, 3), q(9.4, 3), q(4.6, -9.2), q(0, -9.2)], "#633b1f");
    for (let i = 0; i < 4; i++) {
      line(x, q(-4.4 + i * 1.1, -8.6 + i * 0.2), q(-3.9 + i * 1.1, -8.5 + i * 0.2), "#e8d5ae", 0.9 * s);
      line(x, q(4.4 - i * 1.1, -8.6 + i * 0.2), q(3.9 - i * 1.1, -8.5 + i * 0.2), "#e8d5ae", 0.9 * s);
    }
    line(x, q(-9.4, 3), q(9.4, 3), "#4a2e16", 1.4 * s);
  }
  if (ins >= 2) {
    poly(x, [q(-10, 3), q(0, 3), q(-2.6, -4.2), q(-7.8, -4.2)], "#dcb98f");
    poly(x, [q(0, 3), q(10, 3), q(7.8, -4.2), q(2.6, -4.2)], "#c9a273");
    poly(x, [q(-8.6, -0.6), q(-1.4, -0.6), q(-2, -2.2), q(-7.9, -2.2)], "#b4653a");
    poly(x, [q(1.4, -0.6), q(8.6, -0.6), q(7.9, -2.2), q(2, -2.2)], "#a3562f");
  }
  line(x, q(-10, 3), q(-14, 5), "rgba(90,70,40,.7)", 0.7 * s); // guy ropes
  line(x, q(10, 3), q(14, 5), "rgba(90,70,40,.7)", 0.7 * s);
  poly(x, [q(-7.6, -4.4), q(-4.8, -4.4), q(-5.6, -7.6), q(-7, -7.6)], "rgba(150,120,80,.65)"); // patch
  poly(x, [q(-2.5, 3), q(2.5, 3), q(0, -5)], "#3a2e1e");
  if (ins >= 1) {
    poly(x, [q(0.4, 3), q(2.9, 3), q(0.4, -4.6)], "#54351c");
    line(x, q(0.45, 2.8), q(0.45, -4.2), "#ffb84d", 1 * s);
  }
  pennant(x, p, s, t, -14, "#e8b04a");
}

function drawHut(x: Ctx, p: Point, s: number, t: number, look: BuildingLook): void {
  const q = pt(p, s);
  const cap = look.cap ?? 1;
  const ins = look.ins ?? 0;
  sunShadow(x, p.x, p.y + 2.4 * s, s, 12 + (cap - 1) * 3.4, 4.2, 0.32, 9);
  if (cap >= 3) {
    poly(x, [q(-16, 3.4), q(-8.5, 3.4), q(-8.5, -3.4), q(-16, -1.6)], "#96754e");
    poly(x, [q(-17.4, -1.2), q(-8.5, -5.2), q(-8.5, -3), q(-17.4, 0.6)], "#b8945e");
    poly(x, [q(-13.6, 3.4), q(-11.6, 3.4), q(-11.9, -0.8), q(-13.3, -0.8)], "#5d4028");
  }
  poly(x, [q(-9.5, 3), q(0, 3), q(0, -8), q(-9.5, -5)], "#a9825a");
  poly(x, [q(0, 3), q(9.5, 3), q(9.5, -5), q(0, -8)], "#8a6a44");
  for (const dx of [-7, -4, 4, 7]) line(x, q(dx, 3), q(dx, -5.6), "rgba(90,64,36,.45)", 0.7 * s);
  poly(x, [q(-11.5, -4.6), q(0, -16.5), q(0, -7.6)], "#c9a86a");
  poly(x, [q(0, -16.5), q(11.5, -4.6), q(0, -7.6)], "#a8844e");
  for (const dx of [-7.5, -4, 4, 7.5]) {
    line(x, q(dx, -6.4), q(dx * 0.35, -14.6), "rgba(120,90,45,.5)", 0.7 * s);
  }
  if (cap >= 2) {
    poly(x, [q(8.5, 3.4), q(16, 3.4), q(16, -1.6), q(8.5, -3.4)], "#7d5f3c");
    poly(x, [q(8.5, -5.2), q(17.4, -1.2), q(17.4, 0.6), q(8.5, -3)], "#9a7a48");
    poly(x, [q(11.6, 3.4), q(13.6, 3.4), q(13.3, -0.8), q(11.9, -0.8)], "#4a3220");
  }
  if (ins >= 1) {
    poly(x, [q(-9.5, 3), q(0, 3), q(0, -6.4), q(-9.5, -3.8)], "#7a4a28");
    poly(x, [q(0, 3), q(9.5, 3), q(9.5, -3.8), q(0, -6.4)], "#633b1f");
    for (const dx of [-7, -4, 4, 7]) line(x, q(dx, 2.6), q(dx, -4.4), "#e8d5ae", 0.7 * s);
  }
  if (ins >= 2) {
    poly(x, [q(-9.5, 3), q(0, 3), q(0, -2.4), q(-9.5, -1)], "#dcb98f");
    poly(x, [q(0, 3), q(9.5, 3), q(9.5, -1), q(0, -2.4)], "#c9a273");
    poly(x, [q(-9.5, 0.4), q(0, 0.4), q(0, -1), q(-9.5, 0.1)], "#b4653a");
    poly(x, [q(0, 0.4), q(9.5, 0.4), q(9.5, 0.1), q(0, -1)], "#a3562f");
  }
  poly(x, [q(-2.6, 3), q(2.6, 3), q(2.2, -4.6), q(-2.2, -4.6)], "#6e5136");
  line(x, q(0, 3), q(0, -4.6), "rgba(40,28,16,.6)", 0.8 * s);
  if (ins >= 1) {
    poly(x, [q(0.3, 3), q(3, 3), q(2.6, -4.4), q(0.3, -4.4)], "#54351c");
    line(x, q(0.35, 2.8), q(0.35, -4), "#ffb84d", 1 * s);
  }
  roofRows(x, q(-11.5, -4.6), q(0, -7.6), q(0, -16.5), q(0, -16.5), s, "rgba(120,90,45,.5)", 2);
  warmWindow(x, [q(4.8, -0.6), q(8, -0.6), q(8, -3.4), q(4.8, -3.4)], s);
  pennant(x, p, s, t, -16.5, "#c2543f");
}

function drawStore(x: Ctx, p: Point, s: number): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2.2 * s, s, 10, 3.6, .3, 6);
  ell(x, p.x, p.y + 1.2 * s, 8.6 * s, 3.4 * s, "#6e5136");
  ell(x, p.x, p.y + 0.4 * s, 7.4 * s, 2.9 * s, "#83643f");
  poly(x, [q(-6.4, 0.8), q(0, -2.6), q(6.4, 0.8), q(0, 3.4)], "#a9825a");
  line(x, q(-6.4, 0.8), q(6.4, 0.8), "rgba(90,64,36,.55)", 0.8 * s);
  line(x, q(-3.2, -1), q(-3.2, 2.2), "rgba(90,64,36,.45)", 0.7 * s);
  line(x, q(3.2, -1), q(3.2, 2.2), "rgba(90,64,36,.45)", 0.7 * s);
  ell(x, p.x, p.y + 0.4 * s, 1.5 * s, 0.8 * s, "#5d4028");
  for (const [dx, dy] of [[-8.4, 1.8], [-5, 3.2], [5, 3.2], [8.4, 1.8], [0, -2.8]] as [number, number][]) {
    ell(x, p.x + dx * s, p.y + dy * s, 1.6 * s, 1 * s, "#8a8f93");
  }
}

function drawFirepit(x: Ctx, p: Point, s: number, level: number): void {
  sunShadow(x, p.x, p.y + 2.4 * s, s, 10.5, 3.8, .32, 6);
  ell(x, p.x, p.y + 1 * s, 8.8 * s, 3.4 * s, "#5d5f5a");
  ell(x, p.x, p.y + 0.6 * s, 6.6 * s, 2.5 * s, "#3a3630");
  for (let n = 0; n < 9; n++) {
    const a = (n / 9) * Math.PI * 2;
    const sx = Math.cos(a) * 8.2;
    const sy = 1 + Math.sin(a) * 3;
    ell(x, p.x + sx * s, p.y + sy * s, 2.3 * s, 1.7 * s, n % 2 ? "#8a8f93" : "#76786f");
    ell(x, p.x + sx * 0.92 * s, p.y + (sy - 1.7) * s, 1.9 * s, 1.4 * s, n % 2 ? "#9aa0a4" : "#83867f");
  }
  if (level >= 2) {
    x.fillStyle = level >= 3 ? "#7d7a72" : "#a4714f";
    x.beginPath();
    x.ellipse(p.x, p.y - 1 * s, 8.6 * s, 6.4 * s, 0, Math.PI, 0);
    x.fill();
    x.fillStyle = level >= 3 ? "#8f8c83" : "#b9835c";
    x.beginPath();
    x.ellipse(p.x - 2 * s, p.y - 2.6 * s, 5.4 * s, 3.8 * s, -0.4, Math.PI, 0);
    x.fill();
    ell(x, p.x, p.y + 0.8 * s, 5.6 * s, 2.2 * s, "#2e2a24");
  }
  if (level >= 3) {
    x.fillStyle = "#6f6c64";
    x.fillRect(p.x + 3.4 * s, p.y - 17 * s, 4.6 * s, 11 * s);
    x.fillStyle = "#83807a";
    x.fillRect(p.x + 3.4 * s, p.y - 17 * s, 1.8 * s, 11 * s);
    x.fillStyle = "#5d5a52";
    x.fillRect(p.x + 2.8 * s, p.y - 18.4 * s, 5.8 * s, 1.6 * s);
    ell(x, p.x + 5.7 * s, p.y - 17.6 * s, 1.7 * s, 0.7 * s, "#3a3630");
  }
}

function drawLookout(x: Ctx, p: Point, s: number): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2.6 * s, s, 10, 3.6, .3, 6);
  for (const [dx, top] of [[-7.5, -4.6], [7.5, -4.6], [-4.6, -3.2], [4.6, -3.2]] as [number, number][]) {
    line(x, q(dx, 3), q(top, -21), "#6b4a2e", 1.5 * s);
  }
  line(x, q(-6.4, -7), q(6.4, -13), "rgba(107,74,46,.75)", 1 * s);
  line(x, q(6.4, -7), q(-6.4, -13), "rgba(107,74,46,.75)", 1 * s);
  line(x, q(-5.6, -15.5), q(5.6, -15.5), "rgba(107,74,46,.6)", 0.9 * s);
  poly(x, [q(-8.6, -20.4), q(0, -23.4), q(8.6, -20.4), q(0, -17.6)], "#a9825a");
  poly(x, [q(-8.6, -20.4), q(8.6, -20.4), q(8.6, -18.8), q(-8.6, -18.8)], "#83643f");
  for (const dx of [-8, -4, 0, 4, 8]) {
    line(x, q(dx, -20.2 + Math.abs(dx) * 0.18), q(dx, -24.4 + Math.abs(dx) * 0.18), "#7d5836", 0.9 * s);
  }
  roofRows(x, q(-8.6, -20.4), q(0, -17.6), q(0, -23.4), q(0, -23.4), s, "rgba(90,64,36,.5)", 2);
  line(x, q(-8.4, -24.2), q(0, -26.2), "#7d5836", 1 * s);
  line(x, q(0, -26.2), q(8.4, -24.2), "#7d5836", 1 * s);
  line(x, q(2.2, 3), q(1.4, -18.6), "#7d5836", 1.1 * s);
  line(x, q(5.4, 3), q(4.4, -18.6), "#7d5836", 1.1 * s);
  for (let n = 0; n < 5; n++) {
    line(x, q(2.1 - n * 0.16, -1 - n * 4), q(5.3 - n * 0.2, -1 - n * 4), "rgba(125,88,54,.85)", 0.9 * s);
  }
  line(x, q(-6, -22.4), q(-6, -28.6), "#6b4a2e", 1 * s);
  poly(x, [q(-6, -28.6), q(-1.2, -27.4), q(-6, -26.2)], "#e8b04a");
}

function drawGarden(x: Ctx, p: Point, s: number, look: BuildingLook): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11.5, 4, .28, 6);
  poly(x, [q(-10.5, 1.6), q(0, -3.6), q(10.5, 1.6), q(0, 6.4)], "#4a3520");
  poly(x, [q(-9, 1.2), q(0, -2.6), q(9, 1.2), q(0, 5.4)], "#5d4326");
  for (const dy of [-1.2, 0.8, 2.8]) {
    line(x, q(-7.6 + Math.abs(dy) * 0.8, dy + 1.4), q(7.6 - Math.abs(dy) * 0.8, dy + 1.4), "rgba(40,26,14,.55)", 1 * s);
  }
  for (const [dx, dy] of [[-10, 0.4], [-5, -2], [0, -3.2], [5, -2], [10, 0.4], [-5, 4.6], [5, 4.6]] as [number, number][]) {
    line(x, q(dx, dy + 2.6), q(dx, dy - 2.2), "#7d5836", 1.1 * s);
  }
  line(x, q(-10, -1.2), q(0, -4.6), "rgba(125,88,54,.8)", 0.8 * s);
  line(x, q(0, -4.6), q(10, -1.2), "rgba(125,88,54,.8)", 0.8 * s);
  drawCrop(x, p, s, look);
}

function drawBench(x: Ctx, p: Point, s: number): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11, 3.8, .3, 6);
  for (const dx of [-7.5, 7.5]) line(x, q(dx, 2.6), q(dx * 0.82, -5.4), "#6b4a2e", 1.6 * s);
  for (const dx of [-4.6, 4.6]) line(x, q(dx, 3.4), q(dx * 0.9, -4.2), "#7d5836", 1.4 * s);
  line(x, q(-7, -0.6), q(7, -0.6), "rgba(107,74,46,.7)", 1 * s);
  poly(x, [q(-10.5, -5.2), q(0, -8.6), q(10.5, -5.2), q(0, -1.8)], "#c9a86a");
  poly(x, [q(-10.5, -5.2), q(10.5, -5.2), q(10.5, -3.4), q(-10.5, -3.4)], "#a9825a");
  for (const dx of [-6, -2, 2, 6]) {
    line(x, q(dx, -6.9 + Math.abs(dx) * 0.16), q(dx, -3.6 + Math.abs(dx) * 0.16), "rgba(120,90,45,.5)", 0.7 * s);
  }
  ell(x, p.x - 4.4 * s, p.y - 6.2 * s, 2 * s, 1.2 * s, "#8a8f93");
  line(x, q(2.6, -5.6), q(6.4, -7.4), "#6b4a2e", 1.1 * s);
  poly(x, [q(5.6, -8.6), q(8.2, -8.6), q(8.2, -6.8), q(5.6, -6.8)], "#76786f");
  ell(x, p.x + 8.6 * s, p.y + 2.8 * s, 2.4 * s, 1.1 * s, "#c9a86a");
  ell(x, p.x - 8.8 * s, p.y + 3 * s, 1.8 * s, 0.9 * s, "#a9825a");
}

function drawRack(x: Ctx, p: Point, s: number, look: BuildingLook = {}): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2 * s, s, 9, 3, .3, 6);
  for (const dx of [-7, 7]) {
    poly(x, [q(dx - 0.8, 2.6), q(dx + 0.8, 2.6), q(dx + 0.5, -11), q(dx - 0.5, -11)], "#6b4a2e");
  }
  line(x, q(-8.6, -10.4), q(8.6, -10.4), "#7d5836", 1.4 * s);
  line(x, q(-7, -4), q(7, -4), "rgba(107,74,46,.55)", 0.8 * s);
  // Hanging batches (S6-T1 part B): strips on the top bar,
  // paler once dried and ready to collect.
  const n = Math.min(4, look.drying ?? 0);
  for (let i = 0; i < n; i++) {
    const dx = -5.4 + i * 3.6;
    poly(x, [q(dx - 1.1, -10.2), q(dx + 1.1, -10.2), q(dx + 0.8, -5.4), q(dx - 0.8, -5.4)],
      look.dryingReady ? "#c98a5a" : "#9a4a3a");
    line(x, q(dx, -10.2), q(dx, -5.6), "rgba(90,40,30,.5)", 0.6 * s);
  }
}

function drawBed(x: Ctx, p: Point, s: number): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 1.8 * s, s, 10, 3.4, .3, 6);
  poly(x, [q(-9.5, 1.6), q(0, -2.6), q(9.5, 1.6), q(0, 4.6)], "#5d7a3a");
  poly(x, [q(-8, 1.2), q(0, -2), q(8, 1.2), q(0, 3.8)], "#71924a");
  for (const [dx, dy] of [[-6, 0.6], [-2.4, -0.6], [1.8, -0.4], [5.8, 0.8], [-3.6, 2], [3.4, 2.2]] as [number, number][]) {
    ell(x, p.x + dx * s, p.y + dy * s, 2.2 * s, 1 * s, "#84a857");
  }
  ell(x, p.x - 6.4 * s, p.y - 0.4 * s, 2.6 * s, 1.3 * s, "#a8bf7a"); // pillow pile
}

function drawRaft(x: Ctx, p: Point, s: number, look: BuildingLook): void {
  const q = pt(p, s);
  const w = look.size === 2 ? 15 : 11.5;
  sunShadow(x, p.x, p.y + 2.6 * s, s, w + 2, 4, 0.3, 5);
  // Lashed logs, wider when enlarged; dark gaps read as damage.
  const logs = look.size === 2 ? 6 : 5;
  for (let i = 0; i < logs; i++) {
    const dx = -w + (2 * w * i) / (logs - 1);
    line(x, q(dx - 2.6, 3.4), q(dx + 2.6, -3.4),
      i % 2 ? "#8a683f" : "#75552f", 2.6 * s);
  }
  line(x, q(-w, 1.8), q(w, -1.8), "rgba(60,40,20,.65)", 1 * s);
  line(x, q(-w, -1.8), q(w, 1.8), "rgba(60,40,20,.45)", 0.8 * s);
  if ((look.hull ?? 100) < 100) {
    line(x, q(-4, 2.8), q(1, -2.8), "rgba(30,20,12,.8)", 1.2 * s);
    line(x, q(3, 3), q(7, -1), "rgba(30,20,12,.7)", 1 * s);
  }
  // Mast and a hide sail.
  line(x, q(0, 0), q(0, -19), "#6b4a2e", 1.6 * s);
  poly(x, [q(0, -19), q(8.6, -6), q(0, -6)], "rgba(217,201,163,.92)");
  poly(x, [q(0, -19), q(-6.4, -8), q(0, -8)], "rgba(196,178,140,.85)");
  line(x, q(0, -19), q(w - 1, 2), "rgba(90,70,40,.7)", 0.7 * s);
  line(x, q(0, -19), q(-w + 1, 2), "rgba(90,70,40,.7)", 0.7 * s);
}

function drawSite(x: Ctx, p: Point, s: number, t: number, look: BuildingLook): void {
  const q = pt(p, s);
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11, 3.6, .3, 6);
  if (look.species === "wreck") {
    poly(x, [q(-11, 3), q(9, 3), q(6.4, -2.6), q(-7.4, -3.4)], "#6e5136");
    poly(x, [q(-11, 3), q(9, 3), q(7.6, 0.4), q(-9.2, -0.4)], "#83643f");
    for (const dx of look.looted ? [-6, 1, 7] : [-8, -4, 0, 4, 7.6]) {
      line(x, q(dx, -2.6), q(dx + 1.6, -10.5 + Math.abs(dx) * 0.45), "#5d4028", 1.3 * s);
    }
    line(x, q(-2, -3), q(2.6, -17), "#6b4a2e", 1.5 * s);
    line(x, q(2.6, -17), q(7.4, -12.4), "rgba(217,201,163,.8)", 0.7 * s);
    poly(x, [q(2.6, -17), q(7.4, -12.4), q(3.4, -12.8)], "rgba(217,201,163,.55)");
    if (!look.looted) ell(x, p.x + 4.6 * s, p.y - 1.2 * s, 2.2 * s, 1.6 * s, "#a9825a");
  } else if (look.species === "cave" || look.species === "mine") {
    poly(x, [q(-10, 3), q(10, 3), q(7, -9), q(2, -14), q(-5, -13), q(-9, -6)], "#7d7f7a");
    poly(x, [q(0, 3), q(10, 3), q(7, -9), q(2, -14), q(0, -12)], "#8a8f93");
    poly(x, [q(-4.6, 3), q(4.6, 3), q(3.4, -5.4), q(0, -9.6), q(-3.4, -5.4)], "#241c14");
    poly(x, [q(-3, 3), q(3, 3), q(2, -4), q(0, -7.4), q(-2, -4)], "#120d08");
    for (const dx of [-7.6, 6.8, 8.8]) ell(x, p.x + dx * s, p.y + 2.2 * s, 1.7 * s, 1.1 * s, "#9aa0a4");
    ell(x, p.x - 6 * s, p.y - 8.6 * s, 2.4 * s, 1.1 * s, "rgba(90,130,80,.7)");
    if (look.species === "mine") for (const dx of [-5, 5]) line(x, q(dx, 3), q(dx * 0.88, -7), "#6b4a2e", 1.6 * s); // timber props
  } else {
    ell(x, p.x, p.y + 1.6 * s, 9.6 * s, 3.8 * s, "#5d7a52");
    ell(x, p.x, p.y + 1.2 * s, 7.8 * s, 3 * s, "#3d7ea6");
    ell(x, p.x - 1.6 * s, p.y + 0.6 * s, 4.6 * s, 1.7 * s, "#5fa8c9");
    ell(x, p.x - 2.6 * s, p.y + 0.2 * s, 2 * s, 0.8 * s, "rgba(220,245,255,.85)");
    for (const [dx, dy] of [[-8.6, 1], [-5.4, -1.6], [0, -2.6], [5.6, -1.4], [8.6, 1.2], [4, 3.4], [-4.4, 3.6]] as [number, number][]) {
      ell(x, p.x + dx * s, p.y + dy * s, 1.6 * s, 1 * s, "#8a8f93");
    }
    const bubble = Math.sin(t * 3) * 0.5;
    line(x, q(0, -2.2), q(0.8, -5.4 + bubble), "rgba(190,225,250,.8)", 0.9 * s);
    if (look.roofed) {
      for (const dx of [-8, 8]) line(x, q(dx, 1), q(dx, -10), "#5a3d26", 1.4 * s);
      poly(x, [q(-11, -9), q(0, -17), q(11, -9), q(0, -11.5)], "#b35a42");
      poly(x, [q(-11, -9), q(0, -17), q(0, -11.5)], "#984a37");
      roofRows(x, q(-11, -9), q(0, -11.5), q(0, -17), q(0, -17), s, "rgba(80,30,22,.5)", 2);
      warmWindow(x, [q(6.8, -6.4), q(8.8, -6.4), q(8.8, -9.2), q(6.8, -9.2)], s); // lantern
    }
  }
}

function paintBuilding(
  x: Ctx, p: Point, s: number, t: number, kind: string, look: BuildingLook,
): void {
  switch (kind) {
    case "shelter":
      if (look.species === "forge") drawForge(x, p, s, t);
      else if (look.hut) drawHut(x, p, s, t, look);
      else drawTent(x, p, s, t, look);
      return;
    case "storage": drawStore(x, p, s); return;
    case "firepit": drawFirepit(x, p, s, look.level ?? 1); return;
    case "lookout": drawLookout(x, p, s); if (look.species === "glass") drawGlass(x, p, s); return;
    case "garden": drawGarden(x, p, s, look); return;
    case "bench": drawBench(x, p, s); return;
    case "kiln": case "wellhouse": case "mill": case "chest": case "cookpot": case "wall": case "gate": drawVillage(x, p, s, t, kind); return;
    case "forge": drawForge(x, p, s, t); return;
    case "rack": drawRack(x, p, s, look); return;
    case "bed": drawBed(x, p, s); return;
    case "raft": drawRaft(x, p, s, look); return;
    case "site": drawSite(x, p, s, t, look); return;
    default: return;
  }
}

export const BUILDING_DRAW_KINDS: readonly string[] = [
  "shelter", "storage", "firepit", "lookout", "garden", "bench", "kiln", "wellhouse", "mill", "chest", "cookpot", "wall", "gate", "forge", "rack", "site", "bed", "raft",
];

// Still life: paint each look once to a sprite, blit per frame.
// Pennant/bubble motion survives as four quantized phases.
const spriteCache = new Map<string, HTMLCanvasElement>();
const SPRITE_W = 56; // room for the south-east cast shadow
const SPRITE_H = 50;
const SPRITE_OX = 26;
const SPRITE_OY = 36;

export function drawBuilding(
  x: Ctx, p: Point, s: number, t: number, kind: string, look: BuildingLook,
  bakeScale = 1,
): void {
  // Only pennant/bubble move; bake at backing resolution, 1:1 blit.
  const phase = kind === "shelter" || kind === "site" ? Math.floor(t * 2) % 4 : 0;
  const bake = Math.min(4, Math.max(1, Math.ceil(bakeScale * 2) / 2));
  const key = [kind, look.hut ? 1 : 0, look.cap ?? 1, look.ins ?? 0,
    look.level ?? 0, look.planted ? 1 : 0, look.ripe ? 1 : 0, look.grain ? 1 : 0,
    look.looted ? 1 : 0, look.species ?? "", look.drying ?? 0,
    look.dryingReady ? 1 : 0, Math.round((look.hull ?? 100) / 25),
    look.size ?? 1, look.roofed ? 1 : 0, s.toFixed(2), bake.toFixed(2), phase].join("|");
  let sprite = spriteCache.get(key);
  if (!sprite) {
    if (spriteCache.size > 128) spriteCache.clear();
    sprite = document.createElement("canvas");
    sprite.width = Math.ceil(SPRITE_W * s * bake);
    sprite.height = Math.ceil(SPRITE_H * s * bake);
    const sx = sprite.getContext("2d");
    if (!sx) {
      paintBuilding(x, p, s, t, kind, look);
      return;
    }
    sx.setTransform(bake, 0, 0, bake, 0, 0);
    paintBuilding(sx, { x: SPRITE_OX * s, y: SPRITE_OY * s }, s,
      phase / 2, kind, look);
    spriteCache.set(key, sprite);
  }
  x.drawImage(sprite, p.x - SPRITE_OX * s, p.y - SPRITE_OY * s, SPRITE_W * s, SPRITE_H * s);
}

