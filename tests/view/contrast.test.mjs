// The palette must stay readable: WCAG contrast of the tokens in style.css against the surfaces they sit on.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../view/style.css", import.meta.url), "utf8");
const token = n => { const m = css.match(new RegExp("--" + n + ":\\s*(#[0-9a-f]{6})\\b", "i")); assert.ok(m, "token --" + n); return m[1]; };
const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const check = (names, min) => { for (const fg of names) for (const bg of ["bg", "sheet", "panel", "raise"]) { const r = ratio(token(fg), token(bg)); assert.ok(r >= min, `--${fg} on --${bg} is ${r.toFixed(2)}, needs ${min}`); } };

test("text colours reach 4.5:1", () => check(["ink", "mute", "lamp", "ok", "bad"], 4.5));
test("icon colours reach 3:1", () => check(["c-hp", "c-food", "c-water", "c-fire", "c-energy", "c-wood", "c-berry", "c-fish", "c-meat", "c-cook", "c-herb", "c-camp", "c-signal", "night"], 3));
