import test from "node:test";
import assert from "node:assert/strict";
import { undefinedNames } from "../scripts/undef.mjs";

test("a name that is used but not imported is reported", () => {
  assert.deepEqual(undefinedNames('import Feed from "./feed.js";\nFeed.pops(); Sfx.play("x");'), ["Sfx"]);
});

test("an apostrophe in a comment does not hide the code after it", () => {
  assert.deepEqual(undefinedNames("// what's here\nZzz.q();\n// isn't it\n"), ["Zzz"]);
});

test("template interpolations are scanned", () => {
  assert.deepEqual(undefinedNames("const a = `x ${Zzz.q()} y`;"), ["Zzz"]);
});

test("a second destructuring after a comma declares its names", () => {
  assert.deepEqual(undefinedNames("const { a } = c, { FOOD } = E;\nFOOD.flatMap(x);"), []);
});

test("names in strings and comments are ignored", () => {
  assert.deepEqual(undefinedNames('const s = "Nope.x"; /* Other.y() */ // More(z)'), []);
});
