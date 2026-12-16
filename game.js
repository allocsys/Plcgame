import Router from "./engine/planning/router.js";
import Sfx from "./view/sfx.js";
import Icons from "./view/icons.js";
import Character from "./engine/character/character.js";
import Survival from "./engine/survival.js";
import Iso from "./view/iso/iso.js";
import Turn from "./engine/story/turn.js";
import Journal from "./engine/story/journal.js";
import Story from "./engine/story/story.js";
import Intent from "./engine/planning/intent.js";
import Hud from "./engine/story/hud.js";
import Craft from "./engine/items/craft.js";
import Tiles from "./engine/world/tiles.js";
import MapView from "./view/ui/map.js";
import Playback from "./view/ui/playback.js";
import Feed from "./view/ui/feed.js";
import HudView from "./view/ui/hud.js";
import Panels from "./view/ui/panels.js";
import Dialogs from "./view/ui/dialogs.js";
// Survival game UI. The player types intent; one AI call returns a plan; the engine (survival.js) validates and runs it.
// Storage can be blocked, full or hold corrupt data: fall back to memory / defaults instead of crashing at load.
const mem = new Map(), MEM = new Proxy({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) }, { get: (t, k) => k in t ? t[k] : mem.get(k), set: (t, k, v) => (mem.set(k, String(v)), true) });
const $ = s => document.querySelector(s), LS = (() => { try { localStorage.getItem("pcl"); return localStorage } catch { return MEM } })();
const DEF = { anthropic: "auto", openai: "auto", gemini: "auto", local: "auto" };
const load = k => { try { return JSON.parse(LS[k]) } catch { return null } };
const newSeed = () => Math.floor(Math.random() * 2147483646) + 1;

let cfg = load("pclCfg"), busy = false, thinking = "", S = Turn.cleanSave(load("pclSurv")) || Turn.fresh(newSeed());
if (!cfg || typeof cfg != "object" || !DEF[cfg.prov]) cfg = { prov: "anthropic" };
// Animations: "auto" follows the phone for decoration (fades, weather overlay); "on" keeps them even when the phone asks to reduce motion. Walking and work always play.
const applyMotion = () => document.body.classList.toggle("motion-on", cfg.motion == "on");
applyMotion();
const persist = () => { try { LS.pclSurv = JSON.stringify(S) } catch { } };

// Named games. The running game autosaves in pclSurv; a named one is also copied to its slot when saved or set aside.
const slots = () => Turn.cleanSlots(load("pclSlots"));
function writeSlots(list) { try { LS.pclSlots = JSON.stringify(list); return true } catch { return false } }
function stash() { if (!S.name) return true; const l = Turn.putSlot(slots(), S); return !!l && writeSlots(l) }
// Replace the running game, keeping the old one if it is named.
function swap(next, ask) {
  if (busy) return;
  const kept = S.name && S.name != next.name && stash();
  if (!kept && ask && !confirm("The current game is not saved and will be lost. Continue?")) return;
  S = next; map.follow(); for (const d of document.querySelectorAll("dialog[open]")) d.close(); $("#toasts").replaceChildren(); paint(); ui(); start()
}
const note = t => { $("#gmsg").textContent = t };
function drawGames() {
  Dialogs.games(S.name, slots().map(s => ({ name: s.name, label: s.name + " (day " + Survival.dayNum(s.g.time) + (s.g.over ? ", over" : "") + ")" })), {
    onLoad: name => { const s = slots().find(x => x.name == name); if (s) swap(s, true) },
    onDelete: name => { if (confirm("Delete " + name + "?")) { writeSlots(slots().filter(x => x.name != name)); if (S.name == name) S.name = ""; persist(); drawGames() } }
  })
}
$("#gbtn").onclick = () => { note(""); drawGames(); $("#games").showModal() };
$("#gx").onclick = () => $("#games").close();
$("#gsave").onclick = () => {
  if (S.mode == "permadeath") return note("A permadeath game cannot be saved by name or copied: it has one autosave and no second chances.");
  const name = $("#gname").value.trim().slice(0, Turn.MAX_NAME), old = S.name;
  if (!name) return note("Give the game a name first.");
  if (name != old && slots().some(s => s.name == name) && !confirm("Replace the saved game " + name + "?")) return;
  S.name = name;
  if (stash()) { persist(); drawGames(); note("Saved.") }
  else { S.name = old; note("Could not save: delete a saved game first (up to " + Turn.MAX_SLOTS + ").") }
};
$("#gexport").onclick = () => {
  if (S.mode == "permadeath") return note("A permadeath game cannot be saved by name or copied: it has one autosave and no second chances.");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([Turn.exportSave(S)], { type: "application/json" }));
  a.download = "castaway-" + (S.name.replace(/[^\w-]+/g, "-") || "day-" + Survival.dayNum(S.g.time)) + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
};
$("#gimport").onclick = () => $("#gfile").click();
$("#gfile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try { if (f.size > 2e6) throw new Error("That file is too large."); swap(Turn.importSave(await f.text()), true) } catch (err) { note(err.message) }
};

