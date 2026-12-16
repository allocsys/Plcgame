// The scene (plan.md R4.4): terrain plus things, back to front, with the static-layer cache.
// Repainting every tile each ambient frame is tens of thousands of canvas ops, so drawScene can
// cache the static picture (terrain, tile detail, shelters, buildings, racks, traps, graves,
// found places, fire bases, still reflections) in offscreen layers, one per diagonal band (i+j),
// and blit them back in painter order with only the dynamic bits repainted between bands: water
// sparkle, ripples, footprints, animals, player and dog (and reflections), flames and smoke,
// pennants, drying strips, cursor, ambient life, season tint, weather and night tint. Bands keep
// occlusion exact; sway is frozen into the static layers at its t=0 pose. Pass o.cache, o.viewport
// and o.scale to use the cache; without it everything paints directly, culled to o.viewport.
import Iso from "./iso.js";
import { ell, jitter, spot, up } from "./paint.js";
import { drawTerrain, drawTile } from "./terrain.js";
import { drawSparkle, reflectionSource, drawReflection, drawRipples, figureWater, drawFigureReflection } from "./water.js";
import { drawTent, drawGrave, drawGlint, drawRack, drawTrap, drawHut, drawStore, drawFirepit, drawLookout, drawGarden, drawBench, drawRaft, drawSite, drawFire } from "./objects.js";
import { printGroups, drawPrintGroup } from "./footprints.js";
import { drawPlayer, drawDog, dogPose, drawNameTag, drawTaskLabel } from "./figures.js";
import { colourFor, initialOf } from "../ui/party-model.js";
import { drawAnimal, drawYoung, animalFar } from "./animals.js";
import { ring, ambient, drawEyes } from "./overlays.js";
import { WIND, seasonFx, weatherFx } from "./weather.js";

// Offscreen canvases for the static layers, where the platform has them. Tests inject o.makeCanvas instead.
const defaultMake = typeof document !== "undefined" && document.createElement
  ? (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c } : null;

// Companions and a waiting newcomer (C5) as map figures: same painter as the
// hero, tinted in their colour with a name-initial tag, posed by their task.
// Figures sharing a tile fan out sideways so nobody hides behind the hero.
function figureOffsets(o, s) {
  const seen = new Map(), out = new Map(), fan = [0, -12, 12, -24, 24];
  const place = (key, f) => {
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y)) return;
    const tile = Math.round(f.x) + "," + Math.round(f.y), n = seen.get(tile) || 0;
    seen.set(tile, n + 1); out.set(key, (fan[n] || 0) * s);
  };
  place("player", o.player);
  (o.actors || []).forEach((a, i) => place("actor" + i, a));
  place("newcomer", o.newcomer);
  return out;
}
function drawActorFigure(x, v, rows, o, s, t, a, dx, colour) {
  const i = Math.round(a.x), j = Math.round(a.y), q = Iso.toScreen(v, a.x + .5, a.y + .5);
  const p = { x: q.x + dx, y: q.y - up(rows, i, j) };
  ring(x, v, rows, i, j, colour, t);
  drawPlayer(x, p, s, t, a.act || (a.stance === "guard" ? "wait" : null), undefined, 1, a.worn || {}, o.days || 0, false, colour);
  drawNameTag(x, p, s, initialOf(a.name), colour);
  if (a.label) drawTaskLabel(x, p, s, a.label);
  // Circular progress around the name tag: they are doing something, and
  // this is how far through it they are. Track + companion-colour arc from
  // the top, clockwise. Idle/waiting companions (progress null) get none.
  if (Number.isFinite(a.progress)) {
    const cx = p.x, cy = p.y - 19.5 * s, r = 7.6 * s, frac = Math.max(0, Math.min(1, a.progress));
    x.save();
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2);
    x.strokeStyle = "rgba(10,18,12,.55)"; x.lineWidth = 2.6 * s; x.stroke();
    x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    x.strokeStyle = colour; x.lineWidth = 1.9 * s; x.lineCap = "round"; x.stroke();
    x.restore();
  }
}

