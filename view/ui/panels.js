import Icons from "../icons.js";
let __api;
// The pack hotbar with its item menu, the craft panel and lists of text blocks. Plain data in, callbacks out.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e };
  // { tag, text, cls? }, { tag: "ul", items } or { tag: "dl", rows: [[name, value, note?]] }
  const blocks = list => list.map(b => {
    if (b.tag == "dl") {
      const e = make("dl");
      e.append(...b.rows.map(([name, value, note]) => { const r = make("div"); r.append(make("dt", name), make("dd", value)); if (note) r.append(make("small", note)); return r }));
      return e
    }
    if (b.tag != "ul") return make(b.tag, b.text, b.cls);
    const e = make("ul"); e.append(...b.items.map(t => make("li", t))); return e
  });

  function slot(icon, name, n, off, tap, menu, warn) { // a pack slot with n = 0 is greyed but still opens its menu, to gather more
    const e = make("button", null, "slot"), b = make("b"); e.type = "button"; b.append(Icons.el(icon)); e.append(b);
    if (n === 0) e.classList.add("empty");
    if (warn) e.classList.add("warn"); // the oldest portion is going off
    e.title = name + (warn ? " (going off)" : ""); e.setAttribute("aria-label", (n == null ? name : name + ": " + n) + (warn ? ", going off" : "")); e.disabled = off; e.onclick = tap;
    if (menu) e.setAttribute("aria-haspopup", "menu");
    if (n) e.append(make("i", n));
    return e
  }
  // groups: [{ cat, icon, name, n, warn?, items: [{ key, icon, name, n, warn? }] }]. Four category
  // slots (food, water, materials, gear); tapping one unfolds its items inline in the strip,
  // tapping again folds it. Craft and say stick to the right edge, never buried in the scroll.
  let openCat = null, lastHotbar = null;
  function hotbar(groups, opts) {
    lastHotbar = [groups, opts];
    const { off, onItem, onCraft, onSay } = opts;
    const say = slot("chat", "Say something", null, off, onSay); say.classList.add("say");
    const craft = slot("hammer", "Make and use", null, off, onCraft); craft.classList.add("craft");
    const kids = [];
    for (const g of groups) {
      const open = openCat === g.cat;
      const e = slot(g.icon, g.name, g.n, off, () => { openCat = open ? null : g.cat; closeMenu(false); hotbar(...lastHotbar) }, true, g.warn);
      e.classList.add("cat"); if (open) e.classList.add("open");
      e.setAttribute("aria-expanded", String(open));
      kids.push(e);
      if (open) kids.push(...g.items.map(it => {
        const s = slot(it.icon, it.name, it.n, off, ev => menuSlot == ev.currentTarget ? closeMenu(true) : onItem(ev.currentTarget, it.key), true, it.warn);
        s.classList.add("sub"); return s;
      }));
    }
    $("#inv").replaceChildren(...kids, make("span", null, "hotbar-gap"), craft, say);
  }

  // Item menu: a bubble above the tapped slot with what you can do, instead of acting at once.
  let menuSlot = null;
  function closeMenu(refocus) {
    const m = $("#itemmenu"), s = menuSlot; menuSlot = null;
    if (m.hidden) return;
    m.hidden = true; m.replaceChildren();
    if (s) { s.setAttribute("aria-expanded", "false"); if (refocus && s.isConnected && !s.disabled) s.focus({ preventScroll: true }) }
  }
  // m: { title, count, info, actions: [{ label, hint, why, ... }] }
  function openMenu(from, icon, m, onAct) {
    const pop = $("#itemmenu"), h = make("h4"), info = make("p", m.info);
    const btn = (cls, ...kids) => { const b = make("button", null, cls); b.type = "button"; b.setAttribute("role", "menuitem"); b.append(...kids); return b };
    h.append(Icons.el(icon), m.title, make("span", "×" + m.count));
    info.hidden = true; info.setAttribute("role", "note");
    const acts = m.actions.map(a => {
      const hint = make("small", a.why || a.hint, a.why ? "why" : ""), b = btn("", a.label, make("br"), hint);
      b.disabled = !!a.why;
      b.onclick = () => { closeMenu(false); onAct(a) };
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
  document.addEventListener("pointerdown", e => { if (menuSlot && !e.target.closest("#itemmenu") && !menuSlot.contains(e.target)) closeMenu(false) }, true);
  $("#itemmenu").addEventListener("keydown", e => {
    if (e.key == "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true) }
    else if (e.key == "ArrowDown" || e.key == "ArrowUp") {
      const all = [...$("#itemmenu").querySelectorAll("button:not(:disabled)")], i = all.indexOf(document.activeElement);
      if (all.length) { e.preventDefault(); all[(i + (e.key == "ArrowDown" ? 1 : -1) + all.length) % all.length].focus() }
    }
  });
  addEventListener("resize", () => closeMenu(false));

  // options: [{ icon, name, cost, enabled, cat, chips, missing }]. Ready entries come first with a Do button; the rest wait
  // in a folded "Not yet" group that says what is missing. A search box and category chips narrow both.
  const CATS = ["Build", "Food and water", "Make", "Camp care"];
  function craft(options, onPick) {
    const st = { cat: "All", q: "", open: null, notYet: false };
    const row = (r, i) => {
      const id = "rcp" + i, open = st.open == id, item = make("div", null, "rcp" + (r.enabled ? "" : " lock") + (open ? " open" : ""));
      const top = make("button", null, "top"), ic = make("b"), t = make("span", null, "t"), chips = make("span", null, "costs");
      top.type = "button"; top.setAttribute("aria-expanded", String(open)); top.setAttribute("aria-controls", id);
      ic.append(Icons.el(r.icon));
      chips.append(...r.chips.map(c => make("em", c)));
      t.append(make("strong", r.name), r.enabled ? chips : make("small", r.missing, "why"));
      top.append(ic, t, Object.assign(Icons.el("chev"), {}));
      top.onclick = () => { st.open = open ? null : id; draw() };
      item.append(top);
      if (r.enabled) { const go = make("button", "Do", "go"); go.type = "button"; go.setAttribute("aria-label", "Do: " + r.name); go.onclick = () => { $("#craft").close(); onPick(r) }; item.append(go) }
      const more = make("div", r.cost, "more"); more.id = id; more.hidden = !open; item.append(more);
      return item;
    };
    function draw() {
      const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
      const fit = options.map((r, i) => [r, i]).filter(([r]) => (st.cat == "All" || r.cat == st.cat) && words.every(w => (r.name + " " + r.cat + " " + r.cost).toLowerCase().includes(w)));
      const ready = fit.filter(([r]) => r.enabled), not = fit.filter(([r]) => !r.enabled);
      $("#craftn").textContent = options.filter(r => r.enabled).length + " ready now";
      $("#rcats").replaceChildren(...["All", ...CATS].map(c => {
        const b = make("button", c + " ", "rchip"), n = make("b", String(options.filter(r => r.enabled && (c == "All" || r.cat == c)).length));
        b.type = "button"; b.append(n); b.setAttribute("aria-pressed", String(st.cat == c));
        b.onclick = () => { st.cat = c; draw() };
        return b;
      }));
      const kids = [];
      if (ready.length) kids.push(make("h3", "Ready now"), ...ready.map(([r, i]) => row(r, i)));
      else if (!(not.length && words.length)) kids.push(make("p", not.length ? "Nothing here is ready yet. Open Not yet to see what is missing." : "Nothing matches. Try a shorter word.", "rnone"));
      if (not.length) {
        const d = make("details", null, "notyet"), sum = make("summary", "Not yet ");
        sum.append(make("span", not.length + " more, tap to see what is missing"));
        d.open = st.notYet || !!words.length; d.addEventListener("toggle", () => { st.notYet = d.open });
        d.append(sum, ...not.map(([r, i]) => row(r, i)));
        kids.push(d);
      }
      const box = $("#recipes"), keep = box.scrollTop;
      box.replaceChildren(...kids); box.scrollTop = keep;
    }
    $("#rq").value = ""; $("#rq").oninput = e => { st.q = e.target.value.trim(); draw() };
    draw();
    $("#craft").showModal();
  }
  $("#cx").onclick = () => $("#craft").close();
  $("#craft").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });

  __api = { blocks, hotbar, openMenu, closeMenu, menuFor: () => menuSlot, craft };
})();
export default __api;
