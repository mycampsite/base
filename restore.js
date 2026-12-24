/* restore.js — "Restore from a backup…" in the hub's project menu: puts parts of a backup file back into a project.
   The file is one made by "Download backup…" (backup.js), or one of the nightly whole-database files (camp-db-….json).
   Nothing here writes on its own. plan() compares the file with the project as it is now, part by part, and says in words
   what a restore would change. apply() writes only the parts that were ticked, through the functions index.html hands it.
     Put back in place:  each script's schedule, the breakdown, layouts and calendar (Firebase, projects/<pid>), storyboard drawings
                         (Firebase, rooms/<room>/storyboard) and treatments (Drive, only while nobody has the treatment open).
     Saved as a copy:    script text, as a new script in the Script library. The editor keeps a live copy of a script and its
                         own Version history, so a script in the project is never overwritten from here.
     Not put back:       shot lists, casting and locations (they are Google Sheets, which keep their own version history),
                         pictures, the member list and the Docs tabs.
   What keeps a restore from losing work: the project is read again just before writing and that copy is downloaded first
   (restoring it undoes the restore); a part that changed since the preview, or that couldn't be read, is left alone. */
(function (root) {
"use strict";
const PROJECT_PARTS = [["breakdown", "breakdown", "Breakdown"], ["layouts", "layouts", "Layouts"], ["calendar", "calendar", "Calendar"]];
const BOARD_KEYS = ["aspect", "order", "blockSets", "panels"];   // what a storyboard keeps (its "lock" is live state, never restored)
const SHOT_WORDS = ["size", "angle", "move", "lens", "equip", "desc", "notes"];   // the same fields shotkeys.js tells shots apart by
const BATCH = 4e6;          // characters per write: Firebase refuses a single write over 16 MB
const OPEN_MS = 10 * 60000; // a "someone's here" mark older than this is a leftover, not a person

const size = (o) => Object.keys(o || {}).length;
const count = (k, one, many) => k + " " + (k === 1 ? one : many || one + "s");
const list = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []).filter((x) => x != null);
const fbKey = (s) => String(s || "").replace(/[.#$\[\]\/]/g, "_") || "k";   // how storyboard.html names a shot's drawing
const drawn = (x) => !!(x && (x.strokes || x.blocking || x.ref));
const words = (err) => { const t = String((err && err.message) || err || "It didn't work.").slice(0, 300);
  return /permission.denied/i.test(t) ? "The database refused it, so this part was left exactly as it was. Either something in the file isn't in a form Camp accepts, or you're no longer an owner or editor of this project." : t; };
const and = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);

// What Firebase holds, written one fixed way: no nulls, no empty lists or objects, and a list the same as its numbered entries
function tidy(v){
  if(v === null || v === undefined) return null;
  if(typeof v !== "object") return v;
  const out = {}; let n = 0;
  Object.keys(v).sort().forEach((k) => { const x = tidy(v[k]); if(x !== null){ out[k] = x; n++; } });
  return n ? out : null;
}
// A Drive document, written one fixed way (lists and blanks kept exactly)
const exact = (v) => JSON.stringify(v === undefined ? null : v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k) => { o[k] = x[k]; return o; }, {}) : x));
// A short fingerprint of a long text, so two copies can be told apart without keeping both
function mark(s){
  let a = 2166136261, b = 5381;
  for(let i = 0; i < s.length; i++){ const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) ^ c) | 0; }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16) + ":" + s.length;
}
const markOf = (v) => mark(JSON.stringify(tidy(v)));

