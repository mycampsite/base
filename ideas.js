/* ideas.js — the logic behind the hub's Ideas tab: a shared place for notes, votes and comments before there is a script.
   Pure functions, no DOM: the same code runs in the browser (window.CampIdeas.logic) and in the tests (node).

   Stored in Firebase at projects/<pid>/ideas (⚠ needs the ideas rule):
     areas/<aid> = { name, order }
     notes/<nid> = { area, order, at, by, text, c (colour 0-5), link, did (picture kept in Drive) | img (small picture kept here),
                     del (when it went to the Bin), votes: { <uid>: true }, cm: { <cid>: { by, t, at } },
                     to: { <tid>: { k: "scene" | "cast" | "loc", n: name, f: script id, at } } }
   One entry per note, per comment and per person's vote, so people working at the same moment never overwrite each other.
   Every change is a small set of paths ({ "notes/<nid>/text": "…" }) for one Firebase update; nothing rewrites the whole board.
   Each change also says how to take it back (undo), and what it wrote (after), so an undo never wipes a teammate's later edit. */
(function (root) {
"use strict";

const COLORS = ["#ffe58a", "#ffb7a8", "#b9f0c4", "#b8dcff", "#e2ccff", "#f2f2f2"];
const LIMITS = { text: 2000, comment: 1000, area: 60, link: 600, name: 120, areas: 24 };
const FIRST_AREA = "loose", FIRST_AREA_NAME = "Loose ideas";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const clean = (s) => String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/[\u200B\uFEFF\u00A0]/g, " ").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const oneLine = (s) => clean(s).replace(/\s+/g, " ");
const copy = (v) => v == null ? null : JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
// Ids are also database keys, so they can't hold . # $ / [ ]
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 40 && !/[.#$\/\[\]\x00-\x1f\x7f]/.test(k);
function newId(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// Only web links are ever used as a link target: "javascript:", "data:" and the like come back empty.
function safeLink(u){
  u = oneLine(u); if(!u || /\s/.test(u) || u.length > LIMITS.link) return "";
  if(!/^https?:\/\//i.test(u)){
    if(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(u)) return "";
    if(!/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(u)) return "";
    u = "https://" + u;
  }
  try{ const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && x.href.length <= LIMITS.link ? x.href : ""; }catch(_e){ return ""; }
}
const linkLabel = (u) => { try{ const x = new URL(u); return x.hostname.replace(/^www\./, "") + (x.pathname.length > 1 ? x.pathname.replace(/\/$/, "") : ""); }catch(_e){ return String(u || ""); } };
// A picture kept in Drive is shown through Drive's thumbnail address; the id must look like a Drive id
const okDriveId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(id);
const driveThumb = (id) => okDriveId(id) ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w800" : "";
const okInlineImg = (s) => typeof s === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 140000;

// ---------- reading ----------
const byOrder = (a, b) => (a.order - b.order) || (a.at - b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// The areas that are really stored
function storedAreas(ideas){
  const A = (isObj(ideas) && isObj(ideas.areas)) ? ideas.areas : {};
  return Object.keys(A).filter((k) => okKey(k) && isObj(A[k])).map((k) => ({ id: k, name: oneLine(A[k].name).slice(0, LIMITS.area) || "Untitled", order: num(A[k].order, 0), at: 0 })).sort(byOrder);
}
// The areas as shown. Until someone names or adds an area there is one, "Loose ideas", that isn't stored (ghost: true):
// adding an idea never writes an area, so a device that is a moment behind can't rename or bring back one by accident.
function areasOf(ideas){
  const a = storedAreas(ideas);
  return a.length ? a : [{ id: FIRST_AREA, name: FIRST_AREA_NAME, order: 1, at: 0, ghost: true }];
}
function noteOf(id, n, me){
  const votes = isObj(n.votes) ? Object.keys(n.votes).filter((u) => n.votes[u] === true) : [];
  const cm = isObj(n.cm) ? Object.keys(n.cm).filter((k) => isObj(n.cm[k]) && typeof n.cm[k].t === "string").map((k) => ({ id: k, by: String(n.cm[k].by || ""), t: n.cm[k].t, at: num(n.cm[k].at, 0) })).sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1)) : [];
  const to = isObj(n.to) ? Object.keys(n.to).filter((k) => isObj(n.to[k]) && /^(scene|cast|loc)$/.test(n.to[k].k) && typeof n.to[k].n === "string").map((k) => ({ id: k, k: n.to[k].k, n: n.to[k].n, f: String(n.to[k].f || ""), at: num(n.to[k].at, 0) })).sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1)) : [];
  const c = num(n.c, 0);
  return { id, area: String(n.area || ""), order: num(n.order, 0), at: num(n.at, 0), by: String(n.by || ""), text: typeof n.text === "string" ? n.text : "",
    c: c >= 0 && c < COLORS.length ? Math.floor(c) : 0, link: safeLink(n.link), did: okDriveId(n.did) ? n.did : "", img: okInlineImg(n.img) ? n.img : "",
    del: num(n.del, 0), votes: votes.length, mine: !!me && votes.indexOf(me) >= 0, cm, to };
}
function allNotes(ideas, me){
  const N = (isObj(ideas) && isObj(ideas.notes)) ? ideas.notes : {};
  return Object.keys(N).filter((k) => okKey(k) && isObj(N[k])).map((k) => noteOf(k, N[k], me));
}
const notesOf = (ideas, me) => allNotes(ideas, me).filter((n) => !n.del).sort(byOrder);
const binOf = (ideas, me) => allNotes(ideas, me).filter((n) => n.del).sort((a, b) => b.del - a.del);
const getNote = (ideas, nid, me) => { const N = isObj(ideas) && isObj(ideas.notes) ? ideas.notes : {}; return okKey(nid) && isObj(N[nid]) ? noteOf(nid, N[nid], me) : null; };

