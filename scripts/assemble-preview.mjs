// Assemble the preview deployment output (S1-T11, plan.md 12.10): one
// static folder containing every old-site file byte-identical to the repo,
// plus the new game's Vite build under next/. Vercel runs this as its build
// step (see vercel.json); it can also be run locally to inspect the output.
//
// "Old site" is everything in the repo root except the paths that were
// never part of the served game or must not be copied into themselves:
// .git, .github, .vercel, node_modules, the output folder, and next/
// (whose place in the output is taken by the Vite build). Everything else
// — index.html, app/, engine/, view/, game.js, and also plan.md, tests/,
// scripts/ exactly as they are served today — is copied unchanged.
//
// After copying, every old file is hash-compared against its source and
// the script exits nonzero on any mismatch, so each deploy proves the old
// site is unaffected. Rollback is reverting the S1-T11 PR, which removes
// the build step and returns Vercel to serving the repo root as before.
//
// Usage: node scripts/assemble-preview.mjs [outDir] [--next-dist <dir>]
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXCLUDED = new Set([".git", ".github", ".vercel", "node_modules", "next"]);

const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function walk(dir, base, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, base, out);
    else if (entry.isFile()) out.push(relative(base, path));
  }
  return out;
}

// Assemble rootDir + nextDistDir into outDir. Returns the sorted list of
// old files copied. Throws on a missing next build or a hash mismatch.
export function assemblePreview({ rootDir, nextDistDir, outDir }) {
  const root = resolve(rootDir);
  const nextDist = resolve(nextDistDir);
  const out = resolve(outDir);
  if (!existsSync(join(nextDist, "index.html"))) {
    throw new Error(`next build not found at ${nextDist} (run npm run build in next/ first)`);
  }
  if (out === root || root.startsWith(out + "/")) {
    throw new Error(`output folder ${out} must not contain the repo root`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const oldFiles = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (EXCLUDED.has(entry.name)) continue;
    const source = join(root, entry.name);
    if (resolve(source) === out) continue;
    if (entry.isDirectory()) {
      cpSync(source, join(out, entry.name), { recursive: true });
      walk(source, root, oldFiles);
    } else if (entry.isFile()) {
      cpSync(source, join(out, entry.name));
      oldFiles.push(entry.name);
    }
  }
  cpSync(nextDist, join(out, "next"), { recursive: true });

  // Proof: every old file present and byte-identical in the output.
  for (const file of oldFiles) {
    const copied = join(out, file);
    if (!existsSync(copied) || !statSync(copied).isFile()) {
      throw new Error(`old file missing from output: ${file}`);
    }
    if (hash(join(root, file)) !== hash(copied)) {
      throw new Error(`old file changed in output: ${file}`);
    }
  }
  if (!existsSync(join(out, "next", "index.html"))) {
    throw new Error("next/index.html missing from output");
  }
  return oldFiles.sort();
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const args = process.argv.slice(2);
  const distFlag = args.indexOf("--next-dist");
  const nextDistDir = distFlag >= 0 ? args[distFlag + 1] : join(root, "next", "dist");
  const positional = args.filter((a, i) => !a.startsWith("--") && i !== distFlag + 1);
  const outDir = positional[0] ? resolve(positional[0]) : join(root, "dist-preview");
  try {
    const oldFiles = assemblePreview({ rootDir: root, nextDistDir, outDir });
    console.log(
      `assemble-preview: ${oldFiles.length} old files byte-identical, ` +
        `next build under ${join(outDir, "next")}`,
    );
  } catch (error) {
    console.error(`assemble-preview FAILED: ${error.message}`);
    process.exit(1);
  }
}