/* ---------------- reading the file ---------------- */
// { type: "project", backup } for a project backup, { type: "database", db } for a nightly whole-database file
function read(text){
  let o = null;
  try{ o = JSON.parse(text); }catch(_e){ throw new Error("That file isn't a Camp backup: it couldn't be read."); }
  if(o && o.kind === "camp-project-backup"){
    if(o.v !== 1) throw new Error("That backup was made by a newer Camp than this page. Reload Camp and try again.");
    if(!o.project || typeof o.project !== "object" || !Array.isArray(o.scripts)) throw new Error("That backup file is damaged: the project isn't in it.");
    if(!Array.isArray(o.missing)) o.missing = [];
    return { type: "project", backup: o };
  }
  if(o && typeof o === "object" && !Array.isArray(o) && o.projects && typeof o.projects === "object") return { type: "database", db: o };
  throw new Error("That file isn't a Camp backup. Choose a file made by “Download backup…”, or a nightly camp-db file.");
}
const projectsIn = (db) => Object.keys(db.projects || {}).map((pid) => ({ pid, name: String((db.projects[pid] || {}).name || "Untitled") }));
// One project out of a nightly file, in the shape of a project backup. Those files hold Firebase only: no scripts, treatments or Sheets.
function fromDatabase(db, pid, opts){
  const p = (db.projects || {})[pid], o = opts || {};
  if(!p || typeof p !== "object") throw new Error("That file has no such project in it.");
  const project = { name: p.name || "", status: p.status || "", createdAt: p.createdAt || 0, scripts: p.scripts || {} };
  ["production", "schedules"].concat(PROJECT_PARTS.map((x) => x[1])).forEach((k) => { if(p[k] != null) project[k] = p[k]; });
  const scripts = Object.keys(p.scripts || {}).map((id) => {
    // every room the script has used; the one with the most in it is taken as the newest
    const boards = Object.keys((db.scriptRooms || {})[id] || {}).map((r) => ((db.rooms || {})[r] || {}).storyboard).filter((b) => b && typeof b === "object");
    boards.sort((a, b) => size(b.panels) - size(a.panels));
    return { id, title: "", storyboards: boards };
  });
  return { kind: "camp-project-backup", v: 1, source: "database", at: new Date(o.at || 0).toISOString(), pid, project, scripts, missing: [], notes: [] };
}

/* ---------------- schedules ---------------- */
// Every script has its own schedule. The first one planned is kept at `production`, the others at `schedules/<script>`: the same
// rule as planPlace in production.js. An old save may not say which script it's for: then it's the project's first script.
const mainScript = (project) => project.production ? String(project.production.scriptId || Object.keys(project.scripts || {})[0] || "") : "";
function schedules(project){   // script id -> its schedule
  const out = {}; if(tidy(project.production)) out[mainScript(project)] = project.production;
  Object.keys(project.schedules || {}).forEach((id) => { if(tidy(project.schedules[id])) out[id] = project.schedules[id]; });
  return out;
}
// Where a script's schedule goes. `first`: the script to use `production` for when nothing is there yet.
function schedulePlace(project, sid, first){
  if(!sid) return "production";
  if((project.schedules || {})[sid]) return "schedules/" + sid;
  return tidy(project.production) ? (mainScript(project) === sid ? "production" : "schedules/" + sid) : sid === first ? "production" : "schedules/" + sid;
}

/* ---------------- storyboards ---------------- */
// A script's drawings as one board. After a password change some may still wait in an older room; they are folded in the way
// storyboard.html does when it is next opened (adoptOldRooms): the first board wins, older ones only fill gaps.
function board(boards){
  const all = (boards || []).filter((b) => b && typeof b === "object");
  if(!all.length) return null;
  const m = JSON.parse(JSON.stringify(all[0]));
  all.slice(1).forEach((old) => {
    if(!m.aspect && old.aspect) m.aspect = old.aspect;
    m.order = Object.assign({}, old.order || {}, m.order || {});
    if(!m.blockSets && old.blockSets) m.blockSets = old.blockSets;
    m.panels = m.panels || {};
    Object.keys(old.panels || {}).forEach((k) => {
      const src = old.panels[k] || {}, dst = m.panels[k] = m.panels[k] || {};
      dst.strokes = Object.assign({}, src.strokes || {}, dst.strokes || {});
      ["ref", "blocking", "meta", "name"].forEach((f) => { if(!dst[f] && src[f]) dst[f] = src[f]; });
    });
  });
  const out = {};
  BOARD_KEYS.forEach((k) => { if(m[k] != null) out[k] = m[k]; });
  return tidy(out) ? out : null;
}
const shotWords = (sh) => JSON.stringify(SHOT_WORDS.map((f) => String(sh && sh[f] != null ? sh[f] : "").replace(/\s+/g, " ").trim()));
// Drawings are kept by shot number. If shots were deleted or moved since the backup, an old drawing can land on another shot:
// how many of the backup's drawn shots read differently now (off), or aren't there any more (gone).
const everyShot = (sl) => (sl.shots || []).concat(...(sl.removed || []).map((sc) => sc.shots || []));   // scenes removed on the storyboard keep their shots and drawings
function drift(panels, then, now){
  const was = {}, is = {}; let off = 0, gone = 0;
  (then || []).forEach((s) => { was[fbKey(s.key)] = s; }); (now || []).forEach((s) => { is[fbKey(s.key)] = s; });
  Object.keys(panels || {}).forEach((k) => {
    if(/^bin_/.test(k) || !drawn(panels[k]) || !was[k]) return;
    if(!is[k]) gone++; else if(shotWords(was[k]) !== shotWords(is[k])) off++;
  });
  return { off, gone };
}