function matches(n, q){
  q = oneLine(q).toLowerCase(); if(!q) return true;
  const hay = (n.text + "\n" + n.link + "\n" + n.cm.map((c) => c.t).join("\n") + "\n" + n.to.map((t) => t.n).join("\n")).toLowerCase();
  return q.split(" ").every((w) => hay.indexOf(w) >= 0);
}
// The board as it is shown: areas left to right, each with its notes top to bottom.
// A note whose area is gone (removed at the very moment the note was added) shows in the first area, so it is never hidden.
function board(ideas, opts){
  opts = opts || {};
  const areas = areasOf(ideas), ids = {}; areas.forEach((a) => { ids[a.id] = 1; });
  const cols = areas.map((a) => ({ area: a, notes: [], total: 0 })), at = {}; cols.forEach((c) => { at[c.area.id] = c; });
  notesOf(ideas, opts.me).forEach((n) => {
    const col = at[n.area] || cols[0]; if(!col) return;
    col.total++;
    if(matches(n, opts.q)) col.notes.push(n);
  });
  if(opts.sort) cols.forEach((c) => { c.notes.sort((a, b) => (b.votes - a.votes) || byOrder(a, b)); });
  return cols;
}
const count = (ideas) => notesOf(ideas).length;

// ---------- writing: every function returns { paths, undo, after } or null when there is nothing to do ----------
function at(ideas, path){
  let o = ideas;
  for(const k of path.split("/")){ if(!isObj(o) || !Object.prototype.hasOwnProperty.call(o, k)) return null; o = o[k]; }
  return o === undefined ? null : o;
}
// What a change wrote, and what was there before (so it can be taken back)
function change(ideas, paths, undo){
  const keys = Object.keys(paths); if(!keys.length) return null;
  const before = {}; keys.forEach((k) => { before[k] = copy(at(ideas, k)); });
  return { paths, undo: undo || before, after: copy(paths) };
}
// Taking a change back is only safe while everything it wrote is still as it left it: otherwise a teammate has
// changed it since, and their work wins.
function canUndo(ideas, ch){
  return !!ch && Object.keys(ch.after).every((k) => same(at(ideas, k), ch.after[k])) ;
}
// Put a set of paths onto a copy of the data (what the database will hold afterwards): used to show a change at once
function apply(ideas, paths){
  const out = isObj(ideas) ? copy(ideas) : {};
  Object.keys(paths).forEach((p) => {
    const ks = p.split("/"); let o = out; const trail = [];
    for(let i = 0; i < ks.length - 1; i++){ if(!isObj(o[ks[i]])) o[ks[i]] = {}; trail.push([o, ks[i]]); o = o[ks[i]]; }
    const last = ks[ks.length - 1], v = paths[p];
    if(v == null) delete o[last]; else o[last] = copy(v);
    for(let i = trail.length - 1; i >= 0; i--){ const [par, k] = trail[i]; if(isObj(par[k]) && !Object.keys(par[k]).length) delete par[k]; else break; }
  });
  return out;
}

