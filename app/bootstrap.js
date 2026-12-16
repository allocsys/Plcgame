// App bootstrap (plan.md R5): the game session — state, named games, AI calls, running a
// plan, panels and the character dialog — wiring engine and view through the shared context
// A (state S, cfg, busy, thinking, cursor, and hooks) that render.js, input.js and
// settings.js close over. The player types intent; one AI call returns a plan; the engine
// validates and runs it. Storage is storage.js, settings settings.js, painting render.js,
// input input.js; game.js is only the entry.
import Router from "../engine/planning/router.js";
import Sfx from "../view/sfx.js";
import Icons from "../view/icons.js";
import Character from "../engine/character/character.js";
import Survival from "../engine/index.js";
import Turn from "../engine/story/turn.js";
import Journal from "../engine/story/journal.js";
import Story from "../engine/story/story.js";
import Intent from "../engine/planning/intent.js";
import Hud from "../engine/story/hud.js";
import Craft from "../engine/items/craft.js";
import Feed from "../view/ui/feed.js";
import Panels from "../view/ui/panels.js";
import Dialogs from "../view/ui/dialogs.js";
import { LS, load, newSeed, persist, slots, writeSlots, stash } from "./storage.js";
import { DEF, applyMotion, wireSettings } from "./settings.js";
import { createRender } from "./render.js";
import { wireInput } from "./input.js";
import { createParty } from "./party.js";

const $ = s => document.querySelector(s);
let cfg = load("pclCfg"), busy = false, thinking = "", S = Turn.cleanSave(load("pclSurv")) || Turn.fresh(newSeed());
if (!cfg || typeof cfg != "object" || !DEF[cfg.prov]) cfg = { prov: "anthropic" };
applyMotion(cfg);

// Named games. The running game autosaves in pclSurv; a named one is also copied to its slot when saved or set aside.
// Replace the running game, keeping the old one if it is named.
function swap(next, ask) {
  if (busy) { ($("#char").open ? $("#chpts") : $("#gmsg")).textContent = "Wait for the current turn to finish, then try again."; return; }
  const kept = S.name && S.name != next.name && stash(S);
  if (!kept && ask && !confirm("The current game is not saved and will be lost. Continue?")) return;
  S = next; map.follow(); for (const d of document.querySelectorAll("dialog[open]")) d.close(); $("#toasts").replaceChildren(); paint(); ui(); start()
}
const note = t => { $("#gmsg").textContent = t };
function drawGames() {
  Dialogs.games(S.name, slots().map(s => ({ name: s.name, label: s.name + " (day " + Survival.dayNum(s.g.time) + (s.g.over ? ", over" : "") + ")" })), {
    onLoad: name => { const s = slots().find(x => x.name == name); if (s) swap(s, true) },
    onDelete: name => { if (confirm("Delete " + name + "?")) { writeSlots(slots().filter(x => x.name != name)); if (S.name == name) S.name = ""; persist(S); drawGames() } }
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
  if (stash(S)) { persist(S); drawGames(); note("Saved.") }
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
  record(c, t); persist(S); return show(c, t)
}

// Run a plan through the engine and show what happened: log lines, the walk, why it stopped. Shared by the AI path and local actions.
async function play(plan) {
  const before = Hud.scene(S.g, S.world), start = { t: S.g.time, v: Survival.vitals(S.g) }, snap = { inv: { ...S.g.inv }, hp: S.g.hp }, res = Survival.runPlan(S.g, S.world, plan);
  // The engine is done: save the outcome now (a reload mid-playback loses nothing), then play it back.
  for (const [c, x] of Turn.logLines(res.events)) record(c, x);
  persist(S);
  await player.play(Turn.timeline(res.events, res.trail, start, S.world.seed, cfg.pace), before, res.moves);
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
      const a = Turn.readReply(await ai(Turn.system(S.world, S.mem, S.g), [...S.h.slice(-10), { role: "user", content: user }]), S.world);
      add("n", a.plan.narration);
      Story.remember(S, user, a, sumReq);
      return;
    } catch (e) { add("err", "The story could not be fetched: " + e.message) }
  }
  add("n", Turn.narrate(res.events, S.g, S.world));
}
async function run(plan, label) {
  // M2: a party launch is a deliberate departure choice, never a tap that
  // leaves someone behind — ask who boards and what supplies go, then run
  // the same plan with the explicit step. AI plans bypass this and meet
  // the engine's own refusal instead.
  const launchStep = (plan?.steps || []).find(s => s.act === "launch" && !s.boarded);
  if (launchStep && S.g.raft && Survival.partySize(S.g) > 1 && !S.g.over) {
    return party.openRaft((boarded, supplies) => run(
      { ...plan, steps: plan.steps.map(s => s === launchStep ? { ...s, boarded, supplies } : s) }, label));
  }
  thinking = ""; Panels.closeMenu(false); busy = true; ui(); add("you", "> " + label);
  try {
    const before = { injury: S.g.injury, illness: S.g.illness, dog: S.g.dog?.state, ...Turn.partySnapshot(S.g) };
    const res = await play(plan);
    Story.noteLocal(S, label, res.events);
    await story(Story.mark(S, before, res), res);
    if (S.g.over) S.choices = [];
    if (S.g.over) finish();
  } catch (e) { add("err", "Error: " + e.message) }
  busy = false; thinking = ""; ui()
}

