/* backup.js — "Download project backup" in the hub's project menu: one file with everything Camp keeps about a project.
   It only ever reads. What it holds: each script's schedule, breakdown, layouts, calendar and ideas (Firebase, projects/<pid>), and for each
   script its last save, treatment, shot list, casting and locations (Drive) and its storyboard drawings (Firebase, rooms/<room>).
   Deleted layouts are in it, still marked as deleted. What it leaves out: storyboards in the Bin (bin.js), the member list, who's online, live room keys, and the pictures and Sheets themselves, which stay in Drive.
   Anything that couldn't be read is listed in `missing`, and the file is named "incomplete", so a gap is never mistaken for "nothing there". */
(function (root) {
"use strict";
const PARTS = ["production", "schedules", "breakdown", "layouts", "calendar", "prodDocs", "ideas"];
const size = (o) => Object.keys(o || {}).length;

// from: { project() , load(action, fileId), access(fileId), room(roomKey) } — each returns a Promise of the stored data and throws if it can't be read
async function collect(pid, from, opts){
  const o = opts || {}, step = o.onStep || (() => {}), titleOf = o.titleOf || (() => ""), missing = [], notes = [];
  const attempt = async (what, fn, none) => { try{ return await fn(); }catch(err){ missing.push({ what, why: String((err && err.message) || err).slice(0, 200) }); return none; } };
  step("Reading the project…");
  const p = await from.project();                       // no project, no backup: let this one fail out loud
  if(!p) throw new Error("The project couldn't be read.");
  const project = { name: p.name || "", status: p.status || "", createdAt: p.createdAt || 0, scripts: p.scripts || {} };
  PARTS.forEach((k) => { if(p[k] != null) project[k] = p[k]; });
  const scripts = [];
  for(const id of Object.keys(p.scripts || {})){
    const s = { id, title: titleOf(id) || "" }, name = () => s.title || "a script";
    step("Reading " + name() + "…");
    const read = async (action) => {
      const r = await from.load(action, id);
      if(action !== "load" && r && r.ok === false && /^(none|missing|trashed)$/.test(r.reason || "")) return null;   // never made, or binned
      if(!r || r.ok === false) throw new Error((r && r.error) || "No answer from Drive.");
      return r;
    };
    const res = await attempt("The script " + name(), () => read("load"), null);
    if(res){ s.title = (res.doc && res.doc.title && res.doc.title.title) || s.title; s.script = res.doc || null; s.saved = (res.file && res.file.modified) || ""; }
    const [tr, sl, bo] = await Promise.all([
      attempt("The treatment for " + name(), () => read("treatmentload"), null),
      attempt("The shot list for " + name(), () => read("shotlistdata"), null),
      attempt("Casting and locations for " + name(), () => read("boarddata"), null)
    ]);
    if(tr && tr.exists !== false && tr.doc) s.treatment = tr.doc;
    if(sl) s.shotlist = Object.assign({ scenes: sl.scenes || [], shots: sl.shots || [] }, sl.removed && sl.removed.length ? { removed: sl.removed } : {});   // removed: scenes taken off the storyboard, with their shots
    if(bo) s.board = { cast: bo.cast || [], locations: bo.locations || [] };
    // Drawings: the live room, plus any retired room (after a password change they wait there until the storyboard is next opened)
    const live = (res && res.live) || {}, rooms = [live.room].concat(Array.isArray(live.prev) ? live.prev : []).filter((r, i, a) => r && a.indexOf(r) === i);
    if(rooms.length){
      step("Reading the storyboard for " + name() + "…");
      await from.access(id);
      s.storyboards = [];
      for(const r of rooms){
        if(r === live.room){ const sb = await attempt("The storyboard for " + name(), () => from.room(r), null); if(sb) s.storyboards.push(sb); continue; }
        try{ const old = await from.room(r); if(old) s.storyboards.push(old); }
        catch(_e){ notes.push("An older copy of the storyboard for " + name() + " couldn't be opened. Usually it's empty: its drawings move across when the storyboard is opened."); }
      }
    }else if(res) missing.push({ what: "The storyboard for " + name(), why: "Drive didn't say where its drawings are kept." });
    else missing.push({ what: "The storyboard for " + name(), why: "It's found through the script, which couldn't be read." });
    scripts.push(s);
  }
  return { kind: "camp-project-backup", v: 1, at: new Date(o.now || Date.now()).toISOString(), pid, project, scripts, missing, notes };
}
// What's inside, in words, so whoever downloads it can see at a glance that it looks right
function summary(b){
  const n = (k, one, many) => k ? k + " " + (k === 1 ? one : many || one + "s") : "", days = [b.project.production].concat(Object.values(b.project.schedules || {})).reduce((t, x) => t + size(x && x.days), 0);
  const drawn = b.scripts.reduce((t, s) => t + (s.storyboards || []).reduce((m, sb) => m + Object.values(sb.panels || {}).filter((x) => x && (x.strokes || x.blocking || x.ref)).length, 0), 0);
  return [n(b.scripts.filter((s) => s.script).length, "script"), n(b.scripts.filter((s) => s.treatment).length, "treatment"), n(b.scripts.reduce((t, s) => t + ((s.shotlist && s.shotlist.shots) || []).length, 0), "shot"),
    n(drawn, "storyboard drawing"), n(days, "shoot day"), n(Object.values(b.project.layouts || {}).filter((l) => !(l && l.items && l.items._bin)).length, "layout"), n(size(b.project.calendar), "calendar entry", "calendar entries"), n(size(b.project.ideas && b.project.ideas.notes), "idea")].filter(Boolean).join(", ") || "an empty project";
}
function fileName(b){
  const d = new Date(b.at), z = (x) => String(x).padStart(2, "0");
  return (b.project.name || "Project").replace(/[\\/:*?"<>|]+/g, "-").trim() + " - Camp backup " + d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + z(d.getMinutes()) + (b.missing.length ? " (incomplete)" : "") + ".json";
}
function download(b){
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: "application/json" }));
  a.download = fileName(b); document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const api = { collect, summary, fileName, download };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampBackup = api;
})(typeof window !== "undefined" ? window : this);