const endOrder = (list) => list.length ? Math.floor(list[list.length - 1].order) + 1 : 1;

function addArea(ideas, id, name){
  name = oneLine(name).slice(0, LIMITS.area); if(!okKey(id) || !name) return null;
  const areas = storedAreas(ideas); if(areas.length >= LIMITS.areas || areas.some((a) => a.id === id)) return null;
  // Before any area is stored the screen shows one "Loose ideas" area: keep it when a second one is added
  if(!areas.length && id !== FIRST_AREA) return change(ideas, { ["areas/" + FIRST_AREA]: { name: FIRST_AREA_NAME, order: 1 }, ["areas/" + id]: { name, order: 2 } });
  return change(ideas, { ["areas/" + id]: { name, order: endOrder(areas) } });
}
function renameArea(ideas, aid, name){
  name = oneLine(name).slice(0, LIMITS.area); if(!name) return null;
  const areas = storedAreas(ideas), a = areas.find((x) => x.id === aid);
  if(!a) return !areas.length && aid === FIRST_AREA && name !== FIRST_AREA_NAME ? change(ideas, { ["areas/" + FIRST_AREA]: { name, order: 1 } }) : null;   // naming the first area before it is stored
  if(name === a.name) return null;
  return change(ideas, { ["areas/" + aid + "/name"]: name });
}
// dir -1 = left, 1 = right: the two areas swap places
function moveArea(ideas, aid, dir){
  const areas = storedAreas(ideas), i = areas.findIndex((x) => x.id === aid), j = i + (dir < 0 ? -1 : 1);
  if(i < 0 || !areas[j]) return null;
  const seq = areas.map((x) => x.id); seq[i] = areas[j].id; seq[j] = aid;
  const paths = {}; seq.forEach((id, k) => { if(num((ideas.areas[id] || {}).order, NaN) !== k + 1) paths["areas/" + id + "/order"] = k + 1; });
  return change(ideas, paths);
}
// Removing an area never removes ideas: they go to the end of the area beside it (or come back with the area on undo)
function removeArea(ideas, aid){
  const areas = storedAreas(ideas), i = areas.findIndex((x) => x.id === aid); if(i < 0 || areas.length < 2) return null;
  const to = areas[i > 0 ? i - 1 : 1], all = allNotes(ideas).sort(byOrder);
  const first = areas[0].id, home = (n) => areas.some((a) => a.id === n.area) ? n.area : first;
  let next = endOrder(all.filter((n) => home(n) === to.id));
  const paths = { ["areas/" + aid]: null };
  all.filter((n) => n.area === aid).forEach((n) => { paths["notes/" + n.id + "/area"] = to.id; paths["notes/" + n.id + "/order"] = next++; });
  const ch = change(ideas, paths);
  return ch && Object.assign(ch, { to, moved: all.filter((n) => n.area === aid && !n.del).length });
}

// Two changes made as one step (an edit that also moves the note): one write, one undo
function merge(a, b){
  if(!a || !b) return a || b || null;
  return { paths: Object.assign({}, a.paths, b.paths), undo: a.undo && b.undo ? Object.assign({}, b.undo, a.undo) : null, after: Object.assign({}, a.after, b.after) };
}

