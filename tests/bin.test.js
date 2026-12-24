// Tests for the Bin (bin.js): a deleted storyboard comes back whole, nobody's drawing is lost on the way, and each drawing
// finds its own shot again when the Shot List changed in between. Run: node tests/bin.test.js
"use strict";
const assert = require("assert");
const B = require("../bin.js"), KEYS = require("../shotkeys.js");
let passed = 0, failed = 0; const tests = [], test = (n, f) => tests.push([n, f]);
const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));

// ---- a made-up database that stores like Firebase, and a Shot List that numbers its shots like the Google script ----
function camp(){
  const db = { rooms: {} }, log = [], hooks = {}; let clock = 1e12, scenes = { s1: ["Wide", "Map", "Close"], s2: ["Door", ""] };
  const parts = (p) => p.split("/").filter(Boolean);
  const read = (p) => copy(parts(p).reduce((o, k) => (o && typeof o === "object" ? o[k] : null), db));
  const write = (p, v) => { const ps = parts(p), last = ps.pop(), trail = [db]; let o = db;
    for(const k of ps){ if(!o[k] || typeof o[k] !== "object") o[k] = {}; o = o[k]; trail.push(o); }
    if(v == null) delete o[last]; else o[last] = copy(v);
    for(let i = trail.length - 1; i > 0; i--) if(!Object.keys(trail[i]).length) delete trail[i - 1][ps[i - 1]]; };
  const shots = () => ({ ok: true, scenes: Object.keys(scenes).map((s, i) => ({ n: i + 1, id: s, set: s.toUpperCase() })),
    shots: Object.keys(scenes).flatMap((s, i) => scenes[s].map((desc, j) => ({ key: "shot:" + s + ":" + (j + 1), scene: i + 1, shot: (i + 1) + String.fromCharCode(65 + j), desc, status: "Planned" }))) });
  const io = (id) => ({
    get: async (p) => { if(hooks.get) await hooks.get(p); return read(p); },
    update: async (up) => { if(hooks.update) await hooks.update(up); Object.keys(up).forEach((p) => write(p, up[p])); log.push(Object.keys(up)); },
    // like Firebase: asked first with nothing in hand, then again with what's really there
    change: async (p, fn) => { if(hooks.change) await hooks.change(p); fn(null); const v = fn(read(p)); if(v === undefined) return false; write(p, v); return true; },
    post: async (b) => { log.push(b.action); return hooks.post ? hooks.post(b) : { ok: true }; },
    shots: async () => (hooks.shots ? hooks.shots() : shots()), now: () => (clock += 1), uid: "u-" + id, lockId: "lock-" + id
  });
  return { db, read, write, io: io("a"), other: io("b"), hooks, log, scenes, set: (s) => { scenes = s; Object.assign(this || {}, {}); }, list: shots, later: (ms) => { clock += ms; } };
}
const ink = (t) => ({ strokes: { ["-" + t]: { pts: "[[" + t.length + ",1]]", who: t } } });
const BOARD = { aspect: 1.85, order: { s1: ["shot:s1:2", "shot:s1:1", "shot:s1:3"] }, blockSets: "{\"Pub\":[]}", setLocks: { s1: true },
  panels: { "shot:s1:1": Object.assign(ink("wide"), { name: "Opening" }), "shot:s1:2": { ref: { imageId: "img" }, blocking: "{\"objs\":[1]}" }, "shot:s1:3": ink("close"), "shot:s2:1": ink("door"), "shot:s2:2": ink("blank"),
    bin_old: Object.assign(ink("deleted"), { meta: "{\"st\":\"done\",\"at\":5}" }) } };
const R = "rooms/live/storyboard";
const start = () => { const c = camp(); c.write(R, BOARD); return c; };
const whoIs = (b) => { const o = {}; Object.keys(b.panels || {}).forEach((k) => { const s = b.panels[k].strokes; o[k] = s ? Object.values(s)[0].who : b.panels[k].ref ? "map" : ""; }); return o; };