/* ---------------- what a restore would change ---------------- */
// Two sets of entries by id: what a restore would bring back, take away, and change back
function delta(b, n){
  b = b || {}; n = n || {};
  const back = [], gone = [], changed = [];
  Object.keys(b).forEach((k) => { if(b[k] == null) return; if(n[k] == null) back.push(k); else if(JSON.stringify(tidy(b[k])) !== JSON.stringify(tidy(n[k]))) changed.push(k); });
  Object.keys(n).forEach((k) => { if(n[k] != null && b[k] == null) gone.push(k); });
  return { back, gone, changed };
}
function effect(d, one, many, nameOf){
  const names = (ids) => { if(!nameOf) return ""; const t = ids.map(nameOf).filter(Boolean); return t.length ? " (" + t.slice(0, 3).join(", ") + (t.length > 3 ? " and " + (t.length - 3) + " more" : "") + ")" : ""; };
  const bits = [];
  if(d.back.length) bits.push("brings back " + count(d.back.length, one, many) + names(d.back));
  if(d.gone.length) bits.push("removes " + count(d.gone.length, one, many) + " added since" + names(d.gone));
  if(d.changed.length) bits.push("changes " + count(d.changed.length, one, many) + " back" + names(d.changed));
  return bits.length ? "Restoring " + and(bits) + "." : "";
}
const flat = (o) => { const out = {}; Object.keys(o || {}).forEach((a) => { const x = o[a]; if(x && typeof x === "object") Object.keys(x).forEach((b) => { out[a + "/" + b] = x[b]; }); else if(x != null) out[a] = x; }); return out; };

const FACTS = {
  schedule(p, when){
    if(!p) return "no schedule";
    const days = list(p.days);
    return count(days.length, "shoot day") + " with " + count(days.reduce((t, d) => t + list(d && d.scenes).length, 0), "scene") + " placed" + (p.updatedAt ? ", last changed " + when(p.updatedAt) : "");
  },
  // "@cats" is the project's own categories (elements.js setCats), kept beside the scripts' breakdowns and put back with them
  breakdown(p){ const k = Object.keys(p || {}).filter((sid) => sid !== "@cats"), cats = size(((p || {})["@cats"] || {}).names);
    const t = k.length ? count(k.reduce((t, sid) => t + size(flat(p[sid])), 0), "breakdown entry", "breakdown entries") + (k.length > 1 ? " across " + k.length + " scripts" : "") : cats ? "" : "no breakdown";
    return [t, cats ? count(cats, "category change") : ""].filter(Boolean).join(" and "); },
  layouts(p){ const all = Object.values(p || {}), bin = all.filter((l) => l && l.items && l.items._bin).length, n = all.length - bin; return (n ? count(n, "layout") : "no layouts") + (bin ? " and " + bin + " in the Bin" : ""); },
  calendar(p){ return size(p) ? count(size(p), "calendar entry", "calendar entries") : "no calendar entries"; }
};
const EFFECT = {
  schedule(b, n){
    if(!b) return "The backup has no schedule. Restoring removes the one that's there now.";
    if(!n) return "Restoring brings the schedule back.";
    const byId = (p) => { const o = {}; list(p.days).forEach((d, i) => { o[(d && d.id) || "#" + i] = d; }); return o; };
    const days = effect(delta(byId(b), byId(n)), "shoot day");
    return (days || "The shoot days are the same; settings, saved versions or call-sheet links differ.") + " The whole schedule goes back to how the backup has it.";
  },
  breakdown(b, n){
    const d = { back: [], gone: [], changed: [] };
    new Set(Object.keys(b || {}).concat(Object.keys(n || {}))).forEach((sid) => { if(sid === "@cats") return; const x = delta(flat((b || {})[sid]), flat((n || {})[sid])); d.back.push(...x.back); d.gone.push(...x.gone); d.changed.push(...x.changed); });
    const cats = (p) => ((p || {})["@cats"] || {}).names || {};
    const c = effect(delta(cats(b), cats(n)), "category change", "category changes", (id) => String((cats(b)[id] || cats(n)[id] || {}).l || ""));
    return [effect(d, "breakdown entry", "breakdown entries"), c && "Categories: " + c.charAt(0).toLowerCase() + c.slice(1)].filter(Boolean).join(" ");
  },
  layouts(b, n){ return effect(delta(b, n), "layout", "layouts", (id) => String((((b || {})[id] || (n || {})[id]) || {}).name || "")); },
  calendar(b, n){ return effect(delta(b, n), "calendar entry", "calendar entries", (id) => { const e = ((b || {})[id] || (n || {})[id]) || {}; return String(e.title || "") + (e.d ? " on " + e.d : ""); }); }
};