function addNote(ideas, id, v){
  const text = clean(v.text).slice(0, LIMITS.text); if(!okKey(id) || (!text && !okDriveId(v.did) && !okInlineImg(v.img) && !safeLink(v.link))) return null;
  const areas = areasOf(ideas), paths = {};
  const area = areas.some((a) => a.id === v.area) ? v.area : areas[0].id, first = areas[0].id;
  const mine = notesOf(ideas).filter((n) => (areas.some((a) => a.id === n.area) ? n.area : first) === area);
  const note = { area, order: endOrder(mine), at: num(v.at, Date.now()), text, c: num(v.c, 0) };
  if(v.by) note.by = String(v.by);
  if(okDriveId(v.did)) note.did = v.did; else if(okInlineImg(v.img)) note.img = v.img;
  const link = safeLink(v.link); if(link) note.link = link;
  paths["notes/" + id] = note;
  const ch = change(ideas, paths);
  ch.undo = { ["notes/" + id]: null }; ch.after = { ["notes/" + id]: copy(note) };                           // undo takes the idea back, and leaves the area
  return ch;
}
// Only the fields that really changed are written, so someone recolouring a note never undoes someone rewording it
function editNote(ideas, nid, v){
  const n = getNote(ideas, nid); if(!n) return null;
  const paths = {}, p = "notes/" + nid + "/";
  if(v.text !== undefined){ const t = clean(v.text).slice(0, LIMITS.text); if(t !== n.text) paths[p + "text"] = t; }
  if(v.c !== undefined){ const c = num(v.c, 0); if(c !== n.c && c >= 0 && c < COLORS.length) paths[p + "c"] = Math.floor(c); }
  if(v.link !== undefined){ const l = safeLink(v.link); if(l !== n.link) paths[p + "link"] = l || null; }
  if(v.did !== undefined || v.img !== undefined){
    const did = okDriveId(v.did) ? v.did : "", img = !did && okInlineImg(v.img) ? v.img : "";
    if(did !== n.did) paths[p + "did"] = did || null;
    if(img !== n.img) paths[p + "img"] = img || null;
  }
  return change(ideas, paths);
}
// Move a note to an area, before another note there (or to the end). Only the moved note is written, unless the
// gap between its new neighbours has run out, in which case that one area is renumbered 1, 2, 3…
function moveNote(ideas, nid, toArea, beforeId){
  const n = getNote(ideas, nid), areas = areasOf(ideas); if(!n || !areas.some((a) => a.id === toArea)) return null;
  const first = areas[0].id, home = (x) => areas.some((a) => a.id === x.area) ? x.area : first;
  const list = notesOf(ideas).filter((x) => x.id !== nid && home(x) === toArea);
  let i = beforeId ? list.findIndex((x) => x.id === beforeId) : -1; if(i < 0) i = list.length;
  const prev = list[i - 1], next = list[i], p = "notes/" + nid + "/", paths = {};
  let order = !prev && !next ? 1 : !next ? Math.floor(prev.order) + 1 : !prev ? next.order - 1 : (prev.order + next.order) / 2;
  if((prev && !(order > prev.order)) || (next && !(order < next.order))){
    const seq = list.slice(0, i).map((x) => x.id).concat([nid], list.slice(i).map((x) => x.id));
    seq.forEach((id, k) => { if(id === nid) order = k + 1; else if(num(ideas.notes[id].order, NaN) !== k + 1) paths["notes/" + id + "/order"] = k + 1; });
  }
  if(n.area !== toArea) paths[p + "area"] = toArea;
  if(n.order !== order) paths[p + "order"] = order;
  return change(ideas, paths);
}
// One step up or down inside its area
function nudgeNote(ideas, nid, dir){
  const n = getNote(ideas, nid), areas = areasOf(ideas); if(!n || !areas.length) return null;
  const first = areas[0].id, home = (x) => areas.some((a) => a.id === x.area) ? x.area : first;
  const list = notesOf(ideas).filter((x) => home(x) === home(n)), i = list.findIndex((x) => x.id === nid);
  if(dir < 0){ if(i <= 0) return null; return moveNote(ideas, nid, home(n), list[i - 1].id); }
  if(i < 0 || i >= list.length - 1) return null;
  return moveNote(ideas, nid, home(n), list[i + 2] ? list[i + 2].id : null);
}
// Deleting sends a note to the Bin (it keeps its votes and comments and can be put back); only the Bin deletes for good
function binNote(ideas, nid, now){
  const n = getNote(ideas, nid); if(!n || n.del) return null;
  return change(ideas, { ["notes/" + nid + "/del"]: num(now, Date.now()) });
}
function restoreNote(ideas, nid){
  const n = getNote(ideas, nid); if(!n || !n.del) return null;
  return change(ideas, { ["notes/" + nid + "/del"]: null });
}
function purgeNotes(ideas, ids){
  const paths = {}; (ids || []).forEach((id) => { const n = getNote(ideas, id); if(n && n.del) paths["notes/" + id] = null; });
  const ch = change(ideas, paths); if(ch) ch.undo = null;                                                    // gone for good: there is no undo
  return ch;
}
function vote(ideas, nid, uid, on){
  const n = getNote(ideas, nid); if(!n || !okKey(uid)) return null;
  if(!!on === ((ideas.notes[nid].votes || {})[uid] === true)) return null;
  return change(ideas, { ["notes/" + nid + "/votes/" + uid]: on ? true : null });
}
function addComment(ideas, nid, cid, v){
  const t = clean(v.t).slice(0, LIMITS.comment); if(!getNote(ideas, nid) || !okKey(cid) || !t) return null;
  return change(ideas, { ["notes/" + nid + "/cm/" + cid]: { by: String(v.by || ""), t, at: num(v.at, Date.now()) } });
}
function removeComment(ideas, nid, cid){
  if(!getNote(ideas, nid) || at(ideas, "notes/" + nid + "/cm/" + cid) == null) return null;
  return change(ideas, { ["notes/" + nid + "/cm/" + cid]: null });
}
// Remember what a note became (a scene, a role or a location), so the note can link to it
function addTurn(ideas, nid, tid, v){
  const name = oneLine(v.n).slice(0, LIMITS.name);
  if(!getNote(ideas, nid) || !okKey(tid) || !name || !/^(scene|cast|loc)$/.test(v.k)) return null;
  const t = { k: v.k, n: name, at: num(v.at, Date.now()) }; if(v.f && String(v.f).length <= 100) t.f = String(v.f);
  return change(ideas, { ["notes/" + nid + "/to/" + tid]: t });
}
function removeTurn(ideas, nid, tid){
  if(at(ideas, "notes/" + nid + "/to/" + tid) == null) return null;
  return change(ideas, { ["notes/" + nid + "/to/" + tid]: null });
}

