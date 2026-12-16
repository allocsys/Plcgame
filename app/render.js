// App render loop (plan.md R5): the map and playback of a plan, painting meters, clock,
// sky and the whole UI, focus kept across redraws, and the pull-up story sheet's dock.
// A is the shared app context from bootstrap.js (state S, busy, thinking, cursor, hooks).
import Survival from "../engine/index.js";
import Turn from "../engine/story/turn.js";
import Intent from "../engine/planning/intent.js";
import Hud from "../engine/story/hud.js";
import MapView from "../view/ui/map.js";
import Playback from "../view/ui/playback.js";
import Feed from "../view/ui/feed.js";
import HudView from "../view/ui/hud.js";
import Panels from "../view/ui/panels.js";
import Sfx from "../view/sfx.js";
import Orbit from "../view/ui/orbit.js";

export function createRender(A) {
  const $ = A.$;
  const { toEnd, toast, announce, line: mk } = Feed;
  // ---- World: the map (view/map.js) and the playback of a plan (view/playback.js) ----
  const map = MapView.create($("#map"), $("#work"), {
    onHero: Orbit.place,
    onTap: e => A.mapTap(e), // a tap held back while the camera is manual (double-tap means follow again)
    onManual: m => { $("#follow").hidden = !m }
  });
  $("#follow").onclick = () => map.follow();
  // A.cursor is the tile picked with the arrow keys (input.js moves it).
  const drawMap = () => map.draw(A.S.world.rows, player.scene() || Hud.scene(A.S.g, A.S.world), A.cursor, Survival.animals(A.S.world));
  const player = Playback.create({
    instant: () => Turn.instantPlayback({ fast: /[?&]fast\b/.test(location.search), frames: typeof requestAnimationFrame == "function", hidden: document.hidden }),
    stageAt: Turn.stageAt, ease: Turn.ease, light: Survival.daylight, after: Hud.after,
    frame: (scene, ft, t, v) => { drawMap(); paintSky(ft); paintClock(t); paintMeters(v) },
    bubble: (step, p, pos) => map.bubble(A.S.world.rows, step, p, pos, Turn.stageAt),
    say: (lines, quick) => lines.forEach(([c, t]) => quick ? $("#log").append(mk([c, t])) : A.show(c, t)),
    recap: lines => { lines.forEach(([c, t]) => { toast(c, t); announce(t) }); if (lines.length) Sfx.play(Sfx.kindFor(...lines.at(-1))) },
    done: () => { paintClock(A.S.g.time); paintSky(A.S.g.time); paintMeters(Survival.vitals(A.S.g)); toEnd(); drawMap() }
  });

  const paintMeters = v => HudView.meters(Hud.meters(A.S.g, v));
  const paintClock = t => HudView.clock(Hud.clock(t));
  const paintSky = t => HudView.sky(Hud.sky(A.S.g, t), Object.keys(Survival.WEATHER));
  // Redrawing replaces the hotbar and suggestion buttons: remember where keyboard focus was, and give it back once the turn is over.
  let keep = null;
  function holdFocus() {
    for (const sel of ["#inv", "#choices"]) { const n = [...$(sel).children].indexOf(document.activeElement); if (n >= 0) keep = [sel, n] }
    if (document.activeElement == $("#in")) keep = ["#in"];
  }
  function giveFocus() {
    if (!keep || A.busy) return;
    const [sel, n] = keep, a = document.activeElement; keep = null;
    if (a && a != document.body && !$(sel).contains(a)) return; // the player has moved on
    const all = n == null ? [$(sel)] : [...$(sel).children], e = all[Math.min(n || 0, all.length - 1)];
    (e && !e.disabled && e.offsetParent ? e : $("#map")).focus({ preventScroll: true })
  }
  // The five actions around the castaway. The middle one is whatever work the ground underfoot offers.
  function orbit(g, w) {
    const code = Survival.tile(w, g.x, g.y), [act, icon, label] = code == "F" ? ["chop", "wood", "Chop"] : code == "R" || code == "H" ? ["gather", "tools", "Stones"] : ["forage", "berries", "Forage"];
    Orbit.actions([
      { key: "drink", icon: "drop", label: "Drink", tap: () => A.local("drink") },
      { key: "work", icon, label, tap: () => A.local(act) },
      { key: "make", icon: "hammer", label: "Make", tap: () => A.openCraft() },
      { key: "talk", icon: "chat", label: "Say", tap: () => $("#in").focus() },
      { key: "eat", icon: "food", label: "Eat", tap: () => A.local("eat") }
    ], A.busy || g.over);
    Orbit.targets(Survival.actorsOf(g).slice(1).filter(a => Survival.actorAlive(a)).map(a => Survival.actorName(a)));
    document.body.classList.toggle("over", !!g.over);
  }
  function ui() {
    const g = A.S.g, w = A.S.world;
    holdFocus();
    document.body.classList.toggle("busy", A.busy);
    $("#loc").textContent = Hud.location(g, w);
    paintMeters(Survival.vitals(g)); paintClock(g.time);
    document.body.classList.toggle("fire", Survival.fireNear(g));
    HudView.badges(Hud.badges(g, w)); paintSky(g.time);
    Panels.closeMenu(false); A.drawHotbar(g); orbit(g, w); A.drawParty?.(); // party strip + arrival prompt (C5); absent for a lone hero
    drawMap();
    $("#peek").textContent = Hud.peek(A.S.log, A.busy, A.thinking);
    $("#choices").replaceChildren(...((A.busy || g.over) ? [] : Intent.choices(Intent.suggest(g, w), A.S.choices)).map(c => { const b = document.createElement("button"); b.textContent = c; b.onclick = () => A.send(c); return b }),
      ...(Turn.isLocked(A.S) && !A.busy ? [Object.assign(document.createElement("button"), { textContent: "A new castaway", onclick: () => A.openChar(true, true) })] : []));
    dock();
    toEnd();
    document.querySelectorAll("#f input,#f button").forEach(b => b.disabled = A.busy || g.over);
    giveFocus();
    $("#st").textContent = Hud.status({ busy: A.busy, thinking: A.thinking, locked: Turn.isLocked(A.S), over: g.over, permadeath: A.S.mode == "permadeath", via: A.R.via });
    A.persist()
  }
  function paint() { $("#log").replaceChildren(...A.S.log.map(mk)); toEnd() }

  // Pull-up story sheet (phones): collapsed it is a slim bar (needs, last line, suggestions) and the world fills the screen; open shows the full story.
  const isOpen = () => document.body.classList.contains("open");
  // --dock = height of the collapsed bar, so the island is centred in the free space above it.
  let lastDock = 0;
  function dock() { if (isOpen()) return; const h = innerHeight - $("#sheet").getBoundingClientRect().top; if (h > 0 && h < innerHeight && Math.round(h) != lastDock) { lastDock = Math.round(h); document.documentElement.style.setProperty("--dock", lastDock + "px"); drawMap() } } // the map area changed size: redraw the camera
  function setOpen(on) { document.body.classList.toggle("open", on); const b = $("#grab"); b.setAttribute("aria-expanded", String(on)); b.setAttribute("aria-label", on ? "Hide the story" : "Show the story"); if (on) toEnd(); else dock() }
  return { map, player, drawMap, ui, paint, dock, setOpen, isOpen };
}
