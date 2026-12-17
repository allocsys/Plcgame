// Boundary, import-cycle and size checks for next/ (S1-T5, plan.md 5 and 9.3).
// Undefined-name and type errors are covered by `tsc --noEmit`, which
// `npm run check` runs before this script.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const MAX_LINES = 400;
const PURE_LAYERS = ["sim", "rules"];
const FORBIDDEN_LAYERS = ["render", "ui", "platform", "app", "director"];
const BANNED_IDENTIFIERS = [
  "window", "document", "localStorage", "sessionStorage", "navigator",
  "location", "fetch", "performance", "Date", "requestAnimationFrame",
  "setTimeout", "setInterval", "XMLHttpRequest", "WebSocket", "alert",
];

let failures = 0;
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  failures += 1;
};

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });

const srcDir = join(root, "src");
const testsDir = join(root, "tests");
const srcFiles = walk(srcDir);
const allFiles = [...srcFiles, ...walk(testsDir)];
const rel = (path) => relative(root, path);

// Strip comments and string literals so banned-identifier and any/@ts-ignore
// scans only see code.
const strip = (code) =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ")
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');

const importSpecs = (code) => [
  ...code.matchAll(/\b(?:import|export)\s[^"']*?from\s*["']([^"']+)["']/g),
  ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
  ...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
].map((match) => match[1]);

// File size (plan.md 12.12: about 400 lines at most).
for (const file of allFiles) {
  const lines = readFileSync(file, "utf8").split("\n").length;
  if (lines > MAX_LINES) fail(`${rel(file)} is ${lines} lines (max ${MAX_LINES})`);
}

// Import graph: unresolved imports and cycles across src/.
const graph = new Map(srcFiles.map((file) => [file, []]));
for (const file of srcFiles) {
  const code = readFileSync(file, "utf8");
  for (const spec of importSpecs(code)) {
    if (!spec.startsWith(".")) continue;
    const target = resolve(dirname(file), spec);
    if (!existsSync(target)) {
      fail(`unresolved import "${spec}" in ${rel(file)}`);
    } else if (graph.has(target)) {
      graph.get(file).push(target);
    }
  }
}
const visitState = new Map();
const stack = [];
const visit = (file) => {
  visitState.set(file, 1);
  stack.push(file);
  for (const target of graph.get(file) ?? []) {
    if (visitState.get(target) === 1) {
      fail("import cycle: " + [...stack.slice(stack.indexOf(target)), target].map(rel).join(" -> "));
    } else if (!visitState.has(target)) {
      visit(target);
    }
  }
  stack.pop();
  visitState.set(file, 2);
};
for (const file of srcFiles) if (!visitState.has(file)) visit(file);

// Boundary: sim/ and rules/ import nothing from the other layers or from
// packages, and touch no DOM or wall-clock globals (plan.md 5).
for (const file of srcFiles) {
  const layer = relative(srcDir, file).split("/")[0];
  const raw = readFileSync(file, "utf8");
  const code = strip(raw);
  if (/\bany\b/.test(code)) fail(`${rel(file)} uses any (plan.md 9.3)`);
  if (raw.includes("@ts-ignore") || raw.includes("@ts-expect-error")) {
    fail(`${rel(file)} uses a ts suppression comment (plan.md 9.3)`);
  }
  if (!PURE_LAYERS.includes(layer)) continue;
  for (const spec of importSpecs(raw)) {
    if (!spec.startsWith(".")) {
      fail(`${rel(file)} imports package "${spec}"; ${layer}/ must stay dependency-free`);
      continue;
    }
    const targetLayer = relative(srcDir, resolve(dirname(file), spec)).split("/")[0];
    if (FORBIDDEN_LAYERS.includes(targetLayer)) {
      fail(`${rel(file)} imports from ${targetLayer}/; ${layer}/ must not`);
    }
  }
  for (const name of BANNED_IDENTIFIERS) {
    if (new RegExp(`\\b${name}\\b`).test(code)) {
      fail(`${rel(file)} uses banned global ${name}; ${layer}/ must stay pure`);
    }
  }
  if (/\bMath\s*\.\s*random\b/.test(code)) {
    fail(`${rel(file)} uses Math.random; draws come from the seeded PRNG`);
  }
}

if (failures > 0) {
  console.error(`check.mjs: ${failures} failure(s)`);
  process.exit(1);
}
console.log(
  `OK: boundary, import cycles and file size across ${srcFiles.length} src file(s), ${allFiles.length} checked file(s)`,
);