// AI calls go through the shared router (router.js): model choice, rotation and cooldowns live there.
const R = Router.create({ store: LS });
const ai = (sys, msgs) => R.route(cfg.prov, sys, msgs, cfg.model, cfg.key, cfg.url);
const ready = () => !!cfg.key || cfg.prov == "local"; // a local server needs no key

const { toEnd, toast, announce, line: mk } = Feed;
// A log line is recorded (saved) and shown in two steps, so playback can save everything at once and show it as it happens.
function record(c, t) { S.log.push([c, t]); if (S.log.length > Turn.MAX_LOG) S.log.shift() }
function show(c, t) {
  Sfx.play(Sfx.kindFor(c, t)); toast(c, t); if (c != "you") announce(t);
  const e = mk([c, t]); e.classList.add("fresh"); $("#log").append(e); toEnd(); return e
}
function add(c, t) {
  if (!t) return;
  record(c, t); persist(); return show(c, t)
}

// Run a plan through the engine and show what happened: log lines, the walk, why it stopped. Shared by the AI path and local actions.
async function play(plan) {
  const before = Hud.scene(S.g, S.world), start = { t: S.g.time, v: Survival.vitals(S.g) }, snap = { inv: { ...S.g.inv }, hp: S.g.hp }, res = Survival.runPlan(S.g, S.world, plan);
  // The engine is done: save the outcome now (a reload mid-playback loses nothing), then play it back.
  for (const [c, x] of Turn.logLines(res.events)) record(c, x);
  persist();
  await player.play(Turn.timeline(res.events, res.trail, start, S.world.seed, cfg.pace), before);
  Feed.pops(Hud.changes(S.g, snap), S.g.hp < snap.hp);
  if (res.stopped == "hurt") add("dice no", "You stop: you are hurt.");
  else if (res.stopped == "time") add("dice", "That is enough for now.");
  return res;
}

// A command without the AI: cmd is an act name ("fish"), {to: "water"} or {x, y}. The engine does everything; no key needed.
async function local(cmd, label) {
  if (busy || S.g.over) return;
  const plan = Turn.localPlan(cmd, S.world);
  if (plan) return run(plan, label || (typeof cmd == "string" ? cmd : cmd.to ? "go to " + cmd.to : "go to " + cmd.x + "," + cmd.y));
}
const storyMode = () => Story.mode(cfg.story);
// Flavour after a local action: an AI call only when Story says so, a template line otherwise.
async function story(list, res) {
  const sumReq = Story.summaryDue(S);
  if (Story.wantsCall(S, { ready: ready(), story: cfg.story, list })) {
    thinking = Turn.thinkingLine({ kind: "story", list }, S.g, S.world);
    ui();
    try {
      const user = Turn.storyMessage(S.g, S.world, list, sumReq);
      const a = Turn.readReply(await ai(Turn.system(S.world, S.mem), [...S.h.slice(-10), { role: "user", content: user }]), S.world);
      add("n", a.plan.narration);
      Story.remember(S, user, a, sumReq);
      return;
    } catch (e) { add("err", "The story could not be fetched: " + e.message) }
  }
  add("n", Turn.narrate(res.events, S.g, S.world));
}
async function run(plan, label) {
  thinking = ""; Panels.closeMenu(false); busy = true; ui(); add("you", "> " + label);
  try {
    const before = { injury: S.g.injury, illness: S.g.illness, dog: S.g.dog?.state };
    const res = await play(plan);
    Story.noteLocal(S, label, res.events);
    await story(Story.mark(S, before, res), res);
    if (S.g.over) S.choices = [];
    if (S.g.over) finish();
  } catch (e) { add("err", "Error: " + e.message) }
  busy = false; thinking = ""; ui()
}