test("a storyboard comes back exactly as it was, locks, sets, frame, order and deleted shots included", async () => {
  const c = start(), t = await B.toss(c.io, "live", []);
  assert.ok(t.id); assert.strictEqual(c.read(R), null, "the board is empty");
  const l = await B.list(c.io, "live", []); assert.strictEqual(l.length, 1); assert.strictEqual(l[0].drawings, 5);
  const r = await B.back(c.io, "live", [], t.id);
  assert.deepStrictEqual(c.read(R), BOARD); assert.strictEqual(c.read("rooms/live/storyboardBin"), null);
  assert.deepStrictEqual([r.drawings, r.moved, r.aside, r.swapped], [5, 0, 0, false]); assert.ok(c.log.includes("sb_mark"));
});
test("a storyboard started since goes to the Bin, and can be swapped back", async () => {
  const c = start(), a = await B.toss(c.io, "live", []), fresh = { panels: { "shot:s1:1": ink("new") } };
  c.write(R, fresh);
  assert.strictEqual((await B.back(c.io, "live", [], a.id)).swapped, true); assert.deepStrictEqual(c.read(R), BOARD);
  const [x] = await B.list(c.io, "live", []); assert.notStrictEqual(x.id, a.id);
  await B.back(c.io, "live", [], x.id); assert.deepStrictEqual(c.read(R), fresh);
  assert.strictEqual((await B.list(c.io, "live", [])).length, 1);
});
test("a line drawn while it is being deleted is in the copy", async () => {
  const c = start(); let n = 0;
  c.hooks.change = async (p) => { if(p === R && n++ < 2) c.write(R + "/panels/shot:s1:1/strokes/late" + n, { pts: "[]" }); };
  const t = await B.toss(c.io, "live", []), kept = c.read("rooms/live/storyboardBin/boards/" + t.id);
  assert.ok(kept.panels["shot:s1:1"].strokes.late1 && kept.panels["shot:s1:1"].strokes.late2); assert.strictEqual(c.read(R), null);
});
test("someone who never stops drawing: nothing is deleted and no copy is left behind", async () => {
  const c = start(); let n = 0; c.hooks.change = async (p) => { if(p === R) c.write(R + "/panels/shot:s1:1/strokes/late" + n++, { pts: "[]" }); };
  await assert.rejects(B.toss(c.io, "live", []), /drawing on this storyboard right now/);
  assert.ok(c.read(R).panels["shot:s1:3"]); assert.strictEqual(c.read("rooms/live/storyboardBin"), null); assert.strictEqual(c.read(R + "/lock"), null);
});
test("while someone else is changing shots, neither way goes ahead", async () => {
  const c = start(); c.write(R + "/lock", { id: "theirs", at: 1e12 });
  await assert.rejects(B.toss(c.io, "live", []), /adding, moving or deleting shots/); assert.deepStrictEqual(c.read(R).panels, BOARD.panels); assert.strictEqual(c.read(R + "/lock").id, "theirs");
  c.write(R + "/lock/at", 1); assert.ok((await B.toss(c.io, "live", [])).id, "a lock that ran out doesn't count");
});
test("a half-finished shot deletion has to finish first", async () => {
  const c = start(); c.write(R + "/panels/bin_x", { meta: "{\"st\":\"pending\"}" });
  await assert.rejects(B.toss(c.io, "live", []), /still being deleted/); assert.ok(c.read(R).panels["shot:s1:1"]);
});
test("putting back waits for a shot someone has open", async () => {
  const c = start(), t = await B.toss(c.io, "live", []);
  c.write("rooms/live/storyboardPresence/u9", { s: "shot:s1:1", h: 1e12 }); await assert.rejects(B.back(c.io, "live", [], t.id), /has a shot open/);
  c.write("rooms/live/storyboardPresence/u9", { s: "", h: 1e12 }); await B.back(c.io, "live", [], t.id); assert.deepStrictEqual(c.read(R), BOARD);
});
test("if the Shot List or Drive can't answer, nothing changes", async () => {
  const c = start(); c.hooks.shots = () => ({ ok: false, error: "busy" });
  await assert.rejects(B.toss(c.io, "live", []), /couldn't read the Shot List/); assert.deepStrictEqual(c.read(R), BOARD);
  c.hooks.shots = null; const t = await B.toss(c.io, "live", []); c.hooks.post = () => ({ ok: false, error: "This script is view only." });
  await assert.rejects(B.back(c.io, "live", [], t.id), /view only/); assert.strictEqual(c.read(R), null); assert.strictEqual((await B.list(c.io, "live", [])).length, 1);
});
test("a write that fails half way leaves the storyboard, or its copy, whole", async () => {
  for(let fail = 1; fail < 12; fail++){
    const c = start(); let n = 0; c.hooks.update = async () => { if(++n === fail) throw new Error("offline"); };
    const t = await B.toss(c.io, "live", []).catch(() => null); c.hooks.update = null; c.later(200000);
    const there = c.read(R), l = await B.list(c.io, "live", []);
    if(there) assert.deepStrictEqual(there, BOARD); else assert.deepStrictEqual(c.read("rooms/live/storyboardBin/boards/" + l[0].id), BOARD);
    if(!t || !t.id) continue;
    let m = 0; c.hooks.update = async () => { if(++m === fail) throw new Error("offline"); };
    await B.back(c.io, "live", [], l[0].id).catch(() => {}); c.hooks.update = null;
    if(JSON.stringify(c.read(R)) !== JSON.stringify(BOARD)){ await B.back(c.io, "live", [], l[0].id); assert.deepStrictEqual(c.read(R), BOARD); }
  }
});
test("no Shot List Sheet at all: it still goes and comes back", async () => {
  const c = start(); c.hooks.shots = () => ({ ok: false, reason: "missing" });
  const t = await B.toss(c.io, "live", []); await B.back(c.io, "live", [], t.id); assert.deepStrictEqual(c.read(R), BOARD);
});
test("drawings waiting in an older room go in the Bin too, and a Bin there moves to the new room", async () => {
  const c = start(); c.write("rooms/old/storyboard", { panels: { "shot:s1:1": ink("earlier"), "shot:s9:1": ink("nine") }, setLocks: { s2: true } });
  const t = await B.toss(c.io, "live", ["old"]); assert.strictEqual(c.read("rooms/old/storyboard"), null);
  const k = c.read("rooms/live/storyboardBin/boards/" + t.id); assert.ok(k.panels["shot:s9:1"] && k.panels["shot:s1:1"].strokes["-earlier"] && k.panels["shot:s1:1"].strokes["-wide"]); assert.deepStrictEqual(k.setLocks, { s1: true, s2: true });
  assert.strictEqual((await B.list(c.io, "newer", ["live", "old"])).length, 1); assert.strictEqual(c.read("rooms/live/storyboardBin"), null); assert.deepStrictEqual(c.read("rooms/newer/storyboardBin/boards/" + t.id), k);
});
test("an empty storyboard leaves nothing in the Bin", async () => {
  const c = camp(); c.write(R, { aspect: 2.39 }); assert.strictEqual((await B.toss(c.io, "live", [])).id, ""); assert.strictEqual(c.read("rooms/live"), null);
});
test("two people put the same one back: the second is told", async () => {
  const c = start(), t = await B.toss(c.io, "live", []); await B.back(c.io, "live", [], t.id);
  await assert.rejects(B.back(c.other, "live", [], t.id), /isn't in the Bin any more/); assert.deepStrictEqual(c.read(R), BOARD);
});
test("a big storyboard is written in pieces and comes back whole", async () => {
  const c = camp(), big = { panels: {} }; for(let i = 0; i < 30; i++) big.panels["shot:s1:" + i] = { strokes: { a: { pts: String(i).padEnd(500000, "7") } } };
  c.write(R, big); const t = await B.toss(c.io, "live", []); assert.ok(c.log.length > 5); await B.back(c.io, "live", [], t.id);
  assert.deepStrictEqual(Object.values(c.read(R).panels).filter((p) => p.strokes.a.pts.length === 500000).length + Object.keys(c.read(R).panels).filter((k) => !/shot:s1:\d+$/.test(k)).length, 30);
});

// ---- the Shot List changed while the storyboard was in the Bin ----
const rows = (...d) => d.map((desc, i) => ({ key: "shot:s1:" + (i + 1), sig: KEYS.sig({ desc }) }));
const goes = (a, b) => { const to = B.follow(rows(...a), rows(...b)); return rows(...a).map((x) => to.get(x.key)).map((v) => (v ? Number(v.split(":")[2]) : v)); };
test("which shot is which", () => {
  assert.deepStrictEqual(goes(["A", "B", "C"], ["A", "B", "C"]), [1, 2, 3]);
  assert.deepStrictEqual(goes(["A", "B", "C"], ["A", "C"]), [1, "", 2], "one deleted");
  assert.deepStrictEqual(goes(["A", "B"], ["A", "B", "", ""]), [1, 2], "two added");
  assert.deepStrictEqual(goes(["", ""], ["", "", ""]), [1, 2], "blank shots, one added");
  assert.deepStrictEqual(goes(["A", "", ""], ["", ""]), ["", 1, 2], "blank shots, the first shot deleted");
  assert.deepStrictEqual(goes(["", ""], [""]), [null, null], "one of two blank shots deleted: can't be told");
  assert.deepStrictEqual(goes(["A", "B", "C"], ["A", "B2", "C"]), [1, 2, 3], "one rewritten");
  assert.deepStrictEqual(goes(["A", "B", "Close on Ana"], ["B", "Close on Ana, slow", ""]), ["", 1, 2], "first deleted, last rewritten, one added");
  assert.deepStrictEqual(goes(["A", "B"], ["A", "New", "Newer"]), [1, null], "the last deleted and two new ones: not taken for a rewrite");
  assert.deepStrictEqual(goes(["A", "B", "C"], ["C", "A", "B"]), [2, 3, 1], "moved by hand in the Sheet");
  assert.deepStrictEqual(goes(["A"], [""]), [""], "the only shot emptied");
  assert.deepStrictEqual(goes(["", "B"], ["X", "B"]), [1, 2], "a blank one filled in");
  assert.deepStrictEqual(goes(["A", "B"], []), ["", ""], "the scene is gone");
  const kept = B.follow(rows("A", "", "", "D"), rows("A", "", "", "D").filter((_x, i) => i !== 1));
  assert.deepStrictEqual([...kept.values()], ["shot:s1:1", "", "shot:s1:3", "shot:s1:4"], "the list kept every shot's own number");
});
test("a shot deleted meanwhile: the drawings below follow, and its own waits under Deleted shots", async () => {
  const c = start(), t = await B.toss(c.io, "live", []); c.scenes.s1.splice(1, 1);
  const r = await B.back(c.io, "live", [], t.id), b = c.read(R), w = whoIs(b), aside = Object.keys(b.panels).find((k) => /^bin_back/.test(k));
  assert.strictEqual(w["shot:s1:1"], "wide"); assert.strictEqual(w["shot:s1:2"], "close"); assert.ok(!w["shot:s1:3"]); assert.strictEqual(w[aside], "map"); assert.ok(b.panels[aside].blocking);
  const m = JSON.parse(b.panels[aside].meta); assert.deepStrictEqual([m.st, m.shot, m.sceneKey, m.f.desc, m.pos, m.old], ["done", "1B", "s1", "Map", 1, false]);
  assert.deepStrictEqual(b.order.s1, ["shot:s1:1", "shot:s1:2"]); assert.strictEqual(b.panels["shot:s1:1"].name, "Opening"); assert.deepStrictEqual([r.moved, r.aside], [1, 1]);
});
test("whatever happens to the Shot List, no drawing is lost and none lands on another shot", () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for(let run = 0; run < 3000; run++){
    let id = 0; const mk = () => ({ id: ++id, desc: rnd(4) ? "d" + id : "" }), list = (rs) => rs.map((x, i) => ({ key: "shot:s:" + (i + 1), shot: "1" + (i + 1), scene: "", f: x.desc ? { desc: x.desc } : {} }));
    const was = Array.from({ length: 1 + rnd(6) }, mk), now = was.slice(), said = {}; was.forEach((x) => { said[x.id] = x.desc; });
    for(let n = rnd(4); n > 0; n--){ if(rnd(2) && now.length > 1) now.splice(rnd(now.length), 1); else now.push(mk()); }
    const board = { panels: {} }; was.forEach((x, i) => { board.panels["shot:s:" + (i + 1)] = ink("i" + x.id); });
    const w = whoIs(B.realign(board, list(was), list(now), 1000).board);
    assert.deepStrictEqual(Object.values(w).sort(), was.map((x) => "i" + x.id).sort(), "every drawing is somewhere");
    now.forEach((x, i) => { const got = w["shot:s:" + (i + 1)], mine = got && Number(got.slice(1)); if(got && x.desc && said[mine]) assert.strictEqual(mine, x.id, "on its own shot: " + JSON.stringify([was, now, w])); });
  }
});
(async () => { for(const [n, f] of tests){ try{ await f(); passed++; }catch(e){ failed++; console.log("  FAIL " + n + "\n       " + String(e && e.stack).slice(0, 900)); } } console.log(passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0); })();
