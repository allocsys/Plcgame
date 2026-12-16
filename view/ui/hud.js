import Icons from "../icons.js";
import Orbit from "./orbit.js";
let __api;
// Draws the HUD from plain data (engine/hud.js): meters, clock, sky and badges. Redraws only what changed.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  function badge({ icon, text, cls }) { const e = document.createElement("span"); e.className = "badge" + (cls ? " " + cls : ""); e.append(Icons.el(icon), " " + text); return e }
  // One meter: an icon over a fill; red and pulsing while low.
  function meter({ icon, name, pct, text, low }) {
    const e = document.createElement("span"), u = document.createElement("u"), b = document.createElement("b");
    e.className = "vm" + (low ? " low" : ""); e.title = name + ": " + text; e.setAttribute("role", "img"); e.setAttribute("aria-label", name + " " + text);
    u.style.width = Math.max(0, Math.min(100, pct)) + "%"; b.append(Icons.el(icon)); e.append(u, b); return e
  }
  // Playback paints every frame, so each part remembers what it shows.
  let shownMeters = "", shownClock = "", shownSky = "";
  function meters(list) {
    const key = JSON.stringify(list);
    if (key == shownMeters) return;
    shownMeters = key;
    $("#meters").replaceChildren(...list.map(meter));
    Orbit.meters(list);
  }
  function clock(c) {
    const key = JSON.stringify(c);
    if (key == shownClock) return;
    shownClock = key;
    const e = $("#clock");
    e.replaceChildren(Icons.el(c.icon), " " + c.text);
    // The sun (or moon) on the header arc: 6:00 to 18:00 and back, left to right.
    const h = Number(/(\d\d):00/.exec(c.text)?.[1] ?? 12), f = ((h + (c.night ? 6 : 18)) % 24) % 12 / 12;
    document.body.style.setProperty("--sun", f.toFixed(2)); document.body.style.setProperty("--sunh", Math.sin(f * Math.PI).toFixed(2)); e.classList.toggle("night", c.night);
    document.body.classList.toggle("night", c.night);
  }
  // How dark it is (a CSS variable, so it fades) and the weather overlay and badge. codes: every weather there is.
  function sky(k, codes) {
    document.body.style.setProperty("--dark", k.dark);
    if (k.code === shownSky) return;
    shownSky = k.code;
    for (const c of codes) document.body.classList.toggle("wx-" + c, c == k.code);
    const old = $("#badges .sky"), next = k.icon ? badge({ icon: k.icon, text: k.name, cls: "sky" }) : null;
    if (old) next ? old.replaceWith(next) : old.remove(); else if (next) $("#badges").prepend(next);
  }
  // Replaces every badge, the sky's too: paint the sky again afterwards.
  function badges(list) { shownSky = ""; $("#badges").replaceChildren(...list.map(badge)) }
  __api = { meters, clock, sky, badges };
})();
export default __api;
