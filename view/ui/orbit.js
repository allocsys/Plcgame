// Phone HUD around the castaway: the five-arc vitals ring, the actions orbiting it, the low-need
// callout and the command target picker. Plain data in, callbacks out; view/hud.css decides where it shows.
import Icons from "../icons.js";
const $ = s => document.querySelector(s);
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e };
const NS = "http://www.w3.org/2000/svg", R = 50, C = 2 * Math.PI * R, SEG = C / 5 - 8;
const circle = (cls, i, len) => {
  const c = document.createElementNS(NS, "circle");
  for (const [k, v] of Object.entries({ class: cls, r: R, "stroke-dasharray": len + " " + (C - len), transform: "rotate(" + (i * 72 - 122) + ")" })) c.setAttribute(k, v);
  return c;
};
const NEED = { Thirst: ["drink", "Water is low."], Hunger: ["eat", "Food is low."], Warmth: ["make", "You are cold."], Energy: [null, "You are worn out."], Health: [null, "Health is low."] };

let shown = "", low = [], acts = [];
function meters(list) {
  const box = $("#ring");
  if (!box) return;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "-60 -60 120 120"); svg.setAttribute("aria-hidden", "true");
  const icons = list.map((m, i) => {
    svg.append(circle("track", i, SEG), circle("arc arc" + i, i, SEG * Math.max(0, Math.min(100, m.pct)) / 100));
    const a = (i * 72 - 90) * Math.PI / 180, e = make("span", "rv" + (m.low ? " low" : ""));
    e.style.left = Math.cos(a) * R + "px"; e.style.top = Math.sin(a) * R + "px";
    e.title = m.name + ": " + m.text; e.setAttribute("role", "img"); e.setAttribute("aria-label", m.name + " " + m.text);
    e.append(Icons.el(m.icon));
    return e;
  });
  box.replaceChildren(svg, ...icons);
  low = list.filter(m => m.low).map(m => m.name);
  mark();
}
// Light the action that answers the first low need, and name it.
function mark() {
  const name = low.find(n => NEED[n]?.[0]) || low[0], [key, text] = NEED[name] || [], call = $("#callout");
  if (!call) return;
  for (const b of document.querySelectorAll("#acts button")) b.classList.toggle("urgent", b.dataset.key === key);
  const act = acts.find(a => a.key === key);
  call.textContent = text ? text + (act ? " " + act.label + " is lit." : "") : "";
  call.hidden = !text;
}
// list: [{ key, icon, label, tap }]; off greys them all.
function actions(list, off) {
  acts = list;
  const key = list.map(a => a.key + a.label).join() + off;
  if (key !== shown) {
    shown = key;
    $("#acts").replaceChildren(...list.map((a, i) => {
      const b = make("button", "act"); b.type = "button"; b.dataset.key = a.key; b.disabled = off;
      b.append(Icons.el(a.icon), make("span", null, a.label));
      b.onclick = () => { open(false); acts[i].tap() };
      return b;
    }));
  }
  mark();
}
function open(on) {
  document.body.classList.toggle("orbit-open", on);
  $("#hero")?.setAttribute("aria-expanded", String(on));
}
// (x, y): the castaway's chest in CSS px inside the island view.
function place(x, y) {
  const o = $("#orbit");
  if (!o) return;
  o.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
}
// Who a typed command goes to: "" the castaway, "*" everyone, else a companion's name.
function targets(names) {
  const s = $("#to");
  s.hidden = !names.length;
  const key = names.join("|");
  if (s.dataset.key === key) return;
  s.dataset.key = key;
  const was = s.value;
  s.replaceChildren(...[["", "Me"], ["*", "Everyone"], ...names.map(n => [n, n])].map(([v, t]) => Object.assign(make("option", null, t), { value: v })));
  s.value = [...s.options].some(o => o.value === was) ? was : "";
}
if (typeof document != "undefined" && $("#hero")) $("#hero").onclick = () => open(!document.body.classList.contains("orbit-open"));
export default { meters, actions, open, place, targets };
