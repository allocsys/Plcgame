// What the HUD shows, as plain data: no DOM, icons are only names. The view (view/hud.js) draws it and decides when a redraw is needed.
// meters(g), clock(t), sky(g, t), badges(g), location(g, w), peek(log, busy, thinking), status(s) -> plain objects and strings.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Survival = node ? require("./survival.js") : globalThis.Survival;
  const Conditions = node ? require("./conditions.js") : globalThis.Conditions;
  const Mood = node ? require("./mood.js") : globalThis.Mood;

  const NEEDS = [["hunger", "food", "Hunger"], ["thirst", "drop", "Thirst"], ["warmth", "flame", "Warmth"], ["energy", "bolt", "Energy"]];
  const LEVELS = ["", "mild", "bad", "severe"];
  const cap = s => s.replace(/^./, c => c.toUpperCase());

  // Health and the four needs: [{ icon, name, pct, text, low }]. v is Survival.vitals(g) (playback passes the interpolated values).
  function meters(g, v = Survival.vitals(g)) {
    return [{ icon: "heart", name: "Health", pct: v.hp / g.max * 100, text: v.hp + "/" + g.max, low: v.hp / g.max <= .3 },
      ...NEEDS.map(([k, icon, name]) => { const n = Math.round(v[k]); return { icon, name, pct: n, text: Survival.needLabel(n), low: n < Survival.LOW } })];
  }
  const clock = t => ({ night: Survival.isNight(t), icon: Survival.isNight(t) ? "moon" : "sun", text: "Day " + Survival.dayNum(t) + " \u00B7 " + String((t || 0) % Survival.DAY_LEN).padStart(2, "0") + ":00" });
  // How dark it is (0..1 as a string, for a CSS variable) and the weather at time t; icon and name are null when the sky is clear.
  // forecast is the castaway's guess at tomorrow (Survival.forecast), for the badge and the journal.
  function sky(g, t) {
    const code = Survival.weatherAt(g.wseed, Math.floor(t)).code, w = Survival.WEATHER[code];
    return { dark: (1 - Survival.daylight(t)).toFixed(2), code, icon: code != "clear" ? w.icon : null, name: code != "clear" ? w.name : null, forecast: Survival.forecast(g) };
  }
  // The status badges in the order they show: [{ icon, text, cls? }].
  function badges(g, world) {
    const b = (icon, text, cls) => cls ? { icon, text, cls } : { icon, text };
    const w = g.water || { clean: 0, dirty: 0 };
    // Dusk warning: predators likely tonight and no fire that will last it (a fire about to die warns too).
    const shortFire = (g.fires || []).some(f => f.until > g.time && Math.abs(f.x - g.x) + Math.abs(f.y - g.y) <= 1 && f.until - g.time <= 8);
    const hunted = world && g.time % Survival.DAY_LEN >= 12 && Survival.predatorRisk(shortFire ? { ...g, fires: [] } : g, world) >= 0.01;
    const fc = Survival.forecast(g), notable = ["fog", "heat", "cold", "rain", "storm", "thunder"].includes(fc.code) && g.time % Survival.DAY_LEN >= 8;
    const mood = Mood.band(g);
    return [b(mood.icon, "mood: " + mood.kind, mood.kind === "low" || mood.kind === "despairing" ? "bad" : undefined),
      ...Mood.report(g).map(r => b(r.icon, r.label + " " + r.left, r.good ? undefined : "bad")),
      ...(notable ? [b(fc.icon, "tomorrow: " + fc.name + (fc.sure ? "" : "?"), ["heat", "cold", "storm", "thunder"].includes(fc.code) ? "bad" : undefined)] : []),
      ...(Survival.fireNear(g) ? [b("flame", "fire")] : []), ...(Survival.torchLit(g) ? [b("torch", "torch " + (g.torchUntil - g.time))] : []),
      ...(g.raft ? [b("raft", "raft " + g.raft.hull + "/100", g.raft.hull < 100 ? "bad" : undefined)] : []), ...(hunted ? [b("moon", "predators tonight", "bad")] : []), ...(Survival.caveHere(g, world) ? [b("tent", "cave")] : Survival.hutHere(g) ? [b("home", "hut")] : Survival.sheltered(g) ? [b("tent", "shelter")] : []),
      ...(Survival.lookoutHere(g) ? [b("lookout", "lookout")] : []),
      ...(Survival.benchHere(g) ? [b("bench", "workbench")] : []),
      ...((g.gardens || []).some(t => Survival.gardenRipe(g, t)) ? [b("garden", "garden ripe")] : []),
      ...(Survival.storedFood(g) ? [b("chest", Survival.storedFood(g) + " stored")] : []),
      ...Object.keys(Survival.TOOLS).filter(k => Survival.hasTool(g, k)).map(k => b(Survival.TOOLS[k].icon, Survival.TOOLS[k].name + " " + Survival.toolUses(g, k), Survival.toolNearly(g, k) ? "bad" : undefined)),
      ...(Survival.waterCap(g) ? [b("drop", w.clean + " clean \u00B7 " + w.dirty + " dirty", w.dirty && !w.clean ? "bad" : undefined)] : []),
      ...(g.wet >= 25 ? [b("drop", Survival.wetLabel(g.wet), "bad")] : []), ...(Survival.overheating(g) ? [b("sun", "overheating", "bad")] : []), ...(Survival.stiff(g) ? [b("bed", "stiff", "bad")] : []), ...(Survival.bedHere(g) ? [b("bed", "bed")] : []),
      ...Survival.SLOTS.filter(k => g.worn[k]).map(k => b("shirt", Survival.GARMENTS[g.worn[k]].name)),
      ...Conditions.labels(g).map(l => b("sick", l, "bad")), ...(g.injury ? [b("bandage", "injury: " + LEVELS[g.injury], "bad")] : []), ...(g.illness ? [b("sick", "ill: " + LEVELS[g.illness], "bad")] : []),
      ...((g.traps || []).length ? [b("snare", g.traps.length + (g.traps.length > 1 ? " traps set" : " trap set"))] : []),
      ...(Survival.shipToday(g) ? [b("signal", "sail in sight")] : []),
      ...(g.signalDays.length ? [b("signal", g.signalDays.length + "/" + Survival.ESCAPE_SIGNALS)] : [])];
  }
  const location = (g, w) => { const site = w && Survival.siteAt(w, g.x, g.y); return cap(site && Survival.seenSite(g, site.kind) ? Survival.SITES[site.kind].name : Survival.TERRAIN[Survival.tile(w, g.x, g.y)].name) + " (" + g.x + "," + g.y + ")"; };
  // The line in the slim bar: while the game thinks, what it is doing; otherwise the last line of the story (your own commands and dice lines are skipped).
  function peek(log, busy, thinking) {
    const last = [...log].reverse().find(([c]) => c != "you" && !c.startsWith("dice"));
    return busy && thinking ? thinking + "\u2026" : last ? last[1] : "";
  }
  // The status line under the input. s: { busy, thinking, locked, over, permadeath, via }.
  function status(s) {
    return s.busy ? "\u2726 " + (s.thinking || "The island stirs")
      : s.locked ? "Permadeath: this castaway is gone for good. Begin again as a new castaway."
      : s.over ? "Game over. Open settings to start a new game."
      : s.permadeath ? "Permadeath" + (s.via ? " \u00b7 via " + s.via : "")
      : s.via ? "via " + s.via : "";
  }

  // The pack as the hotbar draws it: one slot per item, warn when the oldest portion is going off.
  const pack = g => Object.entries(Survival.ITEMS).map(([key, it]) => ({ key, icon: it.icon, name: it.name, n: g.inv[key], warn: Survival.goingOff(g, key) }));
  // The world as the map draws it: the player, shelters, found camps and places, burning fires and
  // how dark it is. A site is only drawn once found, so the map never gives one away.
  const scene = (g, world) => ({ player: { x: g.x, y: g.y }, shelters: g.shelters.map(p => p.split(",").map(Number)), remains: (g.camps || []).filter(c => c.found).map(c => [c.x, c.y]), sites: world ? Survival.sites(world).filter(p => Survival.seenSite(g, p.kind)).map(p => ({ x: p.x, y: p.y, kind: p.kind, looted: Survival.siteState(g, p.kind).looted === true })) : [], fires: g.fires.filter(f => f.until > g.time).map(f => ({ x: f.x, y: f.y })), racks: g.racks || [], huts: (g.huts || []).map(p => p.split(",").map(Number)), stores: (g.stores || []).map(t => [t.x, t.y]), firepits: g.firepits || [], lookouts: g.lookouts || [], gardens: (g.gardens || []).map(t => ({ x: t.x, y: t.y, planted: t.planted != null, ripe: Survival.gardenRipe(g, t) })), benches: g.benches || [], raft: g.raft ? { x: g.raft.x, y: g.raft.y, hull: g.raft.hull } : null, torch: Survival.torchLit(g), traps: (g.traps || []).map(t => ({ x: t.x, y: t.y, kind: t.kind })), drying: (g.drying || []).map(d => ({ x: d.x, y: d.y, ready: g.time >= d.done })), dark: 1 - Survival.daylight(g.time), weather: Survival.weatherOf(g), worn: g.worn || {}, days: Math.floor(g.time / 24),
    predator: g.predators?.last != null && Survival.isNight(g.time) && Survival.dayNum(g.predators.last) === Survival.dayNum(g.time) }); // its eyes linger the night it closed in
  // The scene once a timeline step is over: where the walk ended, or what the work built. Returns a new scene.
  function after(sc, step) {
    const out = step.kind === "walk" ? { ...sc, player: { x: step.trail.at(-1)[0], y: step.trail.at(-1)[1] } }
      : step.ok && (step.act === "fire" || step.act === "signal") ? { ...sc, fires: [...sc.fires, { ...sc.player }] }
      : step.ok && step.act === "shelter" ? { ...sc, shelters: [...sc.shelters, [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "rack" ? { ...sc, racks: [...(sc.racks || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "dry" ? { ...sc, drying: [...(sc.drying || []), { x: sc.player.x, y: sc.player.y, ready: false }] }
      : step.ok && step.act === "set" ? { ...sc, traps: [...(sc.traps || []), { x: sc.player.x, y: sc.player.y, kind: step.item || "snare" }] }
      : step.ok && step.act === "collect" ? { ...sc, drying: (sc.drying || []).filter(d => !(d.x === sc.player.x && d.y === sc.player.y && d.ready)) }
      : step.ok && step.act === "hut" ? { ...sc, huts: [...(sc.huts || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "storage" ? { ...sc, stores: [...(sc.stores || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "firepit" ? { ...sc, firepits: [...(sc.firepits || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "lookout" ? { ...sc, lookouts: [...(sc.lookouts || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "garden" ? { ...sc, gardens: [...(sc.gardens || []), { x: sc.player.x, y: sc.player.y, planted: false, ripe: false }] }
      : step.ok && step.act === "bench" ? { ...sc, benches: [...(sc.benches || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "raft" ? { ...sc, raft: { x: sc.player.x, y: sc.player.y, hull: 100 } }
      : step.ok && step.act === "light" ? { ...sc, torch: true }
      : step.ok && step.act === "plant" ? { ...sc, gardens: (sc.gardens || []).map(t => t.x === sc.player.x && t.y === sc.player.y ? { ...t, planted: true, ripe: false } : t) }
      : step.ok && step.act === "harvest" ? { ...sc, gardens: (sc.gardens || []).map(t => t.x === sc.player.x && t.y === sc.player.y ? { ...t, planted: false, ripe: false } : t) }
      : sc;
    return step.predator === undefined ? out : { ...out, predator: !!step.predator }; // eyes for the step it closed in, gone after
  }
  // What changed since snap ({ inv, hp }), as up to five popups: [text, bad, icon].
  function changes(g, snap) {
    const pop = (d, icon) => [(d > 0 ? "+" : "\u2212") + Math.abs(d), d < 0, icon], out = [];
    for (const [k, it] of Object.entries(Survival.ITEMS)) { const d = g.inv[k] - snap.inv[k]; if (d) out.push(pop(d, it.icon)) }
    if (g.hp != snap.hp) out.push(pop(g.hp - snap.hp, "heart"));
    return out.slice(0, 5);
  }

  const api = { pack, scene, after, changes, NEEDS, LEVELS, meters, clock, sky, badges, location, peek, status };
  if (node) module.exports = api; else globalThis.Hud = api;
})();
