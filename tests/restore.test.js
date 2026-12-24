// Tests for "Restore from a backup" (restore.js): the preview says what would change, only ticked parts are written,
// work that can't be read or that changed since the preview is left alone, and a restore can be undone. Run: node tests/restore.test.js
"use strict";
const assert = require("assert");
const B = require("../backup.js");
const R = require("../restore.js");
const KEYS = require("../shotkeys.js");

let passed = 0, failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const copy = (v) => JSON.parse(JSON.stringify(v));
const when = (t) => "D" + new Date(t).getUTCDate();   // a fixed way to write dates, whatever the machine's language

// ---- a made-up Camp: a database that stores like Firebase, and a Drive that answers like the main script ----
const F = "scriptfile0000000000001", ROOM = "liveroom", OLD = "oldroom";
function camp(){
  const db = { projects: { p1: { name: "Riverbend", owner: "u1", members: { u1: { role: "owner", email: "someone@example.com" } }, scripts: { [F]: true },
      production: { v: 1, settings: { days: 2 }, days: [{ id: "d1", scenes: ["s1", "s2"] }, { id: "d2", scenes: ["s3"] }], updatedAt: 86400000 },
      breakdown: { [F]: { tags: { t1: { c: "props", n: "MAP" }, t2: { c: "cast", n: "MAGGIE" } }, notes: { n1: "wet" } } },
      layouts: { l1: { name: "Kitchen", at: 1, items: { i1: { t: "rect", x: 1, y: 2 } } }, l2: { name: "Yard", at: 2 } },
      calendar: { e1: { d: "2027-01-07", title: "Recce" } } } },
    rooms: { [ROOM]: { storyboard: { aspect: 2.39, order: { s1: ["shot:s1:2", "shot:s1:1"] }, lock: { id: "stale", u: "u9", at: 5 },
        panels: { "shot:s1:1": { strokes: { a: { pts: "[[1,1]]" }, b: { pts: "[[2,2]]" } } }, "shot:s1:2": { ref: { imageId: "img1" } }, bin_x1: { strokes: { z: { pts: "[]" } }, meta: "{\"at\":1}" } } },
      treatmentPresence: {}, lines: { l1: { t: "action", d: "live copy of the script" } } } } };
  const drive = { [F]: { doc: { title: { title: "RIVERBEND" }, meta: { rev: 7, fileId: F }, lines: [{ id: "a", type: "scene", runs: [{ t: "EXT. ROAD" }] }, { id: "b", type: "action", runs: [{ t: "Rain." }] }] },
      treatment: { rev: 3, pages: [{ id: "pg1" }, { id: "pg2" }], images: ["im1"] },
      shots: [{ key: "shot:s1:1", size: "WS", desc: "The ute in the rain" }, { key: "shot:s1:2", size: "CU", desc: "Maggie" }], cast: [{ name: "MAGGIE" }], prev: [] } };
  const calls = [], writes = [];
  const at = (path) => path.split("/").filter(Boolean);
  const get = (path) => { let o = db; for(const k of at(path)){ if(o == null || typeof o !== "object") return null; o = o[k]; } return o === undefined ? null : copy(o); };
  const put = (path, v) => { const ks = at(path), last = ks.pop(); let o = db; const up = []; for(const k of ks){ if(o[k] == null || typeof o[k] !== "object") o[k] = {}; up.push([o, k]); o = o[k]; }
    const t = R.tidy(v); if(t === null) delete o[last]; else o[last] = copy(v);
    for(let i = up.length - 1; i >= 0; i--){ const [p, k] = up[i]; if(!Object.keys(p[k]).length) delete p[k]; } };
  const io = {
    rooms: {}, now: () => 1e12, step: () => {}, locks: 0, deny: null,
    async update(paths){ const ks = Object.keys(paths); ks.forEach((a) => ks.forEach((b) => { if(a !== b && (b + "/").startsWith(a + "/")) throw new Error("one write inside another: " + a + " and " + b); }));
      if(io.deny && ks.some((k) => io.deny.test(k))) throw new Error("PERMISSION_DENIED");   // whole write refused: nothing lands
      writes.push(ks); ks.forEach((k) => put(k, paths[k])); },
    async get(path){ return get(path); },
    async post(body){ calls.push(body); const f = drive[body.fileId];
      if(body.action === "treatmentsave"){ if(!body.force && Number(body.baseRev || 0) !== f.treatment.rev) return { ok: true, conflict: true }; f.treatment = { rev: (f.treatment ? f.treatment.rev : 0) + 1, pages: body.doc.pages, images: body.doc.images || [] }; return { ok: true, saved: true, rev: f.treatment.rev }; }
      if(body.action === "save"){ if(body.fileId || body.pid) throw new Error("a script in the project must never be overwritten"); const id = "copy" + Object.keys(drive).length; drive[id] = { doc: body.doc, name: body.name, shots: [], cast: [], prev: [] }; return { ok: true, saved: true, created: true, fileId: id }; }
      if(body.action === "sb_mark") return { ok: true };
      throw new Error("unexpected call: " + body.action); },
    async lock(room){ const L = get("rooms/" + room + "/storyboard/lock"); if(L && L.id !== "me" && io.now() - L.at < 90000) return false; put("rooms/" + room + "/storyboard/lock", { id: "me", u: "u1", at: io.now() }); io.locks++; return true; },
    async unlock(room){ const L = get("rooms/" + room + "/storyboard/lock"); if(L && L.id === "me") put("rooms/" + room + "/storyboard/lock", null); }
  };
  // what index.html gives backup.js to read with; it also notes where each script's drawings are kept, which never goes in a file
  const source = { broken: {},
    project: async () => get("projects/p1"),
    load: async (action, id) => { if(source.broken[action]) throw new Error("Drive is busy"); const f = drive[id];
      if(action === "load"){ io.rooms[id] = { room: ROOM, prev: f.prev }; return { ok: true, doc: copy(f.doc), file: { modified: "2026-12-20T00:00:00Z" }, live: f.prev.length ? { room: ROOM, prev: f.prev } : { room: ROOM } }; }
      if(action === "treatmentload") return f.treatment ? { ok: true, exists: true, rev: f.treatment.rev, doc: { pages: copy(f.treatment.pages), images: copy(f.treatment.images) } } : { ok: true, exists: false, rev: 0 };
      if(action === "shotlistdata") return { ok: true, scenes: [{ n: 1 }], shots: copy(f.shots), removed: copy(f.removed || []) };
      return { ok: true, cast: copy(f.cast), locations: [] }; },
    access: async () => {},
    room: async (key) => { if(source.broken.room) throw new Error("PERMISSION_DENIED"); return get("rooms/" + key + "/storyboard"); } };
  const read = (now) => B.collect("p1", source, { now: now || 1e12 });
  // a file as it comes off the disk
  const file = async (now) => R.read(JSON.stringify(await read(now))).backup;
  const restore = async (backup, pick) => { const pl = R.plan(backup, await read(), { when }), ids = pick || pl.parts.filter((p) => p.can).map((p) => p.id), before = await read(); return Object.assign(await R.apply(pl, ids, before, io), { plan: pl, before }); };
  return { db, drive, io, source, calls, writes, get, put, read, file, restore };
}
const part = (pl, id) => pl.parts.find((p) => p.id === id);
const core = (b) => R.tidy({ project: b.project, scripts: b.scripts.map((s) => ({ id: s.id, treatment: s.treatment, storyboard: R.board(s.storyboards) })) });
// everyone gets on with their work after the backup
function carryOn(c){
  c.put("projects/p1/production/days", [{ id: "d1", scenes: ["s1"] }, { id: "d2", scenes: ["s3", "s2"] }, { id: "d3", scenes: [] }]);
  c.put("projects/p1/production/updatedAt", 2 * 86400000);
  c.put("projects/p1/breakdown/" + F + "/tags/t1", null); c.put("projects/p1/breakdown/" + F + "/tags/t3", { c: "props", n: "THERMOS" });
  c.put("projects/p1/layouts/l1", null); c.put("projects/p1/layouts/l3", { name: "Garage", at: 3 }); c.put("projects/p1/layouts/l2/name", "Back yard");
  c.put("projects/p1/calendar/e2", { d: "2027-01-09", title: "Tech scout" });
  c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:1/strokes/b", null); c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:3", { strokes: { n: { pts: "[[9,9]]" } } });
  c.put("rooms/" + ROOM + "/storyboard/aspect", 1.85);
  c.drive[F].treatment = { rev: 4, pages: [{ id: "pg1" }], images: [] };
  c.drive[F].doc.lines.push({ id: "c", type: "action", runs: [{ t: "A new line." }] }); c.drive[F].doc.meta.rev = 9;
}

