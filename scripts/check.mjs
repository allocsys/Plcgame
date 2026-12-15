// Parses every inline <script> in index.html so syntax errors fail CI.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);

if (!blocks.length) {
  console.error("No inline <script> found in index.html");
  process.exit(1);
}

blocks.forEach((code, i) => {
  try {
    new vm.Script(code, { filename: `index.html#script${i + 1}` });
  } catch (e) {
    console.error(e.stack);
    process.exit(1);
  }
});

console.log(`OK: ${blocks.length} inline script(s) parsed`);