// An AI plan never chooses who is left behind (M2): its launch step loses any
// `boarded`, so the engine takes everyone if that is unambiguous and otherwise
// refuses. Only the departure dialog (run) sends an explicit choice.
const noBoarding = plan => ({ ...plan, steps: (plan?.steps || []).map(s => { if (s.act !== "launch") return s; const { boarded, ...rest } = s; return rest }) });

// One player command: build the prompt, get the plan, let the engine run it, show what happened.
async function send(t, shown) {
  if (busy || S.g.over) return;
  if (A.handlePartyText?.(t)) return; // addressed to a companion / rationing: a proposal, never a hero step (C5)
  const plain = Intent.parse(t); // plain commands run in the engine alone, no AI call
  if (plain) return run(plain, t);
  if (!ready()) return A.openCfg();
  thinking = Turn.thinkingLine({ kind: t === OPEN ? "open" : "plan" }, S.g, S.world);
  Panels.closeMenu(false); busy = true; ui(); add("you", "> " + (shown || t));
  const sumReq = Story.summaryDue(S), user = Turn.userMessage(S.g, S.world, t, sumReq);
  try {
    const raw = await ai(Turn.system(S.world, S.mem, S.g), [...S.h.slice(-10), { role: "user", content: user }]);
    const a = Turn.readReply(raw, S.world);
    add("n", a.plan.narration);
    const before = { injury: S.g.injury, illness: S.g.illness, dog: S.g.dog?.state, ...Turn.partySnapshot(S.g) };
    const res = await play(noBoarding(a.plan));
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

const OPEN = "[OPENING] I wake up on the shore.";
const OFFLINE = "You wake up on the shore of an unknown island. Type a command like fish or chop wood, or tap the map to walk. Add an AI key in settings (the gear) for the full story.";
function start() { if (S.log.length) return; if (ready() && storyMode() != "off") send(OPEN, "You wake up on the shore."); else { add("n", OFFLINE); ui() } }

// Pack and craft panels (view/panels.js).
function drawHotbar(g) {
  Panels.hotbar(Hud.pack(g), { off: busy || g.over, onItem: openItemMenu, onCraft: openCraft, onSay: () => A.toggleSay() });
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
    if (!legacy) { // candidate picker (C5): pool from the new seed, pick up to 2 or start solo
      const seed = newSeed();
      A.openPicker(seed, party => swap(Turn.fresh(seed, who, { mode: permadeath ? "permadeath" : "normal", party }), false));
      return false;
    }
    const nxt = Turn.continueLegacy(S, who, Turn.rollGap(gap, S.world, S.g));
    if (nxt) swap(nxt, false);
    return false
  });
}

// Shared app context (R5.1 map): S, cfg, busy and thinking live here and are read through
// getters, so render/input/settings always see the running game; cursor is the keyboard
// tile; the hooks are this file's command flow and panels, plus render/input/settings
// hooks assigned as they wire up (mapTap, toggleSay, openCfg).
const A = {
  $, LS, R, cursor: null,
  get S() { return S }, get cfg() { return cfg }, setCfg: v => { cfg = v },
  get busy() { return busy }, get thinking() { return thinking },
  persist: () => persist(S), show, send, run, local, start, openChar, openJournal, openCraft, drawHotbar, newGame
};
const render = createRender(A), { map, player, ui, paint } = render;
Object.assign(A, render);
wireInput(A);
wireSettings(A);
// Party UI (C5): strip, picker, arrival, sheet, dialogue — see app/party.js.
const party = createParty({ $, get S() { return S }, get busy() { return busy }, add, ui, finish, persist: () => persist(S) });
Object.assign(A, { drawParty: party.drawParty, openPicker: party.openPicker, openParty: party.openParty, handlePartyText: party.handleText });
$("#pbtn").onclick = () => party.openParty();

// Debug/smoke handle: the module scope is closed, so the smoke script reaches the game through here.
globalThis.PlcGame = { local, send, ui, paint, start, run, Turn, Survival, openChar, openParty: () => A.openParty?.(), get state() { return S }, set state(v) { S = v } };

Sfx.setEnabled(LS.pclSnd !== "0");
Icons.mount(document);
const firstRun = !load("pclSurv");
paint(); ui(); start();
if (Turn.isLocked(S)) showEnd(); else if (firstRun && !player.instant()) openChar(true);
{ const b = $("#snd"), sync = () => { b.setAttribute("aria-pressed", String(Sfx.enabled())); b.classList.toggle("off", !Sfx.enabled()); b.replaceChildren(Icons.el("note"), " Sound " + (Sfx.enabled() ? "on" : "off")) }; sync(); b.onclick = () => { Sfx.setEnabled(!Sfx.enabled()); try { LS.pclSnd = Sfx.enabled() ? "1" : "0" } catch { } sync(); Sfx.play("good") } }
