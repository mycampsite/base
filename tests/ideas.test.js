// Tests for the Ideas tab's logic (ideas.js). Run: node tests/ideas.test.js
"use strict";
const assert = require("assert");
const L = require("../ideas.js");

let passed = 0, failed = 0;
function test(name, fn){ try{ fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); } }

// run a change the way the screen and the database do
const run = (d, ch) => { assert.ok(ch, "the change was refused"); return L.apply(d, ch.paths); };
const texts = (d, o) => L.board(d, o || {}).map((c) => c.area.name + ": " + c.notes.map((n) => n.text).join(", "));
function start(){
  let d = {};
  d = run(d, L.addNote(d, "n1", { area: "loose", text: "A radio host hears her own voice", by: "u1", at: 10 }));
  d = run(d, L.addNote(d, "n2", { area: "loose", text: "The shed at night", by: "u2", at: 20 }));
  d = run(d, L.addNote(d, "n3", { area: "loose", text: "Ends on a held breath", by: "u1", at: 30 }));
  return d;
}
function withAreas(){
  let d = start();
  d = run(d, L.addArea(d, "a2", "Characters"));
  d = run(d, L.addArea(d, "a3", "Places"));
  return d;
}

console.log("Ideas");

/* ---------- adding ---------- */
test("the first ideas need no area to be stored: they show under Loose ideas, in the order they were added", () => {
  const d = start();
  assert.strictEqual(d.areas, undefined);                                    // adding an idea never writes an area
  assert.deepStrictEqual(texts(d), ["Loose ideas: A radio host hears her own voice, The shed at night, Ends on a held breath"]);
  assert.strictEqual(L.areasOf(d)[0].ghost, true);
  assert.strictEqual(L.count(d), 3);
});
test("an idea is one entry: adding writes only that idea", () => {
  const d = start(), ch = L.addNote(d, "n4", { area: "loose", text: "  Rain   on the roof \n\n\n\n all night ", by: "u1", at: 40 });
  assert.deepStrictEqual(Object.keys(ch.paths), ["notes/n4"]);
  assert.strictEqual(ch.paths["notes/n4"].text, "Rain on the roof\n\nall night");
  assert.strictEqual(ch.paths["notes/n4"].order, 4);
  assert.strictEqual(ch.paths["notes/n4"].by, "u1");
});
test("an empty idea, or one with a bad id, is refused; a picture or a link alone is enough", () => {
  const d = start();
  assert.strictEqual(L.addNote(d, "n9", { area: "loose", text: "   \n " }), null);
  assert.strictEqual(L.addNote(d, "a/b", { area: "loose", text: "x" }), null);
  assert.strictEqual(L.addNote(d, "a.b", { area: "loose", text: "x" }), null);
  assert.ok(L.addNote(d, "n9", { area: "loose", text: "", link: "https://vimeo.com/1" }));
  assert.ok(L.addNote(d, "n9", { area: "loose", text: "", did: "1AbCdEfGhIjKlMnOp" }));
  assert.strictEqual(L.addNote(d, "n9", { area: "loose", text: "", link: "javascript:alert(1)" }), null);
});
test("a very long idea is cut at the limit, not refused", () => {
  const ch = L.addNote({}, "n1", { area: "loose", text: "x".repeat(5000) });
  assert.strictEqual(ch.paths["notes/n1"].text.length, L.LIMITS.text);
});
test("an idea aimed at an area that has just been removed lands in the first area", () => {
  const d = withAreas(), ch = L.addNote(d, "n9", { area: "gone", text: "x", at: 1 });
  assert.strictEqual(ch.paths["notes/n9"].area, "loose");
});

