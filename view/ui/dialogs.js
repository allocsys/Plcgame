let __api;
// The saved-games list and the character dialog. Plain data in, callbacks out.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  // rows: [{ name, label }]
  function games(name, rows, { onLoad, onDelete }) {
    const btn = (t, f, label) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = f; if (label) b.setAttribute("aria-label", label); return b };
    $("#gname").value = name;
    $("#glist").replaceChildren(...rows.map(r => {
      const li = document.createElement("li"), t = document.createElement("span");
      t.textContent = r.label;
      li.append(t, btn("Load", () => onLoad(r.name), "Load " + r.name), btn("Delete", () => onDelete(r.name), "Delete " + r.name));
      return li
    }))
  }

  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e };
  const input = (type, props) => Object.assign(document.createElement("input"), { type }, props);
  const field = (label, e) => { const l = el("label"); l.append(label, e); return l };

  // Pages of the character dialog: a tab row over one visible panel. pages: [[title, elements]]
  function tabs(pages) {
    const bar = el("div", null, "tabs"), body = $("#chbody");
    bar.setAttribute("role", "tablist");
    const buttons = pages.map(([title], i) => { const b = el("button", title); b.type = "button"; b.id = "chtab" + i; b.setAttribute("role", "tab"); b.setAttribute("aria-controls", "chpage" + i); return b });
    const panels = pages.map(([, els], i) => { const d = el("div", null, "page"); d.id = "chpage" + i; d.setAttribute("role", "tabpanel"); d.setAttribute("aria-labelledby", "chtab" + i); d.append(...els); return d });
    const show = n => { buttons.forEach((b, i) => { b.setAttribute("aria-selected", String(i == n)); b.tabIndex = i == n ? 0 : -1; panels[i].hidden = i != n }); body.scrollTop = 0 };
    buttons.forEach((b, i) => { b.onclick = () => show(i); b.onkeydown = e => { const d = e.key == "ArrowRight" ? 1 : e.key == "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); const n = (i + d + pages.length) % pages.length; show(n); buttons[n].focus() } } });
    bar.append(...buttons); $("#chtabs").replaceChildren(bar); body.replaceChildren(...panels); show(0)
  }
  function head(title, goText) {
    $("#chart").textContent = title; const go = $("#chgo"); go.hidden = !goText; go.textContent = goText || "Start";
    $("#chfoot").hidden = !goText; return go
  }
  // A read-only character sheet. pages: [[title, elements]]
  function sheet(pages) { head("Character"); tabs(pages); $("#char").showModal() }

  // Creating a castaway. f: { legacy, past, defaults, age: {min,max}, stat: {min,max}, stats, backgrounds, traits, points, spent(r), gaps }
  // onGo({ who, permadeath, gap }) returns true when the dialog may close.
  function create(f, onGo) {
    const go = head(f.legacy ? "A new castaway" : "Your castaway", f.legacy ? "Wash ashore" : "Start");
    const name = input("text", { maxLength: 30, placeholder: "Name" }), age = input("number", { min: f.age.min, max: f.age.max, value: f.defaults.age });
    const bg = el("select"), info = el("small");
    bg.append(...Object.entries(f.backgrounds).map(([k, b]) => new Option(b.name, k)));
    // One compact row per stat: what it does, and minus / value / plus.
    const stats = Object.entries(f.stats).map(([k, d]) => {
      const row = el("div", null, "stat"), label = el("div"), value = el("b"), step = (n, sign) => { const b = el("button", sign); b.type = "button"; b.setAttribute("aria-label", (n > 0 ? "Raise " : "Lower ") + d.name); b.onclick = () => { s.v += n; sync() }; return b };
      const s = { k, v: f.defaults[k], row, value, less: step(-1, "\u2212"), more: step(1, "+") };
      label.append(el("span", d.name), el("small", d.info)); row.append(label, s.less, value, s.more);
      return s
    });
    const boxes = Object.entries(f.traits).map(([k, t]) => {
      const l = el("label", null, "trait"), b = input("checkbox", { value: k }), top = el("span", t.name), cost = el("i", t.cost > 0 ? "\u2212" + t.cost : t.cost < 0 ? "+" + -t.cost : "free");
      cost.title = t.cost > 0 ? "costs " + t.cost + " points" : t.cost < 0 ? "gives " + -t.cost + " points" : "free";
      l.append(b, top, cost, el("small", t.up ? "+ " + t.up + " / \u2212 " + t.down : "\u2212 " + t.down)); return l
    });
    const read = () => ({ name: name.value, age: +age.value, ...Object.fromEntries(stats.map(s => [s.k, s.v])), bg: bg.value, traits: boxes.map(l => l.firstChild).filter(b => b.checked).map(b => b.value) });
    function sync() {
      const r = read(), left = f.points - f.spent(r);
      $("#chpts").textContent = "Points left: " + left; $("#chpts").classList.toggle("over", left < 0); go.disabled = left < 0;
      for (const s of stats) { s.value.textContent = s.v; s.less.disabled = s.v <= f.stat.min; s.more.disabled = s.v >= f.stat.max }
      info.textContent = f.backgrounds[r.bg].info
    }
    // Permadeath is chosen only when a game starts. A next castaway is always permadeath, and picks how long the island waited.
    const perm = input("checkbox", {}), permLabel = el("label", null, "trait");
    permLabel.append(perm, el("span", "Permadeath"), el("small", "One life: if he dies, he is gone for good (no reload, no named saves). A new castaway can wash up on the same island later and may find his camp."));
    const gap = el("select");
    gap.append(...Object.entries(f.gaps).map(([k, g]) => new Option(g[2].replace(" later", ""), k))); gap.value = "weeks";
    const traits = el("div", null, "traits"); traits.append(...boxes);
    tabs([["Who", [...(f.legacy ? [el("p", f.past || "")] : []), field("Name", name), field("Age", age), field("Background", bg), info, f.legacy ? field("Time has passed", gap) : permLabel]],
      ["Stats", stats.map(s => s.row)], ["Traits", [traits]]]);
    $("#chbody").oninput = $("#chbody").onchange = sync; sync();
    go.onclick = () => { if (onGo({ who: read(), permadeath: perm.checked, gap: gap.value })) $("#char").close() };
    $("#char").showModal()
  }
  $("#chx").onclick = () => $("#char").close();

  __api = { games, sheet, create };
})();
export default __api;
