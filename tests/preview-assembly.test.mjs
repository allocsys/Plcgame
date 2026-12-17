// Preview assembly proof (S1-T11, plan.md 12.10): the assembled output
// contains every old-site file byte-identical, the new build under next/,
// and nothing from the excluded paths. Uses a fixture tree so it runs in
// the old suite without a Vite build; the real assembly is exercised by
// the Vercel build step and locally via scripts/assemble-preview.mjs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assemblePreview } from "../scripts/assemble-preview.mjs";

function fixture() {
  const base = mkdtempSync(join(tmpdir(), "preview-assembly-"));
  const root = join(base, "repo");
  const nextDist = join(base, "next-dist");
  const out = join(base, "out");
  const write = (dir, file, content) => {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), content);
  };
  // Old site, including binary content and nested folders.
  write(root, "index.html", "<html>old game</html>");
  write(root, "game.js", "export {};\n");
  write(root, "app/main.js", "console.log('old');\n");
  write(root, "view/style.css", "body { color: red; }\n");
  write(root, "plan.md", "# plan\n");
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "assets/blob.bin"), Buffer.from([0, 1, 2, 250, 251, 255]));
  // Excluded paths must not leak into the output as themselves.
  write(root, ".github/workflows/ci.yml", "name: CI\n");
  write(root, "next/src/app/main.ts", "export {};\n");
  write(root, "next/package.json", "{}\n");
  // The Vite build that takes next/'s place.
  write(nextDist, "index.html", "<html>new game</html>");
  write(nextDist, "assets/index-abc.js", "console.log('new');\n");
  return { root, nextDist, out };
}

test("assembled output keeps every old file byte-identical", () => {
  const { root, nextDist, out } = fixture();
  const oldFiles = assemblePreview({ rootDir: root, nextDistDir: nextDist, outDir: out });
  assert.deepEqual(oldFiles, [
    "app/main.js", "assets/blob.bin", "game.js", "index.html", "plan.md", "view/style.css",
  ]);
  for (const file of oldFiles) {
    assert.deepEqual(readFileSync(join(out, file)), readFileSync(join(root, file)), file);
  }
  assert.equal(readFileSync(join(out, "next/index.html"), "utf8"), "<html>new game</html>");
  assert.equal(
    readFileSync(join(out, "next/assets/index-abc.js"), "utf8"), "console.log('new');\n",
  );
  assert.ok(!existsSync(join(out, ".github")), ".github excluded");
  assert.ok(!existsSync(join(out, "next/src")), "next sources replaced by the build");
  assert.ok(!existsSync(join(out, "next/package.json")), "next package.json not served");
});

test("assembly refuses a missing next build", () => {
  const { root, out } = fixture();
  assert.throws(
    () => assemblePreview({ rootDir: root, nextDistDir: join(root, "nope"), outDir: out }),
    /next build not found/,
  );
});