// What backup.js writes in `missing` when it couldn't read one part of a script (its wording is pinned by tests/restore.test.js)
const UNREAD = { script: "The script ", treatment: "The treatment for ", shotlist: "The shot list for ", board: "Casting and locations for ", storyboard: "The storyboard for " };
const unread = (b, kind, s) => (b.missing || []).some((m) => m && m.what === UNREAD[kind] + ((s && s.title) || "a script"));

// backup: the file. now: the project as it is (the same shape, from backup.js collect). Returns
//   { parts: [{ id, kind, group, title, state, tag, can, how, lines, warn }], cautions: [text], intro, backup, now }
// state: "differs" (can be restored) | "same" | "unknown" (the backup never read it) | "none" (not in the backup)
//        | "blocked" (can't be read now, so it won't be overwritten) | "unlinked" (the script isn't in this project) | "sheet"
function plan(backup, now, opts){
  const o = opts || {}, when = o.when || ((t) => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }));
  const parts = [], cautions = [], live = {}; (now.scripts || []).forEach((s) => { live[s.id] = s; });
  const add = (p) => { p.tag = p.tag || { differs: "Different", same: "Same as now", unknown: "Not in the backup", none: "Not in the backup", blocked: "Can't be read now", unlinked: "Not in this project", sheet: "In Google Sheets" }[p.state]; p.can = p.state === "differs"; p.lines = (p.lines || []).filter(Boolean); p.warn = p.warn || ""; parts.push(p); return p; };

  const wasPlans = schedules(backup.project), isPlans = schedules(now.project), first = mainScript(backup.project);
  const planned = Object.keys(wasPlans).concat(Object.keys(isPlans).filter((id) => !(id in wasPlans)));
  const nameOf = (sid) => { const s = (now.scripts || []).concat(backup.scripts || []).find((x) => x.id === sid && x.title); return s ? s.title : "a script that has left the project"; };
  (planned.length ? planned : [""]).sort((a, b) => (b === first) - (a === first)).forEach((sid, i) => {
    const b = wasPlans[sid], n = isPlans[sid], diff = JSON.stringify(tidy(b)) !== JSON.stringify(tidy(n));
    add({ id: i ? "schedule:" + sid : "schedule", kind: "schedule", script: sid, first, group: "The project", title: planned.length > 1 ? "Schedule for “" + nameOf(sid) + "”" : "Schedule", how: "put", state: diff ? "differs" : "same", sig: markOf(n),
      warn: diff && sid && !live[sid] ? "This script isn't in the project now. Its schedule won't show until the script is linked to the project again." : "",
      lines: diff ? ["In the backup: " + FACTS.schedule(tidy(b) && b, when) + ". Now: " + FACTS.schedule(tidy(n) && n, when) + ".", EFFECT.schedule(tidy(b) && b, tidy(n) && n)] : [FACTS.schedule(tidy(n) && n, when).replace(/^./, (c) => c.toUpperCase()) + "."] });
  });
  PROJECT_PARTS.forEach(([id, key, title]) => {
    const b = backup.project[key], n = now.project[key], diff = JSON.stringify(tidy(b)) !== JSON.stringify(tidy(n));
    add({ id, kind: "project", key, group: "The project", title, how: "put", state: diff ? "differs" : "same", sig: markOf(n),
      lines: diff ? ["In the backup: " + FACTS[id](tidy(b) && b, when) + ". Now: " + FACTS[id](tidy(n) && n, when) + ".", EFFECT[id](tidy(b) && b, tidy(n) && n)] : [FACTS[id](tidy(n) && n, when).replace(/^./, (c) => c.toUpperCase()) + "."] });
  });

  (backup.scripts || []).forEach((s) => {
    const t = live[s.id] || null, group = (t && t.title) || s.title || "A script";
    const nowhere = "This script isn't in the project now, so there is nowhere to put this back. Link the script to the project first.";

    // ---- storyboard drawings ----
    const sb = { id: "storyboard:" + s.id, kind: "storyboard", script: s.id, group, title: "Storyboard drawings", how: "put" };
    // A nightly file with no drawings found for a script says nothing about them (its room may not be listed in the file): never offered, so a restore can't clear a storyboard by mistake
    if(backup.source === "database" && !(Array.isArray(s.storyboards) && s.storyboards.length)) add(Object.assign(sb, { state: "none", lines: ["This nightly file has no drawings for this script, so there is nothing to put back."] }));
    else if(unread(backup, "storyboard", s) || unread(backup, "script", s) || !Array.isArray(s.storyboards)) add(Object.assign(sb, { state: "unknown", lines: ["The storyboard couldn't be read when this backup was made, so the file has no copy of it."] }));
    else if(!t) add(Object.assign(sb, { state: "unlinked", lines: [nowhere] }));
    else if(unread(now, "storyboard", t) || unread(now, "script", t) || !Array.isArray(t.storyboards)) add(Object.assign(sb, { state: "blocked", sig: "unread", lines: ["Camp couldn't read this storyboard as it is now, so it won't be overwritten. Try again in a minute."] }));
    else{
      const b = board(s.storyboards), n = board(t.storyboards), bp = (b && b.panels) || {}, np = (n && n.panels) || {};
      const diff = JSON.stringify(tidy(b)) !== JSON.stringify(tidy(n)), shots = (p) => Object.keys(p).filter((k) => !/^bin_/.test(k) && drawn(p[k])).length;
      const d = delta(bp, np), other = ["order", "aspect", "blockSets"].filter((k) => JSON.stringify(tidy(b && b[k])) !== JSON.stringify(tidy(n && n[k]))).map((k) => ({ order: "the order of the shots", aspect: "the frame shape", blockSets: "the saved 3D locations" }[k]));
      const bits = []; if(d.changed.length) bits.push("changes the drawings on " + count(d.changed.length, "shot") + " back"); if(d.gone.length) bits.push("clears " + count(d.gone.length, "shot") + " drawn since the backup"); if(d.back.length) bits.push("brings back the drawings on " + count(d.back.length, "shot")); if(other.length) bits.push("puts back " + and(other));
      const dr = s.shotlist && t.shotlist ? drift(bp, everyShot(s.shotlist), everyShot(t.shotlist)) : null;
      add(Object.assign(sb, { state: diff ? "differs" : "same", sig: markOf(n) + "/" + t.storyboards.length, board: b,
        lines: diff ? ["In the backup: " + count(shots(bp), "shot") + " with drawings. Now: " + shots(np) + ".", bits.length ? "Restoring " + and(bits) + "." : ""] : [count(shots(np), "shot") + " with drawings."],
        warn: !diff ? "" : dr && (dr.off || dr.gone) ? "The Shot List has changed since this backup: " + and([dr.off ? count(dr.off, "drawn shot") + (dr.off === 1 ? " reads" : " read") + " differently now" : "", dr.gone ? count(dr.gone, "drawn shot") + (dr.gone === 1 ? " is" : " are") + " no longer there" : ""].filter(Boolean)) + ". Drawings are kept by shot number, so if shots were deleted or moved since, some may land on a different shot. Check the storyboard afterwards."
          : !dr ? "Camp couldn't compare the Shot List then and now. If shots were deleted or moved since the backup, check the storyboard afterwards." : "" }));
    }

    // ---- treatment ----
    const tr = { id: "treatment:" + s.id, kind: "treatment", script: s.id, group, title: "Treatment", how: "put" };
    const pages = (x) => count(list(x && x.pages).length, "page");
    if(backup.source === "database") add(Object.assign(tr, { state: "none", lines: ["Nightly files don't hold treatments. They are kept in Drive."] }));
    else if(unread(backup, "treatment", s)) add(Object.assign(tr, { state: "unknown", lines: ["The treatment couldn't be read when this backup was made, so the file has no copy of it."] }));
    else if(!s.treatment || !Array.isArray(s.treatment.pages)) add(Object.assign(tr, { state: "none", lines: ["There was no treatment when this backup was made."] }));
    else if(!t) add(Object.assign(tr, { state: "unlinked", lines: [nowhere] }));
    else if(unread(now, "treatment", t) || unread(now, "script", t)) add(Object.assign(tr, { state: "blocked", sig: "unread", lines: ["Camp couldn't read this treatment as it is now, so it won't be overwritten. Try again in a minute."] }));
    else{
      const diff = exact(s.treatment) !== exact(t.treatment || null);
      add(Object.assign(tr, { state: diff ? "differs" : "same", sig: mark(exact(t.treatment || null)), doc: s.treatment,
        lines: diff ? ["In the backup: " + pages(s.treatment) + ". Now: " + (t.treatment ? pages(t.treatment) : "no treatment") + ".", "Restoring replaces the treatment with the backup's. It only goes ahead while nobody has the treatment open."] : [pages(t.treatment) + "."] }));
    }

    // ---- script text: only ever saved as a new script ----
    const sc = { id: "script:" + s.id, kind: "script", script: s.id, group, title: "Script", how: "copy" };
    const text = (d) => { const c = Object.assign({}, d); delete c.meta; return exact(c); }, lines = (d) => count(list(d && d.lines).length, "line");
    if(backup.source === "database") add(Object.assign(sc, { state: "none", lines: ["Nightly files don't hold script text. Scripts are kept in Drive, and each has its own Version history."] }));
    else if(unread(backup, "script", s) || !s.script || typeof s.script !== "object") add(Object.assign(sc, { state: "unknown", lines: ["The script couldn't be read when this backup was made, so the file has no copy of it."] }));
    else{
      const cur = t && t.script && typeof t.script === "object" && !unread(now, "script", t) ? t.script : null, diff = !cur || text(s.script) !== text(cur);
      const name = ((s.script.title && s.script.title.title) || s.title || "Script") + " (from backup " + when(backup.at) + ")";
      let changed = 0; if(cur){ const a = {}, b2 = {}; list(s.script.lines).forEach((l, i) => { a[(l && l.id) || "#" + i] = l; }); list(cur.lines).forEach((l, i) => { b2[(l && l.id) || "#" + i] = l; }); const d = delta(a, b2); changed = d.back.length + d.gone.length + d.changed.length; }
      add(Object.assign(sc, { state: diff ? "differs" : "same", tag: diff ? "Different: save a copy" : "", doc: s.script, copyName: name,
        lines: diff ? ["In the backup: " + lines(s.script) + (s.saved ? ", saved " + when(s.saved) : "") + ". " + (cur ? "Now: " + lines(cur) + (changed ? ", " + count(changed, "line") + " different" : "") + "." : "Camp couldn't read the script as it is now."),
          "Ticking this saves the backup's text as a new script in the Script library, called “" + name + "”. The script in the project is not changed: to change it, open it and use Version history, or copy across from the new one."] : [lines(cur) + "."] }));
    }

    // ---- Google Sheets: shown so the picture is complete, never written ----
    const sheet = (kind, title, was, is) => { if(!was || !t || !is || exact(was) === exact(is)) return; add({ id: kind + ":" + s.id, kind, script: s.id, group, title, how: "", state: "sheet", lines: ["This is different from the backup. It lives in a Google Sheet, which Camp can't put back: in the Sheet, use File, then Version history."] }); };
    sheet("shotlist", "Shot List", s.shotlist, t && t.shotlist);
    sheet("board", "Casting and locations", s.board, t && t.board);
  });

  if(backup.pid !== now.pid) cautions.push("This backup is from another project (“" + (backup.project.name || "Untitled") + "”). Restoring it puts that project's work into this one.");
  if(backup.source === "database") cautions.push("This is a nightly database file. It holds the schedule, breakdown, layouts, calendar and storyboard drawings, but no scripts, treatments or Sheets.");
  if((backup.missing || []).length) cautions.push("This backup was incomplete when it was made. It couldn't read: " + backup.missing.map((m) => m && m.what).filter(Boolean).join("; ") + ".");
  const added = (now.scripts || []).filter((s) => !(backup.scripts || []).some((x) => x.id === s.id)).length;
  if(added) cautions.push(count(added, "script") + " in the project " + (added === 1 ? "isn't" : "aren't") + " in this backup, and won't be touched.");
  const intro = "Backup of “" + (backup.project.name || "Untitled") + "” from " + when(backup.at) + ".";
  return { parts, cautions, intro, backup, now, opts: o };
}