/* ---------- links and pictures ---------- */
test("only web links are ever used as a link target", () => {
  ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "mailto:a@b.co", "ftp://x.com/a", "vbscript:x", "not a link", "", null, undefined, "http://a b.com", "https://" + "a".repeat(700) + ".com"]
    .forEach((u) => assert.strictEqual(L.safeLink(u), "", String(u)));
  assert.strictEqual(L.safeLink("https://vimeo.com/123"), "https://vimeo.com/123");
  assert.strictEqual(L.safeLink(" http://example.com/a?b=1 "), "http://example.com/a?b=1");
  assert.strictEqual(L.safeLink("www.example.com/x"), "https://www.example.com/x");
  assert.ok(!/["<>]/.test(L.safeLink('https://evil.com/"onerror=x<b>')));
});
test("a stored link that isn't a web link is never shown as one", () => {
  const d = { notes: { n1: { area: "loose", order: 1, at: 1, text: "x", link: "javascript:alert(1)" } } };
  assert.strictEqual(L.getNote(d, "n1").link, "");
});
test("only a Drive file id or a small JPEG is ever shown as a picture", () => {
  assert.ok(L.okDriveId("1AbCdEfGhIjKl_mn-OP"));
  ["", "short", "has space in it", "https://evil.com/x.png", 'x"onerror="alert(1)', null].forEach((v) => assert.ok(!L.okDriveId(v), String(v)));
  assert.ok(L.okInlineImg("data:image/jpeg;base64,/9j/4AAQ"));
  ["data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+", "https://x.com/a.jpg", "data:image/jpeg;base64," + "A".repeat(200000), "", null, 'data:image/jpeg;base64,AA"onload="x'].forEach((v) => assert.ok(!L.okInlineImg(v), String(v).slice(0, 40)));
  assert.strictEqual(L.driveThumb("1AbCdEfGhIjKl"), "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKl&sz=w800");
  const d = { notes: { n1: { area: "loose", order: 1, at: 1, text: "", did: "x y", img: "data:image/svg+xml;base64,AA" } } };
  assert.strictEqual(L.getNote(d, "n1").did, ""); assert.strictEqual(L.getNote(d, "n1").img, "");
});

/* ---------- areas ---------- */
test("adding the first area keeps Loose ideas beside it, with the ideas still in it", () => {
  const d = start(), ch = L.addArea(d, "a2", "Characters");
  assert.deepStrictEqual(Object.keys(ch.paths).sort(), ["areas/a2", "areas/loose"]);
  assert.deepStrictEqual(texts(run(d, ch)), ["Loose ideas: A radio host hears her own voice, The shed at night, Ends on a held breath", "Characters: "]);
});
test("naming Loose ideas stores it under the new name", () => {
  let d = start(); d = run(d, L.renameArea(d, "loose", "  Sparks  "));
  assert.deepStrictEqual(d.areas, { loose: { name: "Sparks", order: 1 } });
  assert.strictEqual(L.renameArea(d, "loose", "Sparks"), null);                // nothing changed
  assert.strictEqual(L.renameArea(d, "loose", "   "), null);                   // an area keeps a name
  assert.deepStrictEqual(L.renameArea(d, "loose", "Openings").paths, { "areas/loose/name": "Openings" });   // only the name is written
});
test("areas move left and right", () => {
  let d = withAreas();
  d = run(d, L.moveArea(d, "a3", -1));
  assert.deepStrictEqual(L.areasOf(d).map((a) => a.name), ["Loose ideas", "Places", "Characters"]);
  d = run(d, L.moveArea(d, "loose", 1));
  assert.deepStrictEqual(L.areasOf(d).map((a) => a.name), ["Places", "Loose ideas", "Characters"]);
  assert.strictEqual(L.moveArea(d, "a3", -1), null); assert.strictEqual(L.moveArea(d, "a2", 1), null);
});
test("removing an area never removes ideas: they move next door, and undo brings everything back", () => {
  let d = withAreas();
  d = run(d, L.moveNote(d, "n2", "a2", null)); d = run(d, L.moveNote(d, "n3", "a2", null));
  d = run(d, L.binNote(d, "n3", 99));                                         // one of them is in the Bin
  const before = JSON.stringify(d), ch = L.removeArea(d, "a2");
  assert.strictEqual(ch.to.id, "loose"); assert.strictEqual(ch.moved, 1);
  const after = run(d, ch);
  assert.deepStrictEqual(texts(after), ["Loose ideas: A radio host hears her own voice, The shed at night", "Places: "]);
  assert.strictEqual(L.getNote(after, "n3").area, "loose");                    // the binned one moved too, so it can still be put back
  assert.ok(L.canUndo(after, ch));
  assert.deepStrictEqual(L.apply(after, ch.undo), JSON.parse(before));
});
test("the last area can't be removed, and there is a sensible limit on areas", () => {
  let d = start(); d = run(d, L.renameArea(d, "loose", "Sparks"));
  assert.strictEqual(L.removeArea(d, "loose"), null);
  for(let i = 0; i < 30; i++){ const ch = L.addArea(d, "x" + i, "Area " + i); if(ch) d = run(d, ch); }
  assert.strictEqual(L.areasOf(d).length, L.LIMITS.areas);
});
test("ideas whose area no longer exists still show, in the first area", () => {
  const d = { areas: { a1: { name: "One", order: 1 }, a2: { name: "Two", order: 2 } }, notes: { n1: { area: "zzz", order: 1, at: 1, text: "lost?" } } };
  assert.deepStrictEqual(texts(d), ["One: lost?", "Two: "]);
});

/* ---------- moving ideas ---------- */
test("moving an idea writes only that idea", () => {
  const d = withAreas(), ch = L.moveNote(d, "n3", "loose", "n1");
  assert.deepStrictEqual(Object.keys(ch.paths), ["notes/n3/order"]);
  assert.deepStrictEqual(texts(run(d, ch))[0], "Loose ideas: Ends on a held breath, A radio host hears her own voice, The shed at night");
});
test("an idea can go between two others again and again without losing its place", () => {
  let d = start();
  for(let i = 0; i < 80; i++){ d = run(d, L.moveNote(d, i % 2 ? "n1" : "n3", "loose", "n2")); }
  const order = L.board(d)[0].notes.map((n) => n.id);
  assert.deepStrictEqual(order, ["n3", "n1", "n2"].filter((x) => order.includes(x)));
  assert.strictEqual(order.length, 3);
  const orders = L.board(d)[0].notes.map((n) => n.order);
  assert.ok(orders[0] < orders[1] && orders[1] < orders[2], "orders stay distinct: " + orders.join(" "));
});
test("moving to another area, to the end or before an idea there", () => {
  let d = withAreas();
  d = run(d, L.moveNote(d, "n1", "a2", null)); d = run(d, L.moveNote(d, "n3", "a2", "n1"));
  assert.deepStrictEqual(texts(d), ["Loose ideas: The shed at night", "Characters: Ends on a held breath, A radio host hears her own voice", "Places: "]);
  assert.strictEqual(L.moveNote(d, "n1", "nowhere", null), null);
  assert.strictEqual(L.moveNote(d, "nope", "a2", null), null);
});
test("move up and move down stop at the ends", () => {
  let d = start();
  assert.strictEqual(L.nudgeNote(d, "n1", -1), null); assert.strictEqual(L.nudgeNote(d, "n3", 1), null);
  d = run(d, L.nudgeNote(d, "n1", 1));
  assert.deepStrictEqual(L.board(d)[0].notes.map((n) => n.id), ["n2", "n1", "n3"]);
  d = run(d, L.nudgeNote(d, "n3", -1));
  assert.deepStrictEqual(L.board(d)[0].notes.map((n) => n.id), ["n2", "n3", "n1"]);
});

/* ---------- editing ---------- */
test("editing writes only what changed, so a recolour never undoes a teammate's rewording", () => {
  const d = start();
  assert.deepStrictEqual(L.editNote(d, "n1", { c: 3 }).paths, { "notes/n1/c": 3 });
  assert.deepStrictEqual(L.editNote(d, "n1", { text: "New words", c: 0 }).paths, { "notes/n1/text": "New words" });
  assert.strictEqual(L.editNote(d, "n1", { text: "A radio host hears her own voice", c: 0, link: "" }), null);
  assert.deepStrictEqual(L.editNote(d, "n1", { link: "example.com/a" }).paths, { "notes/n1/link": "https://example.com/a" });
  assert.deepStrictEqual(L.editNote(d, "n1", { did: "1AbCdEfGhIjKlMnOp", img: "" }).paths, { "notes/n1/did": "1AbCdEfGhIjKlMnOp" });
  assert.strictEqual(L.editNote(d, "n1", { c: 99 }), null);
});
test("two people editing different things on one idea both keep their change", () => {
  const d = start(), a = L.editNote(d, "n1", { c: 2 }), b = L.editNote(d, "n1", { text: "Reworded" });
  const both = L.apply(L.apply(d, a.paths), b.paths), other = L.apply(L.apply(d, b.paths), a.paths);
  assert.strictEqual(L.getNote(both, "n1").c, 2); assert.strictEqual(L.getNote(both, "n1").text, "Reworded");
  assert.deepStrictEqual(both, other);
});
test("an edit that also moves the idea is one change with one undo", () => {
  const d = withAreas(), before = JSON.stringify(d);
  const ch = L.merge(L.editNote(d, "n1", { text: "Reworded" }), L.moveNote(d, "n1", "a2", null));
  const after = run(d, ch);
  assert.strictEqual(L.getNote(after, "n1").area, "a2"); assert.strictEqual(L.getNote(after, "n1").text, "Reworded");
  assert.strictEqual(JSON.stringify(L.apply(after, ch.undo)), before);
  assert.strictEqual(L.merge(null, null), null); assert.strictEqual(L.merge(ch, null), ch);
});

/* ---------- votes and comments ---------- */
test("each person has their own vote, so voting at the same moment never loses one", () => {
  const d = start(), a = L.vote(d, "n1", "u1", true), b = L.vote(d, "n1", "u2", true);
  assert.deepStrictEqual(a.paths, { "notes/n1/votes/u1": true });
  const both = L.apply(L.apply(d, a.paths), b.paths);
  assert.strictEqual(L.getNote(both, "n1", "u1").votes, 2); assert.strictEqual(L.getNote(both, "n1", "u1").mine, true);
  assert.strictEqual(L.getNote(both, "n1", "u3").mine, false);
  assert.strictEqual(L.vote(both, "n1", "u1", true), null);                    // already voted
  const back = run(both, L.vote(both, "n1", "u1", false));
  assert.strictEqual(L.getNote(back, "n1", "u1").votes, 1);
});
test("most votes first sorts inside each area and leaves the stored order alone", () => {
  let d = start(); d = run(d, L.vote(d, "n3", "u1", true)); d = run(d, L.vote(d, "n3", "u2", true)); d = run(d, L.vote(d, "n2", "u1", true));
  assert.deepStrictEqual(L.board(d, { sort: true })[0].notes.map((n) => n.id), ["n3", "n2", "n1"]);
  assert.deepStrictEqual(L.board(d)[0].notes.map((n) => n.id), ["n1", "n2", "n3"]);
});
test("each comment is its own entry, in the order they were written", () => {
  let d = start();
  const a = L.addComment(d, "n1", "c1", { by: "u1", t: " Love this ", at: 5 }), b = L.addComment(d, "n1", "c2", { by: "u2", t: "Could be the opening", at: 6 });
  assert.deepStrictEqual(Object.keys(a.paths), ["notes/n1/cm/c1"]);
  d = L.apply(L.apply(d, b.paths), a.paths);
  assert.deepStrictEqual(L.getNote(d, "n1").cm.map((c) => c.t), ["Love this", "Could be the opening"]);
  assert.strictEqual(L.addComment(d, "n1", "c3", { by: "u1", t: "   " }), null);
  assert.strictEqual(L.addComment(d, "gone", "c3", { by: "u1", t: "x" }), null);
  d = run(d, L.removeComment(d, "n1", "c1"));
  assert.deepStrictEqual(L.getNote(d, "n1").cm.map((c) => c.t), ["Could be the opening"]);
  assert.strictEqual(L.removeComment(d, "n1", "c1"), null);
});

/* ---------- the Bin ---------- */
test("deleting moves an idea to the Bin with its votes and comments, and it can be put back where it was", () => {
  let d = start(); d = run(d, L.vote(d, "n2", "u1", true)); d = run(d, L.addComment(d, "n2", "c1", { by: "u2", t: "Keep", at: 1 }));
  const before = JSON.stringify(d);
  d = run(d, L.binNote(d, "n2", 500));
  assert.deepStrictEqual(L.board(d)[0].notes.map((n) => n.id), ["n1", "n3"]);
  assert.strictEqual(L.count(d), 2);
  const bin = L.binOf(d, "u1"); assert.strictEqual(bin.length, 1); assert.strictEqual(bin[0].votes, 1); assert.strictEqual(bin[0].cm.length, 1);
  assert.strictEqual(L.binNote(d, "n2", 600), null);
  d = run(d, L.restoreNote(d, "n2"));
  assert.strictEqual(JSON.stringify(d), before);
});
test("only ideas that are in the Bin can be deleted for good, and that has no undo", () => {
  let d = start(); d = run(d, L.binNote(d, "n2", 500));
  const ch = L.purgeNotes(d, ["n1", "n2", "nope"]);
  assert.deepStrictEqual(ch.paths, { "notes/n2": null }); assert.strictEqual(ch.undo, null);
  d = run(d, ch);
  assert.deepStrictEqual(Object.keys(d.notes).sort(), ["n1", "n3"]);
  assert.strictEqual(L.purgeNotes(d, ["n1"]), null);
});

/* ---------- undo ---------- */
test("undo takes back exactly what was done", () => {
  const d = withAreas(), before = JSON.stringify(d);
  [L.addNote(d, "n9", { area: "a2", text: "x", at: 1 }), L.editNote(d, "n1", { text: "y", c: 4 }), L.moveNote(d, "n1", "a3", null), L.binNote(d, "n2", 5),
    L.addArea(d, "a4", "Endings"), L.renameArea(d, "a2", "People"), L.moveArea(d, "a3", -1), L.vote(d, "n1", "u1", true), L.addComment(d, "n1", "c1", { by: "u1", t: "hi", at: 1 }),
    L.addTurn(d, "n1", "t1", { k: "scene", n: "INT. SHED - DAY", at: 1 })
  ].forEach((ch, i) => {
    const after = run(d, ch);
    assert.notStrictEqual(JSON.stringify(after), before, "change " + i + " did something");
    assert.ok(L.canUndo(after, ch), "change " + i + " can be undone");
    assert.strictEqual(JSON.stringify(L.apply(after, ch.undo)), before, "undo of change " + i);
  });
});
test("undo is refused once a teammate has changed the same thing, so it never wipes their edit", () => {
  const d = start(), mine = L.editNote(d, "n1", { text: "Mine" });
  let now = run(d, mine);
  assert.ok(L.canUndo(now, mine));
  now = run(now, L.editNote(now, "n1", { text: "Theirs" }));
  assert.strictEqual(L.canUndo(now, mine), false);
  // …but a teammate changing something else on the same idea doesn't block it
  let other = run(d, mine); other = run(other, L.vote(other, "n1", "u2", true)); other = run(other, L.editNote(other, "n1", { c: 3 }));
  assert.ok(L.canUndo(other, mine));
  const undone = L.apply(other, mine.undo);
  assert.strictEqual(L.getNote(undone, "n1").text, "A radio host hears her own voice"); assert.strictEqual(L.getNote(undone, "n1").c, 3); assert.strictEqual(L.getNote(undone, "n1").votes, 1);
});
test("undoing an add is refused once a teammate has commented on the idea", () => {
  const d = start(), add = L.addNote(d, "n9", { area: "loose", text: "New", at: 50 });
  let now = run(d, add);
  assert.ok(L.canUndo(now, add));
  now = run(now, L.addComment(now, "n9", "c1", { by: "u2", t: "Yes!", at: 51 }));
  assert.strictEqual(L.canUndo(now, add), false);
});
test("applying a change never alters the data it started from", () => {
  const d = start(), before = JSON.stringify(d);
  L.apply(d, L.editNote(d, "n1", { text: "z" }).paths); L.apply(d, L.purgeNotes(run(d, L.binNote(d, "n1", 1)), ["n1"]).paths);
  assert.strictEqual(JSON.stringify(d), before);
  assert.deepStrictEqual(L.apply(undefined, { "notes/n1": { area: "loose", order: 1, at: 1, text: "x" } }).notes.n1.text, "x");
  const gone = L.apply({ notes: { n1: { area: "loose", order: 1, at: 1, text: "x" } } }, { "notes/n1": null });
  assert.strictEqual(L.count(gone), 0);
});

/* ---------- search ---------- */
test("search looks in the words, the link, the comments and what the idea became", () => {
  let d = start();
  d = run(d, L.editNote(d, "n2", { link: "https://vimeo.com/99" }));
  d = run(d, L.addComment(d, "n3", "c1", { by: "u1", t: "like a thriller", at: 1 }));
  d = run(d, L.addTurn(d, "n1", "t1", { k: "cast", n: "RADIO HOST", at: 1 }));
  const found = (q) => L.board(d, { q })[0].notes.map((n) => n.id);
  assert.deepStrictEqual(found("SHED"), ["n2"]); assert.deepStrictEqual(found("vimeo"), ["n2"]);
  assert.deepStrictEqual(found("thriller"), ["n3"]); assert.deepStrictEqual(found("radio host"), ["n1"]);
  assert.deepStrictEqual(found("  "), ["n1", "n2", "n3"]); assert.deepStrictEqual(found("zzz"), []);
  assert.strictEqual(L.board(d, { q: "zzz" })[0].total, 3);                    // the count still says how many are there
});

/* ---------- turning an idea into a scene ---------- */
test("a scene heading is built the way the script editor reads one", () => {
  assert.strictEqual(L.sceneHeading({ ie: "INT.", where: "the old shed", time: "NIGHT" }), "INT. THE OLD SHED - NIGHT");
  assert.strictEqual(L.sceneHeading({ ie: "EXT.", where: "  beach   car park ", time: "dawn" }), "EXT. BEACH CAR PARK - DAWN");
  assert.strictEqual(L.sceneHeading({ ie: "INT./EXT.", where: "Car", time: "DAY" }), "INT./EXT. CAR - DAY");
  assert.strictEqual(L.sceneHeading({ ie: "INT.", where: "ext. shed - night", time: "DAY" }), "INT. SHED - DAY");   // typed with its own INT./EXT. and time
  assert.strictEqual(L.sceneHeading({ ie: "??", where: "Shed", time: "??" }), "INT. SHED - DAY");
  assert.strictEqual(L.sceneHeading({ ie: "INT.", where: "   ", time: "DAY" }), "");
  ["INT. THE OLD SHED - NIGHT", "EXT. BEACH CAR PARK - DAWN", "INT./EXT. CAR - DAY"].forEach((h) => assert.ok(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.|EST\.|INT\.\/EXT\.)\s/.test(h), h));   // the editor's own test for a heading
});
test("the copied scene is the heading, then each paragraph of the idea", () => {
  assert.strictEqual(L.sceneText("INT. SHED - DAY", "She finds the radio.\n\nIt's still warm."), "INT. SHED - DAY\n\nShe finds the radio.\n\nIt's still warm.\n");
  assert.strictEqual(L.sceneText("INT. SHED - DAY", ""), "INT. SHED - DAY\n");
});
test("a new script started from an idea opens with the heading and the idea as action", () => {
  let k = 0; const lines = L.sceneLines("INT. SHED - DAY", "She finds the radio.\nIt's still warm.", () => "l" + (k++));
  // spaced as the editor spaces a pasted scene: an empty line after the heading and between paragraphs
  assert.deepStrictEqual(lines.map((l) => [l.id, l.type, l.runs[0].t]), [["l0", "scene", "INT. SHED - DAY"], ["l1", "action", ""], ["l2", "action", "She finds the radio."], ["l3", "action", ""], ["l4", "action", "It's still warm."]]);
  lines.forEach((l) => assert.deepStrictEqual(Object.keys(l.runs[0]).sort(), ["b", "c", "i", "s", "t", "u"]));
  const bare = L.sceneLines("INT. SHED - DAY", "", () => "x" + (k++));
  assert.strictEqual(bare.length, 2); assert.strictEqual(bare[1].type, "action"); assert.strictEqual(bare[1].runs[0].t, "");   // somewhere to start typing
});
test("what an idea became is remembered on the idea, and can be unlinked", () => {
  let d = start();
  d = run(d, L.addTurn(d, "n1", "t1", { k: "scene", n: "INT. SHED - DAY", f: "file123", at: 5 }));
  d = run(d, L.addTurn(d, "n1", "t2", { k: "loc", n: "THE OLD SHED", at: 6 }));
  assert.deepStrictEqual(L.getNote(d, "n1").to.map((t) => [t.k, t.n, t.f]), [["scene", "INT. SHED - DAY", "file123"], ["loc", "THE OLD SHED", ""]]);
  assert.strictEqual(L.addTurn(d, "n1", "t3", { k: "prop", n: "x" }), null);
  assert.strictEqual(L.addTurn(d, "n1", "t3", { k: "scene", n: "  " }), null);
  d = run(d, L.removeTurn(d, "n1", "t1"));
  assert.deepStrictEqual(L.getNote(d, "n1").to.map((t) => t.k), ["loc"]);
});

