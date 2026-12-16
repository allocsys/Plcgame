import Survival from "../index.js";
import Conditions from "../character/conditions.js";
import Mood from "../character/mood.js";
import { conductLine, reactionLine } from "../actors/react.js";
import { rescueCandidates } from "../actors/rescue.js";
let __api;
// What the HUD shows, as plain data: no DOM, icons are only names. The view (view/hud.js) draws it and decides when a redraw is needed.
// meters(g), clock(t), sky(g, t), badges(g), location(g, w), peek(log, busy, thinking), status(s) -> plain objects and strings.
(function () {
  "use strict";

  const NEEDS = [["hunger", "food", "Hunger"], ["thirst", "drop", "Thirst"], ["warmth", "flame", "Warmth"], ["energy", "bolt", "Energy"]];
  const LEVELS = ["", "mild", "bad", "severe"];
  const cap = s => s.replace(/^./, c => c.toUpperCase());

  // Health and the four needs: [{ icon, name, pct, text, low }]. v is Survival.vitals(g) (playback passes the interpolated values).
  function meters(g, v = Survival.vitals(g)) {
    return [{ icon: "heart", name: "Health", pct: v.hp / g.max * 100, text: v.hp + "/" + g.max, low: v.hp / g.max <= .3 },
      ...NEEDS.map(([k, icon, name]) => { const n = Math.round(v[k]); return { icon, name, pct: n, text: Survival.needLabel(n), low: n < Survival.LOW } })];
  }
  const clock = t => ({ night: Survival.isNight(t), icon: Survival.isNight(t) ? "moon" : "sun",
    text: "Day " + Survival.dayNum(t) + " \u00B7 " + String(Survival.clockHour(t)).padStart(2, "0") + ":00 \u00B7 " + Survival.SEASONS[Survival.seasonAt(Math.floor(t || 0))].name });
  // How dark it is (0..1 as a string, for a CSS variable) and the weather at time t; icon and name are null when the sky is clear.
  // forecast is the castaway's guess at tomorrow (Survival.forecast), for the badge and the journal.
  function sky(g, t) {
    const code = Survival.weatherAt(g.wseed, Math.floor(t)).code, w = Survival.WEATHER[code];
    return { dark: (1 - Survival.daylight(t)).toFixed(2), code, icon: code != "clear" ? w.icon : null, name: code != "clear" ? w.name : null, forecast: Survival.forecast(g), season: Survival.seasonAt(Math.floor(t)) };
  }
  // The status badges in the order they show: [{ icon, text, cls? }]. Late game used to wall the
  // top of the phone with a badge per tool, garment and structure, so related state is grouped
  // (one gear badge, camp badges, one "here" badge; the character sheet lists the detail) and the
  // list is capped, danger first, then weather, mood and effects. The sky badge the view prepends
  // (view/hud.js) is the current weather, ahead of all of these.
  const MAX_BADGES = 10;
  function badges(g, world) {
    const b = (icon, text, cls) => cls ? { icon, text, cls } : { icon, text };
    const w = g.water || { clean: 0, dirty: 0 };
    // Dusk warning: predators likely tonight and no fire that will last it (a fire about to die warns too).
    const shortFire = (g.fires || []).some(f => f.until > g.time && Math.abs(f.x - g.x) + Math.abs(f.y - g.y) <= 1 && f.until - g.time <= 8);
    // Any living actor's ground counts (C6): a companion out in the forest
    // warns the party even when the hero is by the fire.
    const hunted = world && g.time % Survival.DAY_LEN >= 12 && Survival.aliveActors(g)
      .some(a => Survival.predatorRisk(shortFire && a === Survival.heroOf(g) ? { ...g, fires: [] } : Survival.actorView(g, a), world) >= 0.01);
    const fc = Survival.forecast(g), notable = ["heat", "cold", "storm", "thunder"].includes(fc.code) && g.time % Survival.DAY_LEN >= 8;
    const mood = Mood.band(g), effects = Mood.report(g);
    // Gear: every tool and worn garment in one badge. It only turns bad for a broken tool or the
    // one nearest breaking, and names that tool; a healthy kit is just a count (plus what he wears).
    const owned = Object.keys(Survival.TOOLS).filter(k => Survival.hasTool(g, k));
    const broken = Object.keys(Survival.TOOLS).filter(k => Survival.toolUses(g, k) === 0);
    const nearly = owned.filter(k => Survival.toolNearly(g, k)).sort((a, c) => Survival.toolUses(g, a) - Survival.toolUses(g, c));
    const worn = Survival.SLOTS.filter(k => g.worn[k]).map(k => Survival.GARMENTS[g.worn[k]].name);
    const wornText = worn.length > 1 ? worn.length + " worn" : worn[0];
    const toolsText = owned.length + (owned.length == 1 ? " tool" : " tools");
    const gear = broken.length ? b("tools", Survival.TOOLS[broken[0]].name + " broken" + (owned.length ? " \u00B7 " + toolsText : "") + (broken.length > 1 ? " \u00B7 +" + (broken.length - 1) + " broken" : ""), "bad")
      : nearly.length ? b("tools", toolsText + " \u00B7 " + Survival.TOOLS[nearly[0]].name + " " + Survival.toolUses(g, nearly[0]), "bad")
      : owned.length ? b("tools", toolsText + (wornText ? " \u00B7 " + wornText : ""))
      : wornText ? b("shirt", wornText) : null;
    // Camp state in two badges (what is happening, what is put by) and the structures he stands at in one.
    const join = parts => parts.length ? b(parts[0][0], parts.map(p => p[1]).join(" \u00B7 ")) : null;
    const camp = join([...(Survival.fireNear(g) ? [["flame", "fire"]] : []),
      ...((g.gardens || []).some(t => Survival.gardenRipe(g, t)) ? [["garden", "garden ripe"]] : [])]);
    const stores = join([...(Survival.storedFood(g) ? [["chest", Survival.storedFood(g) + " stored"]] : []),
      ...((g.traps || []).length ? [["snare", g.traps.length + (g.traps.length > 1 ? " traps set" : " trap set")]] : [])]);
    const here = join([...(Survival.caveHere(g, world) ? [["tent", "cave"]] : Survival.shelterFull(g) ? [["tent", "shelter full — expand"]] : Survival.hutCover(g) ? [["home", "hut · sleeps " + Survival.tentCapAt(g, g.x, g.y)]] : Survival.sheltered(g) ? [["tent", "shelter · sleeps " + Survival.tentCapAt(g, g.x, g.y)]] : []),
      ...(Survival.lookoutHere(g) ? [["lookout", "lookout"]] : []),
      ...(Survival.benchHere(g) ? [["bench", "workbench"]] : []),
      ...(Survival.bedHere(g) ? [["bed", "bed"]] : [])]);
    // A raft is only alarming when the hull is actually going: under 40, not merely scratched.
    const raft = g.raft ? b("raft", "raft " + g.raft.hull + "/100 · room " + Survival.raftCapacity(g), g.raft.hull < 40 ? "bad" : undefined) : null;
    const water = Survival.waterCap(g) ? b("drop", w.clean + " clean \u00B7 " + w.dirty + " dirty", w.dirty && !w.clean ? "bad" : undefined) : null;
    const crisis = Survival.activeCrisis(g);
    const danger = [...(crisis && !g.over ? [b("signal",
      (Survival.actorsOf(g).find(a => a.id === crisis.actorId)?.char?.name || "A companion")
      + (crisis.stage === "done" ? " stole supplies" : crisis.kind === "mutiny" ? " may mutiny"
        : crisis.kind === "desertion" ? " may desert" : " may steal")
      + " · " + Math.max(0, crisis.until - g.time) + "h", "bad")] : []),
      ...(g.rescue && !g.over ? [b("signal", "boat: room " + g.rescue.room + ", " + Math.max(0, g.rescue.until - g.time) + "h")] : []),
      ...(hunted ? [b("moon", "predators tonight", "bad")] : []),
      ...(g.injury ? [b("bandage", "injury: " + LEVELS[g.injury], "bad")] : []), ...(g.illness ? [b("sick", "ill: " + (Survival.illnessLabel(g) || LEVELS[g.illness]), "bad")] : []),
      ...(() => { const ls = Conditions.labels(g), needs = ls.filter(l => ["starving", "underfed", "hungry", "thirsty", "parched"].includes(l));
        const worst = needs.includes("starving") ? "starving" : needs.find(l => l != "underfed") || needs[0];
        return [...(worst ? [b("sick", worst, "bad")] : []), ...ls.filter(l => !needs.includes(l)).map(l => b("sick", l, "bad"))] })(),
      ...(Survival.overheating(g) ? [b("sun", "overheating", "bad")] : []), ...(g.wet >= 25 ? [b("drop", Survival.wetLabel(g.wet), "bad")] : []), ...(Survival.stiff(g) ? [b("bed", "stiff", "bad")] : []),
      ...(raft?.cls ? [raft] : []), ...(gear?.cls ? [gear] : []), ...(water?.cls ? [water] : [])];
    const dog = Survival.dogPresent(g) ? Survival.dogOf(g) : null;
    const dogBadge = dog ? b("dog", (dog.state === "wild" ? "wild dog" : dog.name) + (dog.injury >= 2 ? " hurt" : dog.hunger < 20 ? " hungry" : dog.state === "taming" ? " trust " + Math.round(dog.trust) : dog.state === "tamed" ? dog.following ? " following" : " staying" : " nearby"),
      dog.injury >= 2 || dog.hunger < 15 ? "bad" : undefined) : null;
    const all = [...danger, ...(dogBadge?.cls ? [dogBadge] : []),
      ...(notable ? [b(fc.icon, "tomorrow: " + fc.name + (fc.sure ? "" : "?"), ["heat", "cold", "storm", "thunder"].includes(fc.code) ? "bad" : undefined)] : []),
      // Season lives in the clock pill now. Mood shows only when low or soaring, and at most
      // three effects (worst first) — the character sheet lists everything.
      ...(effects.some(r => r.label == mood.kind) || !["low", "despairing", "hopeful", "elated"].includes(mood.kind) ? []
        : [b(mood.icon, "mood: " + mood.kind, mood.kind === "low" || mood.kind === "despairing" ? "bad" : undefined)]),
      ...[...effects].sort((a, c) => a.good - c.good).slice(0, 3).map(r => b(r.icon, r.label + " " + r.left, r.good ? undefined : "bad")),
      ...(Survival.shipToday(g) ? [b("signal", "sail in sight")] : Survival.shipHint(g).inDays != null && Survival.shipHint(g).inDays <= 3 ? [b("signal", "ship ~" + Survival.shipHint(g).inDays + "d")] : []),
      ...(g.signalDays.length ? [b("signal", g.signalDays.length + "/" + Survival.ESCAPE_SIGNALS)] : []),
      ...(Survival.torchLit(g) ? [b("torch", "torch " + (g.torchUntil - g.time))] : []),
      ...(dogBadge && !dogBadge.cls ? [dogBadge] : []),
      camp, stores, ...(water && !water.cls ? [water] : []), ...(raft && !raft.cls ? [raft] : []), ...(gear && !gear.cls ? [gear] : []), here].filter(Boolean);
    return all.length > MAX_BADGES ? [...all.slice(0, MAX_BADGES - 1), b("menu", "+" + (all.length - MAX_BADGES + 1) + " more")] : all;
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

  // The pack as the hotbar draws it, grouped by category (food, water, materials, gear) so the
  // strip is four slots, not thirty. warn when the oldest portion is going off.
  const GEAR = ["arrows", "medicine", "torch", "mirror", "raftpart"];
  const catOf = (key, it) => it.eat ? "food" : it.holds ? "water" : GEAR.includes(key) ? "gear" : "materials";
  const CATS = [["food", "food", "Food"], ["water", "drop", "Water"], ["materials", "wood", "Materials"], ["gear", "tools", "Gear"]];
  const pack = g => CATS.map(([cat, icon, name]) => {
    const items = Object.entries(Survival.ITEMS).filter(([key, it]) => catOf(key, it) === cat)
      .map(([key, it]) => ({ key, icon: it.icon, name: it.name, n: g.inv[key], warn: Survival.goingOff(g, key) }));
    return { cat, icon, name, items, n: items.reduce((a, it) => a + it.n, 0), warn: items.some(it => it.warn && it.n) };
  });
  // The world as the map draws it: the player, shelters, found camps and places, burning fires and
  // how dark it is. A site is only drawn once found, so the map never gives one away.
  const scene = (g, world) => ({ player: { x: g.x, y: g.y }, shelters: g.shelters.map(p => { const [x, y] = p.split(",").map(Number), u = Survival.tentUpAt(g, x, y); return [x, y, u.cap, u.ins]; }), remains: (g.camps || []).filter(c => c.found).map(c => [c.x, c.y]), sites: world ? Survival.sites(world).filter(p => Survival.seenSite(g, p.kind)).map(p => ({ x: p.x, y: p.y, kind: p.kind, looted: Survival.siteState(g, p.kind).looted === true })) : [], fires: g.fires.filter(f => f.until > g.time).map(f => f.signal ? { x: f.x, y: f.y, signal: true } : { x: f.x, y: f.y }), racks: g.racks || [], huts: (g.huts || []).map(p => { const [x, y] = p.split(",").map(Number), u = Survival.tentUpAt(g, x, y); return [x, y, u.cap, u.ins]; }), stores: (g.stores || []).map(t => [t.x, t.y]), firepits: g.firepits || [], lookouts: g.lookouts || [], gardens: (g.gardens || []).map(t => ({ x: t.x, y: t.y, planted: t.planted != null, ripe: Survival.gardenRipe(g, t) })), benches: g.benches || [], raft: g.raft ? { x: g.raft.x, y: g.raft.y, hull: g.raft.hull, size: Survival.raftSize(g) } : null, torch: Survival.torchLit(g), bow: Survival.hasTool(g, "bow") && g.inv.arrows > 0, glint: g.inv.mirror > 0 && Survival.shipToday(g) && Survival.mirrorSky(g), traps: (g.traps || []).map(t => ({ x: t.x, y: t.y, kind: t.kind })), drying: (g.drying || []).map(d => ({ x: d.x, y: d.y, ready: g.time >= d.done })), dark: 1 - Survival.daylight(g.time), weather: Survival.weatherOf(g), season: Survival.seasonOf(g), worn: g.worn || {}, days: Math.floor(g.time / 24),
    dog: Survival.dogPresent(g) ? (() => { const d = Survival.dogOf(g); return { x: d.x, y: d.y, state: d.state, following: d.following, injury: d.injury, hunger: d.hunger, name: d.name }; })() : null,
    // Living companions and a waiting newcomer as map figures (C5): position,
    // worn clothes and current task act (the pose), so the iso scene can draw
    // each actor distinctly. Empty/null for a lone hero.
    actors: Survival.actorsOf(g).slice(1).filter(a => Survival.actorAlive(a)).map(a => ({ id: a.id, name: Survival.actorName(a), x: a.x, y: a.y, worn: a.worn || {}, stance: a.stance || "follow", act: a.task?.act || null, progress: Survival.taskProgress(a, g.time) })),
    newcomer: g.newcomer ? { name: g.newcomer.char?.name || "A stranger", x: g.newcomer.x, y: g.newcomer.y } : null,
    predator: g.predators?.last != null && Survival.isNight(g.time) && Survival.dayNum(g.predators.last) === Survival.dayNum(g.time) }); // its eyes linger the night it closed in
  // The scene once a timeline step is over: where the walk ended, or what the work built. Returns a new scene.
  function after(sc, step) {
    const walked = step.kind === "walk" ? { x: step.trail.at(-1)[0], y: step.trail.at(-1)[1] } : sc.player;
    const out = step.kind === "walk" ? { ...sc, player: walked, dog: sc.dog?.following ? { ...sc.dog, x: walked.x, y: walked.y } : sc.dog }
      : step.ok && step.act === "call" && sc.dog ? { ...sc, dog: { ...sc.dog, following: true, x: sc.player.x, y: sc.player.y } }
      : step.ok && step.act === "stay" && sc.dog ? { ...sc, dog: { ...sc.dog, following: false } }
      : step.ok && (step.act === "fire" || step.act === "signal") ? { ...sc, fires: [...sc.fires, step.act === "signal" ? { ...sc.player, signal: true } : { ...sc.player }] }
      : step.ok && step.act === "shelter" ? { ...sc, shelters: [...sc.shelters, [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "rack" ? { ...sc, racks: [...(sc.racks || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "dry" ? { ...sc, drying: [...(sc.drying || []), { x: sc.player.x, y: sc.player.y, ready: false }] }
      : step.ok && step.act === "set" ? { ...sc, traps: [...(sc.traps || []), { x: sc.player.x, y: sc.player.y, kind: step.item || "snare" }] }
      : step.ok && step.act === "collect" ? { ...sc, drying: (sc.drying || []).filter(d => !(d.x === sc.player.x && d.y === sc.player.y && d.ready)) }
      : step.ok && step.act === "hut" ? { ...sc, huts: [...(sc.huts || []), [sc.player.x, sc.player.y, ...(sc.shelters.find(p => p[0] === sc.player.x && p[1] === sc.player.y)?.slice(2) || [1, 0])]] }
      : step.ok && (step.act === "expand" || step.act === "insulate") ? { ...sc,
          shelters: sc.shelters.map(p => p[0] === sc.player.x && p[1] === sc.player.y ? [p[0], p[1], step.act === "expand" ? Math.min(3, (p[2] || 1) + 1) : (p[2] || 1), step.act === "insulate" ? Math.min(2, (p[3] || 0) + 1) : (p[3] || 0)] : p),
          huts: (sc.huts || []).map(p => p[0] === sc.player.x && p[1] === sc.player.y ? [p[0], p[1], step.act === "expand" ? Math.min(3, (p[2] || 1) + 1) : (p[2] || 1), step.act === "insulate" ? Math.min(2, (p[3] || 0) + 1) : (p[3] || 0)] : p) }
      : step.ok && step.act === "storage" ? { ...sc, stores: [...(sc.stores || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "firepit" ? { ...sc, firepits: [...(sc.firepits || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "lookout" ? { ...sc, lookouts: [...(sc.lookouts || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "garden" ? { ...sc, gardens: [...(sc.gardens || []), { x: sc.player.x, y: sc.player.y, planted: false, ripe: false }] }
      : step.ok && step.act === "bench" ? { ...sc, benches: [...(sc.benches || []), [sc.player.x, sc.player.y]] }
      : step.ok && step.act === "raft" ? { ...sc, raft: { x: sc.player.x, y: sc.player.y, hull: 100, size: 1 } }
      : step.ok && step.act === "enlarge" && sc.raft ? { ...sc, raft: { ...sc.raft, size: 2 } }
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

  // The party as plain data for the HUD (M1/C3/L1): per-actor mood and
  // relation, plus the conduct read (a label, not the raw number) and the
  // rationing policy. Data only — the view branch decides how it draws.
  // A character spec as sheet data (C5 picker/arrival/actor sheet): the app
  // words background/trait/stat names, so keys travel as-is.
  const sheetOf = c => c ? { name: c.name || "A stranger", age: c.age, bg: c.bg, traits: [...(c.traits || [])],
    stats: Object.fromEntries(["int", "intuition", "strength", "endurance", "dex", "will"].map(k => [k, c[k]])) } : null;
  const party = g => ({
    conduct: Survival.conductLabel(g), conductLine: conductLine(g), ration: g.ration || "equal",
    rescue: g.rescue && !g.over ? { room: g.rescue.room, x: g.rescue.x, y: g.rescue.y, via: g.rescue.via,
      ticksLeft: Math.max(0, g.rescue.until - g.time), candidates: rescueCandidates(g) } : null,
    raft: g.raft && !g.over ? { x: g.raft.x, y: g.raft.y, hull: g.raft.hull,
      size: Survival.raftSize(g), capacity: Survival.raftCapacity(g),
      odds: Survival.raftOdds(g), lostOdds: Survival.raftLostOdds(g), weather: Survival.weatherOf(g),
      candidates: Survival.raftCandidates(g).map(c => { const a = Survival.actorsOf(g).find(x => x.id === c.id);
        const p = Survival.packSupplies(a?.inv, a?.water);
        return { ...c, food: p.food, water: p.water,
          bondLabel: c.hero ? null : Survival.bondLabel(a) }; }) } : null,
    crisis: (() => { const c = Survival.activeCrisis(g); if (!c || g.over) return null;
      const a = Survival.actorsOf(g).find(x => x.id === c.actorId);
      return { kind: c.kind, stage: c.stage, actorId: c.actorId,
        name: a ? Survival.actorName(a) : "A companion",
        ticksLeft: Math.max(0, c.until - g.time), stolen: c.stolen || null }; })(),
    newcomer: g.newcomer ? { name: g.newcomer.char?.name || "A stranger", kind: g.newcomer.kind,
      askWait: g.newcomer.askWaitAt === g.time,
      x: g.newcomer.x, y: g.newcomer.y, arrivedAt: g.newcomer.arrivedAt, leavesAt: g.newcomer.leavesAt,
      char: sheetOf(g.newcomer.char) } : null,
    actors: Survival.actorsOf(g).map((a, i) => ({ id: a.id, name: Survival.actorName(a), hero: i === 0, alive: Survival.actorAlive(a),
      fate: a.fate || null, deathCause: a.deathCause || null, reaction: i === 0 ? "" : reactionLine(g, a),
      x: a.x, y: a.y, hp: a.hp, max: a.max, mood: Math.round(Survival.moodOf(a)), moodBand: Survival.moodBand(a).kind,
      bond: i === 0 ? null : Math.round(a.rel?.bond ?? 45), respect: i === 0 ? null : Math.round(a.rel?.respect ?? 45),
      bondLabel: i === 0 ? null : Survival.bondLabel(a), grievance: i === 0 ? 0 : Math.round(a.rel?.grievance ?? 0),
      stance: a.stance || "follow", campSense: Math.round(a.campSense || 0), askWait: a.askWaitAt === g.time,
      char: sheetOf(a.char),
      needs: Object.fromEntries(["hunger", "thirst", "warmth", "energy"].map(k => [k, Math.round(a[k] ?? 0)])),
      pack: Object.entries(Survival.ITEMS).filter(([k]) => (a.inv?.[k] || 0) > 0)
        .map(([k, it]) => ({ key: k, name: it.name, icon: it.icon, n: a.inv[k] })),
      gear: Survival.SLOTS.map(k => a.worn?.[k]).filter(Boolean).map(k => Survival.GARMENTS[k]?.name || k),
      tools: Object.keys(Survival.TOOLS).filter(k => Survival.toolUses(Survival.actorView(g, a), k) > 0)
        .map(k => ({ key: k, name: Survival.TOOLS[k].name, uses: Survival.toolUses(Survival.actorView(g, a), k) })),
      queue: (a.queue || []).map(e => ({ kind: e.kind, act: e.act, to: e.to })),
      order: a.order ? { kind: a.order.kind, act: a.order.act, to: a.order.to } : null,
      task: a.task ? { act: a.task.act, label: Survival.taskLabel(a.task), reason: a.task.reason || "", progress: Survival.taskProgress(a, g.time) } : null }))
  });

  const api = { pack, scene, after, changes, party, NEEDS, LEVELS, MAX_BADGES, meters, clock, sky, badges, location, peek, status };
  __api = api;
})();
export default __api;
