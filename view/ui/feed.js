import Icons from "../icons.js";
let __api;
// What the game says on screen: story lines, brief toasts over the world, screen reader announcements,
// and the floating popups for what was gained or lost.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const toEnd = () => { const s = $("#story"); s.scrollTop = s.scrollHeight };
  const line = ([c, t]) => { const e = document.createElement("p"); e.className = c; e.textContent = t; return e };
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
  // Floating "+3 items" and health popups ([text, bad, icon]), and a red flash when hurt.
  function pops(list, hurt) {
    const host = $("#fx");
    if (hurt) { document.body.classList.add("hurt"); setTimeout(() => document.body.classList.remove("hurt"), 700) }
    list.forEach(([t, bad, ic], n) => {
      const e = document.createElement("span"); e.className = "pop" + (bad ? " bad" : ""); e.textContent = t + " "; e.append(Icons.el(ic)); e.style.animationDelay = n * 200 + "ms"; host.append(e);
      setTimeout(() => e.remove(), 2400 + n * 200)
    })
  }
  __api = { toEnd, line, toast, announce, pops };
})();
export default __api;