// One player command: build the prompt, get the plan, let the engine run it, show what happened.
async function send(t, shown) {
  if (busy || S.g.over) return;
  const plain = Intent.parse(t); // plain commands run in the engine alone, no AI call
  if (plain) return run(plain, t);
  if (!ready()) return openCfg();
  thinking = Turn.thinkingLine({ kind: t === OPEN ? "open" : "plan" }, S.g, S.world);
  Panels.closeMenu(false); busy = true; ui(); add("you", "> " + (shown || t));
  const sumReq = Story.summaryDue(S), user = Turn.userMessage(S.g, S.world, t, sumReq);
  try {
    const raw = await ai(Turn.system(S.world, S.mem), [...S.h.slice(-10), { role: "user", content: user }]);
    const a = Turn.readReply(raw, S.world);
    add("n", a.plan.narration);
    const before = { injury: S.g.injury, illness: S.g.illness, dog: S.g.dog?.state };
    const res = await play(a.plan);
    Story.mark(S, before, res); // this turn already had its AI call
    Story.remember(S, user, a, sumReq, a.plan.narration + Turn.outcome(res.events, S.g, S.world));
    if (S.g.over) finish();
  } catch (e) {
    S.choices = S.choices.length ? S.choices : [shown || t];
    add("err", "Error: " + e.message + ". Check your key, model and connection, then try again.")
  }
  busy = false; thinking = ""; ui()
}
function finish() {
  const g = S.g, text = Turn.endText(g, S.mode);
  if (g.escaped) { add("n", text); Sfx.play("win") } else add("err", text);
  showEnd()
}
// The end dialog (also shown again when a locked permadeath game is reloaded). A permadeath death offers a new castaway on the same island.
function showEnd() {
  const g = S.g, text = Turn.endText(g, S.mode), locked = Turn.isLocked(S);
  $("#endt").textContent = g.escaped ? "Rescued" : "You died";
  $("#endp").textContent = text + " You lasted " + Survival.dayNum(g.time) + " day" + (Survival.dayNum(g.time) > 1 ? "s" : "") + ".";
  $("#next").hidden = !locked;
  $("#end").showModal()
}

// ---- World: the map (view/map.js) and the playback of a plan (view/playback.js) ----
const map = MapView.create($("#map"), $("#work"), {
  onTap: e => mapTap(e), // a tap held back while the camera is manual (double-tap means follow again)
  onManual: m => { $("#follow").hidden = !m }
});
$("#follow").onclick = () => map.follow();
let cursor = null; // the tile picked with the arrow keys
const drawMap = () => map.draw(S.world.rows, player.scene() || Hud.scene(S.g, S.world), cursor, Survival.animals(S.world));
const player = Playback.create({
  instant: () => Turn.instantPlayback({ fast: /[?&]fast\b/.test(location.search), frames: typeof requestAnimationFrame == "function", hidden: document.hidden }),
  stageAt: Turn.stageAt, ease: Turn.ease, light: Survival.daylight, after: Hud.after,
  frame: (scene, ft, t, v) => { drawMap(); paintSky(ft); paintClock(t); paintMeters(v) },
  bubble: (step, p, pos) => map.bubble(S.world.rows, step, p, pos, Turn.stageAt),
  say: (lines, quick) => lines.forEach(([c, t]) => quick ? $("#log").append(mk([c, t])) : show(c, t)),
  recap: lines => { lines.forEach(([c, t]) => { toast(c, t); announce(t) }); if (lines.length) Sfx.play(Sfx.kindFor(...lines.at(-1))) },
  done: () => { paintClock(S.g.time); paintSky(S.g.time); paintMeters(Survival.vitals(S.g)); toEnd(); drawMap() }
});

