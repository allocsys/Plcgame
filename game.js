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
  S = next; for (const d of document.querySelectorAll("dialog[open]")) d.close(); $("#toasts").replaceChildren(); paint(); ui(); start()
}
const note = t => { $("#gmsg").textContent = t };
function drawGames() {
  const btn = (t, f, label) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = f; if (label) b.setAttribute("aria-label", label); return b };
  $("#gname").value = S.name;
  $("#glist").replaceChildren(...slots().map(s => {
    const li = document.createElement("li"), t = document.createElement("span");
    t.textContent = s.name + " (day " + Survival.dayNum(s.g.time) + (s.g.over ? ", over" : "") + ")";
    li.append(t, btn("Load", () => swap(s, true), "Load " + s.name), btn("Delete", () => { if (confirm("Delete " + s.name + "?")) { writeSlots(slots().filter(x => x.name != s.name)); if (S.name == s.name) S.name = ""; persist(); drawGames() } }, "Delete " + s.name));
    return li
  }))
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

const toEnd = () => { const s = $("#story"); s.scrollTop = s.scrollHeight };
// A log line as a brief toast over the world (your own commands are skipped). The full history stays in the story and the journal.
function toast(c, t) {
  if (c == "you") return;
  const host = $("#toasts"), e = document.createElement("p"); e.className = "toast " + c; const body = document.createElement("span"); body.textContent = t; e.append(body); host.append(e); // the span is clamped, so padding never shows a cut-off line
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(() => e.remove(), Math.min(8000, 3200 + t.length * 25))
}
// Read a line out to screen readers. A burst of lines is kept together so none is cut off.
let said = [], sayT = 0;
function announce(t) {
  said.push(t); clearTimeout(sayT);
  sayT = setTimeout(() => { $("#sr").textContent = said.join(" "); said = [] }, 120)
}
function mk([c, t]) { const e = document.createElement("p"); e.className = c; e.textContent = t; return e }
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
  const before = scene(S.g), start = { t: S.g.time, v: Survival.vitals(S.g) }, snap = { inv: { ...S.g.inv }, hp: S.g.hp }, res = Survival.runPlan(S.g, S.world, plan);
  // The engine is done: save the outcome now (a reload mid-playback loses nothing), then play it back.
  for (const [c, x] of Turn.logLines(res.events)) record(c, x);
  persist();
  await playback(Turn.timeline(res.events, res.trail, start, S.world.seed, cfg.pace), before);
  effects(snap);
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
const storyMode = () => ["off", "key", "always"].includes(cfg.story) ? cfg.story : "key";
// Mark what has been seen and return the key moments of this turn.
function mark(before, res) {
  const m = Turn.moments(before, S.g, S.world, res.trail, S), found = Turn.finds(res.events);
  S.seen = m.seen; S.nightDay = m.nightDay;
  if (found.length) { m.list.push("finding the remains of an earlier castaway"); Memory.mergeMemory(S.mem, { facts: Turn.campFacts(found) }) }
  return m.list;
}
// Flavour after a local action: an AI call only for key moments (or always), a template line otherwise.
async function story(list, res) {
  const sumReq = S.h.length >= 20;
  if (ready() && storyMode() != "off" && (list.length || sumReq || storyMode() == "always")) {
    thinking = Turn.thinkingLine({ kind: "story", list }, S.g, S.world);
    ui();
    try {
      const user = Turn.storyMessage(S.g, S.world, list, sumReq);
      const a = Turn.readReply(await ai(Turn.system(S.world, S.mem), [...S.h.slice(-10), { role: "user", content: user }]), S.world);
      add("n", a.plan.narration);
      Memory.mergeMemory(S.mem, { ...a.update, summary: sumReq ? a.update.summary : "" });
      S.h.push({ role: "user", content: user.replace("\n[SUMMARIZE]", "") }, { role: "assistant", content: a.plan.narration });
      if (sumReq && a.update.summary) S.h = S.h.slice(-8);
      S.choices = a.choices;
      return;
    } catch (e) { add("err", "The story could not be fetched: " + e.message) }
  }
  add("n", Turn.narrate(res.events, S.g, S.world));
}
async function run(plan, label) {
  thinking = ""; closeItemMenu(false); busy = true; ui(); add("you", "> " + label);
  try {
    const before = { injury: S.g.injury, illness: S.g.illness };
    const res = await play(plan);
    S.h.push(...Turn.localHistory(label, res.events, S.g, S.world));
    if (S.h.length > Turn.MAX_HIST) S.h = S.h.slice(-40);
    S.choices = []; // the AI's story choices are stale once you have acted
    await story(mark(before, res), res);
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
  closeItemMenu(false); busy = true; ui(); add("you", "> " + (shown || t));
  const sumReq = S.h.length >= 20, user = Turn.userMessage(S.g, S.world, t, sumReq);
  try {
    const raw = await ai(Turn.system(S.world, S.mem), [...S.h.slice(-10), { role: "user", content: user }]);
    const a = Turn.readReply(raw, S.world);
    add("n", a.plan.narration);
    const before = { injury: S.g.injury, illness: S.g.illness };
    const res = await play(a.plan);
    mark(before, res); // this turn already had its AI call
    Memory.mergeMemory(S.mem, { ...a.update, summary: sumReq ? a.update.summary : "" });
    S.h.push({ role: "user", content: user.replace("\n[SUMMARIZE]", "") }, { role: "assistant", content: a.plan.narration + Turn.outcome(res.events, S.g, S.world) });
    if (sumReq && a.update.summary) S.h = S.h.slice(-8); else if (S.h.length > Turn.MAX_HIST) S.h = S.h.slice(-40);
    S.choices = S.g.over ? [] : a.choices;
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

// ---- Map: isometric view of the island (isoview.js paints the terrain, the player, fires and shelters) ----
let anim = null; // while the walk plays: the scene as it was before the plan, with the player between tiles
const scene = g => ({ player: { x: g.x, y: g.y }, shelters: g.shelters.map(p => p.split(",").map(Number)), remains: (g.camps || []).filter(c => c.found).map(c => [c.x, c.y]), fires: g.fires.filter(f => f.until > g.time).map(f => ({ x: f.x, y: f.y })), dark: 1 - Survival.daylight(g.time) });
// Camera: the canvas is sized to the free space on screen (the map element minus its padding), the picture is zoomed in and follows the player
// (smoothly while walking), and stops at the map edges. `cam` is the last frame in canvas pixels; taps map back through it.
let cam = null, cursor = null; // cursor: the tile picked with the arrow keys
const pads = (cs, a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
function drawMap() {
  const c = $("#map"), rows = S.world.rows, w = rows[0].length, h = rows.length, s = anim || scene(S.g);
  const v = Iso.view(w, h, { lift: 34 }), cs = getComputedStyle(c), dpr = Math.min(2, typeof devicePixelRatio == "number" && devicePixelRatio > 0 ? devicePixelRatio : 1);
  const cw = c.clientWidth - pads(cs, "paddingLeft", "paddingRight"), ch = c.clientHeight - pads(cs, "paddingTop", "paddingBottom");
  const live = cw > 0 && ch > 0; // no layout yet (hidden or headless): draw the whole map instead
  const bw = live ? Math.round(cw * dpr) : v.width, bh = live ? Math.round(ch * dpr) : v.height;
  const zoom = live ? Iso.zoomFor(cw, ch, v.width, v.height) * dpr : 1, f = Iso.toScreen(v, s.player.x + .5, s.player.y + .5);
  const at = cursor ? Iso.toScreen(v, cursor.i + .5, cursor.j + .5) : f; // the camera follows the keyboard cursor while there is one
  cam = Iso.frame(v.width, v.height, bw, bh, zoom, { x: at.x, y: at.y - 8 });
  c.width = bw; c.height = bh;
  const x = c.getContext("2d"); if (!x) return;
  x.setTransform(cam.zoom, 0, 0, cam.zoom, cam.tx, cam.ty);
  IsoView.drawScene(x, v, rows, { ...s, cursor, animals: Survival.animals(S.world) });
}
// Play a plan back: walks along the trail, work with a progress bubble, the clock and needs moving, log lines as they happen.
// Purely visual: the engine has already run the plan. A tap on the world or Escape skips to the end; ?fast and reduced motion skip it all.
let skip = null; // set while a playback runs
const instant = () => Turn.instantPlayback({ fast: /[?&]fast\b/.test(location.search), frames: typeof requestAnimationFrame == "function", hidden: document.hidden });
let nextStage = null; // set while a work step shows: jumps the bubble to its next stage
function bubble(step, p, pos) {
  const b = $("#work");
  b.hidden = !step;
  if (!step) return;
  // One segment per stage of the job (steps.js); the bubble says which one is under way and each segment fills as it goes.
  const st = step.stages || [{ label: step.label, a: 0, b: 1 }], bar = b.lastElementChild;
  if (b._step !== step) { b._step = step; bar.replaceChildren(...st.map(g => { const i = document.createElement("i"), f = document.createElement("b"); i.style.flexGrow = Math.round((g.b - g.a) * 100); i.append(f); return i })) }
  const at = Turn.stageAt(st, p);
  if (b._at !== at || b._step !== b._shown) { b._at = at; b._shown = step; b.firstElementChild.textContent = st[at].label; b.setAttribute("aria-label", st[at].label + (st.length > 1 ? ". Tap for the next step" : "")) }
  st.forEach((g, i) => { bar.children[i].firstElementChild.style.width = Math.round(Math.max(0, Math.min(1, (p - g.a) / (g.b - g.a || 1))) * 100) + "%" });
  if (!cam) return;
  const c = $("#map"), cs = getComputedStyle(c), rows = S.world.rows, q = Iso.toScreen(Iso.view(rows[0].length, rows.length, { lift: 34 }), pos.x + .5, pos.y + .5), k = (c.clientWidth - pads(cs, "paddingLeft", "paddingRight")) / c.width || 1;
  b.style.left = (parseFloat(cs.paddingLeft) || 0) + (q.x * cam.zoom + cam.tx) * k + "px";
  b.style.top = (parseFloat(cs.paddingTop) || 0) + ((q.y - 34) * cam.zoom + cam.ty) * k + "px";
}
async function playback(steps, before) {
  let quick = instant(), end = null;
  const sc = { ...before, fires: [...before.fires], shelters: [...before.shelters] };
  skip = () => { quick = true; end && end() };
  document.body.classList.add("playing");
  const run = step => new Promise(done => {
    if (quick) return done();
    const t0 = performance.now(), cap = setTimeout(() => end(), step.ms + 1500);
    let id = 0, offset = 0, last = 0;
    end = () => { clearTimeout(cap); cancelAnimationFrame(id); end = null; nextStage = null; done() };
    // A tap on the bubble skips the rest of this stage: the bar jumps to where the next one starts.
    if (step.kind == "work" && step.stages) nextStage = () => { const g = step.stages[Turn.stageAt(step.stages, last)]; offset += (g.b - last) * step.ms + 2 };
    const frame = now => {
      const p = last = Math.max(0, Math.min(1, (now - t0 + offset) / step.ms)), t = Math.floor(step.t0 + (step.t1 - step.t0) * p), v = {};
      for (const k in step.v1) v[k] = Math.round(step.v0[k] + (step.v1[k] - step.v0[k]) * p);
      if (step.kind == "walk") sc.player = Iso.along(step.trail, Turn.ease(p) * (step.trail.length - 1));
      const ft = step.t0 + (step.t1 - step.t0) * p; // fractional, so the light fades smoothly
      anim = { ...sc, dark: 1 - Survival.daylight(ft) }; drawMap(); paintSky(ft);
      paintClock(t); paintMeters(v);
      bubble(step.kind == "work" ? step : null, p, sc.player);
      if (p < 1) id = requestAnimationFrame(frame); else end()
    };
    id = requestAnimationFrame(frame);
  });
  try {
    for (const step of steps) {
      if (step.kind == "say") { if (quick) step.lines.forEach(([c, t]) => $("#log").append(mk([c, t]))); else step.lines.forEach(([c, t]) => show(c, t)); continue }
      await run(step);
      if (step.kind == "walk") { const [x, y] = step.trail.at(-1); sc.player = { x, y } }
      else if (step.ok && (step.act == "fire" || step.act == "signal")) sc.fires.push({ ...sc.player });
      else if (step.ok && step.act == "shelter") sc.shelters.push([sc.player.x, sc.player.y]);
    }
    // Skipped or instant: still give the last word as a toast and to screen readers.
    if (quick) { const last = steps.filter(s => s.kind == "say").flatMap(s => s.lines).slice(-3); last.forEach(([c, t]) => { toast(c, t); announce(t) }); if (last.length) Sfx.play(Sfx.kindFor(...last.at(-1))) }
  } finally {
    skip = null; anim = null; bubble(null); document.body.classList.remove("playing");
    paintClock(S.g.time); paintSky(S.g.time); paintMeters(Survival.vitals(S.g)); toEnd(); drawMap()
  }
}

// Feedback over the world: floating "+3 items" and health popups, and a red flash when hurt. Purely visual.
function effects(snap) {
  const g = S.g, host = $("#fx"), pops = [];
  for (const [k, icon] of ITEMS) { const d = g.inv[k] - snap.inv[k]; if (d) pops.push([(d > 0 ? "+" : "\u2212") + Math.abs(d), d < 0, icon]) }
  if (g.hp != snap.hp) pops.push([(g.hp > snap.hp ? "+" : "\u2212") + Math.abs(g.hp - snap.hp), g.hp < snap.hp, "heart"]);
  if (g.hp < snap.hp) { document.body.classList.add("hurt"); setTimeout(() => document.body.classList.remove("hurt"), 700) }
  pops.slice(0, 5).forEach(([t, bad, ic], n) => {
    const e = document.createElement("span"); e.className = "pop" + (bad ? " bad" : ""); e.textContent = t + " "; e.append(Icons.el(ic)); e.style.animationDelay = n * 200 + "ms"; host.append(e);
    setTimeout(() => e.remove(), 2400 + n * 200)
  })
}

const NEEDS = [["hunger", "food", "Hunger"], ["thirst", "drop", "Thirst"], ["warmth", "flame", "Warmth"], ["energy", "bolt", "Energy"]];
const LEVELS = ["", "mild", "bad", "severe"];
function chip(text, cls) { const e = document.createElement("span"); e.className = "chip" + (cls ? " " + cls : ""); e.textContent = text; return e }
function badge(icon, text, cls) { const e = document.createElement("span"); e.className = "badge" + (cls ? " " + cls : ""); e.append(Icons.el(icon), " " + text); return e }
// One HUD meter: an icon over a fill; red and pulsing while low.
function meter(icon, name, pct, text, low) {
  const e = document.createElement("span"), u = document.createElement("u"), b = document.createElement("b");
  e.className = "vm" + (low ? " low" : ""); e.title = name + ": " + text; e.setAttribute("role", "img"); e.setAttribute("aria-label", name + " " + text);
  u.style.width = Math.max(0, Math.min(100, pct)) + "%"; b.append(Icons.el(icon)); e.append(u, b); return e
}
// Meters and clock are redrawn only when what they show has changed (playback calls these every frame).
let shownMeters = "", shownClock = null;
function paintMeters(v) {
  const key = JSON.stringify([v, S.g.max]);
  if (key == shownMeters) return;
  shownMeters = key;
  $("#meters").replaceChildren(meter("heart", "Health", v.hp / S.g.max * 100, v.hp + "/" + S.g.max, v.hp / S.g.max <= .3),
    ...NEEDS.map(([k, icon, name]) => { const n = Math.round(v[k]); return meter(icon, name, n, Survival.needLabel(n), n < Survival.LOW) }));
}
function paintClock(t) {
  if (t === shownClock) return;
  shownClock = t;
  const night = Survival.isNight(t), clock = $("#clock");
  clock.replaceChildren(Icons.el(night ? "moon" : "sun"), " Day " + Survival.dayNum(t) + " \u00B7 " + String((t || 0) % Survival.DAY_LEN).padStart(2, "0") + ":00"); clock.classList.toggle("night", night);
  document.body.classList.toggle("night", night);
}
// The sky over the world: how dark it is (a CSS variable, so it fades) and the weather overlay and badge at time t.
let shownSky = "";
function paintSky(t) {
  document.body.style.setProperty("--dark", (1 - Survival.daylight(t)).toFixed(2));
  const wk = Survival.weatherAt(S.g.wseed, Math.floor(t)).code;
  if (wk === shownSky) return;
  shownSky = wk;
  for (const k of Object.keys(Survival.WEATHER)) document.body.classList.toggle("wx-" + k, k == wk);
  const old = $("#badges .sky"), next = wk != "clear" ? badge(Survival.WEATHER[wk].icon, Survival.WEATHER[wk].name, "sky") : null;
  if (old) next ? old.replaceWith(next) : old.remove(); else if (next) $("#badges").prepend(next);
}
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
  $("#loc").textContent = Survival.TERRAIN[Survival.tile(w, g.x, g.y)].name.replace(/^./, c => c.toUpperCase()) + " (" + g.x + "," + g.y + ")";
  paintMeters(Survival.vitals(g)); paintClock(g.time);
  document.body.classList.toggle("fire", Survival.fireNear(g));
  $("#badges").replaceChildren(...(Survival.fireNear(g) ? [badge("flame", "fire")] : []), ...(Survival.sheltered(g) ? [badge("tent", "shelter")] : []), ...(g.spear ? [badge("tools", "spear")] : []),
    ...(g.wet >= 25 ? [badge("drop", Survival.wetLabel(g.wet), "bad")] : []), ...(Survival.overheating(g) ? [badge("sun", "overheating", "bad")] : []), ...(Survival.stiff(g) ? [badge("bed", "stiff", "bad")] : []), ...(Survival.bedHere(g) ? [badge("bed", "bed")] : []),
    ...Survival.SLOTS.filter(k => g.worn[k]).map(k => badge("shirt", Survival.GARMENTS[g.worn[k]].name)),
    ...Conditions.labels(g).map(l => badge("sick", l, "bad")), ...(g.injury ? [badge("bandage", "injury: " + LEVELS[g.injury], "bad")] : []), ...(g.illness ? [badge("sick", "ill: " + LEVELS[g.illness], "bad")] : []),
    ...(g.signalDays.length ? [badge("signal", g.signalDays.length + "/" + Survival.ESCAPE_SIGNALS)] : []));
  shownSky = ""; paintSky(g.time);
  closeItemMenu(false); drawHotbar(g);
  drawMap();
  const last = [...S.log].reverse().find(([c]) => c != "you" && !c.startsWith("dice"));
  $("#peek").textContent = busy && thinking ? thinking + "\u2026" : last ? last[1] : "";
  $("#choices").replaceChildren(...((busy || g.over) ? [] : Intent.choices(Intent.suggest(g, w), S.choices)).map(c => { const b = document.createElement("button"); b.textContent = c; b.onclick = () => send(c); return b }),
    ...(Turn.isLocked(S) && !busy ? [Object.assign(document.createElement("button"), { textContent: "A new castaway", onclick: () => openChar(true, true) })] : []));
  dock();
  toEnd();
  document.querySelectorAll("#f input,#f button").forEach(b => b.disabled = busy || g.over);
  giveFocus();
  $("#st").textContent = busy ? "\u2726 " + (thinking || "The island stirs") : Turn.isLocked(S) ? "Permadeath: this castaway is gone for good. Begin again as a new castaway." : g.over ? "Game over. Open settings to start a new game." : (S.mode == "permadeath" ? "Permadeath" + (R.via ? " \u00b7 via " + R.via : "") : R.via ? "via " + R.via : "");
  persist()
}
function paint() { $("#log").replaceChildren(...S.log.map(mk)); toEnd() }
const OPEN = "[OPENING] I wake up on the shore.";
const OFFLINE = "You wake up on the shore of an unknown island. Type a command like fish or chop wood, or tap the map to walk. Add an AI key in settings (the gear) for the full story.";
function start() { if (S.log.length) return; if (ready() && storyMode() != "off") send(OPEN, "You wake up on the shore."); else { add("n", OFFLINE); ui() } }
function openCfg() { $("#prov").value = cfg.prov; $("#model").value = cfg.model || DEF[cfg.prov]; $("#key").value = cfg.key || ""; $("#url").value = cfg.url || Router.LOCAL_URL; showUrl(); $("#story-mode").value = storyMode(); $("#motion").value = cfg.motion == "on" ? "on" : "auto"; $("#pace").value = Turn.PACE[cfg.pace] ? cfg.pace : "normal"; $("#dlg").showModal() }

// Hotbar: one slot per pack item (count badge, greyed when empty) plus a craft slot. Tapping an item opens its menu (openItemMenu).
const ITEMS = Object.entries(Survival.ITEMS).map(([k, it]) => [k, it.icon, it.name]);
function slot(icon, name, n, off, tap, menu) { // a pack slot with n = 0 is greyed but still opens its menu, to gather more
  const e = document.createElement("button"), b = document.createElement("b"); e.type = "button"; e.className = "slot"; b.append(Icons.el(icon)); e.append(b);
  if (n === 0) e.classList.add("empty");
  e.title = name; e.setAttribute("aria-label", n == null ? name : name + ": " + n); e.disabled = off; e.onclick = tap;
  if (menu) e.setAttribute("aria-haspopup", "menu");
  if (n) { const i = document.createElement("i"); i.textContent = n; e.append(i) }
  return e
}
function drawHotbar(g) {
  const off = busy || g.over;
  $("#inv").replaceChildren(...ITEMS.map(([k, icon, name]) => slot(icon, name, g.inv[k], off, e => menuSlot == e.currentTarget ? closeItemMenu(true) : openItemMenu(e.currentTarget, k), true)), slot("tools", "Make and use", null, off, openCraft), (() => { const s = slot("chat", "Say something", null, off, toggleSay); s.classList.add("say"); return s })());
}
// Item menu: tapping a pack item opens a bubble above it with what you can do (use, cook, check) instead of acting at once.
let menuSlot = null;
function closeItemMenu(refocus) {
  const m = $("#itemmenu"), s = menuSlot; menuSlot = null;
  if (m.hidden) return;
  m.hidden = true; m.replaceChildren();
  if (s) { s.setAttribute("aria-expanded", "false"); if (refocus && s.isConnected && !s.disabled) s.focus({ preventScroll: true }) }
}
function openItemMenu(from, item) {
  closeItemMenu(false);
  const g = S.g, m = Turn.itemMenu(item, g, S.world), pop = $("#itemmenu");
  if (!m || busy || g.over) return;
  const h = document.createElement("h4"), cnt = document.createElement("span"), info = document.createElement("p"), btn = (cls, ...kids) => { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem"); if (cls) b.className = cls; b.append(...kids); return b };
  cnt.textContent = "\u00D7" + m.count; h.append(Icons.el(ITEMS.find(i => i[0] == item)[1]), m.title, cnt);
  info.textContent = m.info; info.hidden = true; info.setAttribute("role", "note");
  const acts = m.actions.map(a => {
    const hint = document.createElement("small"), b = btn("", a.label, document.createElement("br"), hint);
    hint.textContent = a.why || a.hint; if (a.why) hint.className = "why";
    b.disabled = !!a.why;
    b.onclick = () => { closeItemMenu(false); local(a.cmd, a.log) };
    return b
  });
  const chk = btn("chk", "Check"); chk.setAttribute("aria-expanded", "false");
  chk.onclick = () => { info.hidden = !info.hidden; chk.setAttribute("aria-expanded", String(!info.hidden)); chk.textContent = info.hidden ? "Check" : "Hide details"; place() };
  pop.replaceChildren(h, info, ...acts, chk); pop.hidden = false; menuSlot = from; from.setAttribute("aria-expanded", "true");
  // Sit above the slot, kept on screen, with the tail pointing at it.
  function place() {
    const r = from.getBoundingClientRect(), w = pop.offsetWidth, left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    pop.style.left = left + "px"; pop.style.bottom = Math.max(8, innerHeight - r.top + 10) + "px"; pop.style.setProperty("--ax", Math.round(r.left + r.width / 2 - left) + "px")
  }
  place();
  (acts.find(b => !b.disabled) || chk).focus({ preventScroll: true })
}
// Any tap outside the menu, Escape, or a resize puts it away.
document.addEventListener("pointerdown", e => { if (menuSlot && !e.target.closest("#itemmenu") && !menuSlot.contains(e.target)) closeItemMenu(false) }, true);
$("#itemmenu").addEventListener("keydown", e => {
  if (e.key == "Escape") { e.preventDefault(); e.stopPropagation(); closeItemMenu(true) }
  else if (e.key == "ArrowDown" || e.key == "ArrowUp") {
    const all = [...$("#itemmenu").querySelectorAll("button:not(:disabled)")], i = all.indexOf(document.activeElement);
    if (all.length) { e.preventDefault(); all[(i + (e.key == "ArrowDown" ? 1 : -1) + all.length) % all.length].focus() }
  }
});
addEventListener("resize", () => closeItemMenu(false));
// Craft panel: what the pack can make or do right now. Walking to the rocks or a fire is the engine's job.
const WD = Survival.WOOD, RECIPES = [
  { act: "fire", icon: "flame", name: "Campfire", cost: WD.fire + " wood", ok: g => g.inv.wood >= WD.fire },
  { act: "shelter", icon: "tent", name: "Shelter", cost: WD.shelter + " wood, built on this tile", ok: g => g.inv.wood >= WD.shelter },
  { act: "signal", icon: "signal", name: "Signal fire", cost: WD.signal + " wood, at the rocks, once a day", ok: g => g.inv.wood >= WD.signal && !g.signalDays.includes(Survival.dayNum(g.time)) },
  { act: "cook", icon: "pot", name: "Cook", cost: "raw fish or meat, at a fire", ok: g => Survival.raw(g) > 0 },
  { act: "bed", icon: "bed", name: "Bed of leaves", cost: Survival.BED.leaves + " leaves, better rest on open ground", ok: g => g.inv.leaves >= Survival.BED.leaves && !Survival.sheltered(g) && !Survival.bedHere(g) },
  ...Object.entries(Survival.GARMENTS).filter(([, d]) => d.make).map(([k, d]) => ({ act: { act: "make", item: k }, icon: "shirt", name: d.name.replace(/^./, c => c.toUpperCase()), cost: Object.entries(d.make).map(([m, n]) => n + " " + m).join(", "), ok: g => Object.entries(d.make).every(([m, n]) => g.inv[m] >= n) && g.worn[d.slot] != k && !(g.gear || []).includes(k) })),
  { act: "treat", icon: "herb", name: "Treat wounds", cost: "1 herb, when injured or ill", ok: g => g.inv.herbs > 0 && (g.injury > 0 || g.illness > 0) }
];
function openCraft() {
  if (busy || S.g.over) return;
  // Clothes you carry can be put on and worn ones taken off, so these entries depend on the pack.
  const G = Survival.GARMENTS, dress = [...(S.g.gear || []).map(k => ({ act: { act: "wear", item: k }, icon: "shirt", name: "Wear " + G[k].name, cost: "in your pack", ok: () => true })),
    ...Survival.SLOTS.filter(k => S.g.worn[k]).map(k => ({ act: { act: "strip", item: k }, icon: "shirt", name: "Take off " + G[S.g.worn[k]].name, cost: "it goes into your pack", ok: () => true }))];
  $("#recipes").replaceChildren(...[...RECIPES, ...dress].map(r => {
    const e = document.createElement("button"), i = document.createElement("b"), t = document.createElement("span"), c = document.createElement("small");
    e.type = "button"; e.className = "rcp"; e.disabled = !r.ok(S.g); i.append(Icons.el(r.icon)); t.textContent = r.name; c.textContent = r.cost; c.style.display = "block"; t.append(c); e.append(i, t);
    e.onclick = () => { $("#craft").close(); local(r.act, r.name.toLowerCase()) };
    return e
  }));
  $("#craft").showModal()
}
$("#cx").onclick = () => $("#craft").close();
$("#craft").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });

// Journal: the goal plus the story memory (tale, people, leads, summary). Text only (textContent), no extra LLM call.
function openJournal() {
  const m = Memory.cleanMemory(S.mem), out = [], el = (t, x, c) => { const e = document.createElement(t); e.textContent = x; if (c) e.className = c; return e },
    ul = a => { const e = document.createElement("ul"); e.append(...a.map(t => el("li", t))); return e };
  out.push(el("h3", "Goal"), el("p", "Survive as long as you can. If you want off the island, light a signal fire on the rocks on " + Survival.ESCAPE_SIGNALS + " different days (" + S.g.signalDays.length + " so far)."));
  if (S.g.over) out.push(el("p", Turn.endText(S.g), S.g.escaped ? "qdone" : "qfail"));
  if (m.bible) out.push(el("h3", "The tale"), el("p", m.bible));
  if (m.npcs.length) out.push(el("h3", "People"), ul(m.npcs.map(n => n.name + (n.note ? ": " + n.note : ""))));
  if (m.facts.length) out.push(el("h3", "Leads"), ul(m.facts));
  if (m.summary) out.push(el("h3", "So far"), el("p", m.summary));
  if (!m.bible && !m.npcs.length && !m.facts.length && !m.summary) out.push(el("p", "Nothing noted yet. Play on and the story will fill this in.", "qempty"));
  if (S.log.length) out.push(el("h3", "Log"), ...S.log.map(mk));
  $("#qbody").replaceChildren(...out); $("#qlog").showModal()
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
$("#work").addEventListener("click", e => { e.stopPropagation(); if (nextStage) nextStage() });
$("#map").addEventListener("click", e => {
  if (isOpen()) return setOpen(false); // a tap on the world first closes the story
  if (skip) return skip();
  if (busy || S.g.over) return;
  const c = $("#map"), r = c.getBoundingClientRect(), cs = getComputedStyle(c), pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0;
  const cw = r.width - pl - (parseFloat(cs.paddingRight) || 0), ch = r.height - pt - (parseFloat(cs.paddingBottom) || 0);
  if (!c.width || !c.height || cw <= 0 || ch <= 0 || !cam) return;
  const k = Math.min(cw / c.width, ch / c.height), ox = pl + (cw - c.width * k) / 2, oy = pt + (ch - c.height * k) / 2;
  const wp = Iso.toWorld(cam, (e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k); // canvas pixel -> world pixel through the camera
  const rows = S.world.rows, t = Iso.pick(Iso.view(rows[0].length, rows.length, { lift: 34 }), rows[0].length, rows.length, wp.x, wp.y);
  if (t) actTile(t);
});
// What tapping (or pressing Enter on) a tile does.
function actTile(t) {
  if (busy || S.g.over) return;
  if (t.i == S.g.x && t.j == S.g.y) return openCraft(); // tap yourself: make and use
  const code = Survival.tile(S.world, t.i, t.j), go = (x, y) => ({ act: "goto", x, y });
  if (code == "W") { // tap water: walk to the nearest shore tile beside it and drink
    const d = ([a, b]) => Math.abs(a - S.g.x) + Math.abs(b - S.g.y), shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [t.i + a, t.j + b]).filter(([a, b]) => Survival.walkable(S.world, a, b)).sort((p, q) => d(p) - d(q))[0];
    if (shore) tapPlan([go(shore[0], shore[1]), { act: "drink" }], "drink");
  } else if (!Survival.walkable(S.world, t.i, t.j)) return;
  else if (code == "F") tapPlan([go(t.i, t.j), { act: "chop" }], "chop wood"); // tap a tree: walk there and chop
  else local(go(t.i, t.j));
}
// Keyboard play: arrows move a cursor over the island, Enter or space acts on that tile, Escape puts it away.
function describe({ i, j }) {
  const here = i == S.g.x && j == S.g.y, a = Survival.animals(S.world).find(a => a.x == i && a.y == j);
  return Survival.TERRAIN[Survival.tile(S.world, i, j)].name + (a ? ", " + a.kind : "") + (here ? ", you are here. Enter to make and use" : "") + ", " + i + "," + j
}
$("#map").addEventListener("keydown", e => {
  const rows = S.world.rows, from = cursor || { i: S.g.x, j: S.g.y }, next = Iso.step(from, e.key, rows[0].length, rows.length);
  if (next) { cursor = next; announce(describe(next)) }
  else if (e.key == "Escape" && cursor) cursor = null;
  else if (e.key == "Enter" || e.key == " ") actTile(from);
  else return;
  e.preventDefault(); drawMap()
});
$("#map").addEventListener("blur", () => { if (cursor) { cursor = null; drawMap() } });
addEventListener("keydown", e => { if (e.key == "Escape" && skip && !document.querySelector("dialog[open]")) skip() });
// Escape also closes the pulled-up story. Dialogs handle their own Escape.
addEventListener("keydown", e => { if (e.key == "Escape" && isOpen() && !document.querySelector("dialog[open]")) { setOpen(false); $("#grab").focus() } });
// Panels opened from the menu hand focus back to the menu button.
for (const id of ["#qlog", "#dlg", "#games"]) $(id).addEventListener("close", () => setTimeout(() => { if (document.activeElement == document.body) $("#menu").focus() }));
globalThis.PlcGame = { local, send };

$("#cfg").onclick = openCfg;
$("#x").onclick = () => $("#dlg").close();
$("#dlg").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });
const showUrl = () => { $("#url-row").hidden = $("#prov").value != "local" };
$("#prov").onchange = e => { $("#model").value = DEF[e.target.value]; showUrl() };
$("#save").onclick = () => { cfg = { prov: $("#prov").value, model: $("#model").value.trim() || DEF[$("#prov").value], key: $("#key").value.trim(), url: Router.localBase($("#url").value), story: $("#story-mode").value, motion: $("#motion").value == "on" ? "on" : "auto", pace: $("#pace").value }; applyMotion(); try { LS.pclCfg = JSON.stringify(cfg) } catch { } R.reset(); $("#dlg").close(); start() };
function newGame() { openChar(true) }
// Character dialog: creation for a new game, a read-only sheet for the running one.
function charSheet(c) {
  const B = Character.BACKGROUNDS[c.bg], el = (t, x) => { const e = document.createElement(t); e.textContent = x; return e };
  const found = (S.g.camps || []).filter(k => k.found);
  return [el("h3", (c.name || "The castaway") + ", " + c.age), el("p", B.name + ". " + B.info), el("p", "Intelligence " + c.int + "/5"),
    ...(S.mode == "permadeath" ? [el("p", "Permadeath: one life. If he dies, he is gone for good.")] : []),
    ...(S.legacy.length ? [el("h3", "Before you"), ...S.legacy.map(r => el("p", (r.name || "A castaway") + ", " + Character.BACKGROUNDS[r.bg].name.toLowerCase() + ", lasted " + r.days + " day" + (r.days > 1 ? "s" : "") + " and " + r.cause + "."))] : []),
    ...(found.length ? [el("h3", "Remains found"), ...found.map(k => el("p", k.who + "'s camp at " + k.x + "," + k.y))] : []),
    ...c.traits.map(k => { const t = Character.TRAITS[k]; return el("p", t.name + ": " + [t.up, t.down].filter(Boolean).join("; ")) }),
    el("h3", "Skills"), ...Character.SKILLS.map(k => { const xp = S.g.xp[k], n = Character.levelOf(xp); return el("p", k[0].toUpperCase() + k.slice(1) + " " + n + (n < Character.MAX_LEVEL ? " (" + Math.floor((xp - Character.xpFor(n)) / (Character.xpFor(n + 1) - Character.xpFor(n)) * 100) + "% to " + (n + 1) + ")" : "")) }),
    el("h3", "Clothing"), ...[...Survival.SLOTS.map(k => [k, S.g.worn[k]]), ...(S.g.gear || []).map(n => ["pack", n])].map(([k, n]) => el("p", k[0].toUpperCase() + k.slice(1) + ": " + (n ? Survival.GARMENTS[n].name + " (" + Math.round(Survival.GARMENTS[n].warm * 100) + "% warmer, sheds " + Math.round(Survival.GARMENTS[n].rain * 100) + "% of rain)" : "nothing"))), el("p", "You are " + Survival.wetLabel(S.g.wet) + "."),
    el("h3", "Condition"), ...Conditions.report(S.g).map(r => el("p", r.key[0].toUpperCase() + r.key.slice(1) + ": " + (r.now ? r.now + " (" + r.nowWhy + ")" : "fine") + ". Debt " + r.debt + "/100" + (r.long ? ", " + r.long + " (" + r.longWhy + ")" : "") + ".")),
    el("h3", "Knows"), ...Object.keys(Character.TOPICS).filter(k => Character.knows(S.g.char, S.g.xp, S.g.lessons, k)).map(k => el("p", Character.TOPICS[k])),
    ...(Object.keys(Character.TOPICS).some(k => Character.knows(S.g.char, S.g.xp, S.g.lessons, k)) ? [] : [el("p", "Nothing in particular yet. Mistakes teach.")])];
}
// legacy = the next castaway after a permadeath death: same island, some time later, a new person.
function openChar(create, legacy) {
  const body = $("#chbody"), go = $("#chgo");
  $("#chart").textContent = legacy ? "A new castaway" : create ? "Your castaway" : "Character";
  go.hidden = !create; go.textContent = legacy ? "Wash ashore" : "Start";
  if (!create) { body.replaceChildren(...charSheet(S.g.char)); return $("#char").showModal() }
  const c = Character.clean(null), field = (label, e) => { const l = document.createElement("label"); l.append(label, e); return l };
  const input = (type, props) => Object.assign(document.createElement("input"), { type }, props);
  const name = input("text", { maxLength: 30, placeholder: "Name" }), age = input("number", { min: Character.AGE.min, max: Character.AGE.max, value: c.age }), int = input("range", { min: Character.INT.min, max: Character.INT.max, value: c.int });
  const bg = document.createElement("select"), info = document.createElement("small"), pts = document.createElement("p"), il = document.createElement("span");
  bg.append(...Object.entries(Character.BACKGROUNDS).map(([k, b]) => new Option(b.name, k)));
  pts.className = "pts";
  const boxes = Object.entries(Character.TRAITS).map(([k, t]) => {
    const l = document.createElement("label"), b = input("checkbox", { value: k }), s = document.createElement("span"), d = document.createElement("small");
    l.className = "trait"; s.textContent = t.name + " (" + (t.cost > 0 ? t.cost + " points" : t.cost < 0 ? "gives " + -t.cost : "free") + ")"; d.textContent = t.up ? "+ " + t.up + " / \u2212 " + t.down : "\u2212 " + t.down; s.append(d); l.append(b, s); return l
  });
  const read = () => ({ name: name.value, age: +age.value, int: +int.value, bg: bg.value, traits: boxes.map(l => l.firstChild).filter(b => b.checked).map(b => b.value) });
  const sync = () => {
    const r = read(), left = Character.POINTS - Character.spent(r);
    pts.textContent = "Points left: " + left; go.disabled = left < 0; il.textContent = "Intelligence " + r.int + "/5 (smarter learns faster)"; info.textContent = Character.BACKGROUNDS[r.bg].info
  };
  // Permadeath is chosen only when a game starts. A next castaway is always permadeath, and picks how long the island waited.
  const perm = input("checkbox", {}), permLabel = document.createElement("label"), permText = document.createElement("span"), permNote = document.createElement("small");
  permLabel.className = "trait"; permText.textContent = "Permadeath"; permNote.textContent = "One life: if he dies, he is gone for good (no reload, no named saves). A new castaway can wash up on the same island later and may find his camp.";
  permText.append(permNote); permLabel.append(perm, permText);
  const gap = document.createElement("select"), past = document.createElement("p");
  gap.append(...Object.entries(Turn.GAPS).map(([k, g]) => new Option(g[2].replace(" later", ""), k))); gap.value = "weeks";
  past.textContent = "The island remembers " + (S.g.char.name || "the last castaway") + ", who lasted " + Survival.dayNum(S.g.time) + " day" + (Survival.dayNum(S.g.time) > 1 ? "s" : "") + " and " + (S.g.cause || "died") + ". Their camp is still out there.";
  body.replaceChildren(...(legacy ? [past] : []), field("Name", name), field("Age", age), field("Background", bg), info, field(il, int), pts, ...boxes, ...(legacy ? [field("Time has passed", gap)] : [permLabel]));
  body.oninput = body.onchange = sync; sync();
  go.onclick = () => {
    if (!legacy) { $("#char").close(); return swap(Turn.fresh(newSeed(), read(), { mode: perm.checked ? "permadeath" : "normal" }), false) }
    const nxt = Turn.continueLegacy(S, read(), Turn.rollGap(gap.value, S.world, S.g));
    if (nxt) { $("#char").close(); swap(nxt, false) }
  };
  $("#char").showModal()
}
$("#chbtn").onclick = () => openChar(false);
$("#chx").onclick = () => $("#char").close();
$("#new").onclick = () => { if (confirm(S.name ? "Start a new game? " + S.name + " stays in your saved games." : S.mode == "permadeath" && !S.g.over ? "Start a new game? This permadeath castaway will be lost for good." : "Start a new game? Current progress will be lost.")) newGame() };
$("#again").onclick = newGame;
$("#next").onclick = () => { $("#end").close(); openChar(true, true) };
$("#endx").onclick = () => $("#end").close();
$("#f").onsubmit = e => { e.preventDefault(); const v = $("#in").value.trim(); if (v) { $("#in").value = ""; document.body.classList.remove("say"); send(v) } };
Sfx.setEnabled(LS.pclSnd !== "0");
Icons.mount(document);
const firstRun = !load("pclSurv");
paint(); ui(); start();
if (Turn.isLocked(S)) showEnd(); else if (firstRun && !instant()) openChar(true);
{ const b = $("#snd"), sync = () => { b.setAttribute("aria-pressed", String(Sfx.enabled())); b.classList.toggle("off", !Sfx.enabled()); b.replaceChildren(Icons.el("note"), " Sound " + (Sfx.enabled() ? "on" : "off")) }; sync(); b.onclick = () => { Sfx.setEnabled(!Sfx.enabled()); try { LS.pclSnd = Sfx.enabled() ? "1" : "0" } catch { } sync(); Sfx.play("good") } }
