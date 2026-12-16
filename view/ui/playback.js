import Iso from "../iso/iso.js";
let __api;
// Plays a timeline back: walks along the trail, work with a progress bubble, the clock and needs moving, lines as they happen.
// Purely visual: the plan has already run. Everything it knows comes in through the hooks.
(function () {
  "use strict";
  // hooks: { instant(), stageAt(stages, p), ease(p), light(t), after(scene, step), frame(scene, t, values), bubble(step, p, pos),
  //          say(lines, quick), recap(lines), done() }
  function create(hooks) {
    let anim = null; // while the walk plays: the scene as it was before the plan, with the player between tiles
    let skip = null, nextStage = null; // set while a playback runs / while a work step shows

    // Where each companion stood at fractional game time t, from the engine's per-tick record
    // (moves: [[time, [[id, x, y], ...]], ...]), moving smoothly between one tick and the next.
    function spotsAt(moves, t) {
      let i = 0;
      while (i + 1 < moves.length && moves[i + 1][0] <= t) i++;
      const a = moves[i], b = moves[i + 1], k = b && b[0] > a[0] ? Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))) : 0;
      const next = new Map(((b || a)[1] || []).map(([id, x, y]) => [id, [x, y]]));
      return new Map((a[1] || []).map(([id, x, y, act = null, label = null, progress = null]) => { const [nx, ny] = next.get(id) || [x, y]; return [id, { x: x + (nx - x) * k, y: y + (ny - y) * k, act, label, progress }]; }));
    }

    async function play(steps, before, moves) {
      let quick = hooks.instant(), end = null;
      let sc = { ...before };
      skip = () => { quick = true; end && end() };
      document.body.classList.add("playing");
      const run = step => new Promise(done => {
        if (quick) return done();
        const t0 = performance.now(), cap = setTimeout(() => end(), step.ms + 1500);
        let id = 0, offset = 0, last = 0;
        end = () => { clearTimeout(cap); cancelAnimationFrame(id); end = null; nextStage = null; done() };
        // A tap on the bubble skips the rest of this stage: the bar jumps to where the next one starts.
        if (step.kind == "work" && step.stages) nextStage = () => { const g = step.stages[hooks.stageAt(step.stages, last)]; offset += (g.b - last) * step.ms + 2 };
        const frame = now => {
          const p = last = Math.max(0, Math.min(1, (now - t0 + offset) / step.ms)), t = Math.floor(step.t0 + (step.t1 - step.t0) * p), v = {};
          for (const k in step.v1) v[k] = Math.round(step.v0[k] + (step.v1[k] - step.v0[k]) * p);
          if (step.kind == "walk") {
            const at = hooks.ease(p) * (step.trail.length - 1);
            sc.player = Iso.along(step.trail, at);
            if (sc.dog?.following) { const dp = Iso.along(step.trail, Math.max(0, at - 1)); sc.dog = { ...sc.dog, x: dp.x, y: dp.y }; } // trotting a tile behind
          }
          const ft = step.t0 + (step.t1 - step.t0) * p; // fractional, so the light fades smoothly
          // A work step stretches game time (about 3 s a tick against 1.1 s a tile walked), which made companions crawl: they step at walking pace instead and hold their final tile for the rest of it.
          const ct = step.kind == "work" && step.tickMs ? step.t0 + Math.min(step.t1 - step.t0, p * step.ms / Math.max(1, step.tickMs)) : ft;
          if (moves?.length && sc.actors?.length) { const at = spotsAt(moves, ct); sc.actors = sc.actors.map(a => at.has(a.id) ? { ...a, ...at.get(a.id) } : a); } // companions walk too
          anim = { ...sc, dark: 1 - hooks.light(ft), act: step.kind == "work" ? step.act : null, walking: step.kind == "walk" }; hooks.frame(anim, ft, t, v);
          hooks.bubble(step.kind == "work" ? step : null, p, sc.player);
          if (p < 1) id = requestAnimationFrame(frame); else end()
        };
        id = requestAnimationFrame(frame);
      });
      try {
        for (const step of steps) {
          if (step.kind == "say") {
            hooks.say(step.lines, quick);
            // A beat for the lines to land; a tap (skip) cuts it short.
            if (!quick && step.ms) await new Promise(done => { const id = setTimeout(done, step.ms); end = () => { clearTimeout(id); end = null; done() }; });
            continue;
          }
          await run(step);
          sc = hooks.after(sc, step); // what the finished step changed in the world
        }
        // Skipped or instant: still give the last word.
        if (quick) hooks.recap(steps.filter(s => s.kind == "say").flatMap(s => s.lines).slice(-3));
      } finally {
        skip = null; anim = null; hooks.bubble(null); document.body.classList.remove("playing");
        hooks.done();
      }
    }
    return {
      play, instant: hooks.instant, scene: () => anim, running: () => !!skip,
      skip: () => { if (skip) skip() }, nextStage: () => { if (nextStage) nextStage() }
    };
  }
  __api = { create };
})();
export default __api;