const paintMeters = v => HudView.meters(Hud.meters(S.g, v));
const paintClock = t => HudView.clock(Hud.clock(t));
const paintSky = t => HudView.sky(Hud.sky(S.g, t), Object.keys(Survival.WEATHER));
// Redrawing replaces the hotbar and suggestion buttons: remember where keyboard focus was, and give it back once the turn is over.
let keep = null;
function holdFocus() {
  for (const sel of ["#inv", "#choices"]) { const n = [...$(sel).children].indexOf(document.activeElement); if (n >= 0) keep = [sel, n] }
  if (document.activeElement == $("#in")) keep = ["#in"];
}
function giveFocus() {
  if (!keep || busy) return;
  const [sel, n] = keep, a = document.activeElement; keep = null;
  if (a && a != document.body && !$(sel).contains(a)) return; // the player has moved on
  const all = n == null ? [$(sel)] : [...$(sel).children], e = all[Math.min(n || 0, all.length - 1)];
  (e && !e.disabled && e.offsetParent ? e : $("#map")).focus({ preventScroll: true })
}
function ui() {
  const g = S.g, w = S.world;
  holdFocus();
  document.body.classList.toggle("busy", busy);
  $("#loc").textContent = Hud.location(g, w);
  paintMeters(Survival.vitals(g)); paintClock(g.time);
  document.body.classList.toggle("fire", Survival.fireNear(g));
  HudView.badges(Hud.badges(g, w)); paintSky(g.time);
  Panels.closeMenu(false); drawHotbar(g);
  drawMap();
  $("#peek").textContent = Hud.peek(S.log, busy, thinking);
  $("#choices").replaceChildren(...((busy || g.over) ? [] : Intent.choices(Intent.suggest(g, w), S.choices)).map(c => { const b = document.createElement("button"); b.textContent = c; b.onclick = () => send(c); return b }),
    ...(Turn.isLocked(S) && !busy ? [Object.assign(document.createElement("button"), { textContent: "A new castaway", onclick: () => openChar(true, true) })] : []));
  dock();
  toEnd();
  document.querySelectorAll("#f input,#f button").forEach(b => b.disabled = busy || g.over);
  giveFocus();
  $("#st").textContent = Hud.status({ busy, thinking, locked: Turn.isLocked(S), over: g.over, permadeath: S.mode == "permadeath", via: R.via });
  persist()
}
function paint() { $("#log").replaceChildren(...S.log.map(mk)); toEnd() }
const OPEN = "[OPENING] I wake up on the shore.";
const OFFLINE = "You wake up on the shore of an unknown island. Type a command like fish or chop wood, or tap the map to walk. Add an AI key in settings (the gear) for the full story.";
function start() { if (S.log.length) return; if (ready() && storyMode() != "off") send(OPEN, "You wake up on the shore."); else { add("n", OFFLINE); ui() } }
function openCfg() { $("#prov").value = cfg.prov; $("#model").value = cfg.model || DEF[cfg.prov]; $("#key").value = cfg.key || ""; $("#url").value = cfg.url || Router.LOCAL_URL; showUrl(); $("#story-mode").value = storyMode(); $("#motion").value = cfg.motion == "on" ? "on" : "auto"; $("#pace").value = Turn.PACE[cfg.pace] ? cfg.pace : "normal"; $("#dlg").showModal() }

// Pack and craft panels (view/panels.js).
function drawHotbar(g) {
  Panels.hotbar(Hud.pack(g), { off: busy || g.over, onItem: openItemMenu, onCraft: openCraft, onSay: toggleSay });
}
function openItemMenu(from, item) {
  Panels.closeMenu(false);
  const m = Turn.itemMenu(item, S.g, S.world);
  if (m && !busy && !S.g.over) Panels.openMenu(from, Survival.ITEMS[item].icon, m, a => local(a.cmd, a.log));
}
function openCraft() {
  if (busy || S.g.over) return;
  Panels.craft(Craft.options(S.g), r => local(r.act, r.name.toLowerCase()));
}

// Journal: the goal plus the story memory, then the log. Text only, no extra LLM call.
function openJournal() {
  $("#qbody").replaceChildren(...Panels.blocks(Journal.journal(S)), ...(S.log.length ? [Object.assign(document.createElement("h3"), { textContent: "Log" }), ...S.log.map(mk)] : []));
  $("#qlog").showModal()
}
$("#qbtn").onclick = openJournal;
// One menu: journal, sound, settings. Any choice closes it.
$("#menu").onclick = () => $("#menu-dlg").showModal();
$("#menu-dlg").addEventListener("click", e => { if (e.target == e.currentTarget || e.target.closest("#mx,.sheet>button")) e.currentTarget.close() });
$("#qx").onclick = () => $("#qlog").close();
$("#qlog").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });

