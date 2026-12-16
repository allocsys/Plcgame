let __api;
// One icon set for the whole UI: 24x24 line icons drawn with currentColor, so the palette in style.css colours them.
// Replaces emoji, which look different on every device. No DOM access at load; el() and mount() need a document.
// Loaded by index.html (global `Icons`) and by the tests (CommonJS).
(function () {
  "use strict";
  // Each icon is one string; every capital M starts a new sub-path.
  const P = {
    chev: "M6 9l6 6 6-6",
    dog: "M4 20v-6l-1-4 4-1 2-4 3 2 6 1 3 4-3 1-1 7 M9 20v-5 M16 20v-5 M6 8l-2-3 M19 11l2-2",
    heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
    food: "M7 3v18 M4 3v5a3 3 0 0 0 6 0V3 M17.5 21V3c-2.5 1.5-4 5-4 10h4",
    drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
    flame: "M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1 2 2 2 0-3-1-5 1-8z",
    bolt: "M13 2L5 14h6l-1 8 8-12h-6z",
    wood: "M3 9h15a3 3 0 0 1 0 6H3z M3 9a3 3 0 0 0 0 6 M18 12h.01",
    berries: "M4 15a4 4 0 1 0 8 0a4 4 0 1 0-8 0z M12.5 13a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0z M10 11c0-3 2-5 5-6 M14 9c0-2 1-3 2-4",
    fish: "M2 12c3-5 9-7 14-3l6-3v12l-6-3c-5 4-11 2-14-3z M8 11.5h.01",
    meat: "M6 10c0-4 5-6 9-4s5 7 1 10-10 2-10-6z M10 11a2 2 0 1 0 4 0a2 2 0 1 0-4 0z",
    pot: "M4 10h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M2 10h2 M20 10h2 M9 6c0-1 1-1 1-2 M13 6c0-1 1-1 1-2",
    dried: "M3 5h18 M6.5 5v8a2.5 2.5 0 0 0 5 0V5 M13.5 5v10a2 2 0 0 0 4 0V5",
    rack: "M5 21V4 M19 21V4 M3.5 7h17 M8 7v6 M12 7v8 M16 7v6",
    snare: "M4 20c6-1 12-4 14-10 M12 21a6 4 0 1 0 0.01 0 M18 10l2-6 M14 13l6-2",
    fishtrap: "M4 5l6 14h8l2-14 M4 5h16 M8 5l3 14 M13 5l1 14 M17 5l-2 14 M6 11h13",
    herb: "M5 19C5 10 10 5 20 4c0 10-5 15-14 15z M5 19l8-8",
    tools: "M13 4l7 7-3 3-7-7z M10 9L4 15l3 3 6-6",
    chat: "M4 5h16v11H9l-5 4z",
    tent: "M12 4L3 19h18z M10 19l2-5 2 5",
    signal: "M12 12h.01 M8.5 8.5a5 5 0 0 0 0 7 M15.5 8.5a5 5 0 0 1 0 7 M5.5 5.5a9 9 0 0 0 0 13 M18.5 5.5a9 9 0 0 1 0 13",
    bandage: "M8.5 4.5l11 11a3 3 0 0 1-4.2 4.2l-11-11a3 3 0 0 1 4.2-4.2z M9 12l3 3",
    sick: "M14 14.5V5a2 2 0 0 0-4 0v9.5a4 4 0 1 0 4 0z M12 9v7",
    moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
    sun: "M16 12a4 4 0 1 0-8 0a4 4 0 1 0 8 0z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4",
    menu: "M4 7h16 M4 12h16 M4 17h16",
    book: "M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z M4 20a2 2 0 0 0 2 2h13v-4",
    note: "M9 18V5l11-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
    gear: "M19 12a7 7 0 1 0-14 0a7 7 0 1 0 14 0z M14.5 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1",
    cloud: "M6.5 18a4 4 0 0 1 .3-8 5.5 5.5 0 0 1 10.6 1.3A3.4 3.4 0 0 1 16.8 18z",
    drizzle: "M6.5 14a3.5 3.5 0 0 1 .3-7 5 5 0 0 1 9.6 1.2A3 3 0 0 1 16.5 14z M9 17.5v1 M15 17.5v1 M12 20v1",
    rain: "M6.5 14a3.5 3.5 0 0 1 .3-7 5 5 0 0 1 9.6 1.2A3 3 0 0 1 16.5 14z M8 17l-1 3 M12 17l-1 3 M16 17l-1 3",
    storm: "M6.5 13a3.5 3.5 0 0 1 .3-6 5 5 0 0 1 9.6 1.2A3 3 0 0 1 16.5 13z M12.5 13l-2.5 4h3l-2 4",
    fog: "M4 8h13 M7 12h14 M4 16h11 M8 20h9",
    heat: "M10 4a2 2 0 0 1 4 0v9.3a4.5 4.5 0 1 1-4 0z M12 9v7",
    calm: "M3 8h9a3 3 0 1 0-3-3 M2 12h13a3 3 0 1 1-3 3 M4 16h6",
    thunder: "M6.5 12a3.5 3.5 0 0 1 .3-6 5 5 0 0 1 9.6 1.2A3 3 0 0 1 16.5 12z M13 11l-3.5 5h3L10 21",
    snow: "M12 3v18 M4.2 7.5l15.6 9 M4.2 16.5l15.6-9 M9.5 4.5L12 7l2.5-2.5 M9.5 19.5L12 17l2.5 2.5",
    leaf: "M5 19C5 10 10 5 20 4c0 10-5 15-14 15z M5 19l8-8 M12 12h4 M10 14h4",
    hide: "M5 6l4 2h6l4-2 2 5-3 2v7H6v-7l-3-2z M12 8v10",
    shirt: "M8 4l-5 3 2 4 3-1v10h8V10l3 1 2-4-5-3c-1 2-2.5 2.5-4 2.5S9 6 8 4z",
    bed: "M3 18v-9 M3 14h18v4 M21 14v-3a3 3 0 0 0-3-3h-7v6 M6.5 11.5a1.5 1.5 0 1 0 0 .01",
    bamboo: "M9 21V4 M15 21V4 M9 9h6 M9 15h6 M12 4c2-1.5 4-1.5 6 0",
    flask: "M10 3h4 M11 3v4c-2.5 1.5-4 4-4 7a5 5 0 0 0 10 0c0-3-1.5-5.5-4-7V3 M8.5 14h7",
    claypot: "M8 4h8 M9 4c0 3-3 4.5-3 8a6 6 0 0 0 12 0c0-3.5-3-5-3-8 M6.5 13h11",
    stones: "M4 18l3-7 6-2 5 4-2 5z M7 11l4 3 5-1 M11 14l1 4",
    spear: "M4 20L16 8 M13 5l6-2-2 6-4-1z M13 5l3 3",
    axe: "M5 20L15 8 M11 4c4-1 8 1 9 5-3 1-6 0-8-2z M12 7l3 3",
    knife: "M4 20l7-7 M11 13c1-5 5-9 10-10-1 5-5 9-10 10z M4 20l2-2",
    line: "M5 21V6 M5 6c6-3 12 0 14 5 M19 11v5 M17.5 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0z",
    locate: "M12 12h.01 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M18.5 12a6.5 6.5 0 1 0-13 0a6.5 6.5 0 1 0 13 0z",
    mood: "M20 12a8 8 0 1 0-16 0a8 8 0 1 0 16 0z M9 10h.01 M15 10h.01 M9.5 15.5h5",
    smile: "M20 12a8 8 0 1 0-16 0a8 8 0 1 0 16 0z M9 10h.01 M15 10h.01 M8.5 14a5 5 0 0 0 7 0",
    frown: "M20 12a8 8 0 1 0-16 0a8 8 0 1 0 16 0z M9 10h.01 M15 10h.01 M8.5 16.5a5 5 0 0 1 7 0",
    spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.7 2 2 .7-2 .7L19 21.5l-.7-2.1-2-.7 2-.7z",
    home: "M4 11l8-7 8 7 M6 9.5V20h12V9.5 M10 20v-5h4v5",
    person: "M12 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7z M5 21c.8-3.8 3.6-6 7-6s6.2 2.2 7 6",
    boat: "M12 3v13 M12 4c4 2 6 6 7 11h-7 M12 7c-3 2-5 5-6 8h6 M3 17h18l-2.5 4h-13z",
    crab: "M7 13a5 4 0 0 1 10 0a5 4 0 0 1-10 0z M9 10l-1-3 M15 10l1-3 M8.5 7h.01 M15.5 7h.01 M7 12L3 9a2.5 2.5 0 0 1 4-3l1 3 M17 12l4-3a2.5 2.5 0 0 0-4-3l-1 3 M7 16l-3 3 M10 17l-1 3 M14 17l1 3 M17 16l3 3",
    egg: "M12 3c3 0 6 6 6 11a6 6 0 0 1-12 0c0-5 3-11 6-11z M9.5 8c-1 1.5-1.5 3.5-1.5 5.5",
    feather: "M20 4c-8 0-14 6-15 14l-1 2 M20 4c1 8-5 14-13 15 M5 19C8 13 13 8 19 5 M9 15h4 M12 12h4",
    shell: "M4 16a8 7 0 0 1 16 0z M4 16h16 M8 10l4 6 4-6 M8 10h8 M12 9v7",
    chest: "M4 10h16v9H4z M4 10a8 5 0 0 1 16 0 M4 14h16 M12 13v3 M8 10v9 M16 10v9",
    firepit: "M5 19a7 3 0 0 0 14 0 M5 19h14 M7 16l-1 3 M12 17v3 M17 16l1 3 M12 4c.8 2.4 3.4 3.8 3.4 6.8a3.4 3.4 0 0 1-6.8 0c0-1.4.7-2 1.4-2.7.3 1 .7 1.3 1.4 1.3 0-2-.7-3.4.6-5.4z",
    lookout: "M7 21L10 9 M17 21L14 9 M6 21h12 M8.5 15h7 M5 9h14 M5 9V5h14v4 M12 5V2 M9 9v4 M15 9v4",
    garden: "M12 21v-8 M12 13c0-4 3-7 8-7 0 5-3 8-8 7z M12 13c0-3.4-2.4-6-6.5-6 0 4 2.4 6.4 6.5 6z M4 21h16",
    bench: "M3 9h18 M5 9v10 M19 9v10 M5 15h14 M8 9V5h8v4 M12 5V3",
    hammer: "M4 20L13 11 M11 4h8l1 5-6 2-4-3z M14 9l3 3",
    saw: "M3 15l14-8 4 3-3 2 2 2-4 1-1 3-4-1-2 3-3-2-3 2z M6 14l2 2 M10 11l2 2",
    shovel: "M14 3l7 7 M17 6l-8 8 M9 14c-3 1-5 4-5 7 3 0 6-2 7-5z M14 3h4v4",
    rod: "M4 21L18 4 M18 4c1 5 0 9-3 12 M15 16v3 M13.5 20.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0z",
    bow: "M6 3c6 5 6 13 0 18 M6 3v18 M6 12h13 M15 8l4 4-4 4 M19 12H9",
    needle: "M4 20L17 7 M17 7a2.5 2.5 0 1 0 3.5-3.5A2.5 2.5 0 0 0 17 7z M4 20c4 1 8-1 10-5",
    mortar: "M4 10h16c0 6-3.5 10-8 10S4 16 4 10z M3 10h18 M14 9L20 3 M18 3l3 3-2 2",
    planks: "M3 8h18v4H3z M3 14h18v4H3z M7 8v4 M16 14v4",
    clay: "M5 18c-1-5 3-10 8-10 4 0 7 3 6 7-1 3-4 5-8 5-3 0-5-1-6-2z M9 12c2-2 5-2 7 0",
    bricks: "M3 8h18v5H3z M3 15h18v5H3z M9 8v5 M15 15v5 M15 8v5 M9 15v5",
    arrows: "M4 20L16 8 M13 4l7-1-1 7-4-2z M4 20l1-5 M4 20l5-1 M8 16l-3 1 M12 12l-3 1",
    medicine: "M9 3h6v4h4v6h-4v8H9v-8H5V7h4z M12 9v6 M9 12h6",
    rope: "M4 16c4-8 12-8 16 0 M4 16c5 3 11 3 16 0 M7 12l3 5 M12 10v7 M17 12l-3 5 M4 16l-1 4 M20 16l1 4",
    salt: "M7 21l3-12h4l3 12z M9 9c0-3 6-3 6 0 M7 21h10 M10 15h.01 M14 18h.01 M12 12h.01",
    salted: "M6 10c0-4 5-6 9-4s5 7 1 10-10 2-10-6z M9 4l1 2 M14 3l1 2 M18 6l2 1 M10 11h.01 M13 13h.01",
    torch: "M10 21l2-9 M14 21l-2-9 M9 12h6 M12 3c1 2.4 3.4 3.8 3.4 6.4a3.4 3.4 0 0 1-6.8 0c0-1.4.7-2 1.4-2.7.3 1 .7 1.3 1.4 1.3 0-2-.7-3.4.6-5z",
    raftpart: "M3 15h18 M5 15v4 M10 15v4 M15 15v4 M20 15v4 M3 19h18 M12 15V4 M12 4c3 1.6 5 4.6 6 9h-6",
    stew: "M4 11h16v4a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z M2 11h2 M20 11h2 M8 7c0-1.5 1-1.5 1-3 M12 7c0-1.5 1-1.5 1-3 M16 7c0-1.5 1-1.5 1-3 M9 15h.01 M14 17h.01",
    soup: "M3 12h18a9 6 0 0 1-18 0z M5 12c2-2 5-2 7 0s5 2 7 0 M14 3l6 6 M17 3l3 3",
    jam: "M8 3h8 M9 3v3c-2 1-3 3-3 6v7a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7c0-3-1-5-3-6V3 M6 13h12 M10 17h.01 M14 15h.01",
    trailmix: "M6 4h12l-1 16H7z M6 9h12 M10 14h.01 M14 16h.01 M12 12h.01",
    tea: "M5 10h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z M17 11h2a3 3 0 0 1 0 6h-2 M8 6c0-1.5 1-1.5 1-3 M12 6c0-1.5 1-1.5 1-3 M4 21h14",
    mirror: "M7 3h10v12H7z M7 15l-2 6 M17 15l2 6 M5 21h14 M10 6l4 6 M14 6l-2 3",
    party: "M9 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M3 20c.6-3.2 2.8-5 6-5s5.4 1.8 6 5 M16 5.5a3 3 0 1 1 2 5.2 M18.5 15.4c1.6.7 2.6 2.2 3 4.6",
    talk: "M8 12a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M2.5 21c.7-3.4 2.8-5.2 5.5-5.2c1.2 0 2.3.4 3.2 1.1 M14 4h7v6h-4l-3 3z",
    follow: "M8 2.5c2.1 0 3.6 2.1 3.6 4.8S10.1 12 8 12s-3.6-2-3.6-4.7S5.9 2.5 8 2.5z M16.5 12c2.1 0 3.6 2.1 3.6 4.8S18.6 21.5 16.5 21.5s-3.6-2-3.6-4.7 1.5-4.8 3.6-4.8z",
    guard: "M12 3l7 2.5v6c0 4.8-3 7.8-7 9.5C8 19.3 5 16.3 5 11.5v-6z M9 12l2 2 4-4.5",
    share: "M12 20s-6.5-4.2-6.5-9.3A3.7 3.7 0 0 1 12 8a3.7 3.7 0 0 1 6.5 2.7C18.5 15.8 12 20 12 20z M3 12H1.5 M22.5 12H21",
    raft: "M2 17h20 M4 17v3 M9 17v3 M14 17v3 M19 17v3 M2 20h20 M12 17V3 M12 3c4 2 6.4 6 7.4 12H12 M12 6c-3 2-5 5.4-6 9h6"
  };
  const NS = "http://www.w3.org/2000/svg";
  const ATTRS = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" };
  const has = n => Object.prototype.hasOwnProperty.call(P, n);
  const paths = n => has(n) ? P[n].split(/(?=M)/).map(s => s.trim()) : [];

  // The icon as SVG text (for tests and for anything that needs a string). Unknown names give "".
  function markup(n, cls) {
    if (!has(n)) return "";
    const a = Object.entries(ATTRS).map(([k, v]) => k + '="' + v + '"').join(" ");
    return '<svg class="ic ic-' + n + (cls ? " " + cls : "") + '" ' + a + ">" + paths(n).map(d => '<path d="' + d + '"/>').join("") + "</svg>";
  }
  // The icon as a DOM element. Unknown names give an empty icon, so a typo never breaks the UI.
  function el(n, cls) {
    const s = document.createElementNS(NS, "svg");
    for (const [k, v] of Object.entries(ATTRS)) s.setAttribute(k, v);
    s.setAttribute("class", "ic ic-" + n + (cls ? " " + cls : ""));
    for (const d of paths(n)) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); s.append(p) }
    return s;
  }
  // Fill every empty [data-icon] element under root with its icon.
  function mount(root) {
    for (const e of (root || document).querySelectorAll("[data-icon]")) if (!e.firstChild) e.append(el(e.dataset.icon));
  }

  const api = { names: Object.keys(P), has, paths, markup, el, mount };
  __api = api;
})();
export default __api;
