// Syntax-checks every script index.html uses, following the import graph from the module
// entry, and verifies that referenced local scripts and stylesheets exist. Fails CI on any problem.
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const fail = msg => { console.error(msg); process.exit(1); };
const readLocal = (p, what) => {
  try { return readFileSync(new URL(p, root), "utf8"); }
  catch { fail(`Missing ${what} referenced by index.html: ${p}`); }
};

const sources = [], seen = new Set(); // [name, code, isModule]
const addSource = (name, isModule) => {
  if (seen.has(name)) return; seen.add(name);
  const code = readLocal(name, "script");
  sources.push([name, code, isModule]);
  if (isModule) for (const m of code.matchAll(/\b(?:import|export)\s[^"']*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)) {
    const spec = m[1] || m[2];
    if (spec.startsWith(".")) {
      const parts = (name.includes("/") ? name.slice(0, name.lastIndexOf("/")) + "/" + spec : spec).split("/"), out = [];
      for (const p of parts) { if (p === "..") out.pop(); else if (p !== ".") out.push(p); }
      addSource(out.join("/"), true);
    }
  }
};
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
  const attrs = m[1], src = attrs.match(/\bsrc="([^"]+)"/)?.[1], isModule = /\btype="module"/.test(attrs);
  if (src) { if (!/^https?:/.test(src)) addSource(src, isModule); }
  else sources.push([`index.html#inline${sources.length + 1}`, m[2], isModule]);
}
for (const m of html.matchAll(/<link[^>]*\bhref="([^"]+\.css)"/gi)) {
  if (!/^https?:/.test(m[1])) readLocal(m[1], "stylesheet");
}
if (!sources.length) fail("No scripts found in index.html");

const tmp = mkdtempSync(join(tmpdir(), "check-"));
sources.forEach(([name, code, isModule], i) => {
  try {
    if (isModule) {
      const f = join(tmp, `m${i}.mjs`);
      writeFileSync(f, code);
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
    } else new vm.Script(code, { filename: name });
  } catch (e) { fail(`Syntax error in ${name}:\n${e.stderr?.toString() || e.stack}`); }
});

console.log(`OK: ${sources.length} script(s) parsed`);

// Import-cycle check (plan.md R0.5): scan require() and import specifiers in every source file
// and fail on a cycle. Relative specifiers only; bare specifiers are not part of the game graph.
import { readdirSync, existsSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { undefinedNames } from "./undef.mjs";
const rootDir = fileURLToPath(root);
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".js") ? [join(dir, e.name)] : []);
const files = ["engine", "view", "app"].filter(d => existsSync(join(rootDir, d))).flatMap(d => walk(join(rootDir, d)))
  .concat(existsSync(join(rootDir, "game.js")) ? [join(rootDir, "game.js")] : []);
const graph = new Map(files.map(f => [f, []]));
for (const f of files) {
  const code = readFileSync(f, "utf8");
  const specs = [...code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g), ...code.matchAll(/\b(?:import|export)\s[^"']*?from\s*["']([^"']+)["']/g),
    ...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g), ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map(m => m[1]);
  for (const s of specs) {
    if (!s.startsWith(".")) continue;
    const target = resolve(dirname(f), s);
    if (existsSync(target)) graph.get(f).push(target);
    else fail(`Unresolved import "${s}" in ${relative(rootDir, f)}`);
  }
}
const state = new Map(), stack = [];
const visit = f => {
  state.set(f, 1); stack.push(f);
  for (const t of graph.get(f) || []) {
    if (state.get(t) === 1) fail("Import cycle: " + [...stack.slice(stack.indexOf(t)), t].map(x => relative(rootDir, x)).join(" -> "));
    if (!state.has(t)) visit(t);
  }
  stack.pop(); state.set(f, 2);
};
for (const f of files) if (!state.has(f)) visit(f);
console.log(`OK: no import cycles across ${files.length} source file(s)`);

// No-undef scan (issue #156), see scripts/undef.mjs.
for (const f of files) for (const name of undefinedNames(readFileSync(f, "utf8")))
  fail(`Undefined name ${name} in ${relative(rootDir, f)} (not imported or declared there)`);
console.log("OK: no undefined capitalized names");