// Pull-up story sheet (phones): collapsed it is a slim bar (needs, last line, suggestions) and the world fills the screen; open shows the full story.
const isOpen = () => document.body.classList.contains("open");
// --dock = height of the collapsed bar, so the island is centred in the free space above it.
let lastDock = 0;
function dock() { if (isOpen()) return; const h = innerHeight - $("#sheet").getBoundingClientRect().top; if (h > 0 && h < innerHeight && Math.round(h) != lastDock) { lastDock = Math.round(h); document.documentElement.style.setProperty("--dock", lastDock + "px"); drawMap() } } // the map area changed size: redraw the camera
function setOpen(on) { document.body.classList.toggle("open", on); const b = $("#grab"); b.setAttribute("aria-expanded", String(on)); b.setAttribute("aria-label", on ? "Hide the story" : "Show the story"); if (on) toEnd(); else dock() }
$("#grab").onclick = $("#peek").onclick = () => setOpen(!isOpen());
addEventListener("resize", () => { dock(); drawMap() });
if (typeof ResizeObserver == "function") new ResizeObserver(dock).observe($("#sheet"));

// Tap a tile on the map to walk there. The canvas is drawn "contain" inside its padding, so map the tap back to canvas pixels first.
// Tap-to-act: a short plan from a tap, run by the engine like any local action (no AI call).
function tapPlan(steps, label) {
  if (busy || S.g.over) return;
  const plan = Survival.sanitizePlan({ steps }, S.world);
  if (plan.steps.length) run(plan, label)
}
// The free-text box is tucked away on phones: the say slot shows it.
function toggleSay() { const on = document.body.classList.toggle("say"); if (on) $("#in").focus(); dock() }
$("#work").addEventListener("click", e => { e.stopPropagation(); player.nextStage() });
$("#map").addEventListener("click", e => {
  if (map.consumeClick()) return; // a pan, pinch or held-back tap already dealt with this click
  mapTap(e);
});
// A tap on the world (a click while following, or the map's held-back tap while manual).
function mapTap(e) {
  if (isOpen()) return setOpen(false); // a tap on the world first closes the story
  if (player.running()) return player.skip();
  if (busy || S.g.over) return;
  const t = map.tileAt(S.world.rows, e);
  if (t) actTile(t);
}
// What tapping (or pressing Enter on) a tile does.
function actTile(t) {
  if (busy || S.g.over) return;
  const a = Tiles.action(S.g, S.world, t);
  if (!a) return;
  if (a.kind == "craft") openCraft(); else if (a.kind == "plan") tapPlan(a.steps, a.label); else local(a.cmd);
}
// Keyboard play: arrows move a cursor over the island (and bring the camera back to following it), Enter or space acts on that tile, Escape puts it away, + and - zoom, 0 follows again.
const describe = t => Tiles.describe(S.g, S.world, t);
$("#map").addEventListener("keydown", e => {
  const rows = S.world.rows, from = cursor || { i: S.g.x, j: S.g.y }, next = Iso.step(from, e.key, rows[0].length, rows.length);
  if (next) { cursor = next; map.follow(); announce(describe(next)) } // arrows mean the cursor: the camera follows it again
  else if (e.key == "Escape" && cursor) cursor = null;
  else if (e.key == "+" || e.key == "=") map.zoomStep(1);
  else if (e.key == "-" || e.key == "_") map.zoomStep(-1);
  else if (e.key == "0") map.follow();
  else if (e.key == "Enter" || e.key == " ") actTile(from);
  else return;
  e.preventDefault(); drawMap()
});
$("#map").addEventListener("blur", () => { if (cursor) { cursor = null; drawMap() } });
addEventListener("keydown", e => { if (e.key == "Escape" && !document.querySelector("dialog[open]")) player.skip() });
// Escape also closes the pulled-up story. Dialogs handle their own Escape.
addEventListener("keydown", e => { if (e.key == "Escape" && isOpen() && !document.querySelector("dialog[open]")) { setOpen(false); $("#grab").focus() } });
// Panels opened from the menu hand focus back to the menu button.
for (const id of ["#qlog", "#dlg", "#games"]) $(id).addEventListener("close", () => setTimeout(() => { if (document.activeElement == document.body) $("#menu").focus() }));
// Debug/smoke handle: the module scope is closed, so the smoke script reaches the game through here.
globalThis.PlcGame = { local, send, ui, paint, start, run, Turn, Survival, get state() { return S }, set state(v) { S = v } };

