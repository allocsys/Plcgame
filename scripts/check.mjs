// Parses every script index.html uses (inline and local <script src>) so syntax errors fail CI.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const sources = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((m, i) => [`index.html#script${i + 1}`, m[1]]);

// Every local <script src> must exist and parse too.
for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/gi)) {
  if (/^https?:/.test(m[1])) continue;
  try { sources.push([m[1], readFileSync(new URL(m[1], root), "utf8")]); }
  catch { console.error(`Missing script referenced by index.html: ${m[1]}`); process.exit(1); }
}

// Every local stylesheet must exist.
for (const m of html.matchAll(/<link[^>]*\bhref="([^"]+\.css)"/gi)) {
  if (/^https?:/.test(m[1])) continue;
  try { readFileSync(new URL(m[1], root)); }
  catch { console.error(`Missing stylesheet referenced by index.html: ${m[1]}`); process.exit(1); }
}

if (!sources.length) {
  console.error("No scripts found in index.html");
  process.exit(1);
}

for (const [name, code] of sources) {
  try { new vm.Script(code, { filename: name }); }
  catch (e) { console.error(e.stack); process.exit(1); }
}

console.log(`OK: ${sources.length} script(s) parsed`);
