// App input (plan.md R5): menu and journal buttons, the pull-up story sheet, tap-to-act,
// keyboard play, the command form and the end-dialog buttons. A is the shared app context
// from bootstrap.js (state S, busy, cursor, map/player/render hooks, command hooks).
import Survival from "../engine/index.js";
import Tiles from "../engine/world/tiles.js";
import Iso from "../view/iso/iso.js";
import Feed from "../view/ui/feed.js";
import Intent from "../engine/planning/intent.js";
import Orbit from "../view/ui/orbit.js";

export function wireInput(A) {
  const $ = A.$;
  const { announce } = Feed;
  $("#qbtn").onclick = () => A.openJournal();
  // One menu: journal, sound, settings. Any choice closes it.
  $("#menu").onclick = () => $("#menu-dlg").showModal();
  $("#menu-dlg").addEventListener("click", e => { if (e.target == e.currentTarget || e.target.closest("#mx,.sheet>button")) e.currentTarget.close() });
  $("#qx").onclick = () => $("#qlog").close();
  $("#qlog").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });

  $("#grab").onclick = $("#peek").onclick = () => A.setOpen(!A.isOpen());
  addEventListener("resize", () => { A.dock(); A.drawMap() });
  if (typeof ResizeObserver == "function") new ResizeObserver(A.dock).observe($("#sheet"));

  // Tap a tile on the map to walk there. The canvas is drawn "contain" inside its padding, so map the tap back to canvas pixels first.
  // Tap-to-act: a short plan from a tap, run by the engine like any local action (no AI call).
  function tapPlan(steps, label) {
    if (A.busy || A.S.g.over) return;
    const plan = Survival.sanitizePlan({ steps }, A.S.world);
    if (plan.steps.length) A.run(plan, label)
  }
  // The free-text box is tucked away on phones: the say slot shows it.
  function toggleSay() { const on = document.body.classList.toggle("say"); if (on) $("#in").focus(); A.dock() }
  A.toggleSay = toggleSay;
  $("#work").addEventListener("click", e => { e.stopPropagation(); A.player.nextStage() });
  $("#map").addEventListener("click", e => {
    if (A.map.consumeClick()) return; // a pan, pinch or held-back tap already dealt with this click
    mapTap(e);
  });
  // A tap on the world (a click while following, or the map's held-back tap while manual).
  function mapTap(e) {
    if (A.isOpen()) return A.setOpen(false); // a tap on the world first closes the story
    const ringWas = document.body.classList.contains("orbit-open");
    Orbit.open(false);
    if (A.player.running()) return A.player.skip();
    if (A.busy || A.S.g.over) return;
    const t = A.map.tileAt(A.S.world.rows, e);
    if (t) actTile(t, ringWas);
  }
  // What tapping (or pressing Enter on) a tile does.
  function actTile(t, ringWas = document.body.classList.contains("orbit-open")) {
    if (A.busy || A.S.g.over) return;
    const a = Tiles.action(A.S.g, A.S.world, t);
    if (!a) return;
    // Tap yourself: on the phone HUD that opens the action ring (Make is one of its buttons); the long menu is only a deliberate tap away.
    if (a.kind == "craft") { const hero = $("#hero"); if (hero && hero.offsetParent) Orbit.open(!ringWas); else A.openCraft() } else if (a.kind == "plan") tapPlan(a.steps, a.label); else A.local(a.cmd);
  }
  // Keyboard play: arrows move a cursor over the island (and bring the camera back to following it), Enter or space acts on that tile, Escape puts it away, + and - zoom, 0 follows again.
  const describe = t => Tiles.describe(A.S.g, A.S.world, t);
  $("#map").addEventListener("keydown", e => {
    const rows = A.S.world.rows, from = A.cursor || { i: A.S.g.x, j: A.S.g.y }, next = Iso.step(from, e.key, rows[0].length, rows.length);
    if (next) { A.cursor = next; A.map.follow(); announce(describe(next)) } // arrows mean the cursor: the camera follows it again
    else if (e.key == "Escape" && A.cursor) A.cursor = null;
    else if (e.key == "+" || e.key == "=") A.map.zoomStep(1);
    else if (e.key == "-" || e.key == "_") A.map.zoomStep(-1);
    else if (e.key == "0") A.map.follow();
    else if (e.key == "Enter" || e.key == " ") actTile(from);
    else return;
    e.preventDefault(); A.drawMap()
  });
  $("#map").addEventListener("blur", () => { if (A.cursor) { A.cursor = null; A.drawMap() } });
  addEventListener("keydown", e => { if (e.key == "Escape" && !document.querySelector("dialog[open]")) A.player.skip() });
  // Escape also closes the pulled-up story. Dialogs handle their own Escape.
  addEventListener("keydown", e => { if (e.key == "Escape" && A.isOpen() && !document.querySelector("dialog[open]")) { A.setOpen(false); $("#grab").focus() } });
  // Panels opened from the menu hand focus back to the menu button.
  for (const id of ["#qlog", "#dlg", "#games"]) $(id).addEventListener("close", () => setTimeout(() => { if (document.activeElement == document.body) $("#menu").focus() }));

  $("#chbtn").onclick = () => A.openChar(false);
  $("#new").onclick = () => { if (confirm(A.S.name ? "Start a new game? " + A.S.name + " stays in your saved games." : A.S.mode == "permadeath" && !A.S.g.over ? "Start a new game? This permadeath castaway will be lost for good." : "Start a new game? Current progress will be lost.")) A.newGame() };
  $("#again").onclick = () => A.newGame();
  $("#next").onclick = () => { $("#end").close(); A.openChar(true, true) };
  $("#endx").onclick = () => $("#end").close();
  $("#packbtn").onclick = () => { const on = document.body.classList.toggle("pack"); $("#packbtn").setAttribute("aria-expanded", String(on)); A.dock() };
  // The picker addresses a plain command to a companion or the whole crew; text that already names someone is left alone.
  const addressed = v => {
    const to = $("#to").value, names = [...$("#to").options].slice(2).map(o => o.value);
    return !to || Intent.parseProposal(v, names) ? v : (to == "*" ? "everyone " : to + ", ") + v;
  };
  $("#f").onsubmit = e => { e.preventDefault(); const v = $("#in").value.trim(); if (v) { $("#in").value = ""; document.body.classList.remove("say"); A.send(addressed(v)) } };
  A.mapTap = mapTap;
}
