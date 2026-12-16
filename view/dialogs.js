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

  const head = (title, goText) => { $("#chart").textContent = title; const go = $("#chgo"); go.hidden = !goText; go.textContent = goText || "Start"; return go };
  // A read-only character sheet: elements from Panels.blocks.
  function sheet(els) {
    head("Character"); const body = $("#chbody"); body.oninput = body.onchange = null;
    body.replaceChildren(...els); $("#char").showModal()
  }
  // Creating a castaway. f: { legacy, past, defaults, age: {min,max}, stat: {min,max}, stats, backgrounds, traits, points, spent(r), gaps }
  // onGo({ who, permadeath, gap }) returns true when the dialog may close.
  function create(f, onGo) {
    const body = $("#chbody"), go = head(f.legacy ? "A new castaway" : "Your castaway", f.legacy ? "Wash ashore" : "Start");
    const field = (label, e) => { const l = document.createElement("label"); l.append(label, e); return l };
    const input = (type, props) => Object.assign(document.createElement("input"), { type }, props);
    const name = input("text", { maxLength: 30, placeholder: "Name" }), age = input("number", { min: f.age.min, max: f.age.max, value: f.defaults.age });
    const bg = document.createElement("select"), info = document.createElement("small"), pts = document.createElement("p");
    const stats = Object.entries(f.stats).map(([k, d]) => ({ k, d, text: document.createElement("span"), info: Object.assign(document.createElement("small"), { textContent: d.info }), range: input("range", { min: f.stat.min, max: f.stat.max, value: f.defaults[k] }) }));
    bg.append(...Object.entries(f.backgrounds).map(([k, b]) => new Option(b.name, k)));
    pts.className = "pts";
    const boxes = Object.entries(f.traits).map(([k, t]) => {
      const l = document.createElement("label"), b = input("checkbox", { value: k }), s = document.createElement("span"), d = document.createElement("small");
      l.className = "trait"; s.textContent = t.name + " (" + (t.cost > 0 ? t.cost + " points" : t.cost < 0 ? "gives " + -t.cost : "free") + ")"; d.textContent = t.up ? "+ " + t.up + " / − " + t.down : "− " + t.down; s.append(d); l.append(b, s); return l
    });
    const read = () => ({ name: name.value, age: +age.value, ...Object.fromEntries(stats.map(s => [s.k, +s.range.value])), bg: bg.value, traits: boxes.map(l => l.firstChild).filter(b => b.checked).map(b => b.value) });
    const sync = () => {
      const r = read(), left = f.points - f.spent(r);
      pts.textContent = "Points left: " + left; go.disabled = left < 0; for (const s of stats) s.text.textContent = s.d.name + " " + r[s.k] + "/5"; info.textContent = f.backgrounds[r.bg].info
    };
    // Permadeath is chosen only when a game starts. A next castaway is always permadeath, and picks how long the island waited.
    const perm = input("checkbox", {}), permLabel = document.createElement("label"), permText = document.createElement("span"), permNote = document.createElement("small");
    permLabel.className = "trait"; permText.textContent = "Permadeath"; permNote.textContent = "One life: if he dies, he is gone for good (no reload, no named saves). A new castaway can wash up on the same island later and may find his camp.";
    permText.append(permNote); permLabel.append(perm, permText);
    const gap = document.createElement("select"), past = document.createElement("p");
    gap.append(...Object.entries(f.gaps).map(([k, g]) => new Option(g[2].replace(" later", ""), k))); gap.value = "weeks";
    past.textContent = f.past || "";
    body.replaceChildren(...(f.legacy ? [past] : []), field("Name", name), field("Age", age), field("Background", bg), info, pts, ...stats.map(s => { const l = field(s.text, s.range); l.append(s.info); return l }), ...boxes, ...(f.legacy ? [field("Time has passed", gap)] : [permLabel]));
    body.oninput = body.onchange = sync; sync();
    go.onclick = () => { if (onGo({ who: read(), permadeath: perm.checked, gap: gap.value })) $("#char").close() };
    $("#char").showModal()
  }
  $("#chx").onclick = () => $("#char").close();

  globalThis.Dialogs = { games, sheet, create };
})();
