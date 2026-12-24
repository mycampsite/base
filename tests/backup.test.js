// Tests for the project backup (backup.js): everything is in the file, and nothing unread passes for empty. Run: node tests/backup.test.js
"use strict";
const assert = require("assert");
const B = require("../backup.js");

let passed = 0, failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const PROJECT = { name: "River: bend", owner: "u1", members: { u1: { role: "owner", email: "someone@example.com" } }, presence: { u1: { t: { a: "Sc 1" } } }, scripts: { f1: true },
  production: { days: [{ id: "d1", scenes: ["s1"] }, { id: "d2" }], versions: [{ id: "v1" }] }, breakdown: { f1: { tags: { a: 1 } } }, layouts: { l1: { name: "Kitchen" } }, calendar: { e1: { name: "Recce" } }, ideas: { areas: { loose: { name: "Loose ideas", order: 1 } }, notes: { n1: { area: "loose", order: 1, at: 1, text: "A held breath", votes: { u1: true } }, n2: { area: "loose", order: 2, at: 2, text: "Binned", del: 5 } } }, prodDocs: { x: { name: "Budget" } }, pending: { "x@example.com": 1 } };
const BOARD = { panels: { p1: { strokes: { a: { pts: "[]" } } }, p2: { ref: { imageId: "i" } }, p3: {} }, order: { s1: ["p1"] } };
const ANSWERS = { load: { ok: true, doc: { title: { title: "RIVERBEND" }, lines: [{ id: "l1" }] }, file: { modified: "2026-12-24" }, live: { room: "secretroom", prev: ["oldroom"] } },
  treatmentload: { ok: true, exists: true, doc: { pages: [1] } }, shotlistdata: { ok: true, scenes: [{ n: 1 }], shots: [{ key: "k" }] }, boarddata: { ok: true, cast: [{ name: "MAGGIE" }], locations: [] } };
const source = (over) => Object.assign({ project: async () => PROJECT, load: async (a) => ANSWERS[a], access: async () => {}, room: async (r) => (r === "secretroom" ? BOARD : null) }, over);

test("scenes removed on the storyboard are in the file, with their shots", async () => {
  const removed = [{ key: "s2", set: "UTE", shots: [{ key: "shot:s2:1", desc: "The dash" }] }];
  const b = await B.collect("p1", source({ load: async (a) => (a === "shotlistdata" ? Object.assign({ removed }, ANSWERS[a]) : ANSWERS[a]) }));
  assert.deepStrictEqual(b.scripts[0].shotlist.removed, removed);
});
test("holds every part of the project", async () => {
  const b = await B.collect("p1", source());
  assert.deepStrictEqual([b.project.production, b.project.breakdown, b.project.layouts, b.project.calendar, b.project.prodDocs], [PROJECT.production, PROJECT.breakdown, PROJECT.layouts, PROJECT.calendar, PROJECT.prodDocs]);
  assert.deepStrictEqual(b.project.ideas, PROJECT.ideas);                      // the Ideas tab: every idea, with its votes and comments, and the Bin
  const s = b.scripts[0];
  assert.strictEqual(s.title, "RIVERBEND"); assert.deepStrictEqual(s.script, ANSWERS.load.doc); assert.deepStrictEqual(s.treatment, { pages: [1] });
  assert.deepStrictEqual(s.shotlist.shots, [{ key: "k" }]); assert.deepStrictEqual(s.storyboards, [BOARD]); assert.strictEqual(s.board.cast[0].name, "MAGGIE");
  assert.deepStrictEqual(b.missing, []);
  assert.strictEqual(B.summary(b), "1 script, 1 treatment, 1 shot, 2 storyboard drawings, 2 shoot days, 1 layout, 1 calendar entry, 2 ideas");
});
test("leaves out the member list, who's online and the room keys", async () => {
  const text = JSON.stringify(await B.collect("p1", source()));
  assert.ok(!/example\.com|secretroom|oldroom|presence/.test(text), text);
});
test("a part that can't be read is named, and the file says incomplete", async () => {
  const b = await B.collect("p1", source({ room: async (r) => { if(r === "secretroom") throw new Error("PERMISSION_DENIED"); return null; }, load: async (a) => (a === "treatmentload" ? { ok: false, error: "Drive is busy" } : ANSWERS[a]) }));
  assert.deepStrictEqual(b.missing.map((m) => m.what), ["The treatment for RIVERBEND", "The storyboard for RIVERBEND"]);
  assert.ok(/\(incomplete\)\.json$/.test(B.fileName(b)));
  assert.deepStrictEqual(b.scripts[0].script, ANSWERS.load.doc, "the rest is still there");
});
test("a script that can't be opened doesn't hide its storyboard being missing too", async () => {
  const b = await B.collect("p1", source({ load: async (a) => { if(a === "load") throw new Error("timed out"); return ANSWERS[a]; } }), { titleOf: () => "River" });
  assert.deepStrictEqual(b.missing.map((m) => m.what), ["The script River", "The storyboard for River"]);
});
test("things never made aren't reported as missing", async () => {
  const b = await B.collect("p1", source({ room: async () => null, load: async (a) => (a === "load" ? ANSWERS.load : a === "treatmentload" ? { ok: true, exists: false } : { ok: false, reason: "none" }) }));
  assert.deepStrictEqual(b.missing, []); assert.strictEqual(b.scripts[0].treatment, undefined); assert.strictEqual(b.scripts[0].shotlist, undefined);
});
test("drawings still waiting in an older room come too; one that won't open is only a note", async () => {
  const both = await B.collect("p1", source({ room: async (r) => ({ from: r === "oldroom" ? "old" : "new" }) }));
  assert.deepStrictEqual(both.scripts[0].storyboards, [{ from: "new" }, { from: "old" }]);
  const shut = await B.collect("p1", source({ room: async (r) => { if(r === "oldroom") throw new Error("denied"); return BOARD; } }));
  assert.deepStrictEqual(shut.missing, []); assert.strictEqual(shut.notes.length, 1);
});
test("no project, no file", async () => { await assert.rejects(B.collect("p1", source({ project: async () => null }))); });
test("a project with no script still backs up, under a safe file name", async () => {
  const b = await B.collect("p1", source({ project: async () => ({ name: "A/B: test", layouts: { l: {} } }) }), { now: 0 });
  assert.strictEqual(b.scripts.length, 0); assert.ok(/^A-B- test - Camp backup \d{4}-\d\d-\d\d \d{4}\.json$/.test(B.fileName(b)), B.fileName(b));
});

(async () => {
  console.log("Project backup");
  for(const [name, fn] of tests){ try{ await fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); } }
  console.log(`\n${passed} passed, ${failed} failed`);
  if(failed) process.exit(1);
})();