/* ---------- odd data ---------- */
test("odd or damaged data never throws and never shows as an idea", () => {
  [null, undefined, "x", 7, [], { notes: "x" }, { notes: { a: null, b: 5, c: "x", d: [] }, areas: { a: 1, b: null } }, { notes: { "n1": { text: 5, votes: "x", cm: [1], to: "y", c: "red", order: "z" } } }]
    .forEach((d) => { assert.doesNotThrow(() => { L.board(d, { q: "x", sort: true, me: "u" }); L.binOf(d); L.count(d); L.areasOf(d); L.getNote(d, "n1"); }); });
  const d = { notes: { n1: { text: 5, votes: "x", cm: [1], to: "y", c: "red", order: "z" } } };
  assert.strictEqual(L.getNote(d, "n1").text, ""); assert.strictEqual(L.getNote(d, "n1").votes, 0); assert.strictEqual(L.getNote(d, "n1").c, 0);
});
test("times read as people say them", () => {
  const now = Date.UTC(2026, 5, 10, 12, 0, 0);
  assert.strictEqual(L.when(now - 20 * 1000, now), "just now");
  assert.strictEqual(L.when(now - 5 * 60 * 1000, now), "5 min ago");
  assert.strictEqual(L.when(now - 3 * 3600 * 1000, now), "3 h ago");
  assert.strictEqual(L.when(0, now), "");
});

console.log(`\n${passed} passed, ${failed} failed`);
if(failed) process.exit(1);