// The cached frame: blit the static diagonal bands back to front, repainting only the dynamic bits of each band
// (sparkle, then animals, pennants, strips, flames, cursor and player in painter order) before the next band
// covers what stands behind it. Bands are rebuilt only when the key changes: rows, view, backing scale bucket,
// or where shelters, racks, traps, remains, found places and fire bases stand. Time, dark, animals and the player never rebuild.


function drawCached(x, v, rows, o, inside, s, t, vp, cache, make) {
  const w = rows[0].length, h = rows.length;
  const places = (list, xy) => (list || []).map(xy).filter(Boolean).sort().join(";");
  const pair = p => Array.isArray(p) && inside(p[0], p[1]) ? p[0] + "," + p[1] : null;
  const upPair = p => Array.isArray(p) && inside(p[0], p[1]) ? p[0] + "," + p[1] + ":" + (p[2] || 1) + "." + (p[3] || 0) : null;
  const sig = "t" + places(o.shelters, upPair) + "|r" + places(o.racks, pair) + "|g" + places(o.remains, pair)
    + "|x" + places(o.traps, t => t && inside(t.x, t.y) ? t.x + "," + t.y + ":" + (t.kind === "fishtrap" ? "fishtrap" : "snare") : null)
    + "|p" + places(o.sites, t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) ? t.x + "," + t.y + ":" + t.kind + (t.looted ? "!" : "") : null)
    + "|f" + places(o.fires, f => f && inside(f.x, f.y) ? f.x + "," + f.y + (f.signal ? "!" : "") : null)
    + "|h" + places(o.huts, upPair) + "|s" + places(o.stores, pair) + "|i" + places(o.firepits, p => Array.isArray(p) ? p[0] + "," + p[1] + ":" + (p[2] || 1) : "") + "|l" + places(o.lookouts, pair)
    + "|d" + places(o.gardens, t => t && inside(t.x, t.y) ? t.x + "," + t.y + ":" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty") : null)
    + "|b" + places(o.benches, pair)
    + "|a" + (o.raft && inside(o.raft.x, o.raft.y) ? o.raft.x + "," + o.raft.y + ":" + (o.raft.hull < 60 ? "torn" : "sound") + ":" + (o.raft.size || 1) : "");
  // Render layers near backing resolution, bucketed so a gliding zoom does not rebuild them every frame.
  const want = Number.isFinite(o.scale) && o.scale > 0 ? o.scale : 1;
  const scale = Math.min(4, Math.max(.25, Math.pow(2, Math.round(Math.log2(want) * 8) / 8)));
  const key = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height, scale, sig].join("|");
  if (cache.key !== key || !cache.bands) {
    const statics = new Map(), putS = (i, j, k) => { const at = i + "," + j; if (!statics.has(at)) statics.set(at, []); statics.get(at).push(k) };
    const hutTiles = new Set((o.huts || []).map(pair).filter(Boolean));
    (o.shelters || []).forEach(p => pair(p) && !hutTiles.has(p[0] + "," + p[1]) && putS(p[0], p[1], "tent:" + (p[2] || 1) + "." + (p[3] || 0)));
    (o.huts || []).forEach(p => pair(p) && putS(p[0], p[1], "hut:" + (p[2] || 1) + "." + (p[3] || 0)));
    (o.stores || []).forEach(p => pair(p) && putS(p[0], p[1], "store"));
    (o.firepits || []).forEach(p => pair(p) && putS(p[0], p[1], "firepit:" + (p[2] || 1)));
    (o.lookouts || []).forEach(p => pair(p) && putS(p[0], p[1], "lookout"));
    (o.gardens || []).forEach(t => t && inside(t.x, t.y) && putS(t.x, t.y, "garden:" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty")));
    (o.benches || []).forEach(p => pair(p) && putS(p[0], p[1], "bench"));
    if (o.raft && inside(o.raft.x, o.raft.y)) putS(o.raft.x, o.raft.y, "raft:" + (o.raft.hull < 60 ? "torn" : "sound") + ":" + (o.raft.size || 1));
    (o.racks || []).forEach(p => pair(p) && putS(p[0], p[1], "rack"));
    (o.traps || []).forEach(t => t && inside(t.x, t.y) && putS(t.x, t.y, t.kind === "fishtrap" ? "fishtrap" : "snare"));
    (o.remains || []).forEach(p => pair(p) && putS(p[0], p[1], "grave"));
    (o.sites || []).forEach(t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) && putS(t.x, t.y, "site:" + t.kind + (t.looted ? "!" : "")));
    (o.fires || []).forEach(f => f && inside(f.x, f.y) && putS(f.x, f.y, f.signal ? "signal" : "fire"));
    const bands = [];
    for (let band = 0; band <= w + h - 2; band++) {
      const i0 = Math.max(0, band - (h - 1)), i1 = Math.min(w - 1, band), cy = v.oy + (band + 1) * v.th / 2;
      const x0 = Math.max(0, v.ox + (2 * i0 - band) * v.tw / 2 - v.tw / 2 - 3 * s), x1 = Math.min(v.width, v.ox + (2 * i1 - band) * v.tw / 2 + v.tw / 2 + 3 * s);
      const y0 = Math.max(0, cy - 36 * s), y1 = Math.min(v.height, cy + 13 * s); // headroom for a lookout
      const canvas = make(Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale));
      const bx = canvas && canvas.getContext && canvas.getContext("2d");
      if (!bx || typeof bx.setTransform !== "function") throw new Error("no offscreen canvas");
      bx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
      const water = [], reflect = [];
      for (let i = i0; i <= i1; i++) {
        const j = band - i;
        drawTile(bx, v, rows, i, j, 0, "static");
        if (rows[j][i] === "W") { // still reflections bake into this water tile's band, over the tile, under front bands
          water.push([i, j]);
          const src = reflectionSource(rows, (a, b) => statics.get(a + "," + b), i, j);
          if (src) { drawReflection(bx, v, rows, i, j, src, s); reflect.push([i, j]) }
        }
        const ks = statics.get(i + "," + j); if (!ks) continue;
        const p = spot(v, rows, i, j);
        for (const k of ks) {
          if (k.startsWith("tent")) drawTent(bx, p, s, 0, "base", { cap: +k[5] || 1, ins: +k[7] || 0 }); else if (k.startsWith("hut")) drawHut(bx, p, s, 0, "base", { cap: +k[4] || 1, ins: +k[6] || 0 });
          else if (k == "store") drawStore(bx, p, s); else if (k.startsWith("firepit")) drawFirepit(bx, p, s, +k.slice(8) || 1);
          else if (k == "lookout") drawLookout(bx, p, s);
          else if (k.startsWith("garden:")) drawGarden(bx, p, s, k !== "garden:empty", k === "garden:ripe");
          else if (k == "bench") drawBench(bx, p, s);
          else if (k.startsWith("raft:")) drawRaft(bx, p, s, k.startsWith("raft:torn") ? 40 : 100, k.endsWith(":2") ? 2 : 1);
          else if (k == "rack") drawRack(bx, p, s, 0, null, "base");
          else if (k == "snare" || k == "fishtrap") drawTrap(bx, p, s, k);
          else if (k.startsWith("site:")) drawSite(bx, p, s, k.slice(5).replace("!", ""), k.endsWith("!"));
          else if (k == "grave") drawGrave(bx, p, s); else drawFire(bx, p, s, 0, "base", { signal: k == "signal" });
        }
      }
      bands.push({ canvas, x0, y0, x1, y1, water, reflect });
    }
    cache.key = key; cache.bands = bands; cache.scale = scale;
  }
  // Dynamic items in painter order: band, then tile, then the order things were put on a tile (cursor first).
  const items = [], add = (i, j, sub, draw, margin) => { const p = spot(v, rows, i, j); items.push({ band: i + j, i, sub, cx: p.x, cy: p.y, margin, draw: () => draw(p) }) };
  (o.animals || []).forEach(a => { if (a && inside(a.x, a.y)) { const i = a.x, j = a.y, kind = a.kind; add(i, j, 0, p => { const far = animalFar(v, o, vp, p); drawAnimal(x, p, s, kind, t, far); if (["deer", "boar", "goat", "turtle", "bird"].includes(kind) && jitter(i * 7, j * 13) > .55) drawYoung(x, p, s, kind, t, far) }) } });
  (o.shelters || []).forEach(p => { if (pair(p) && !(o.huts || []).some(h => pair(h) && h[0] === p[0] && h[1] === p[1])) { const i = p[0], j = p[1]; add(i, j, 1, q => drawTent(x, q, s, t, "pennant")) } });
  (o.huts || []).forEach(p => { if (pair(p)) { const i = p[0], j = p[1]; add(i, j, 1, q => drawHut(x, q, s, t, "pennant")) } });
  (o.racks || []).forEach(p => { if (pair(p)) { const i = p[0], j = p[1]; add(i, j, 2, q => drawRack(x, q, s, t, (o.drying || []).filter(d => d.x === i && d.y === j), "strips")) } });
  (o.fires || []).forEach(f => { if (f && inside(f.x, f.y)) add(f.x, f.y, 3, q => drawFire(x, q, s, t, "flames", { signal: !!f.signal, wind: WIND[o.weather] ?? .18, far: animalFar(v, o, vp, q) }), f.signal ? 96 * s + 6 : undefined) }); // a signal column shows from far: keep it while any of it could be on screen
  if (o.cursor && inside(o.cursor.i, o.cursor.j)) { const i = o.cursor.i, j = o.cursor.j; add(i, j, -1, () => ring(x, v, rows, i, j, "#ffffff", t)) }
  const pl = o.player, pi = pl && Math.round(pl.x), pj = pl && Math.round(pl.y);
  if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj))
    if (o.dog && Number.isFinite(o.dog.x) && inside(Math.round(o.dog.x), Math.round(o.dog.y)))
      add(Math.round(o.dog.x), Math.round(o.dog.y), 3.5, p => { const q = Iso.toScreen(v, o.dog.x + .5, o.dog.y + .5), dp = { x: q.x, y: q.y - up(rows, Math.round(o.dog.x), Math.round(o.dog.y)) }; drawDog(x, dp, s, o.dog, t, animalFar(v, o, vp, dp), dogPose(o)) });
  { const off = figureOffsets(o, s);
    (o.actors || []).forEach((a, i) => { if (a && Number.isFinite(a.x) && inside(Math.round(a.x), Math.round(a.y)))
      add(Math.round(a.x), Math.round(a.y), 3.6 + i * .05, () => drawActorFigure(x, v, rows, o, s, t, a, off.get("actor" + i) || 0, colourFor(a.id))) });
    if (o.newcomer && Number.isFinite(o.newcomer.x) && inside(Math.round(o.newcomer.x), Math.round(o.newcomer.y)))
      add(Math.round(o.newcomer.x), Math.round(o.newcomer.y), 3.55, () => drawActorFigure(x, v, rows, o, s, t, o.newcomer, off.get("newcomer") || 0, "#9db3a4"));
  }
    add(pi, pj, 4, () => { ring(x, v, rows, pi, pj, "#e8b04a", t); const q = Iso.toScreen(v, pl.x + .5, pl.y + .5); drawPlayer(x, { x: q.x, y: q.y - up(rows, pi, pj) }, s, t, o.act === "hunt" && o.bow ? "bow" : o.act || (o.walking || pl.x % 1 !== 0 || pl.y % 1 !== 0 ? "walk" : null), o.actFrom === "hunt" && o.bow ? "bow" : o.actFrom, o.actBlend ?? 1, o.worn || {}, o.days || 0, !!o.torch) });
  // Player and dog reflected in the water in front of them, ordered by that water tile's band.
  if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj)) {
    const wt = figureWater(rows, pi, pj);
    if (wt) add(wt[0], wt[1], -2, () => drawFigureReflection(x, v, rows, pl, wt, s, t, false));
  }
  if (o.dog && Number.isFinite(o.dog.x) && Number.isFinite(o.dog.y) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) {
    const wt = figureWater(rows, Math.round(o.dog.x), Math.round(o.dog.y));
    if (wt) add(wt[0], wt[1], -1.9, () => drawFigureReflection(x, v, rows, o.dog, wt, s, t, true));
  }
  items.sort((a, b) => a.band - b.band || a.i - b.i || a.sub - b.sub);
  const view = vp || { x: 0, y: 0, width: v.width, height: v.height }, sc = cache.scale, margin = 46 * s + 6;
  const prints = printGroups(v, rows, o, s, vp);
  // Ripple streaks only over the nearest few reflected tiles (level of detail: far reflections are baked
  // and still, sparkle already moves over them). Nearest the player, else the viewport centre; cap five.
  const focus = o.player && Number.isFinite(o.player.x) ? Iso.toScreen(v, o.player.x + .5, o.player.y + .5) : { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const ripples = new Map();
  cache.bands.flatMap(b => b.reflect || []).map(([i, j]) => { const p = spot(v, rows, i, j); return [Math.hypot(p.x - focus.x, p.y - focus.y), i, j, p] })
    .filter(([d, i, j, p]) => d <= 190 && p.x + 16 >= view.x && p.x - 16 <= view.x + view.width && p.y + 16 >= view.y && p.y - 16 <= view.y + view.height)
    .sort((a, b) => a[0] - b[0]).slice(0, 5)
    .forEach(([, i, j]) => { const band = i + j; if (!ripples.has(band)) ripples.set(band, []); ripples.get(band).push([i, j]) });
  let next = 0;
  cache.bands.forEach((band, bandIdx) => {
    const dx = Math.max(band.x0, view.x), dy = Math.max(band.y0, view.y);
    const dw = Math.min(band.x1, view.x + view.width) - dx, dh = Math.min(band.y1, view.y + view.height) - dy;
    if (dw > 0 && dh > 0) x.drawImage(band.canvas, (dx - band.x0) * sc, (dy - band.y0) * sc, dw * sc, dh * sc, dx, dy, dw, dh);
    for (const [i, j] of band.water) {
      const cx = v.ox + (i - j) * v.tw / 2, cy = v.oy + (i + j + 1) * v.th / 2;
      if (cx + 24 >= view.x && cx - 24 <= view.x + view.width && cy + 24 >= view.y && cy - 24 <= view.y + view.height) drawSparkle(x, v, rows, i, j, t);
    }
    if (ripples.has(bandIdx)) drawRipples(x, v, rows, ripples.get(bandIdx), s, t);
    drawPrintGroup(x, prints.get(bandIdx));
    while (next < items.length && items[next].band === bandIdx) {
      const it = items[next++];
      const m = it.margin ?? margin; if (it.cx + m >= view.x && it.cx - m <= view.x + view.width && it.cy + m >= view.y && it.cy - m <= view.y + view.height) it.draw();
    }
  });
}

