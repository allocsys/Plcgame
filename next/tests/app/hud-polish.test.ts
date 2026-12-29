// HUD polish: goal corner styled, sheets capped at 55dvh, panels
// replace (ambient zones yield), tap targets >=44, animations on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = (p: string): string =>
  readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const colony = css("src/app/colony.css");
const hud = css("src/ui/hud.css");
const corner = css("src/ui/hud-corner.css");
const all = [colony, hud, corner, css("src/ui/hud-craft.css"),
  css("src/ui/hud-party.css"), css("src/ui/hud-cues.css")].join("\n");

test("hud: goal corner has a zone, not in-flow overlap", () => {
  assert.match(corner, /\.hud-corner \{[^}]*position: fixed/);
  assert.match(corner, /\.hud-goal \{/);
  assert.match(corner, /\.hud-condition \{/);
});

test("hud: every sheet caps at 55dvh, none at 72dvh", () => {
  assert.doesNotMatch(all, /72dvh/);
  assert.match(colony, /\.colony-tasks \{[^}]*max-height: 55dvh/);
  assert.match(colony, /\.colony-inspector \{[^}]*max-height: 55dvh/);
  assert.match(hud, /\.hud-sheet \{[^}]*max-height: 55dvh/);
});

test("hud: panels replace ambient zones; adrift hides colony chrome", () => {
  assert.match(colony, /:has\(\.colony-inspector:not\(\[hidden\]\)\) \.hud-messages/);
  assert.match(colony, /body\.adrift \.colony-cards/);
  assert.match(colony, /grid-template-areas: "dot name glyph" "dot mood signs"/);
});

test("hud: small tap targets raised to 44px, animations always on", () => {
  assert.match(hud, /\.hud-ai-check \{ width: 44px; height: 44px/);
  assert.match(css("src/ui/hud-party.css"),
    /\.hud-party-doing-line \{[^}]*min-height: 44px/);
  assert.doesNotMatch(all, /prefers-reduced-motion/);
});