$("#cfg").onclick = openCfg;
$("#x").onclick = () => $("#dlg").close();
$("#dlg").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });
const showUrl = () => { $("#url-row").hidden = $("#prov").value != "local" };
$("#prov").onchange = e => { $("#model").value = DEF[e.target.value]; showUrl() };
$("#save").onclick = () => { cfg = { prov: $("#prov").value, model: $("#model").value.trim() || DEF[$("#prov").value], key: $("#key").value.trim(), url: Router.localBase($("#url").value), story: $("#story-mode").value, motion: $("#motion").value == "on" ? "on" : "auto", pace: $("#pace").value }; applyMotion(); try { LS.pclCfg = JSON.stringify(cfg) } catch { } R.reset(); $("#dlg").close(); start() };
function newGame() { openChar(true) }
// Character dialog (view/dialogs.js): creation for a new game, a read-only sheet for the running one.
// legacy = the next castaway after a permadeath death: same island, some time later, a new person.
function openChar(create, legacy) {
  if (!create) return Dialogs.sheet(Journal.sheet(S).map(p => [p.title, Panels.blocks(p.blocks)]));
  const c = Character.clean(null), d = Survival.dayNum(S.g.time);
  Dialogs.create({
    legacy, defaults: c, age: Character.AGE, stat: Character.STAT, stats: Character.STATS, backgrounds: Character.BACKGROUNDS, traits: Character.TRAITS, points: Character.POINTS, spent: Character.spent, gaps: Turn.GAPS,
    past: legacy ? "The island remembers " + (S.g.char.name || "the last castaway") + ", who lasted " + d + " day" + (d > 1 ? "s" : "") + " and " + (S.g.cause || "died") + ". Their camp is still out there."
      + (Survival.inheritedSkills(S.g).length ? " A quarter of their best know-how comes down to the next castaway: " + Survival.inheritedSkills(S.g).map(g => g.skill + " level " + g.level).join(", ") + " (capped, on top of the new background)." : "") : ""
  }, ({ who, permadeath, gap }) => {
    if (!legacy) { $("#char").close(); swap(Turn.fresh(newSeed(), who, { mode: permadeath ? "permadeath" : "normal" }), false); return false }
    const nxt = Turn.continueLegacy(S, who, Turn.rollGap(gap, S.world, S.g));
    if (nxt) { $("#char").close(); swap(nxt, false) }
    return false
  });
}
$("#chbtn").onclick = () => openChar(false);
$("#new").onclick = () => { if (confirm(S.name ? "Start a new game? " + S.name + " stays in your saved games." : S.mode == "permadeath" && !S.g.over ? "Start a new game? This permadeath castaway will be lost for good." : "Start a new game? Current progress will be lost.")) newGame() };
$("#again").onclick = newGame;
$("#next").onclick = () => { $("#end").close(); openChar(true, true) };
$("#endx").onclick = () => $("#end").close();
$("#f").onsubmit = e => { e.preventDefault(); const v = $("#in").value.trim(); if (v) { $("#in").value = ""; document.body.classList.remove("say"); send(v) } };
Sfx.setEnabled(LS.pclSnd !== "0");
Icons.mount(document);
const firstRun = !load("pclSurv");
paint(); ui(); start();
if (Turn.isLocked(S)) showEnd(); else if (firstRun && !player.instant()) openChar(true);
{ const b = $("#snd"), sync = () => { b.setAttribute("aria-pressed", String(Sfx.enabled())); b.classList.toggle("off", !Sfx.enabled()); b.replaceChildren(Icons.el("note"), " Sound " + (Sfx.enabled() ? "on" : "off")) }; sync(); b.onclick = () => { Sfx.setEnabled(!Sfx.enabled()); try { LS.pclSnd = Sfx.enabled() ? "1" : "0" } catch { } sync(); Sfx.play("good") } }