// Terrain plus things. o = { player: {x, y} (may be fractional), shelters: [[i, j]], fires: [{x, y, signal?}],
// dark: 0..1 (or night: bool), time: seconds, walking: bool, act: what he is doing (chop, fish, sleep, ...),
// bow: hunt with a bow, prints: recent trail [{x, y, age, dog?}] oldest-first, weather/season codes }.
// Optional o.cache / o.viewport / o.scale / o.makeCanvas turn on the static-layer cache described at the top.
// At night the picture is tinted blue (only where something was painted) and each fire gets a warm, flickering glow.
export function drawScene(x, v, rows, o = {}) {
  if (!rows || !rows.length || !rows[0] || !rows[0].length) return;
  const s = v.tw / Iso.TW, t = o.time || 0;
  const inside = (i, j) => Number.isInteger(i) && Number.isInteger(j) && j >= 0 && j < rows.length && i >= 0 && i < rows[0].length;
  const dark = o.dark ?? (o.night ? 1 : 0); // 0 full day .. 1 night, so dusk and dawn fade
  const vp = o.viewport && [o.viewport.x, o.viewport.y, o.viewport.width, o.viewport.height].every(Number.isFinite) && o.viewport.width > 0 && o.viewport.height > 0 ? o.viewport : null;
  const finish = () => {
    if (o.time != null) ambient(x, v, t, dark, vp); // ambient life only when the caller is animating
    seasonFx(x, v, t, dark, vp, o.season, o.time != null); // dynamic seasonal tint/speckle; the static cache never sees the season
    weatherFx(x, v, t, dark, vp, o.weather, o.time != null); // dynamic tint/veils/streaks; the static cache never sees the sky
    if (o.glint && o.player && Number.isFinite(o.player.x) && inside(Math.round(o.player.x), Math.round(o.player.y))) {
      const q = Iso.toScreen(v, o.player.x + .5, o.player.y + .5);
      drawGlint(x, { x: q.x + 7 * s, y: q.y - up(rows, Math.round(o.player.x), Math.round(o.player.y)) - 13 * s }, s, t);
    }
    if (dark > 0) {
      x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = "rgba(5,10,40," + +(.38 * dark).toFixed(3) + ")";
      if (vp) x.fillRect(vp.x - 2, vp.y - 2, vp.width + 4, vp.height + 4); else x.fillRect(0, 0, v.width, v.height);
      x.restore();
      for (const f of o.fires || []) if (f && inside(f.x, f.y)) {
        const p = spot(v, rows, f.x, f.y);
        if (vp && (p.x + 34 * s < vp.x || p.x - 34 * s > vp.x + vp.width || p.y + 34 * s < vp.y || p.y - 34 * s > vp.y + vp.height)) continue;
        const flick = 1 + Math.sin(t * 8 + f.x * 3) * .09;
        ell(x, p.x, p.y, 30 * s * flick, 15 * s * flick, "rgba(255,170,60," + +(.2 * dark).toFixed(3) + ")");
        ell(x, p.x, p.y, 15 * s * flick, 7.5 * s * flick, "rgba(255,190,80," + +(.22 * dark).toFixed(3) + ")");
      }
      const pl = o.player;
      if (o.torch && pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(Math.round(pl.x), Math.round(pl.y))) {
        const q = Iso.toScreen(v, pl.x + .5, pl.y + .5), p = { x: q.x, y: q.y - up(rows, Math.round(pl.x), Math.round(pl.y)) - 8 * s };
        if (!vp || (p.x + 26 * s >= vp.x && p.x - 26 * s <= vp.x + vp.width && p.y + 26 * s >= vp.y && p.y - 26 * s <= vp.y + vp.height)) {
          const flick = 1 + Math.sin(t * 9) * .1; // a small fire's glow, dynamic only
          ell(x, p.x, p.y, 22 * s * flick, 11 * s * flick, "rgba(255,170,60," + +(.18 * dark).toFixed(3) + ")");
          ell(x, p.x, p.y, 11 * s * flick, 5.5 * s * flick, "rgba(255,190,80," + +(.2 * dark).toFixed(3) + ")");
        }
      }
      if (o.predator && pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(Math.round(pl.x), Math.round(pl.y))) {
        const q = Iso.toScreen(v, pl.x + .5, pl.y + .5), p = { x: q.x - 15 * s, y: q.y - up(rows, Math.round(pl.x), Math.round(pl.y)) - 7 * s };
        if (!vp || (p.x + 8 * s >= vp.x && p.x - 8 * s <= vp.x + vp.width && p.y + 8 * s >= vp.y && p.y - 8 * s <= vp.y + vp.height)) drawEyes(x, p, s, t, dark);
      }
    }
  };
  const cache = o.cache && typeof o.cache === "object" ? o.cache : null, make = o.makeCanvas || defaultMake;
  if (cache && make && !cache.failed && typeof x.drawImage === "function") {
    try { drawCached(x, v, rows, o, inside, s, t, vp, cache, make); finish(); return }
    catch { cache.failed = true; cache.key = null; cache.bands = null } // no offscreen canvas here: paint directly, and do not retry every frame
  }
  const at = new Map(), put = (i, j, k) => { const key = i + "," + j; if (!at.has(key)) at.set(key, []); at.get(key).push(k) };
  (o.animals || []).forEach(a => a && inside(a.x, a.y) && put(a.x, a.y, a.kind));
  const hutTiles = new Set((o.huts || []).filter(p => Array.isArray(p) && inside(p[0], p[1])).map(p => p[0] + "," + p[1]));
  (o.shelters || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && !hutTiles.has(p[0] + "," + p[1]) && put(p[0], p[1], "tent:" + (p[2] || 1) + "." + (p[3] || 0)));
  (o.huts || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "hut:" + (p[2] || 1) + "." + (p[3] || 0)));
  (o.stores || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "store"));
  (o.firepits || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "firepit:" + (p[2] || 1)));
  (o.lookouts || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "lookout"));
  (o.gardens || []).forEach(t => t && inside(t.x, t.y) && put(t.x, t.y, "garden:" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty")));
  (o.benches || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "bench"));
  if (o.raft && inside(o.raft.x, o.raft.y)) put(o.raft.x, o.raft.y, "raft");
  (o.racks || []).forEach(([i, j]) => inside(i, j) && put(i, j, "rack"));
  (o.traps || []).forEach(t => t && inside(t.x, t.y) && put(t.x, t.y, t.kind === "fishtrap" ? "fishtrap" : "snare"));
  (o.remains || []).forEach(([i, j]) => inside(i, j) && put(i, j, "grave"));
  (o.sites || []).forEach(t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) && put(t.x, t.y, "site:" + t.kind + (t.looted ? "!" : "")));
  (o.fires || []).forEach(f => f && inside(f.x, f.y) && put(f.x, f.y, f.signal ? "signal" : "fire"));
  // The player may stand between tiles while walking: the sprite goes at the exact spot, but is ordered (and ringed) by the nearest tile.
  const pl = o.player, pi = pl && Math.round(pl.x), pj = pl && Math.round(pl.y);
  if (o.dog && Number.isFinite(o.dog.x) && Number.isFinite(o.dog.y) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) put(Math.round(o.dog.x), Math.round(o.dog.y), "dog");
  (o.actors || []).forEach((a, i) => { if (a && Number.isFinite(a.x) && inside(Math.round(a.x), Math.round(a.y))) put(Math.round(a.x), Math.round(a.y), "actor:" + i) });
  if (o.newcomer && Number.isFinite(o.newcomer.x) && inside(Math.round(o.newcomer.x), Math.round(o.newcomer.y))) put(Math.round(o.newcomer.x), Math.round(o.newcomer.y), "newcomer");
  if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj)) put(pi, pj, "player");
  const off = figureOffsets(o, s);
  const prints = printGroups(v, rows, o, s, vp), printsDrawn = new Set();
  let ripplesLeft = 5; // same cap as the cached path; painter order spends it on the nearest shore first seen
  const focus = pl && Number.isFinite(pl.x) ? Iso.toScreen(v, pl.x + .5, pl.y + .5) : null;
  drawTerrain(x, v, rows, (i, j) => {
    if (!printsDrawn.has(i + j)) { printsDrawn.add(i + j); drawPrintGroup(x, prints.get(i + j)) }
    if (rows[j][i] === "W") { // still reflection over the tile, ripple streaks near the player, figure reflections
      const src = reflectionSource(rows, (a, b) => at.get(a + "," + b), i, j);
      if (src) {
        drawReflection(x, v, rows, i, j, src, s);
        const p = spot(v, rows, i, j);
        if (ripplesLeft > 0 && (!focus || Math.hypot(p.x - focus.x, p.y - focus.y) <= 190)) { ripplesLeft--; drawRipples(x, v, rows, [[i, j]], s, t) }
      }
      if (pl && Number.isFinite(pl.x) && inside(pi, pj)) { const wt = figureWater(rows, pi, pj); if (wt && wt[0] === i && wt[1] === j) drawFigureReflection(x, v, rows, pl, wt, s, t, false) }
      if (o.dog && Number.isFinite(o.dog.x) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) { const wt = figureWater(rows, Math.round(o.dog.x), Math.round(o.dog.y)); if (wt && wt[0] === i && wt[1] === j) drawFigureReflection(x, v, rows, o.dog, wt, s, t, true) }
    }
    if (o.cursor && o.cursor.i === i && o.cursor.j === j) ring(x, v, rows, i, j, "#ffffff", t);
    const ks = at.get(i + "," + j); if (!ks) return;
    const p = spot(v, rows, i, j);
    for (const k of ks) {
      if (k.startsWith("tent")) drawTent(x, p, s, t, undefined, { cap: +k[5] || 1, ins: +k[7] || 0 }); else if (k.startsWith("hut")) drawHut(x, p, s, t, undefined, { cap: +k[4] || 1, ins: +k[6] || 0 });
      else if (k == "store") drawStore(x, p, s); else if (k.startsWith("firepit")) drawFirepit(x, p, s, +k.slice(8) || 1);
      else if (k == "lookout") drawLookout(x, p, s);
      else if (k.startsWith("garden:")) drawGarden(x, p, s, k !== "garden:empty", k === "garden:ripe");
      else if (k == "bench") drawBench(x, p, s);
      else if (k == "raft") drawRaft(x, p, s, o.raft?.hull ?? 100, o.raft?.size || 1);
      else if (k == "grave") drawGrave(x, p, s); else if (k == "fire" || k == "signal") drawFire(x, p, s, t, undefined, { signal: k == "signal", wind: WIND[o.weather] ?? .18, far: animalFar(v, o, vp, p) });
      else if (k == "rack") drawRack(x, p, s, t, (o.drying || []).filter(d => d.x === i && d.y === j));
      else if (k == "snare" || k == "fishtrap") drawTrap(x, p, s, k);
      else if (k.startsWith("site:")) drawSite(x, p, s, k.slice(5).replace("!", ""), k.endsWith("!"));
      else if (k.startsWith("actor:")) { const a = o.actors[+k.slice(6)]; drawActorFigure(x, v, rows, o, s, t, a, off.get("actor" + k.slice(6)) || 0, colourFor(a.id)) }
      else if (k == "newcomer") drawActorFigure(x, v, rows, o, s, t, o.newcomer, off.get("newcomer") || 0, "#9db3a4");
      else if (k == "dog") { const q = Iso.toScreen(v, o.dog.x + .5, o.dog.y + .5), dp = { x: q.x, y: q.y - up(rows, i, j) }; drawDog(x, dp, s, o.dog, t, animalFar(v, o, vp, dp), dogPose(o)) }
      else if (k != "player") { const far = animalFar(v, o, vp, p); drawAnimal(x, p, s, k, t, far); if (["deer", "boar", "goat", "turtle", "bird"].includes(k) && jitter(i * 7, j * 13) > .55) drawYoung(x, p, s, k, t, far) }
      else { ring(x, v, rows, i, j, "#e8b04a", t); const q = Iso.toScreen(v, pl.x + .5, pl.y + .5); drawPlayer(x, { x: q.x, y: q.y - up(rows, i, pj) }, s, t, o.act === "hunt" && o.bow ? "bow" : o.act || (o.walking || pl.x % 1 !== 0 || pl.y % 1 !== 0 ? "walk" : null), o.actFrom === "hunt" && o.bow ? "bow" : o.actFrom, o.actBlend ?? 1, o.worn || {}, o.days || 0, !!o.torch) }
    }
  }, t, vp);
  finish();
}

