// Syntax-checks every script index.html uses (inline or local <script src>), classic or module,
// and verifies that referenced local scripts and stylesheets exist. Fails CI on any problem.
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

const sources = []; // [name, code, isModule]
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
  const attrs = m[1], src = attrs.match(/\bsrc="([^"]+)"/)?.[1], isModule = /\btype="module"/.test(attrs);
  if (src) { if (!/^https?:/.test(src)) sources.push([src, readLocal(src, "script"), isModule]); }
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
