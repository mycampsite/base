// Tests for which drawing follows which shot (shotkeys.js). Run: node tests/shotkeys.test.js
"use strict";
const assert = require("assert");
const K = require("../shotkeys.js");

let passed = 0, failed = 0;
function test(name, fn){ try{ fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); } }

console.log("Shot keys");
const rows = (words) => words.map((d, i) => K.row({ key: "shot:sa:" + (i + 1), desc: d }));
const k = (n) => "shot:sa:" + n;

test("deleting a shot: every shot below it keeps its own drawing", () => {
  assert.deepStrictEqual(K.removed(rows(["a", "b", "c", "d"]), rows(["a", "c", "d"]), k(2)), { moves: { [k(2)]: k(3), [k(3)]: k(4) }, clear: [k(4)], lost: [] });
  assert.deepStrictEqual(K.removed(rows(["a", "b"]), rows(["a"]), k(2)), { moves: {}, clear: [k(2)], lost: [] });
});
test("keys that don't count down stay where they are", () => {
  const b = [{ key: "id:x", sig: "1" }, { key: "id:y", sig: "2" }, { key: "id:z", sig: "3" }];
  assert.deepStrictEqual(K.removed(b, [b[0], b[2]], "id:y"), { moves: {}, clear: ["id:y"], lost: [] });
});
test("nothing was deleted, or it can't be told: no drawing moves", () => {
  assert.deepStrictEqual(K.removed(rows(["a", "b"]), rows(["a", "b"]), k(1)), { none: true });
  assert.strictEqual(K.removed(rows(["a", "b", "c"]), rows(["x", "y", "z"]), k(1)), null);
  assert.strictEqual(K.removed(rows(["a", "b"]), rows(["a"]), "shot:sa:9"), null);
});
test("a teammate adds a shot in the same moment", () => {
  assert.deepStrictEqual(K.removed(rows(["a", "b", "c"]), rows(["a", "c", ""]), k(2)).moves, { [k(2)]: k(3) });
});
test("the same deletion landing twice names the extra shot that went", () => {
  const r = K.removed(rows(["a", "b", "c", "d"]), rows(["a", "d"]), k(2));
  assert.deepStrictEqual(r.lost, [k(3)]); assert.deepStrictEqual(r.moves, { [k(2)]: k(4) });
});
test("the row just added is the new last one", () => {
  assert.strictEqual(K.added(rows(["a"]), rows(["a", ""])), k(2)); assert.strictEqual(K.added(rows(["a"]), rows(["a"])), "");
});
test("an edit held by an outage finds its shot again, and never guesses", () => {
  const sh = (n, d) => ({ key: k(n), desc: d });
  assert.strictEqual(K.findAgain([sh(1, "a"), sh(2, "b")], sh(2, "b"), ["notes"]), k(2));
  assert.strictEqual(K.findAgain([sh(1, "b"), sh(2, "c")], sh(2, "b"), ["notes"]), k(1));
  assert.strictEqual(K.findAgain([sh(1, "b"), sh(2, "b")], sh(3, "b"), ["notes"]), "");   // two alike
  assert.strictEqual(K.findAgain([sh(1, "")], sh(2, ""), ["notes"]), "");                  // a blank shot fits any blank row
});
test("strokes replay in the order they were drawn, whatever the letter case", () => {
  assert.deepStrictEqual(["-Ob", "-OZ", "-Oa", "l1"].sort(K.strokeOrder), ["-OZ", "-Oa", "-Ob", "l1"]);
});
test("the scene in a shot's key", () => { assert.strictEqual(K.sceneKey("shot:n4:2"), "n4"); assert.strictEqual(K.sceneKey("shot:a:b:2"), "a:b"); });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
