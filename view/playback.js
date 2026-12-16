// Plays a timeline back: walks along the trail, work with a progress bubble, the clock and needs moving, lines as they happen.
// Purely visual: the plan has already run. Everything it knows comes in through the hooks.
(function () {
  "use strict";
  // hooks: { instant(), stageAt(stages, p), ease(p), light(t), frame(scene, t, values), bubble(step, p, pos),
  //          say(lines, quick), recap(lines), done() }
  function create(hooks) {
    let anim = null; // while the walk plays: the scene as it was before the plan, with the player between tiles
    let skip = null, nextStage = null; // set while a playback runs / while a work step shows

    async function play(steps, before) {
      let quick = hooks.instant(), end = null;
      const sc = { ...before, fires: [...before.fires], shelters: [...before.shelters] };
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
          if (step.kind == "walk") sc.player = Iso.along(step.trail, hooks.ease(p) * (step.trail.length - 1));
          const ft = step.t0 + (step.t1 - step.t0) * p; // fractional, so the light fades smoothly
          anim = { ...sc, dark: 1 - hooks.light(ft) }; hooks.frame(anim, ft, t, v);
          hooks.bubble(step.kind == "work" ? step : null, p, sc.player);
          if (p < 1) id = requestAnimationFrame(frame); else end()
        };
        id = requestAnimationFrame(frame);
      });
      try {
        for (const step of steps) {
          if (step.kind == "say") { hooks.say(step.lines, quick); continue }
          await run(step);
          if (step.kind == "walk") { const [x, y] = step.trail.at(-1); sc.player = { x, y } }
          else if (step.ok && (step.act == "fire" || step.act == "signal")) sc.fires.push({ ...sc.player });
          else if (step.ok && step.act == "shelter") sc.shelters.push([sc.player.x, sc.player.y]);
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
  globalThis.Playback = { create };
})();
