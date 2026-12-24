// What the "Add to budget" form accepts and sends. Run: node tests/budgetadd.test.js
"use strict";
const assert = require("assert"), B = require("../budgetadd.js");
let passed = 0, failed = 0;
const test = (name, fn) => { try{ fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + e.message); } };

test("amounts: dollars and thousands are read, empty stays empty, anything else is refused", () => {
  assert.deepStrictEqual(["$1,200", "12.50", " 0 ", "", "1,20", "ten", "-5", "1e9", "=A1"].map(B.amount), [1200, 12.5, 0, "", null, null, null, null, null]);
});
test("crew needs a role; empty days and rate are left for the budget to fill in", () => {
  assert.strictEqual(B.itemOf("crew", { role: " " }, "1").field, "role");
  assert.deepStrictEqual(B.itemOf("crew", { role: "Best  boy", days: "", rate: "" }, "1").item, { kind: "crew", id: "1", role: "Best boy", dept: "", days: "", rate: "" });
});
test("a cost needs an area; a price without a quantity means one of it", () => {
  assert.strictEqual(B.itemOf("line", { desc: "Hall" }, "1").field, "where");
  assert.strictEqual(B.itemOf("line", { desc: "Hall", where: "2400", rate: "90" }, "1").item.qty, 1);
  assert.strictEqual(B.itemOf("line", { desc: "Hall", where: "2400" }, "1").item.qty, "");
  assert.strictEqual(B.itemOf("line", { desc: "Hire", where: "new:a1", rate: "9" }, "2").item.area, "a1");
});
test("the same new area can't be on the list twice, and taking it off takes its lines", () => {
  const a = B.itemOf("area", { name: "Drones" }, "a1", []).item, l = B.itemOf("line", { desc: "Hire", where: "new:a1", rate: "9" }, "l1").item;
  assert.strictEqual(B.itemOf("area", { name: "drones" }, "a2", [a]).field, "name");
  assert.deepStrictEqual(B.without([a, l], "a1"), []);
  assert.deepStrictEqual(B.payload([a, l]), { areas: [{ id: "a1", name: "Drones", group: "Production" }], lines: [{ id: "l1", desc: "Hire", qty: 1, unit: "", rate: 9, notes: "", area: "a1" }], crew: [] });
});
console.log("\n" + passed + " passed, " + failed + " failed");
if(failed) process.exit(1);