// ---------- turning a note into a scene ----------
const TIMES = ["DAY", "NIGHT", "DAWN", "DUSK", "CONTINUOUS", "LATER"];
const PLACES = [["INT.", "Inside"], ["EXT.", "Outside"], ["INT./EXT.", "Inside and outside"]];
function sceneHeading(v){
  const ie = PLACES.some((p) => p[0] === v.ie) ? v.ie : "INT.";
  const where = oneLine(v.where).replace(/^(INT|EXT|I\/E|INT\.?\/EXT)\.?\s+/i, "").replace(/\s+-\s+(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|LATER)$/i, "").toUpperCase().slice(0, 80);
  const time = TIMES.indexOf(String(v.time || "").toUpperCase()) >= 0 ? String(v.time).toUpperCase() : "DAY";
  return where ? ie + " " + where + " - " + time : "";
}
// What goes on the clipboard: the heading, a blank line, then the idea as the scene's first action lines.
// Pasted into the script editor, a line that starts INT. or EXT. becomes a scene heading.
function sceneText(heading, text){
  const body = clean(text).split(/\n+/).map((s) => s.trim()).filter(Boolean).join("\n\n");
  return heading + (body ? "\n\n" + body : "") + "\n";
}
// The same as lines for a brand-new script (the format the editor saves). Spaced the way the editor spaces a pasted
// scene: an empty line after the heading and between paragraphs.
function sceneLines(heading, text, lineId){
  const run = (t) => [{ t, b: false, i: false, u: false, s: false, c: false }];
  const out = [{ id: lineId(), type: "scene", runs: run(heading) }];
  clean(text).split(/\n+/).map((s) => s.trim()).filter(Boolean).forEach((t) => { out.push({ id: lineId(), type: "action", runs: run("") }); out.push({ id: lineId(), type: "action", runs: run(t) }); });
  if(out.length === 1) out.push({ id: lineId(), type: "action", runs: run("") });
  return out;
}
const turnLabel = (k) => k === "scene" ? "scene" : k === "cast" ? "role" : "location";

function when(ms, now){
  const s = Math.max(0, ((now || Date.now()) - ms) / 1000);
  if(!ms) return "";
  if(s < 60) return "just now";
  if(s < 3600) return Math.round(s / 60) + " min ago";
  if(s < 86400) return Math.round(s / 3600) + " h ago";
  if(s < 86400 * 7){ const n = Math.round(s / 86400); return n + " day" + (n === 1 ? "" : "s") + " ago"; }
  try{ return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" }); }catch(_e){ return ""; }
}

const api = { COLORS, LIMITS, FIRST_AREA, FIRST_AREA_NAME, TIMES, PLACES, clean, oneLine, okKey, newId, safeLink, linkLabel, okDriveId, driveThumb, okInlineImg,
  areasOf, notesOf, binOf, getNote, matches, board, count, at, apply, canUndo, merge,
  addArea, renameArea, moveArea, removeArea, addNote, editNote, moveNote, nudgeNote, binNote, restoreNote, purgeNotes, vote, addComment, removeComment, addTurn, removeTurn,
  sceneHeading, sceneText, sceneLines, turnLabel, when };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampIdeas = Object.assign(root.CampIdeas || {}, { logic: api });
})(typeof window !== "undefined" ? window : this);
