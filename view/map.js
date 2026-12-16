// The world view: an isometric canvas with a camera that follows the player, the progress bubble over him,
// and the mapping of taps back to tiles. Draws plain data the app passes in.
(function () {
  "use strict";
  const pads = (cs, a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
  const iso = rows => Iso.view(rows[0].length, rows.length, { lift: 34 });

  function create(c, bubbleEl) {
    let cam = null, last = null, actSeen = null, actFrom = null, actAt = 0; // the last frame in canvas pixels (taps map back through it) and the last scene drawn
    let ctx = null, drawnAt = 0, draws = 0, ambientDraws = -1, padL = 0, padT = 0, contentW = 0; // cached context, when we last painted, and the padding bubble() needs
    const cache = {}; // IsoView static layers, kept between frames (see isoview.js)
    // Ambient life: repaint so water sparkles, fires flicker and the castaway breathes. The stylesheet owns the
    // reduce-motion decision (--ambient), ?fast and a hidden tab stop it here. The rate adapts: about 60fps while
    // frames are cheap, dropping to 30 then 20 when painting runs long or the device cannot keep up, and back up
    // when it can. A frame someone else just painted (playback) is not painted again.
    let ambientFlag = null, ambientFlagAt = 0;
    const ambientOn = () => {
      const now = performance.now();
      if (ambientFlag === null || now - ambientFlagAt > 500) { // the stylesheet decision changes rarely; do not re-read style every frame
        ambientFlagAt = now;
        ambientFlag = !/[?&]fast\b/.test(location.search) && getComputedStyle(document.body).getPropertyValue("--ambient").trim() !== "0";
      }
      return ambientFlag;
    };
    const RATES = [16, 33, 50]; // ms between ambient repaints, fastest first
    let rate = 0, ambientLast = 0, emaDraw = 0, emaGap = 0, rateFrames = 0;
    const ambientLoop = now => {
      requestAnimationFrame(ambientLoop);
      if (!last || document.hidden || now - ambientLast < RATES[rate] || !ambientOn()) return;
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
    // Backing resolution is capped at 2x: past that the island gains nothing and every frame costs quadratically more.
    function draw(rows, scene, cursor, animals) {
      last = [rows, scene, cursor, animals];
      const v = iso(rows), cs = getComputedStyle(c), dpr = Math.min(2, typeof devicePixelRatio == "number" && devicePixelRatio > 0 ? devicePixelRatio : 1);
      padL = parseFloat(cs.paddingLeft) || 0; padT = parseFloat(cs.paddingTop) || 0;
      const cw = c.clientWidth - pads(cs, "paddingLeft", "paddingRight"), ch = c.clientHeight - pads(cs, "paddingTop", "paddingBottom");
      contentW = cw;
      const live = cw > 0 && ch > 0; // no layout yet (hidden or headless): draw the whole map instead
      const bw = live ? Math.round(cw * dpr) : v.width, bh = live ? Math.round(ch * dpr) : v.height;
      const zoom = live ? Iso.zoomFor(cw, ch, v.width, v.height) * dpr : 1;
      const at = cursor ? Iso.toScreen(v, cursor.i + .5, cursor.j + .5) : Iso.toScreen(v, scene.player.x + .5, scene.player.y + .5); // the camera follows the keyboard cursor while there is one
      const target = Iso.frame(v.width, v.height, bw, bh, zoom, { x: at.x, y: at.y - 8 });
      // The camera glides to its frame instead of snapping (a big jump, like a resize, still snaps).
      cam = cam && Math.abs(cam.tx - target.tx) < bw && Math.abs(cam.ty - target.ty) < bh
        ? { zoom: cam.zoom + (target.zoom - cam.zoom) * .18, tx: cam.tx + (target.tx - cam.tx) * .18, ty: cam.ty + (target.ty - cam.ty) * .18 }
        : target;
      // Resizing a canvas reallocates (and clears) its backing store, so only do it when the size really changed.
      if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh }
      const x = ctx || (ctx = c.getContext("2d")); if (!x) return;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, bw, bh);
      x.setTransform(cam.zoom, 0, 0, cam.zoom, cam.tx, cam.ty);
      drawnAt = performance.now(); draws++;
      const now = drawnAt / 1000, act = scene.act || (scene.walking ? "walk" : null);
      if (act !== actSeen) { actFrom = actSeen; actSeen = act; actAt = now }
      const blend = Math.min(1, (now - actAt) / .28), ease = blend * blend * (3 - 2 * blend);
      // The visible rect in world px culls off-screen tiles and crops the static-layer blits; scale is the target
      // zoom, so the layers are rendered once at backing resolution and simply blit at an offset while the camera glides.
      const viewport = { x: -cam.tx / cam.zoom, y: -cam.ty / cam.zoom, width: bw / cam.zoom, height: bh / cam.zoom };
      IsoView.drawScene(x, v, rows, { ...scene, cursor, animals, cache, viewport, scale: target.zoom, ...(ambientOn() ? { time: now, actFrom, actBlend: ease } : {}) });
    }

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

    // The tile under a tap, or null. The canvas is drawn "contain" inside its padding, so map the tap back to canvas pixels first.
    function tileAt(rows, e) {
      const r = c.getBoundingClientRect(), cs = getComputedStyle(c), pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0;
      const cw = r.width - pl - (parseFloat(cs.paddingRight) || 0), ch = r.height - pt - (parseFloat(cs.paddingBottom) || 0);
      if (!c.width || !c.height || cw <= 0 || ch <= 0 || !cam) return null;
      const k = Math.min(cw / c.width, ch / c.height), ox = pl + (cw - c.width * k) / 2, oy = pt + (ch - c.height * k) / 2;
      const wp = Iso.toWorld(cam, (e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k); // canvas pixel -> world pixel through the camera
      return Iso.pick(iso(rows), rows[0].length, rows.length, wp.x, wp.y);
    }

    return { draw, bubble, tileAt };
  }
  globalThis.MapView = { create };
})();