/* ---------------- writing ---------------- */
// [[path, value], …] in order, cut into writes of a safe size. Each write lands whole or not at all.
function batches(entries){
  const out = []; let cur = {}, n = 0;
  entries.forEach(([p, v]) => {
    const len = p.length + (v == null ? 4 : JSON.stringify(v).length);
    if(n && n + len > BATCH){ out.push(cur); cur = {}; n = 0; }
    cur[p] = v == null ? null : v; n += len;
  });
  if(n) out.push(cur);
  return out;
}
const WRITE = {
  // One script's schedule. The others aren't touched.
  async schedule(p, pl, fresh, io){
    const b = schedules(pl.backup.project)[p.script], at = "projects/" + pl.now.pid + "/" + schedulePlace(fresh.project, p.script, p.first);
    const says = b && mainScript({ production: b, scripts: fresh.project.scripts }) === p.script && at.endsWith("/production");   // already clear which script it's for
    await io.update({ [at]: !b ? null : says ? b : Object.assign({}, b, { scriptId: p.script }) });
  },
  // Each entry is written at its own path, which is where the database rules allow it; entries added since go in the same write
  async project(p, pl, fresh, io){
    const at = "projects/" + pl.now.pid + "/" + p.key, b = pl.backup.project[p.key], n = fresh.project[p.key], entries = [];
    new Set(Object.keys(b || {}).concat(Object.keys(n || {}))).forEach((id) => { entries.push([at + "/" + id, b && tidy(b[id]) ? b[id] : null]); });
    for(const w of batches(entries)) await io.update(w);
  },
  async storyboard(p, pl, fresh, io, notes){
    const where = (io.rooms || {})[p.script] || {}, room = where.room, now = (fresh.scripts || []).find((s) => s.id === p.script) || {};
    if(!room) throw new Error("Camp couldn't find where this script's drawings are kept. Open its storyboard once, then try again.");
    const at = "rooms/" + room + "/storyboard/", b = p.board || {}, bp = b.panels || {}, np = (board(now.storyboards) || {}).panels || {}, entries = [];
    Object.keys(bp).forEach((k) => { entries.push([at + "panels/" + k, bp[k]]); });
    Object.keys(np).forEach((k) => { if(bp[k] == null) entries.push([at + "panels/" + k, null]); });   // drawn since the backup: cleared after the rest is in place
    ["order", "aspect", "blockSets"].forEach((k) => { entries.push([at + k, b[k] == null ? null : b[k]]); });
    const busy = "Someone is adding, moving or deleting shots on this storyboard right now. Try again in a minute.";
    if(!(await io.lock(room))) throw new Error(busy);
    try{
      const all = batches(entries);
      for(let i = 0; i < all.length; i++){
        if(i && !(await io.lock(room))) throw new Error("The storyboard was only partly restored: " + busy + " Then restore it again.");
        await io.update(all[i]);
      }
    }finally{ try{ await io.unlock(room); }catch(_e){} }
    // Drawings still waiting in an older room would be folded back in when the storyboard is next opened. They are in the copy taken just before.
    if((now.storyboards || []).length > 1) for(const r of where.prev || []){
      try{ await io.update({ ["rooms/" + r + "/storyboard"]: null }); }
      catch(_e){ notes.push("An older copy of the storyboard for “" + p.group + "” couldn't be cleared, so its drawings will be added back when the storyboard is next opened."); }
    }
    if(Object.keys(bp).some((k) => drawn(bp[k]))) try{ await io.post({ action: "sb_mark", fileId: p.script }); }catch(_e){}   // the Library's "has a storyboard" dot
  },
  async treatment(p, pl, fresh, io){
    const room = ((io.rooms || {})[p.script] || {}).room;
    if(!room) throw new Error("Camp couldn't check whether anyone has this treatment open, so it was left alone.");
    const here = await io.get("rooms/" + room + "/treatmentPresence"), t = io.now ? io.now() : Date.now();
    if(list(here).some((x) => !(t - Number(x.h || 0) > OPEN_MS))) throw new Error("The treatment is open somewhere, maybe in another tab of yours. Close it everywhere, then restore it again.");
    const r = await io.post({ action: "treatmentsave", fileId: p.script, force: true, doc: { pages: p.doc.pages, images: p.doc.images || [] } });
    if(!r || r.ok !== true || !r.saved) throw new Error((r && r.error) || "Drive didn't save it.");
  },
  async script(p, pl, fresh, io){
    const doc = JSON.parse(JSON.stringify(p.doc));
    // its own script, as the Library's Duplicate makes one: a fresh identity and its new name on the title page
    doc.meta = Object.assign(doc.meta && typeof doc.meta === "object" ? doc.meta : {}, { pid: "", fileId: "", rev: 0, createdAt: new Date(io.now ? io.now() : Date.now()).toISOString() });
    if(doc.title && typeof doc.title === "object") doc.title.title = p.copyName; else doc.title = { title: p.copyName, writtenby: "", name: "", contact: "" };
    const r = await io.post({ action: "save", name: p.copyName, copyOf: p.script, doc });
    if(!r || r.ok !== true || !r.saved) throw new Error((r && r.error) || "Drive didn't save it.");
  }
};
// picked: ids of the ticked parts. fresh: the project read again just now (the copy that was downloaded).
// io: { update(paths), get(path), post(body), lock(room), unlock(room), rooms: { scriptId: { room, prev } }, now(), step(text) }
// Returns { done: [{ id, title, group, how }], failed: [{ id, title, group, why }], notes: [text] }. A part that fails leaves the others alone.
async function apply(pl, picked, fresh, io){
  const done = [], failed = [], notes = [], again = plan(pl.backup, fresh, pl.opts);
  for(const p of pl.parts.filter((x) => x.can && picked.indexOf(x.id) >= 0)){
    const what = (p.group === "The project" ? "the " : "“" + p.group + "”: the ") + p.title.replace(/^./, (c) => c.toLowerCase());
    try{
      const f = again.parts.find((x) => x.id === p.id);
      if(p.how !== "copy" && (!f || f.sig !== p.sig)) throw new Error(f && f.state === "blocked" ? "It couldn't be read just now, so it was left alone. Try again in a minute." : "It changed while you were looking at the preview, so it was left alone. Restore again to see how it stands now.");
      if(io.step) io.step((p.how === "copy" ? "Saving a copy of " : "Restoring ") + what + "…");
      await WRITE[p.kind](p, pl, fresh, io, notes);
      done.push({ id: p.id, title: p.title, group: p.group, how: p.how, name: p.copyName || "" });
    }catch(err){ failed.push({ id: p.id, title: p.title, group: p.group, why: words(err) }); }
  }
  return { done, failed, notes };
}
function download(obj, name){
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: "application/json" }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const api = { read, projectsIn, fromDatabase, board, drift, plan, apply, batches, download, tidy, shotWords };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampRestore = api;
})(typeof window !== "undefined" ? window : this);