test("a file is recognised: a project backup, a nightly database file, and nothing else", () => {
  assert.strictEqual(R.read(JSON.stringify({ kind: "camp-project-backup", v: 1, project: {}, scripts: [] })).type, "project");
  assert.strictEqual(R.read(JSON.stringify({ projects: { p1: { name: "X" } }, rooms: {} })).type, "database");
  for(const bad of ["not json", "[1,2]", "{\"a\":1}", "null", JSON.stringify({ kind: "camp-project-backup", v: 2, project: {}, scripts: [] }), JSON.stringify({ kind: "camp-project-backup", v: 1 })]) assert.throws(() => R.read(bad), /backup/i, bad);
});
test("a backup of the project as it stands has nothing to restore", async () => {
  const c = camp(), pl = R.plan(await c.file(), await c.read(), { when });
  assert.deepStrictEqual(pl.parts.map((p) => p.id + " " + p.state), ["schedule same", "breakdown same", "layouts same", "calendar same", "storyboard:" + F + " same", "treatment:" + F + " same", "script:" + F + " same"]);
  assert.ok(pl.parts.every((p) => !p.can)); assert.deepStrictEqual(pl.cautions, []);
});
test("the preview says in words what each part would change", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  const pl = R.plan(backup, await c.read(), { when }), say = (id) => part(pl, id).lines.join(" ");
  assert.strictEqual(say("schedule"), "In the backup: 2 shoot days with 3 scenes placed, last changed D2. Now: 3 shoot days with 3 scenes placed, last changed D3. Restoring removes 1 shoot day added since and changes 2 shoot days back. The whole schedule goes back to how the backup has it.");
  assert.strictEqual(say("breakdown"), "In the backup: 3 breakdown entries. Now: 3 breakdown entries. Restoring brings back 1 breakdown entry and removes 1 breakdown entry added since.");
  assert.strictEqual(say("layouts"), "In the backup: 2 layouts. Now: 2 layouts. Restoring brings back 1 layout (Kitchen), removes 1 layout added since (Garage) and changes 1 layout back (Yard).");
  assert.strictEqual(say("calendar"), "In the backup: 1 calendar entry. Now: 2 calendar entries. Restoring removes 1 calendar entry added since (Tech scout on 2027-01-09).");
  assert.strictEqual(say("storyboard:" + F), "In the backup: 2 shots with drawings. Now: 3. Restoring changes the drawings on 1 shot back, clears 1 shot drawn since the backup and puts back the frame shape.");
  assert.strictEqual(say("treatment:" + F), "In the backup: 2 pages. Now: 1 page. Restoring replaces the treatment with the backup's. It only goes ahead while nobody has the treatment open.");
  assert.ok(/^In the backup: 2 lines, saved D20\. Now: 3 lines, 1 line different\. Ticking this saves the backup's text as a new script in the Script library, called “RIVERBEND \(from backup D9\)”\. The script in the project is not changed/.test(say("script:" + F)), say("script:" + F));
  assert.ok(pl.parts.every((p) => p.can && p.state === "differs"));
});
test("restoring everything puts the project back exactly as the backup has it", async () => {
  const c = camp(), backup = await c.file(), then = core(backup); carryOn(c);
  const out = await c.restore(backup);
  assert.deepStrictEqual(out.failed, []); assert.strictEqual(out.done.length, 7);
  assert.deepStrictEqual(core(await c.read()), then);
  assert.ok((await R.plan(backup, await c.read(), { when })).parts.filter((p) => p.how === "put").every((p) => p.state === "same"), "a second look finds nothing left to put back");
});
test("the project's own breakdown categories come back with the breakdown, and aren't counted as a script", async () => {
  const c = camp(), names = { c_drone1: { l: "Drones", c: "#0ca678", o: 240, br: 120 }, sound: { h: 1 } }; c.db.projects.p1.breakdown["@cats"] = { names: copy(names) };
  const backup = await c.file(); c.db.projects.p1.breakdown["@cats"].names = { c_drone1: { l: "Drones", c: "#0ca678", o: 240, x: 1 } };
  const facts = part(await R.plan(backup, await c.read(), { when }), "breakdown").lines.join(" ");
  assert.ok(/category changes?/.test(facts) && !/2 scripts/.test(facts), facts);
  const out = await c.restore(backup, ["breakdown"]);
  assert.deepStrictEqual(out.failed, []); assert.deepStrictEqual(c.db.projects.p1.breakdown["@cats"].names, names);
});
test("only what was ticked is written", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  const was = copy(c.db), out = await c.restore(backup, ["layouts"]);
  assert.deepStrictEqual(out.done.map((d) => d.id), ["layouts"]);
  assert.deepStrictEqual(c.writes, [["projects/p1/layouts/l1", "projects/p1/layouts/l2", "projects/p1/layouts/l3"]]); assert.deepStrictEqual(c.calls, []);
  was.projects.p1.layouts = copy(backup.project.layouts); assert.deepStrictEqual(c.db, was);
});
test("a restore is undone by restoring the copy taken just before it", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  const mid = core(await c.read()), out = await c.restore(backup);
  assert.notDeepStrictEqual(core(await c.read()), mid);
  const undo = await c.restore(R.read(JSON.stringify(out.before)).backup);
  assert.deepStrictEqual(undo.failed, []); assert.deepStrictEqual(core(await c.read()), mid);
});
test("a script in the project is never overwritten: its text is saved as a new script", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  const text = copy(c.drive[F].doc), room = c.get("rooms/" + ROOM + "/lines");
  const out = await c.restore(backup, ["script:" + F]);
  assert.deepStrictEqual(out.failed, []); assert.deepStrictEqual(c.drive[F].doc, text); assert.deepStrictEqual(c.get("rooms/" + ROOM + "/lines"), room); assert.deepStrictEqual(c.writes, []);
  const made = c.calls.filter((x) => x.action === "save"); assert.strictEqual(made.length, 1);
  assert.strictEqual(made[0].name, "RIVERBEND (from backup D9)"); assert.strictEqual(made[0].doc.title.title, "RIVERBEND (from backup D9)");
  assert.deepStrictEqual(made[0].doc.lines, backup.scripts[0].script.lines); assert.deepStrictEqual([made[0].doc.meta.fileId, made[0].doc.meta.rev], ["", 0]);
});
test("a part that changed while the preview was open is left alone, and the rest still goes ahead", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  const pl = R.plan(backup, await c.read(), { when });
  c.put("projects/p1/calendar/e3", { d: "2027-01-10", title: "Added a moment ago" });   // a teammate, while the preview is on screen
  c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:4", { strokes: { q: { pts: "[]" } } });
  const out = await R.apply(pl, pl.parts.map((p) => p.id), await c.read(), c.io);
  assert.deepStrictEqual(out.failed.map((f) => f.id), ["calendar", "storyboard:" + F]); assert.ok(/changed while you were looking/.test(out.failed[0].why));
  assert.ok(c.get("projects/p1/calendar/e3") && c.get("rooms/" + ROOM + "/storyboard/panels/shot:s1:4"), "their work is still there");
  assert.deepStrictEqual(c.get("projects/p1/layouts"), backup.project.layouts);
});
test("what can't be read now is never overwritten", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  c.source.broken.room = true; c.source.broken.treatmentload = true;
  const pl = R.plan(backup, await c.read(), { when });
  assert.deepStrictEqual([part(pl, "storyboard:" + F).state, part(pl, "treatment:" + F).state], ["blocked", "blocked"]);
  // it could be read for the preview, but not for the copy taken just before writing
  c.source.broken = {}; const ok = R.plan(backup, await c.read(), { when }); c.source.broken.room = true;
  const out = await R.apply(ok, ["storyboard:" + F, "calendar"], await c.read(), c.io);
  assert.deepStrictEqual(out.failed.map((f) => f.id), ["storyboard:" + F]); assert.ok(/couldn't be read just now/.test(out.failed[0].why)); assert.deepStrictEqual(out.done.map((d) => d.id), ["calendar"]);
  assert.ok(c.get("rooms/" + ROOM + "/storyboard/panels/shot:s1:3"), "the drawings are untouched");
});
test("what a backup never read is not mistaken for empty", async () => {
  const c = camp(); c.source.broken.room = true; c.source.broken.treatmentload = true;
  const backup = await c.file(); c.source.broken = {};
  assert.strictEqual(backup.missing.length, 2, "backup.js names both");
  const pl = R.plan(backup, await c.read(), { when });
  assert.deepStrictEqual([part(pl, "storyboard:" + F).state, part(pl, "treatment:" + F).state, part(pl, "storyboard:" + F).can], ["unknown", "unknown", false]);
  assert.ok(/incomplete when it was made/.test(pl.cautions.join(" ")));
  // the script itself unread: its storyboard is unknown too, and there is no text to copy
  const d = camp(); d.source.broken.load = true; const none = await d.file(); d.source.broken = {};
  const pl2 = R.plan(none, await d.read(), { when });
  assert.deepStrictEqual(["script", "storyboard"].map((k) => part(pl2, k + ":" + F).state), ["unknown", "unknown"]);
});
test("an empty part in a complete backup is restored as empty, and the preview says so", async () => {
  const c = camp(); c.put("projects/p1/production", null); c.put("rooms/" + ROOM + "/storyboard", null);
  const backup = await c.file(); c.put("projects/p1/production", { v: 1, settings: { days: 1 }, days: [{ id: "d9", scenes: [] }] }); c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:1", { strokes: { a: { pts: "[]" } } });
  const pl = R.plan(backup, await c.read(), { when });
  assert.ok(/The backup has no schedule\. Restoring removes the one that's there now\./.test(part(pl, "schedule").lines.join(" ")));
  const out = await c.restore(backup, ["schedule", "storyboard:" + F]);
  assert.deepStrictEqual(out.failed, []); assert.strictEqual(c.get("projects/p1/production"), null); assert.strictEqual(c.get("rooms/" + ROOM + "/storyboard"), null);
});
test("storyboard: waits its turn, leaves the board's own lock alone, and clears what was drawn since", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  c.put("rooms/" + ROOM + "/storyboard/lock", { id: "other", u: "u2", at: 1e12 - 1000 });   // a teammate is deleting a shot this second
  const held = await c.restore(backup, ["storyboard:" + F, "layouts"]);
  assert.deepStrictEqual(held.failed.map((f) => f.id), ["storyboard:" + F]); assert.ok(/adding, moving or deleting shots/.test(held.failed[0].why)); assert.deepStrictEqual(held.done.map((d) => d.id), ["layouts"]);
  assert.ok(c.get("rooms/" + ROOM + "/storyboard/panels/shot:s1:3"), "nothing was written to the board");
  c.put("rooms/" + ROOM + "/storyboard/lock", { id: "stale", u: "u9", at: 5 });
  const out = await c.restore(backup, ["storyboard:" + F]);
  assert.deepStrictEqual(out.failed, []); assert.strictEqual(c.io.locks, 1);
  const sb = c.get("rooms/" + ROOM + "/storyboard");
  assert.strictEqual(sb.lock, undefined, "its own lock is taken off again, and the backup's old one never comes back");
  assert.deepStrictEqual(sb, { aspect: 2.39, order: backup.scripts[0].storyboards[0].order, panels: backup.scripts[0].storyboards[0].panels });
  assert.ok(c.calls.some((x) => x.action === "sb_mark"));
});
test("storyboard: drawings waiting in an older room are counted in, and cleared so they can't come back", async () => {
  const c = camp(); c.drive[F].prev = [OLD];
  c.put("rooms/" + OLD + "/storyboard", { panels: { "shot:s1:1": { strokes: { old: { pts: "[[7,7]]" } } }, "shot:s9:1": { strokes: { o2: { pts: "[]" } } } } });
  const backup = await c.file();
  assert.strictEqual(backup.scripts[0].storyboards.length, 2);
  assert.deepStrictEqual(Object.keys(R.board(backup.scripts[0].storyboards).panels["shot:s1:1"].strokes).sort(), ["a", "b", "old"]);
  c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:1/strokes/x", { pts: "[]" });
  const out = await c.restore(backup, ["storyboard:" + F]);
  assert.deepStrictEqual(out.failed, []); assert.strictEqual(c.get("rooms/" + OLD + "/storyboard"), null);
  assert.deepStrictEqual(Object.keys(c.get("rooms/" + ROOM + "/storyboard/panels/shot:s1:1/strokes")).sort(), ["a", "b", "old"]);
  assert.ok(c.get("rooms/" + ROOM + "/storyboard/panels/shot:s9:1"));
});
test("storyboard: a big board goes in several writes, removals last", async () => {
  const c = camp(), big = "[" + "[100.5,200.5],".repeat(40000) + "[0,0]]", panels = {};
  for(let i = 1; i <= 12; i++) panels["shot:s2:" + i] = { strokes: { a: { pts: big } } };
  c.put("rooms/" + ROOM + "/storyboard/panels", panels);
  const backup = await c.file(); c.put("rooms/" + ROOM + "/storyboard/panels/shot:s2:99", { strokes: { late: { pts: "[]" } } }); c.put("rooms/" + ROOM + "/storyboard/panels/shot:s2:3", null);
  const out = await c.restore(backup, ["storyboard:" + F]);
  assert.deepStrictEqual(out.failed, []); assert.ok(c.writes.length > 1, "more than one write");
  c.writes.forEach((w) => assert.ok(JSON.stringify(w.map((k) => c.get(k))).length < 6e6, "each write is well under Firebase's limit"));
  assert.ok(c.writes[c.writes.length - 1].includes("rooms/" + ROOM + "/storyboard/panels/shot:s2:99") && !c.writes[0].includes("rooms/" + ROOM + "/storyboard/panels/shot:s2:99"));
  assert.deepStrictEqual(R.tidy(c.get("rooms/" + ROOM + "/storyboard/panels")), R.tidy(panels));
  assert.strictEqual(c.io.locks, c.writes.length, "the lock is renewed before each write");
});
test("storyboard: the preview warns when the Shot List has changed since the backup", async () => {
  const c = camp(), backup = await c.file();
  c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:2", null);
  assert.strictEqual(part(R.plan(backup, await c.read(), { when }), "storyboard:" + F).warn, "", "same Shot List: no warning");
  c.drive[F].shots = [{ key: "shot:s1:1", size: "CU", desc: "Maggie" }];   // shot 1 was deleted, so Maggie's close-up is shot 1 now
  const w = part(R.plan(backup, await c.read(), { when }), "storyboard:" + F).warn;
  assert.ok(/1 drawn shot reads differently now and 1 drawn shot is no longer there/.test(w) && /may land on a different shot/.test(w), w);
  const sh = { key: "k", size: " WS ", desc: "a  b", notes: null, cast: "X", status: "Done" };
  assert.strictEqual(R.shotWords(sh), KEYS.sig(sh), "shots are told apart the way shotkeys.js does it");
});
test("treatment: put back in Drive, but not while anyone has it open", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  c.put("rooms/" + ROOM + "/treatmentPresence/u2", { n: "Sam", h: 1e12 - 30000 });
  const shut = await c.restore(backup, ["treatment:" + F]);
  assert.ok(/open somewhere/.test(shut.failed[0].why)); assert.strictEqual(c.drive[F].treatment.rev, 4); assert.deepStrictEqual(c.calls, []);
  c.put("rooms/" + ROOM + "/treatmentPresence/u2", { n: "Sam", h: 1e12 - 3600000 });   // a mark left behind an hour ago isn't a person
  const out = await c.restore(backup, ["treatment:" + F]);
  assert.deepStrictEqual(out.failed, []);
  assert.deepStrictEqual(c.drive[F].treatment, { rev: 5, pages: [{ id: "pg1" }, { id: "pg2" }], images: ["im1"] }, "a newer version number, so open pages follow Drive");
  assert.strictEqual(c.calls[0].force, true);
});
test("a write the database refuses changes nothing, and is reported with the others carrying on", async () => {
  const c = camp(), backup = await c.file(); carryOn(c);
  c.io.deny = /\/layouts\//;
  const was = c.get("projects/p1/layouts"), out = await c.restore(backup, ["layouts", "calendar"]);
  assert.deepStrictEqual(out.failed.map((f) => f.id), ["layouts"]); assert.ok(/^The database refused it, so this part was left exactly as it was\./.test(out.failed[0].why)); assert.deepStrictEqual(c.get("projects/p1/layouts"), was);
  assert.deepStrictEqual(out.done.map((d) => d.id), ["calendar"]);
});
test("a nightly database file restores the parts it holds", async () => {
  const c = camp(), night = copy(c.db); night.scriptRooms = { [F]: { [ROOM]: true, [OLD]: true } }; night.roomProject = { [ROOM]: "p1" }; night.allowed = { "someone@example,com": true };
  const f = R.read(JSON.stringify(night)); carryOn(c);
  assert.deepStrictEqual(R.projectsIn(f.db), [{ pid: "p1", name: "Riverbend" }]);
  assert.throws(() => R.fromDatabase(f.db, "nope"), /no such project/);
  const backup = R.fromDatabase(f.db, "p1", { at: 1e12 }), pl = R.plan(backup, await c.read(), { when });
  assert.ok(!/example|members|allowed/.test(JSON.stringify(backup)), "only the project's own work is taken from the file");
  assert.deepStrictEqual(pl.parts.map((p) => p.id.split(":")[0] + " " + p.state), ["schedule differs", "breakdown differs", "layouts differs", "calendar differs", "storyboard differs", "treatment none", "script none"]);
  assert.ok(/nightly database file/.test(pl.cautions.join(" ")));
  const out = await R.apply(pl, pl.parts.map((p) => p.id), await c.read(), c.io);
  assert.deepStrictEqual(out.failed, []); assert.strictEqual(out.done.length, 5);
  assert.deepStrictEqual(R.tidy(c.get("projects/p1/production")), R.tidy(night.projects.p1.production));
  const sb = copy(night.rooms[ROOM].storyboard); delete sb.lock; assert.deepStrictEqual(R.tidy(c.get("rooms/" + ROOM + "/storyboard")), R.tidy(sb));
  assert.strictEqual(c.drive[F].treatment.rev, 4, "Drive is untouched");
});
test("a nightly file with no drawings for a script never offers to clear its storyboard", async () => {
  const c = camp(), was = copy(c.get("rooms/" + ROOM + "/storyboard"));
  const unlisted = copy(c.db); delete unlisted.scriptRooms;                                   // the file doesn't say which room the script draws in
  const empty = copy(c.db); empty.scriptRooms = { [F]: { [ROOM]: true } }; delete empty.rooms[ROOM].storyboard;   // it does, and nothing was drawn there
  for(const night of [unlisted, empty]){
    const pl = R.plan(R.fromDatabase(R.read(JSON.stringify(night)).db, "p1", { at: 1e12 }), await c.read(), { when }), sb = part(pl, "storyboard:" + F);
    assert.deepStrictEqual([sb.state, sb.can], ["none", false]); assert.ok(/no drawings for this script/.test(sb.lines.join(" ")));
    const out = await R.apply(pl, pl.parts.map((p) => p.id), await c.read(), c.io);
    assert.deepStrictEqual([out.done, out.failed], [[], []]); assert.deepStrictEqual(c.get("rooms/" + ROOM + "/storyboard"), was);
  }
});
const F2 = "scriptfile0000000000002";
function second(c){ c.drive[F2] = { doc: { title: { title: "EPISODE TWO" }, meta: {}, lines: [] }, treatment: null, shots: [], cast: [], prev: [] }; c.put("projects/p1/scripts/" + F2, true); c.put("projects/p1/production/scriptId", F); c.put("projects/p1/schedules/" + F2, { v: 1, scriptId: F2, settings: { days: 1 }, days: [{ id: "e1", scenes: ["q1"] }] }); }
test("each script's schedule is its own part, and restoring one leaves the other alone", async () => {
  const c = camp(); second(c); const backup = await c.file(), want = c.get("projects/p1/schedules/" + F2); carryOn(c); c.put("projects/p1/schedules/" + F2 + "/days", [{ id: "e1", scenes: [] }]);
  const first = c.get("projects/p1/production"), pl = R.plan(backup, await c.read(), { when });
  assert.deepStrictEqual(pl.parts.filter((p) => p.kind === "schedule").map((p) => p.id + " " + p.title + " " + p.state), ["schedule Schedule for “RIVERBEND” differs", "schedule:" + F2 + " Schedule for “EPISODE TWO” differs"]);
  const out = await c.restore(backup, ["schedule:" + F2]);
  assert.deepStrictEqual(out.failed, []); assert.deepStrictEqual(c.get("projects/p1/schedules/" + F2), want); assert.deepStrictEqual(c.get("projects/p1/production"), first);
  await c.restore(out.before, ["schedule:" + F2]); assert.deepStrictEqual(c.get("projects/p1/schedules/" + F2 + "/days"), [{ id: "e1", scenes: [] }], "the copy taken just before undoes it");
});
test("a backup from before each script had its own schedule goes back to the right script", async () => {
  const c = camp(); second(c); const two = c.get("projects/p1/schedules/" + F2); c.put("projects/p1/schedules", null); const backup = await c.file();
  c.put("projects/p1/production", Object.assign({}, two)); c.put("projects/p1/schedules/" + F, null);   // since then only the second script is scheduled
  const out = await c.restore(backup, ["schedule"]); assert.deepStrictEqual(out.failed, []);
  assert.deepStrictEqual(R.tidy(c.get("projects/p1/production")), R.tidy(two)); assert.deepStrictEqual(R.tidy(c.get("projects/p1/schedules/" + F)), R.tidy(backup.project.production));
});
test("both schedules come back into a project that has none", async () => {
  const c = camp(); second(c); const backup = await c.file(), a = c.get("projects/p1/production"), b = c.get("projects/p1/schedules");
  c.put("projects/p1/production", null); c.put("projects/p1/schedules", null);
  const out = await c.restore(backup); assert.deepStrictEqual(out.failed, []); assert.deepStrictEqual([c.get("projects/p1/production"), c.get("projects/p1/schedules")], [a, b]);
});
test("a backup of another project is flagged, and lands in the project it is restored into", async () => {
  const c = camp(), backup = await c.file(); backup.pid = "other"; backup.project.name = "Old film"; backup.scripts.push({ id: "gonescript0000000000001", title: "LOST", script: { lines: [] }, treatment: { pages: [{}] }, storyboards: [{ panels: { x: { strokes: { a: 1 } } } }] });
  carryOn(c);
  const pl = R.plan(backup, await c.read(), { when });
  assert.ok(/from another project \(“Old film”\)/.test(pl.cautions.join(" ")));
  assert.deepStrictEqual(["storyboard", "treatment", "script"].map((k) => part(pl, k + ":gonescript0000000000001").state), ["unlinked", "unlinked", "differs"]);
  const out = await R.apply(pl, ["calendar", "storyboard:gonescript0000000000001"], await c.read(), c.io);
  assert.deepStrictEqual(out.done.map((d) => d.id), ["calendar"]); assert.deepStrictEqual(c.writes, [["projects/p1/calendar/e1", "projects/p1/calendar/e2"]]);
});
test("a scene removed since the backup keeps its drawings where they were, so they can be restored", async () => {
  const c = camp(), k = c.drive[F].shots.findIndex((x) => x.key === "shot:s1:2"), backup = await c.file();
  c.drive[F].removed = [{ key: "s1", shots: c.drive[F].shots.splice(0) }]; c.put("rooms/" + ROOM + "/storyboard/panels/shot:s1:1/strokes/b", null);
  assert.ok(k >= 0); const p = part(R.plan(backup, await c.read(), { when }), "storyboard:" + F); assert.ok(p.can, p.lines.join(" "));
  const with0 = p.lines.join(" "); c.drive[F].shots = c.drive[F].removed[0].shots; c.drive[F].removed = [];
  assert.strictEqual(part(R.plan(backup, await c.read(), { when }), "storyboard:" + F).lines.join(" "), with0);
});
test("Sheets are shown when they differ, and never written", async () => {
  const c = camp(), backup = await c.file(); c.drive[F].shots.push({ key: "shot:s1:3" }); c.drive[F].cast = [];
  const pl = R.plan(backup, await c.read(), { when });
  assert.deepStrictEqual(pl.parts.filter((p) => p.state === "sheet").map((p) => p.title + " " + p.can), ["Shot List false", "Casting and locations false"]);
  const out = await R.apply(pl, pl.parts.map((p) => p.id), await c.read(), c.io);
  assert.deepStrictEqual([out.done, out.failed, c.writes, c.calls], [[], [], [], []]);
});

(async () => {
  console.log("Restore from a backup");
  for(const [name, fn] of tests){ try{ await fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); } }
  console.log(`\n${passed} passed, ${failed} failed`);
  if(failed) process.exit(1);
})();
