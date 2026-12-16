import Iso from "../iso/iso.js";
import IsoView from "../iso/isoview.js";
let __api;
// The world view: an isometric canvas with a camera that follows the player, the progress bubble over him,
// and the mapping of taps back to tiles. Draws plain data the app passes in.
// The camera can be taken over by hand: drag to pan, pinch or wheel to zoom (the math is in iso.js).
// While it is manual it stays manual — playback walks on under it and never fights the hand — until the
// player asks for follow again (the Follow button, a double-tap, 0, or an arrow key: see game.js),
// and then it glides back. A tap is still a tap: a drag past a few px is a pan and its click is swallowed,
// so panning never walks, inspects or skips playback by accident.
(function () {
  "use strict";
  const pads = (cs, a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
  const iso = rows => Iso.view(rows[0].length, rows.length, { lift: 34 });

  // hooks: onTap({clientX, clientY}) for a tap the map held back (see below), onManual(bool) when the
  // camera changes hands, so the app can show the Follow button only while the view is manual.
  function create(c, bubbleEl, hooks = {}) {
    let cam = null, last = null, actSeen = null, actFrom = null, actAt = 0; // the last frame in canvas pixels (taps map back through it) and the last scene drawn
    let ctx = null, drawnAt = 0, draws = 0, ambientDraws = -1, padL = 0, padT = 0, contentW = 0; // cached context, when we last painted, and the padding bubble() needs
    let manual = null, geom = null, targetCam = null, snapNext = false, layerScale = null, gesturing = false, pointCache = null, glidePaint = false;
    // Footprints: the view remembers the recent trail (scene-only, never saved) — a print each tile the
    // castaway (and a following dog) crosses, fading over about ninety seconds, washed out fast in rain.
    // A jump of more than a few tiles (a new game, a legacy start) clears it rather than streaking the island.
    let trail = []; // [{ x, y, at (ms), dog? }] oldest first
    const noteTrail = scene => {
      const now = performance.now(), maxAge = ["rain", "storm", "thunder"].includes(scene.weather) ? 18000 : 90000;
      trail = trail.filter(q => now - q.at < maxAge);
      for (const [fig, dog] of [[scene.player, false], [scene.dog, true]]) {
        if (!fig || !Number.isFinite(fig.x) || !Number.isFinite(fig.y)) continue;
        const x = Math.round(fig.x), y = Math.round(fig.y), lastQ = [...trail].reverse().find(q => !!q.dog === dog);
        if (lastQ && Math.abs(x - lastQ.x) + Math.abs(y - lastQ.y) > 3) { trail = trail.filter(q => !!q.dog !== dog); continue }
        if (!lastQ || lastQ.x !== x || lastQ.y !== y) trail.push(dog ? { x, y, at: now, dog: true } : { x, y, at: now });
      }
      if (trail.length > 36) trail = trail.slice(-36);
      return trail.map(q => ({ x: q.x, y: q.y, age: (now - q.at) / 1000, ...(q.dog ? { dog: true } : {}) }));
    };
    const cache = {}; // IsoView static layers, kept between frames (see isoview.js)
    const setManual = m => { const was = !!manual; manual = m; if (!!m !== was && hooks.onManual) hooks.onManual(!!m) };
    // Ambient life: repaint so water sparkles, fires flicker and the castaway breathes. The stylesheet owns the
    // reduce-motion decision (--ambient), ?fast and a hidden tab stop it here. The rate adapts: about 60fps while
    // frames are cheap, dropping to 30 then 20 when painting runs long or the device cannot keep up, and back up
    // when it can. A frame someone else just painted (playback) is not painted again.
    // One exception: gliding back to follow after a manual view keeps painting even when ambient is off,
    // so that user-asked glide always lands instead of stopping part-way.
    let ambientFlag = null, ambientFlagAt = 0;
    const ambientOn = () => {
      const now = performance.now();
      if (ambientFlag === null || now - ambientFlagAt > 500) { // the stylesheet decision changes rarely; do not re-read style every frame
        ambientFlagAt = now;
        ambientFlag = !/[?&]fast\b/.test(location.search) && getComputedStyle(document.body).getPropertyValue("--ambient").trim() !== "0";
      }
      return ambientFlag;
    };
    const gliding = () => glidePaint && !!(cam && targetCam && (Math.abs(cam.tx - targetCam.tx) > .5 || Math.abs(cam.ty - targetCam.ty) > .5 || Math.abs(cam.zoom - targetCam.zoom) > .001));
    const RATES = [16, 33, 50]; // ms between ambient repaints, fastest first
    let rate = 0, ambientLast = 0, emaDraw = 0, emaGap = 0, rateFrames = 0;
    const ambientLoop = now => {
      requestAnimationFrame(ambientLoop);
      if (!last || document.hidden || now - ambientLast < RATES[rate] || (!ambientOn() && !gliding())) return;
      if (draws !== ambientDraws && now - drawnAt < 50) return; // playback (or the app) just painted this scene
      const gap = ambientLast ? now - ambientLast : RATES[rate];
      ambientLast = now;
      const t0 = performance.now(); draw(...last); ambientDraws = draws; const took = performance.now() - t0;
      emaDraw = emaDraw ? emaDraw * .8 + took * .2 : took;
      emaGap = emaGap ? emaGap * .8 + gap * .2 : gap;
      if (++rateFrames >= 24) { // judge on a run of frames, one step at a time, so the rate does not flap
        rateFrames = 0;
        if ((emaDraw > 11 || emaGap > RATES[rate] * 1.6) && rate < RATES.length - 1) rate++;
        else if (emaDraw < 4.5 && emaGap < RATES[rate] * 1.35 && rate > 0) rate--;
        emaDraw = 0; emaGap = 0;
      }
    };
    if (typeof requestAnimationFrame == "function") requestAnimationFrame(ambientLoop);

    // The canvas is sized to the free space on screen (the element minus its padding), zoomed in, and stops at the map edges.
    // Backing resolution is capped at 1.75x: past that the island gains nothing and every frame costs quadratically more.
    // Canvas geometry is cached: getComputedStyle + clientWidth every frame forces layout on
    // phones. A resize (or a slow re-check) refreshes it.
    let geomCache = null, geomAt = 0;
    if (typeof addEventListener == "function") addEventListener("resize", () => { geomCache = null });
    function draw(rows, scene, cursor, animals) {
      last = [rows, scene, cursor, animals];
      const v = iso(rows), dpr = Math.min(1.75, typeof devicePixelRatio == "number" && devicePixelRatio > 0 ? devicePixelRatio : 1);
      if (!geomCache || performance.now() - geomAt > 1000) {
        const cs = getComputedStyle(c);
        geomCache = { padL: parseFloat(cs.paddingLeft) || 0, padT: parseFloat(cs.paddingTop) || 0,
          cw: c.clientWidth - pads(cs, "paddingLeft", "paddingRight"), ch: c.clientHeight - pads(cs, "paddingTop", "paddingBottom") };
        geomAt = performance.now();
      }
      padL = geomCache.padL; padT = geomCache.padT;
      const cw = geomCache.cw, ch = geomCache.ch;
      contentW = cw;
      const live = cw > 0 && ch > 0; // no layout yet (hidden or headless): draw the whole map instead
      const bw = live ? Math.round(cw * dpr) : v.width, bh = live ? Math.round(ch * dpr) : v.height;
      const zoom = live ? Iso.zoomFor(cw, ch, v.width, v.height) * dpr : 1;
      const fit = live ? Math.min(cw / v.width, ch / v.height) * dpr : 1;
      // A manual camera is in backing px of the size it was made at; rescale it when the canvas changes size.
      if (geom && (bw !== geom.bw || bh !== geom.bh)) pointCache = null;
      if (manual && geom && geom.bw > 0 && bw !== geom.bw) { const k = bw / geom.bw; manual = { zoom: manual.zoom * k, tx: manual.tx * k, ty: manual.ty * k } }
      geom = { bw, bh, ww: v.width, wh: v.height, follow: zoom, fit };
      const at = cursor ? Iso.toScreen(v, cursor.i + .5, cursor.j + .5) : Iso.toScreen(v, scene.player.x + .5, scene.player.y + .5); // the camera follows the keyboard cursor while there is one
      const follow = Iso.frame(v.width, v.height, bw, bh, zoom, { x: at.x, y: at.y - 8 });
      // Manual wins over follow, held inside the island; the zoom is re-clamped in case the viewport changed.
      const target = manual
        ? Iso.clampCam({ ...manual, zoom: Iso.clampZoom(manual.zoom, zoom, fit) }, v.width, v.height, bw, bh)
        : follow;
      if (manual) manual = target;
      targetCam = target;
      // The camera glides to its frame instead of snapping (a big jump, like a resize, still snaps, and so
      // does a hand on the map: a drag or pinch must track the finger, not trail behind it).
      cam = cam && !snapNext && Math.abs(cam.tx - target.tx) < bw && Math.abs(cam.ty - target.ty) < bh
        ? { zoom: cam.zoom + (target.zoom - cam.zoom) * .18, tx: cam.tx + (target.tx - cam.tx) * .18, ty: cam.ty + (target.ty - cam.ty) * .18 }
        : target;
      snapNext = false;
      if (Math.abs(cam.tx - target.tx) <= .5 && Math.abs(cam.ty - target.ty) <= .5 && Math.abs(cam.zoom - target.zoom) <= .001) { cam = target; glidePaint = false }
      // Resizing a canvas reallocates (and clears) its backing store, so only do it when the size really changed.
      if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh }
      const x = ctx || (ctx = c.getContext("2d")); if (!x) return;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, bw, bh);
      x.setTransform(cam.zoom, 0, 0, cam.zoom, cam.tx, cam.ty);
      drawnAt = performance.now(); draws++;
      const now = drawnAt / 1000, act = scene.act || (scene.walking ? "walk" : null);
      if (act !== actSeen) { actFrom = actSeen; actSeen = act; actAt = now }
      const blend = Math.min(1, (now - actAt) / .28), ease = blend * blend * (3 - 2 * blend);
      // The visible rect in world px culls off-screen tiles and crops the static-layer blits. The layers are
      // rendered at layerScale, which only follows the camera zoom once a gesture settles (or it has drifted
      // far): rebuilding every band mid-pinch, each time the zoom crosses a scale bucket, would stutter, and
      // blitting a slightly soft layer for the length of a pinch costs nothing.
      if (layerScale === null || (!gesturing && cam === target && (target.zoom / layerScale > 1.3 || target.zoom / layerScale < .77))) layerScale = target.zoom;
      const viewport = { x: -cam.tx / cam.zoom, y: -cam.ty / cam.zoom, width: bw / cam.zoom, height: bh / cam.zoom };
      // zoom is CSS px per world px (cam.zoom is backing px): the painter uses it for animal level of detail.
      if (hooks.onHero && live && !cursor) { // where the castaway is on screen, for the HUD ring
        const h = Iso.toScreen(v, scene.player.x + .5, scene.player.y + .5), k = cw / bw;
        hooks.onHero(padL + (h.x * cam.zoom + cam.tx) * k, padT + ((h.y - 12) * cam.zoom + cam.ty) * k);
      }
      IsoView.drawScene(x, v, rows, { ...scene, prints: noteTrail(scene), cursor, animals, cache, viewport, scale: layerScale, zoom: cam.zoom / dpr, ...(ambientOn() ? { time: now, actFrom, actBlend: ease } : {}) });
    }
    const redraw = snap => { if (!last) return; snapNext = !!snap; draw(...last) };

    // The progress bubble over the player: one segment per stage of the job; it names the one under way. null hides it.
    function bubble(rows, step, p, pos, stageAt) {
      const b = bubbleEl;
      b.hidden = !step;
      if (!step) return;
      const st = step.stages || [{ label: step.label, a: 0, b: 1 }], bar = b.lastElementChild;
      if (b._step !== step) { b._step = step; bar.replaceChildren(...st.map(g => { const i = document.createElement("i"), f = document.createElement("b"); i.style.flexGrow = Math.round((g.b - g.a) * 100); i.append(f); return i })) }
      const at = stageAt(st, p);
      if (b._at !== at || b._step !== b._shown) { b._at = at; b._shown = step; b.firstElementChild.textContent = st[at].label; b.setAttribute("aria-label", st[at].label + (st.length > 1 ? ". Tap for the next step" : "")) }
      st.forEach((g, i) => { bar.children[i].firstElementChild.style.width = Math.round(Math.max(0, Math.min(1, (p - g.a) / (g.b - g.a || 1))) * 100) + "%" });
      if (!cam) return;
      const q = Iso.toScreen(iso(rows), pos.x + .5, pos.y + .5), k = contentW / c.width || 1;
      b.style.left = padL + (q.x * cam.zoom + cam.tx) * k + "px";
      b.style.top = padT + ((q.y - 34) * cam.zoom + cam.ty) * k + "px";
    }

    // A client point in canvas backing px. The canvas is drawn "contain" inside its padding, so undo that first.
    function pointAt(e) {
      if (!pointCache || performance.now() - pointCache.at > 1000) { // cached: a drag asks on every move
        const r = c.getBoundingClientRect(), cs = getComputedStyle(c), pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0;
        const cw = r.width - pl - (parseFloat(cs.paddingRight) || 0), ch = r.height - pt - (parseFloat(cs.paddingBottom) || 0);
        if (!c.width || !c.height || cw <= 0 || ch <= 0) return null;
        const k = Math.min(cw / c.width, ch / c.height);
        pointCache = { at: performance.now(), left: r.left, top: r.top, ox: pl + (cw - c.width * k) / 2, oy: pt + (ch - c.height * k) / 2, k };
      }
      return { x: (e.clientX - pointCache.left - pointCache.ox) / pointCache.k, y: (e.clientY - pointCache.top - pointCache.oy) / pointCache.k };
    }

    // The tile under a tap, or null.
    function tileAt(rows, e) {
      const p = pointAt(e);
      if (!p || !cam) return null;
      const wp = Iso.toWorld(cam, p.x, p.y); // canvas pixel -> world pixel through the camera
      return Iso.pick(iso(rows), rows[0].length, rows.length, wp.x, wp.y);
    }

    // ---- Hands on the map: drag pans, two fingers pinch, the wheel zooms toward the pointer. ----
    // A gesture that moved swallows the click that follows it (consumeClick, checked by the app first),
    // so it can never walk, open the story or skip playback. A plain tap while following is left to that
    // click, exactly as before, with no delay. A plain tap while manual is held back a beat instead: a
    // second tap inside it is a double-tap and returns to follow, rather than acting on the tile twice.
    const pointers = new Map(); // pointerId -> {x, y} in backing px, plus the client point for tap distances
    let gesture = null, swallowAt = 0, pendingTap = null, wheelTimer = 0;
    const swallow = () => { swallowAt = performance.now() }; // the click after a gesture; expires, in case none comes
    const DOUBLE_MS = 320, DOUBLE_PX = 44;
    const cancelPending = () => { if (pendingTap) { clearTimeout(pendingTap.timer); pendingTap = null } };
    const takeOver = next => { cancelPending(); setManual(next); redraw(true) };
    // Back to following: the camera glides there on the ambient loop (which paints while gliding).
    function follow() { cancelPending(); if (!manual) return; glidePaint = true; setManual(null); redraw(false) }
    function zoomStep(dir) { // keyboard +/-, toward the middle of the view
      if (!geom || !cam) return;
      takeOver(Iso.zoomAt(manual || cam, geom.bw / 2, geom.bh / 2, dir > 0 ? 1.25 : 1 / 1.25, geom.follow, geom.fit, geom.ww, geom.wh, geom.bw, geom.bh));
    }

    c.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pointers.size >= 2) return; // a third finger changes nothing
      const p = pointAt(e); if (!p || !geom || !cam) return;
      try { c.setPointerCapture(e.pointerId) } catch { }
      pointers.set(e.pointerId, { ...p, cx: e.clientX, cy: e.clientY });
      if (pendingTap) clearTimeout(pendingTap.timer); // hold the held-back tap while this press decides
      if (pointers.size === 1) {
        gesture = { kind: "maybe", id: e.pointerId, at: performance.now(), from: { ...p }, cx: e.clientX, cy: e.clientY, start: { ...(manual || cam) } };
      } else if (pointers.size === 2) { // a second finger turns a maybe-tap or a pan into a pinch
        cancelPending(); swallow(); gesturing = true;
        const [a, b] = [...pointers.values()];
        gesture = { kind: "pinch", a0: { x: a.x, y: a.y }, b0: { x: b.x, y: b.y }, start: { ...(manual || cam) } };
      }
    });
    c.addEventListener("pointermove", e => {
      const p = pointers.get(e.pointerId); if (!p || !gesture || !geom) return;
      const q = pointAt(e); if (!q) return;
      Object.assign(p, q, { cx: e.clientX, cy: e.clientY });
      if (gesture.kind === "pinch" && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        takeOver(Iso.pinchCam(gesture.start, gesture.a0, gesture.b0, a, b, geom.follow, geom.fit, geom.ww, geom.wh, geom.bw, geom.bh));
      } else if (gesture.kind === "maybe" || gesture.kind === "pan") {
        if (gesture.kind === "maybe" && Math.hypot(e.clientX - gesture.cx, e.clientY - gesture.cy) < Iso.TAP_PX) return;
        if (gesture.kind === "maybe") { gesture.kind = "pan"; swallow(); gesturing = true; c.style.cursor = "grabbing" }
        takeOver(Iso.panBy(gesture.start, q.x - gesture.from.x, q.y - gesture.from.y, geom.ww, geom.wh, geom.bw, geom.bh));
      }
    });
    const endPointer = (e, cancelled) => {
      const p = pointers.get(e.pointerId); if (!p) return;
      pointers.delete(e.pointerId);
      if (gesture && gesture.kind === "pinch") {
        if (pointers.size === 1) { // one finger left: rebase as a pan from where it is, so nothing jumps,
          const [id, q] = [...pointers.entries()][0]; // and it can never end as a tap
          gesture = { kind: "pan", id, at: performance.now(), from: { x: q.x, y: q.y }, cx: q.cx, cy: q.cy, start: { ...(manual || cam) } };
          c.style.cursor = "grabbing";
          return;
        }
        gesture = null; gesturing = false; c.style.cursor = ""; swallow(); redraw(false); return; // settled: layers may sharpen
      }
      if (!gesture || gesture.id !== e.pointerId) return;
      const g = gesture; gesture = null; gesturing = false; c.style.cursor = "";
      if (g.kind === "pan") { swallow(); redraw(false); return }
      if (cancelled) { const held = pendingTap; pendingTap = null; if (held && hooks.onTap) hooks.onTap(held.at); return }
      if (!manual) return; // following: the click that follows is the tap, as it always was
      // Manual: hold the tap a beat so a double-tap can mean "follow again" instead of acting twice.
      swallow();
      const held = pendingTap; pendingTap = null;
      if (held && Math.hypot(e.clientX - held.at.clientX, e.clientY - held.at.clientY) <= DOUBLE_PX
          && Iso.isTap(e.clientX - g.cx, e.clientY - g.cy, performance.now() - g.at)) { follow(); return }
      if (held && hooks.onTap) hooks.onTap(held.at); // a tap elsewhere: the held one lands first
      if (!Iso.isTap(e.clientX - g.cx, e.clientY - g.cy, performance.now() - g.at)) { // a long press acts at once, as a click would
        if (hooks.onTap) hooks.onTap({ clientX: e.clientX, clientY: e.clientY }); return;
      }
      const at = { clientX: e.clientX, clientY: e.clientY };
      pendingTap = { at, timer: setTimeout(() => { pendingTap = null; if (hooks.onTap) hooks.onTap(at) }, DOUBLE_MS) };
    };
    c.addEventListener("pointerup", e => endPointer(e, false));
    c.addEventListener("pointercancel", e => endPointer(e, true));
    c.addEventListener("wheel", e => {
      if (pointers.size) return; // fingers are already driving
      const p = pointAt(e); if (!p || !geom || !cam) return;
      e.preventDefault();
      gesturing = true; // layers sharpen once the wheel settles, not on every notch
      takeOver(Iso.zoomAt(manual || cam, p.x, p.y, Iso.wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey), geom.follow, geom.fit, geom.ww, geom.wh, geom.bw, geom.bh));
      clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { gesturing = false; redraw(false) }, 180);
    }, { passive: false });
    c.addEventListener("dblclick", e => e.preventDefault()); // double-tap is handled above; no browser zoom either way
    c.addEventListener("contextmenu", e => e.preventDefault()); // a long press on the island is not a menu

    return {
      draw, bubble, tileAt, follow, zoomStep,
      isManual: () => !!manual,
      // True once when a pan, pinch or held-back tap already dealt with this click: the app must not act on it.
      consumeClick: () => { const s = performance.now() - swallowAt < 700; swallowAt = 0; return s },
      state: () => ({ manual: !!manual, zoom: cam ? cam.zoom : null, tx: cam ? cam.tx : null, ty: cam ? cam.ty : null, followZoom: geom ? geom.follow : null })
    };
  }
  __api = { create };
})();
export default __api;
