/* ideaspanel.js — the hub's Ideas tab: the team's notes before there is a script, sorted into areas, with votes and comments.
   Everything lives with the project in Firebase (projects/<pid>/ideas), so every member sees changes as they happen.
   ⚠ needs the ideas rule. Until the database has it, saving is refused: the tab says so and keeps what was typed in its box.
   The logic (ordering, what each change writes, undo) is in ideas.js and is tested; this file is the screen.
   Needs window.__CampHub (set up by index.html): project, canEdit, uid, writeIdeas, confirm, ripPost, scriptIds, scriptTitle, scriptHref, openTab. */
(function () {
"use strict";
const L = window.CampIdeas && window.CampIdeas.logic;
if(!L) return;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const lsGet = (k) => { try{ return localStorage.getItem(k); }catch(_e){ return null; } };
const lsSet = (k, v) => { try{ localStorage.setItem(k, v); }catch(_e){} };
const H = () => window.__CampHub;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const SORT_KEY = "Camp_IDEAS_SORT_V1";
const NO_RULE = "Ideas can’t be saved yet: Camp’s database needs its new Ideas rule first.";

const S = {
  pid: null, mounted: false, q: "", sort: lsGet(SORT_KEY) === "1",
  undo: {},            // pid -> the changes this person made here, newest last
  denied: {},          // pid -> true once the database has refused (no rule yet)
  drag: null, pending: false,
  areaSig: "", listSig: {}, barSig: "",
  pics: {}, picV: 0,   // Drive picture id -> its data: address ("wait" while it is fetched, "bad" if it can't be), once Drive's own thumbnail has failed
  menu: null, dlg: null, sayT: 0
};

const ICON = {
  heart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.6-9-9a5 5 0 0 1 9-5 5 5 0 0 1 9 5c-2 4.4-9 9-9 9z"/></svg>`,
  talk: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/></svg>`,
  dots: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>`,
  pic: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="9.5" r="1.3"/></svg>`,
  x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`
};

const css = `
#ideasPane{ flex:1; min-height:0; display:flex; flex-direction:column; }
#ideasPane, #ideasPane *, .idShade, .idShade *, .idMenu, .idMenu *, .idSay, .idSay *{ box-sizing:border-box; }
#ideasPane [hidden], .idBox [hidden]{ display:none !important; }
.idBar{ display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 14px 0; }
.idSearch{ position:relative; flex:0 1 240px; min-width:150px; }
.idSearch svg{ position:absolute; left:10px; top:50%; width:15px; height:15px; margin-top:-7.5px; color:var(--uiMuted); pointer-events:none; fill:none; stroke:currentColor; stroke-width:2; }
.idSearch input{ width:100%; height:34px; padding:0 10px 0 32px; border-radius:9px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); outline:none; font:inherit; font-size:13px; }
.idSearch input:focus{ border-color:rgba(255,255,255,.35); }
.idBtn{ display:inline-flex; align-items:center; justify-content:center; gap:7px; height:34px; padding:0 12px; border-radius:10px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); cursor:pointer; font:inherit; font-size:13px; font-weight:600; white-space:nowrap; touch-action:manipulation; }
.idBtn:hover:not(:disabled){ background:rgba(255,255,255,.08); border-color:rgba(255,255,255,.18); }
.idBtn:disabled{ opacity:.45; cursor:default; }
.idBtn[aria-pressed=true], .idBtn.pri{ background:#ececf0; color:#111; border-color:#ececf0; }
.idBtn.pri:hover:not(:disabled){ background:#fff; }
.idBtn.bad{ color:#ff9d96; }
.idBtn.sm{ height:28px; padding:0 9px; font-size:12px; border-radius:8px; }
.idBar .idGap{ flex:1 1 auto; }
.idNote0{ margin:10px 14px 0; padding:10px 12px; border-radius:10px; border:1px solid rgba(224,161,58,.4); background:rgba(224,161,58,.1); color:#f1d39a; font-size:13px; display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; }
.idNote0 span{ flex:1 1 260px; }
.idIntro{ margin:10px 14px 0; color:var(--uiMuted); font-size:13px; max-width:70ch; }
.idIntro b{ color:var(--uiText); }
.idAreas{ flex:1; min-height:0; overflow-x:auto; overflow-y:hidden; display:flex; gap:12px; align-items:flex-start; padding:12px 14px 14px; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; }
/* each area keeps its name and its add box in view; only its ideas scroll */
.idArea{ flex:0 0 272px; width:272px; max-height:100%; min-height:0; display:flex; flex-direction:column; background:#212121; border:1px solid var(--uiBorder); border-radius:12px; padding:10px; }
.idArea.over{ outline:2px dashed #f2c94c; outline-offset:-2px; }
.idAH{ display:flex; align-items:center; gap:4px; margin-bottom:6px; }
.idAName{ flex:1 1 auto; min-width:0; height:30px; padding:0 6px; border-radius:7px; border:1px solid transparent; background:none; color:var(--uiText); font:inherit; font-weight:700; font-size:14px; text-overflow:ellipsis; outline:none; }
input.idAName:hover{ border-color:var(--uiBorder); }
input.idAName:focus{ border-color:rgba(255,255,255,.35); background:rgba(0,0,0,.2); }
span.idAName{ display:flex; align-items:center; overflow:hidden; white-space:nowrap; }
.idCount{ flex:none; color:var(--uiMuted); font-size:12px; padding:0 4px; white-space:nowrap; }
.idIc{ flex:none; width:30px; height:30px; display:inline-grid; place-items:center; border:0; border-radius:8px; background:none; color:var(--uiMuted); cursor:pointer; padding:0; touch-action:manipulation; }
.idIc:hover:not(:disabled){ background:rgba(255,255,255,.09); color:var(--uiText); }
.idIc:disabled{ opacity:.3; cursor:default; }
.idIc svg{ width:16px; height:16px; fill:currentColor; }
.idIc.line svg{ fill:none; stroke:currentColor; stroke-width:2; }
.idAH, .idAdd{ flex:none; }
.idList{ flex:1 1 auto; min-height:6px; overflow-y:auto; overscroll-behavior:contain; margin:0 -5px; padding:0 5px; scrollbar-width:thin; }
.idNote{ position:relative; border-radius:10px; padding:10px 11px 4px; margin-bottom:8px; background:var(--nc, #ffe58a); color:#17140a; }
.idNote[draggable=true]{ cursor:grab; }
.idNote.drag{ opacity:.35; }
.idNote.dropB::before, .idNote.dropA::after{ content:""; position:absolute; left:0; right:0; height:3px; border-radius:2px; background:#f2c94c; }
.idNote.dropB::before{ top:-6px; } .idNote.dropA::after{ bottom:-6px; }
.idPic{ display:block; width:100%; max-height:190px; object-fit:cover; border-radius:7px; margin-bottom:8px; background:rgba(0,0,0,.12); }
.idPicBad{ display:none; }
.idTx{ display:block; width:100%; margin:0; padding:0; border:0; background:none; color:inherit; font:inherit; font-size:14px; line-height:1.4; text-align:left; white-space:pre-wrap; overflow-wrap:anywhere; cursor:pointer; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:12; overflow:hidden; }
.idTx.none{ color:rgba(23,20,10,.6); font-style:italic; }
.idTx:focus-visible, .idFt button:focus-visible, .idTo button:focus-visible, .idLink:focus-visible{ outline:2px solid #1b4fd0; outline-offset:2px; border-radius:4px; }
.idLink{ display:block; margin-top:5px; color:#17408f; font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.idTo{ margin-top:6px; font-size:12.5px; font-weight:600; overflow-wrap:anywhere; }
.idTo button{ border:0; background:none; padding:0; color:inherit; font:inherit; font-weight:600; text-decoration:underline; text-underline-offset:3px; cursor:pointer; text-align:left; }
.idFt{ display:flex; align-items:center; gap:1px; margin:4px -6px 0; }
.idFt button{ display:inline-flex; align-items:center; gap:5px; min-height:30px; padding:0 7px; border:0; border-radius:7px; background:none; color:#3a3420; font:inherit; font-size:12.5px; font-weight:600; cursor:pointer; touch-action:manipulation; }
.idFt button:hover:not(:disabled){ background:rgba(0,0,0,.12); }
.idFt button:disabled{ cursor:default; }
.idFt button[aria-pressed=true]{ background:#17140a; color:#fff; }
.idFt svg{ width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:2; }
.idFt [aria-pressed=true] svg{ fill:currentColor; }
.idFt .idDots svg{ fill:currentColor; stroke:none; }
.idBy{ flex:none; width:9px; height:9px; border-radius:50%; margin:0 4px 0 6px; box-shadow:0 0 0 1.5px rgba(0,0,0,.25); }
.idFt .idMk{ margin-left:auto; }
.idAdd{ display:flex; gap:6px; align-items:flex-end; margin-top:2px; }
.idAdd textarea{ flex:1 1 auto; min-width:0; height:36px; min-height:36px; max-height:140px; box-sizing:border-box; resize:none; padding:8px 10px; border-radius:9px; border:1px solid #3a3a3a; background:#262626; color:var(--uiText); font:inherit; font-size:13.5px; line-height:1.35; outline:none; }
.idAdd textarea:focus{ border-color:rgba(255,255,255,.4); }
.idAdd .idIc{ width:36px; height:36px; border:1px solid #3a3a3a; }
.idNew{ flex:0 0 190px; min-height:56px; border:1px dashed #555; background:none; border-radius:12px; color:var(--uiMuted); font:inherit; font-weight:600; font-size:13px; cursor:pointer; }
.idNew:hover{ color:var(--uiText); border-color:#999; }
.idEmpty{ color:var(--uiMuted); font-size:12.5px; padding:6px 4px 10px; }
.idSay{ position:fixed; left:50%; bottom:22px; transform:translateX(-50%); z-index:210; display:flex; align-items:center; gap:12px; max-width:calc(100vw - 24px); width:max-content; padding:9px 10px 9px 16px; border-radius:12px; background:#ececf0; color:#111; font-size:14px; font-weight:600; box-shadow:0 8px 30px rgba(0,0,0,.6); }
.idSay.err{ background:#ffd9d6; }
.idSay button{ border:0; background:#111; color:#fff; border-radius:8px; min-height:32px; padding:0 12px; font:inherit; font-weight:600; cursor:pointer; white-space:nowrap; }
.idSay a{ color:#111; }
.idMenu{ position:fixed; z-index:120; min-width:200px; max-width:280px; max-height:70vh; overflow:auto; padding:6px; border-radius:10px; background:#1d1e22; border:1px solid rgba(255,255,255,.17); box-shadow:0 16px 40px rgba(0,0,0,.55); }
.idMenu button{ display:flex; align-items:center; width:100%; text-align:left; padding:8px 10px; border:0; background:transparent; border-radius:7px; color:var(--uiText, #f2f2f2); cursor:pointer; font:inherit; font-size:13px; }
.idMenu button:hover:not(:disabled), .idMenu button:focus-visible{ background:rgba(255,255,255,.09); outline:none; }
.idMenu button:disabled{ opacity:.4; cursor:default; }
.idMenu button.bad{ color:#ff9d96; }
.idMenu .sep{ height:1px; background:rgba(255,255,255,.12); margin:5px 4px; }
.idMenu .mh{ padding:6px 10px 3px; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:rgba(255,255,255,.45); }
.idShade{ position:fixed; inset:0; z-index:100; background:rgba(0,0,0,.6); display:flex; align-items:center; justify-content:center; padding:16px; }
.idBox{ width:min(520px,100%); max-height:calc(100vh - 32px); max-height:calc(100dvh - 32px); overflow:auto; background:#1a1b1f; color:var(--uiText, #f2f2f2); border:1px solid rgba(255,255,255,.16); border-radius:14px; padding:18px; box-shadow:0 24px 60px rgba(0,0,0,.6); font-size:13.5px; }
.idBox h2{ margin:0; font-size:17px; }
.idDH{ display:flex; align-items:center; gap:10px; margin-bottom:12px; }
.idDH .idMeta{ flex:1 1 auto; color:rgba(255,255,255,.55); font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.idBox p{ margin:0 0 10px; color:rgba(255,255,255,.66); }
.idBox label{ display:block; font-size:12.5px; color:rgba(255,255,255,.62); margin-bottom:11px; }
.idBox label > input, .idBox label > select, .idBox label > textarea{ display:block; width:100%; margin-top:5px; }
.idBox input[type=text], .idBox input[type=url], .idBox select, .idBox textarea{ min-height:38px; padding:8px 10px; border-radius:9px; border:1px solid #3a3a3a; background:#242424; color:var(--uiText, #f2f2f2); font:inherit; font-size:14px; outline:none; }
.idBox textarea{ resize:vertical; min-height:110px; line-height:1.4; }
.idBox input:focus, .idBox select:focus, .idBox textarea:focus{ border-color:rgba(255,255,255,.45); }
.idBox :disabled{ opacity:.7; }
.idCols{ display:flex; gap:6px; margin:0 0 12px; }
.idCols button{ width:34px; height:34px; border-radius:9px; border:2px solid transparent; cursor:pointer; padding:0; }
.idCols button[aria-pressed=true]{ border-color:#fff; }
.idTwo{ display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; }
.idPicRow{ display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px; }
.idPicRow img{ width:72px; height:54px; object-fit:cover; border-radius:7px; background:#111; }
.idPicRow small{ color:rgba(255,255,255,.55); }
.idBecame{ margin:0 0 12px; font-size:13px; }
.idBecame div{ display:flex; align-items:center; gap:8px; padding:3px 0; }
.idBecame span{ flex:1 1 auto; min-width:0; overflow-wrap:anywhere; }
.idCm{ border:1px solid rgba(255,255,255,.14); border-radius:10px; margin:0 0 12px; padding:8px 12px 12px; min-width:0; }
.idCm legend{ font-size:12.5px; font-weight:600; color:rgba(255,255,255,.62); padding:0 5px; }
.idCmI{ display:flex; gap:8px; align-items:baseline; margin:0 0 8px; color:var(--uiText, #f2f2f2); font-size:13.5px; }
.idCmI b{ flex:none; }
.idCmI span{ flex:1 1 auto; min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.idCmI small{ flex:none; color:rgba(255,255,255,.45); font-size:11.5px; }
.idCmI button{ flex:none; border:0; background:none; color:rgba(255,255,255,.5); cursor:pointer; padding:0 2px; font:inherit; }
.idCmI button:hover{ color:#ff9d96; }
.idCmAdd{ display:flex; gap:6px; }
.idCmAdd input{ flex:1 1 auto; min-width:0; }
.idErr{ min-height:18px; margin:2px 0 8px; font-size:12.5px; color:#ff8b83; }
.idActs{ display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.idActs .idGap{ flex:1 1 auto; }
.idPrev{ font:600 14px/1.4 "Courier Prime", "Courier New", Courier, monospace; color:var(--uiText, #f2f2f2); background:#111; border:1px solid rgba(255,255,255,.12); border-radius:8px; padding:8px 10px; margin:0 0 12px; overflow-wrap:anywhere; min-height:38px; }
.idQuote{ border-left:3px solid rgba(255,255,255,.2); padding:2px 0 2px 10px; margin:0 0 12px; color:var(--uiText, #f2f2f2); white-space:pre-wrap; overflow-wrap:anywhere; max-height:110px; overflow:auto; }
.idBinI{ display:flex; gap:8px; align-items:center; padding:8px 0; border-bottom:1px solid rgba(255,255,255,.1); }
.idBinI div{ flex:1 1 auto; min-width:0; }
.idBinI b{ display:block; font-weight:400; color:var(--uiText, #f2f2f2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.idBinI small{ color:rgba(255,255,255,.5); }
@media (hover:none), (pointer:coarse){
  .idBtn, .idSearch input{ height:40px; } .idBtn.sm{ height:36px; }
  .idIc{ width:40px; height:40px; } .idAdd .idIc{ width:40px; height:40px; }
  .idFt button{ min-height:40px; min-width:40px; justify-content:center; }
  .idAName{ height:38px; }
  .idAdd textarea{ min-height:40px; }
  .idSearch input, .idAdd textarea, .idAName, .idBox input, .idBox select, .idBox textarea{ font-size:16px; }
  .idMenu button{ padding:12px; font-size:14px; }
  .idCols button{ width:40px; height:40px; }
  .idSay button{ min-height:40px; }
}
@media (max-width:760px){
  .main #ideasPane{ flex:none; min-height:auto; }
  .main #ideasPane .idAreas{ flex:none; overflow-x:auto; overflow-y:hidden; scroll-snap-type:x proximity; padding:10px 10px 24px; }
  .idArea{ max-height:76vh; max-height:calc(100dvh - 150px); }
  .idBar{ padding:10px 10px 0; } .idNote0, .idIntro{ margin-left:10px; margin-right:10px; }
  .idSearch{ flex:1 1 100%; }
  .idArea{ flex-basis:min(82vw, 300px); width:min(82vw, 300px); scroll-snap-align:start; }
  .idShade{ align-items:flex-end; padding:8px 8px max(8px, env(safe-area-inset-bottom)); }
  .idBox{ max-height:calc(100dvh - 24px); padding:16px; }
  .idMenu{ left:max(8px, env(safe-area-inset-left)) !important; right:max(8px, env(safe-area-inset-right)); top:auto !important; bottom:max(8px, env(safe-area-inset-bottom)); max-width:none; border-radius:14px; padding:8px; }
  .idSay{ left:8px; right:8px; transform:none; width:auto; bottom:max(12px, env(safe-area-inset-bottom)); }
  .idTwo{ grid-template-columns:minmax(0, 1fr); gap:0; }
  .idActs .idGap{ flex:0 0 100%; height:0; }
  .idActs > .idBtn{ flex:1 1 0; }
}`;

// ---------- the project's data, and who is who ----------
const proj = () => { const h = H(); return (h && S.pid && h.project(S.pid)) || null; };
const ideasOf = (p) => (p && isObj(p.ideas)) ? p.ideas : {};
const ideas = () => ideasOf(proj());
const me = () => { const h = H(); return (h && h.uid && h.uid()) || ""; };
const canEdit = () => { const p = proj(); return !!(p && H().canEdit(p)) && !S.denied[S.pid]; };
// Everyone is shown as their tent colour (owners also see names), the same as the rest of Camp
function people(){
  const p = proj(), ids = Object.keys((p && p.members) || {}).sort(), T = window.CampTent;
  let col = {}; try{ col = T && T.assign ? T.assign(ids) : {}; }catch(_e){}
  const mine = me();
  return { sig: JSON.stringify(col) + "|" + JSON.stringify((window.CampLook && window.CampLook.people) || {}),
    color: (u) => col[u] || "#8a8a8a",
    name: (u) => !u ? "Someone" : u === mine ? "You" : col[u] && T ? T.who(u, col[u]) : "Someone who has left" };
}
const firstArea = () => { const a = L.areasOf(ideas()); return a.length ? a[0].id : L.FIRST_AREA; };
const homeOf = (n) => L.areasOf(ideas()).some((a) => a.id === n.area) ? n.area : firstArea();
const snip = (t, n) => { t = L.oneLine(t); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const noteTitle = (n) => snip(n.text, 60) || (n.link ? L.linkLabel(n.link) : "Picture");

// ---------- saving ----------
// Shows the change at once, sends only the paths that changed, and remembers how to take it back.
function commit(ch, o){
  o = o || {};
  const pid = S.pid, p = proj(), hub = H();
  if(!ch || !p || !hub || !hub.writeIdeas) return Promise.resolve(false);
  if(S.denied[pid]){ say(NO_RULE, { err: true }); return Promise.resolve(false); }
  if(!hub.canEdit(p)) return Promise.resolve(false);
  const before = p.ideas, shown = L.apply(p.ideas, ch.paths);
  p.ideas = shown;
  const stack = S.undo[pid] || (S.undo[pid] = []);
  if(o.undo !== false && ch.undo){ stack.push(ch); if(stack.length > 40) stack.shift(); }
  draw();
  if(o.say) say(o.say, { undo: o.undo !== false && !!ch.undo });
  return Promise.resolve().then(() => hub.writeIdeas(pid, ch.paths)).then(() => true, (err) => {
    const q = hub.project(pid);
    if(q && q.ideas === shown) q.ideas = before;                    // nothing newer has arrived: put back what was there
    const i = stack.indexOf(ch); if(i >= 0) stack.splice(i, 1);
    refused(pid, err);
    if(S.pid === pid) draw();
    return false;
  });
}
// The database turned a change down. Either it has no Ideas rule yet, or only this change was refused (say, a comment on
// an idea someone deleted for good at the same moment). A write that changes nothing tells the two apart.
function refused(pid, err){
  const hub = H(), m = String((err && (err.code || err.message)) || err);
  if(!/permission|denied/i.test(m)){ say("That didn’t save: " + snip(m, 120), { err: true }); return; }
  const now = ideasOf(hub.project(pid)), a = L.areasOf(now)[0], n = L.notesOf(now)[0];
  const same = a && !a.ghost ? { ["areas/" + a.id + "/name"]: a.name } : n ? { ["notes/" + n.id + "/order"]: n.order } : null;
  const probe = same ? Promise.resolve().then(() => hub.writeIdeas(pid, same)).then(() => true, () => false) : Promise.resolve(false);
  probe.then((ok) => {
    if(ok){ say("That didn’t save: someone changed or deleted it at the same moment.", { err: true }); return; }
    S.denied[pid] = true; S.undo[pid] = [];
    if(S.pid === pid){ draw(true); say(NO_RULE, { err: true }); }
  });
}
function undoLast(){
  const stack = S.undo[S.pid] || [], ch = stack.pop();
  hideSay();
  if(!ch) return;
  if(!L.canUndo(ideas(), ch)){ say("That has been changed since, so it can’t be undone.", { err: true }); draw(); return; }
  commit({ paths: ch.undo, undo: null, after: ch.undo }, { undo: false });
}

// ---------- small messages (with Undo) ----------
function hideSay(){ clearTimeout(S.sayT); const el = document.getElementById("idSay"); if(el) el.remove(); }
function say(msg, o){
  o = o || {}; hideSay();
  const el = document.createElement("div"); el.id = "idSay"; el.className = "idSay" + (o.err ? " err" : ""); el.setAttribute("role", o.err ? "alert" : "status");
  el.innerHTML = `<span>${esc(msg)}</span>` + (o.undo ? `<button type="button" data-u>Undo</button>` : "") + (o.go ? `<button type="button" data-g>${esc(o.go[0])}</button>` : "");
  const u = el.querySelector("[data-u]"); if(u) u.onclick = undoLast;
  const g = el.querySelector("[data-g]"); if(g) g.onclick = () => { hideSay(); o.go[1](); };
  document.body.appendChild(el);
  S.sayT = setTimeout(hideSay, o.err ? 9000 : 7000);
}

// ---------- drawing ----------
// Where a Drive picture is shown from: Drive's own thumbnail first; the copy fetched through the script cloud if that failed;
// nothing while that copy is on its way or if it can't be had.
const picSrc = (did) => { const got = S.pics[did]; return !got ? L.driveThumb(did) : /^data:image\//.test(got) ? got : ""; };
function noteHtml(n, edit, pp){
  const src = n.did ? picSrc(n.did) : n.img;
  const pic = src ? `<img class="idPic" loading="lazy" referrerpolicy="no-referrer" alt="Picture on this idea" src="${esc(src)}"${n.did ? ` data-did="${esc(n.did)}"` : ""}>` : "";
  const text = n.text ? `<button type="button" class="idTx" data-a="open">${esc(n.text)}</button>` : `<button type="button" class="idTx none" data-a="open">${(n.did || n.img) ? (pic ? "Picture" : S.pics[n.did] === "bad" ? "Picture (it can’t be shown here)" : "Picture…") : n.link ? "Link" : "Empty idea"}</button>`;
  const link = n.link ? `<a class="idLink" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(L.linkLabel(n.link))}</a>` : "";
  const to = n.to.map((t) => `<div class="idTo">${t.k === "scene" ? "Scene" : t.k === "cast" ? "Role" : "Location"}: <button type="button" data-a="go" data-t="${esc(t.id)}">${esc(t.n)}</button></div>`).join("");
  const who = n.by ? `<span class="idBy" style="background:${esc(pp.color(n.by))}" title="Added by ${esc(pp.name(n.by))}"></span>` : "";
  return `<article class="idNote" data-n="${esc(n.id)}"${edit ? ' draggable="true"' : ""} style="--nc:${L.COLORS[n.c]}">${pic}${text}${link}${to}<div class="idFt">` +
    `<button type="button" data-a="vote" aria-pressed="${n.mine}" aria-label="${n.mine ? "Take back your vote" : "Vote for this idea"}: ${n.votes} so far" title="${n.mine ? "Take back your vote" : "Vote for this idea"}"${edit ? "" : " disabled"}>${ICON.heart}${n.votes}</button>` +
    `<button type="button" data-a="open" data-cm="1" aria-label="${n.cm.length} comment${n.cm.length === 1 ? "" : "s"}" title="Comments">${ICON.talk}${n.cm.length}</button>${who}` +
    (edit ? `<button type="button" class="idMk" data-a="turn">Turn into…</button><button type="button" class="idDots" data-a="more" aria-label="More for this idea" title="More">${ICON.dots}</button>` : "") +
    `</div></article>`;
}
function areaHtml(c, i, n, edit, mayAdd){
  const a = c.area, id = esc(a.id);
  const name = edit ? `<input class="idAName" data-keep="name:${id}" data-name="${id}" value="${esc(a.name)}" maxlength="${L.LIMITS.area}" aria-label="Area name" autocomplete="off">` : `<span class="idAName">${esc(a.name)}</span>`;
  const more = edit && !a.ghost ? `<button type="button" class="idIc" data-a="amore" aria-label="More for ${esc(a.name)}" title="Move or remove this area">${ICON.dots}</button>` : "";
  const add = mayAdd ? `<form class="idAdd" data-add="${id}"><textarea rows="1" data-keep="add:${id}" maxlength="${L.LIMITS.text}" placeholder="Add an idea" aria-label="Add an idea to ${esc(a.name)}"></textarea>` +
    `<button type="button" class="idIc line" data-a="pick" aria-label="Add a picture to ${esc(a.name)}" title="Add a picture">${ICON.pic}</button><button type="submit" class="idBtn">Add</button></form>` : "";
  return `<section class="idArea" data-area="${id}" data-i="${i}" data-n="${n}"><div class="idAH">${name}<span class="idCount"></span>${more}</div><div class="idList" data-list="${id}"></div>${add}</section>`;
}
function mount(){
  const pane = document.getElementById("ideasPane"); if(!pane) return false;
  if(!document.getElementById("idCss")){ const st = document.createElement("style"); st.id = "idCss"; st.textContent = css; document.head.appendChild(st); }
  pane.innerHTML = `<div class="idBar"><div class="idSearch">${ICON.search}<input id="idQ" type="search" placeholder="Search ideas" aria-label="Search ideas" autocomplete="off" spellcheck="false"></div>` +
    `<button type="button" class="idBtn" data-a="sort" aria-pressed="false" title="Show each area’s ideas with the most votes at the top">Most votes first</button>` +
    `<span class="idGap"></span><button type="button" class="idBtn" data-a="bin" hidden></button><button type="button" class="idBtn" data-a="undo" title="Take back your last change here (Ctrl+Z)" hidden>Undo</button></div>` +
    `<div id="idTop"></div><div class="idAreas" id="idAreas"></div><input id="idFile" type="file" accept="image/*" multiple hidden>`;
  wire(pane); S.mounted = true; S.areaSig = ""; S.listSig = {}; S.barSig = "";
  return true;
}
function draw(force){
  const pane = document.getElementById("ideasPane"); if(!pane || !S.mounted || !proj()) return;
  if(S.drag){ S.pending = true; return; }                                   // never redraw under a note that is being dragged
  const data = ideas(), edit = canEdit(), mayAdd = H().canEdit(proj()), pp = people(), box = document.getElementById("idAreas");   // while saving is refused the add boxes stay, so nothing typed is lost
  const cols = L.board(data, { q: S.q, sort: S.sort, me: me() });
  const total = cols.reduce((a, c) => a + c.total, 0), bin = L.binOf(data).length;

  // the bar
  const bsig = JSON.stringify([S.sort, bin, (S.undo[S.pid] || []).length > 0, edit, total > 0, !!S.denied[S.pid], H().canEdit(proj())]);
  if(force || bsig !== S.barSig){
    S.barSig = bsig;
    const sort = pane.querySelector("[data-a=sort]"), b = pane.querySelector("[data-a=bin]"), u = pane.querySelector("[data-a=undo]");
    sort.setAttribute("aria-pressed", String(S.sort));
    b.hidden = !bin; b.textContent = "Bin · " + bin; b.title = bin + " deleted idea" + (bin === 1 ? "" : "s") + " that can be put back";
    u.hidden = !edit; u.disabled = !(S.undo[S.pid] || []).length;
    document.getElementById("idTop").innerHTML =
      (S.denied[S.pid] ? `<div class="idNote0" role="alert"><span><b>Ideas can’t be saved yet.</b> Camp’s database needs its new Ideas rule before this tab can keep anything. What you typed is still in its box.</span><button type="button" class="idBtn sm" data-a="retry">Try again</button></div>` : "") +
      (!total && !S.denied[S.pid] ? `<p class="idIntro"><b>Start with ideas.</b> ${H().canEdit(proj()) ? "Add thoughts, pictures and links as they come. Sort them into areas, vote and comment, then turn the best into scenes." : "Nobody has added an idea yet."}</p>` : "");
  }

  // the areas (rebuilt only when the set of areas changes; what is being typed is kept)
  const asig = JSON.stringify([S.pid, cols.map((c) => [c.area.id, c.area.name, !!c.area.ghost]), edit, mayAdd]);
  if(force || asig !== S.areaSig){
    S.areaSig = asig; S.listSig = {};
    const keep = {}, act = document.activeElement, sx = box.scrollLeft, sy = box.scrollTop;
    box.querySelectorAll("[data-keep]").forEach((el) => {
      const k = el.dataset.keep, on = el === act;
      if(k.startsWith("add:") ? (el.value || on) : on) keep[k] = { v: el.value, on, a: el.selectionStart, b: el.selectionEnd };
    });
    box.innerHTML = cols.map((c, i) => areaHtml(c, i, cols.length, edit, mayAdd)).join("") + (edit ? `<button type="button" class="idNew" data-a="newArea">+ New area</button>` : "");
    box.querySelectorAll("[data-keep]").forEach((el) => {
      const k = keep[el.dataset.keep]; if(!k) return;
      el.value = k.v; if(el.tagName === "TEXTAREA") grow(el);
      if(k.on){ try{ el.focus({ preventScroll: true }); el.setSelectionRange(k.a, k.b); }catch(_e){} }
    });
    box.scrollLeft = sx; box.scrollTop = sy;
  }

  // each area's ideas (redrawn only when that area's ideas changed)
  cols.forEach((c) => {
    const sec = box.querySelector(`.idArea[data-area="${cssEsc(c.area.id)}"]`); if(!sec) return;
    // (a picture kept with the idea is long: its length and tail stand in for it here)
    const sig = JSON.stringify([c.notes.map((n) => n.img ? Object.assign({}, n, { img: n.img.length + n.img.slice(-24) }) : n), c.total, edit, pp.sig, S.q, S.sort, S.picV]);
    if(sig === S.listSig[c.area.id]) return;
    S.listSig[c.area.id] = sig;
    sec.querySelector(".idList").innerHTML = c.notes.map((n) => noteHtml(n, edit, pp)).join("") ||
      (S.q && c.total ? `<div class="idEmpty">Nothing here matches “${esc(snip(S.q, 30))}”.</div>` : "");
    sec.querySelector(".idCount").textContent = S.q && c.total ? c.notes.length + " of " + c.total : c.total ? c.total + (c.total === 1 ? " idea" : " ideas") : "";
  });
  syncDialog();
}
const cssEsc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&");
function grow(ta){ ta.style.height = "36px"; ta.style.height = Math.min(140, Math.max(36, ta.scrollHeight + 2)) + "px"; }

// ---------- menus ----------
function closeMenu(){ if(S.menu){ S.menu.el.remove(); document.removeEventListener("pointerdown", S.menu.away, true); S.menu = null; } }
function openMenu(anchor, items){
  closeMenu();
  const m = document.createElement("div"); m.className = "idMenu"; m.setAttribute("role", "menu");
  m.innerHTML = items.map((it, i) => it === "-" ? `<div class="sep"></div>` : it.head ? `<div class="mh">${esc(it.head)}</div>` : `<button type="button" role="menuitem" data-i="${i}" class="${it.bad ? "bad" : ""}"${it.off ? " disabled" : ""}>${esc(it.label)}</button>`).join("");
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + "px";
  m.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - h - 8)) + "px";
  const away = (e) => { if(!m.contains(e.target)) closeMenu(); };
  S.menu = { el: m, away };
  setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
  m.onclick = (e) => { const b = e.target.closest("button[data-i]"); if(!b || b.disabled) return; const it = items[Number(b.dataset.i)]; closeMenu(); it.run(); };
  m.onkeydown = (e) => {
    const bs = [...m.querySelectorAll("button:not(:disabled)")], i = bs.indexOf(document.activeElement);
    if(e.key === "ArrowDown"){ e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
    else if(e.key === "ArrowUp"){ e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
    else if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); closeMenu(); try{ anchor.focus(); }catch(_e){} }
    else if(e.key === "Tab") closeMenu();
  };
  const first = m.querySelector("button:not(:disabled)"); if(first) first.focus();
}
function noteMenu(anchor, nid){
  const data = ideas(), n = L.getNote(data, nid, me()); if(!n) return;
  const areas = L.areasOf(data), home = homeOf(n), free = !S.sort && !S.q;
  const items = [{ label: "Open", run: () => openNote(nid) }];
  if(free) items.push({ label: "Move up", off: !L.nudgeNote(data, nid, -1), run: () => commit(L.nudgeNote(ideas(), nid, -1)) }, { label: "Move down", off: !L.nudgeNote(data, nid, 1), run: () => commit(L.nudgeNote(ideas(), nid, 1)) });
  const others = areas.filter((a) => a.id !== home);
  if(others.length){ items.push("-", { head: "Move to" }); others.forEach((a) => items.push({ label: a.name, run: () => commit(L.moveNote(ideas(), nid, a.id, null), { say: "Moved to “" + a.name + "”" }) })); }
  items.push("-", { label: "Turn into…", run: () => openTurn(nid) }, { label: "Move to the Bin", bad: true, run: () => binNote(nid) });
  openMenu(anchor, items);
}
function areaMenu(anchor, aid){
  const data = ideas(), areas = L.areasOf(data), i = areas.findIndex((a) => a.id === aid); if(i < 0) return;
  openMenu(anchor, [
    { label: "Move left", off: i === 0, run: () => commit(L.moveArea(ideas(), aid, -1)) },
    { label: "Move right", off: i === areas.length - 1, run: () => commit(L.moveArea(ideas(), aid, 1)) },
    "-",
    { label: "Remove this area", bad: true, off: areas.length < 2, run: () => {
      const ch = L.removeArea(ideas(), aid); if(!ch) return;
      commit(ch, { say: "“" + areas[i].name + "” removed." + (ch.moved ? " Its " + (ch.moved === 1 ? "idea is" : ch.moved + " ideas are") + " now in “" + ch.to.name + "”." : "") });
    } }
  ]);
}
function binNote(nid){
  const n = L.getNote(ideas(), nid, me()); if(!n) return;
  commit(L.binNote(ideas(), nid, Date.now()), { say: "Moved to the Bin" });
}

// ---------- pictures ----------
// Shrunk in the browser first. Kept in Drive (the same "Layout images" folder the Layouts tab uses) when the script cloud
// takes it. Today it takes it from the owner only, so for everyone else, and whenever Drive can't be reached, a smaller
// copy is kept with the idea itself (small, because the whole project is loaded when the hub opens).
function shrink(file, max, cap){
  return new Promise((res) => {
    const fr = new FileReader(); fr.onerror = () => res("");
    fr.onload = () => { const im = new Image(); im.onerror = () => res(""); im.onload = () => {
      try{
        const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
        const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
        let q = 0.82, src = c.toDataURL("image/jpeg", q); while(src.length > cap && q > 0.35){ q -= 0.12; src = c.toDataURL("image/jpeg", q); }
        res(src.length <= cap ? src : "");
      }catch(_e){ res(""); }
    }; im.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
async function keepPicture(file){
  if(!file || !/^image\//.test(file.type || "")) return null;
  const big = await shrink(file, 1200, 350000); if(!big) return null;
  try{
    const hub = H(), r = hub && hub.ripPost ? await hub.ripPost({ action: "layoutphoto", dataUrl: big, name: "idea " + String(file.name || "").replace(/\.[^.]+$/, "").slice(0, 40) }) : null;
    if(r && r.ok === true && L.okDriveId(String(r.id || "")) && r.shared !== false){ S.pics[r.id] = big; S.picV++; return { did: String(r.id), img: "" }; }
  }catch(_e){}
  const small = await shrink(file, 640, 100000);
  return small && L.okInlineImg(small) ? { did: "", img: small } : null;
}
// Drive's thumbnail didn't load (signed out of Google, or blocked): fetch the picture through the script cloud instead
function picFailed(im){
  const did = im.dataset.did; if(!did || im.dataset.tried) return;
  im.dataset.tried = "1";
  const got = S.pics[did];
  if(got && /^data:image\//.test(got)){ im.src = got; return; }
  im.classList.add("idPicBad");
  if(got) return;
  S.pics[did] = "wait"; S.picV++;
  const hub = H();
  Promise.resolve().then(() => hub.ripPost({ action: "layoutimage", imageId: did })).then((r) => {
    S.pics[did] = r && r.ok === true && /^image\/(jpeg|png|webp|gif)$/.test(r.mime || "") && /^[A-Za-z0-9+\/=]+$/.test(r.dataB64 || "") ? "data:" + r.mime + ";base64," + r.dataB64 : "bad";
  }, () => { S.pics[did] = "bad"; }).then(() => { S.picV++; if(S.mounted) draw(); if(S.dlg && S.dlg.drawPic) S.dlg.drawPic(); });
}
async function addPictures(aid, files, text){
  const list = Array.from(files || []).filter((f) => /^image\//.test(f.type || "")).slice(0, 6); if(!list.length) return false;
  say(list.length === 1 ? "Adding the picture…" : "Adding " + list.length + " pictures…");
  let n = 0;
  for(const f of list){
    const pic = await keepPicture(f); if(!pic) continue;
    const ok = await commit(L.addNote(ideas(), L.newId(), Object.assign({ area: aid, text: n ? "" : (text || ""), by: me(), c: 5, at: Date.now() }, pic)));
    if(ok) n++; else break;
  }
  if(!S.denied[S.pid]) say(n ? (n === 1 ? "Picture added" : n + " pictures added") : "That picture couldn’t be added. Try a JPEG or PNG.", { err: !n });
  return n > 0;
}

// ---------- adding ----------
function addFrom(form){
  const ta = form.querySelector("textarea"), text = ta.value, aid = form.dataset.add;
  if(!L.clean(text)) { ta.focus(); return; }
  if(S.denied[S.pid]){ say(NO_RULE, { err: true }); return; }
  const data = ideas(), whole = L.oneLine(text), link = /^(https?:\/\/|www\.)\S+$/i.test(whole) ? L.safeLink(whole) : "";
  const ch = L.addNote(data, L.newId(), { area: aid, text: link ? "" : text, link, by: me(), c: L.count(data) % 5, at: Date.now() });
  if(!ch) return;
  ta.value = ""; grow(ta); ta.focus();
  const shown = commit(ch);
  const list = document.querySelector(`#idAreas [data-list="${cssEsc(ch.after[Object.keys(ch.after)[0]].area)}"]`);
  if(list) list.scrollTop = list.scrollHeight;                                // the new idea is last in its area: bring it into view
  shown.then((ok) => {                                                  // refused: put the words back in the box they were typed in
    if(ok) return;
    const box = document.querySelector(`#idAreas [data-keep="add:${cssEsc(aid)}"]`) || document.querySelector("#idAreas .idAdd textarea");
    if(box && !box.value){ box.value = text; grow(box); }
  });
}

// ---------- the idea's own window: words, colour, link, picture, comments ----------
function shade(html, label){
  const sh = document.createElement("div"); sh.className = "shade idShade";
  sh.innerHTML = `<form class="idBox" role="dialog" aria-modal="true" aria-label="${esc(label)}" novalidate>${html}</form>`;
  document.body.appendChild(sh);
  return sh;
}
function closeDlg(){
  const d = S.dlg; if(!d) return;
  S.dlg = null; d.el.remove();
  try{ if(d.prev && d.prev.isConnected) d.prev.focus({ preventScroll: true }); }catch(_e){}
}
function cmHtml(n, pp, edit){
  const mine = me();
  return n.cm.map((c) => `<p class="idCmI"><b style="color:${esc(pp.color(c.by))}">${esc(pp.name(c.by))}</b><span>${esc(c.t)}</span><small>${esc(L.when(c.at))}</small>` +
    (edit && c.by === mine ? `<button type="button" data-a="cmDel" data-c="${esc(c.id)}" aria-label="Delete your comment" title="Delete your comment">✕</button>` : "") + `</p>`).join("") || `<p class="idCmI"><span style="color:rgba(255,255,255,.5)">No comments yet.</span></p>`;
}
function becameHtml(n, edit){
  return n.to.map((t) => `<div><span>${t.k === "scene" ? "Scene" : t.k === "cast" ? "Role" : "Location"}: <b>${esc(t.n)}</b></span><button type="button" class="idBtn sm" data-a="go" data-t="${esc(t.id)}">Open</button>` +
    (edit ? `<button type="button" class="idBtn sm" data-a="unTurn" data-t="${esc(t.id)}" title="Only removes this link from the idea. The ${L.turnLabel(t.k)} itself isn’t touched.">Unlink</button>` : "") + `</div>`).join("");
}
function openNote(nid, toComments){
  closeMenu(); closeDlg();
  const n = L.getNote(ideas(), nid, me()); if(!n) return;
  const edit = canEdit(), pp = people(), areas = L.areasOf(ideas()), home = homeOf(n), dis = edit ? "" : " disabled";
  const el = shade(
    `<div class="idDH"><h2>Idea</h2><span class="idMeta">${n.by ? "Added by " + esc(pp.name(n.by)) + " · " : ""}${esc(L.when(n.at))}</span><button type="button" class="idIc line" data-a="x" aria-label="Close">${ICON.x}</button></div>` +
    `<label>Words<textarea name="text" maxlength="${L.LIMITS.text}"${dis}>${esc(n.text)}</textarea></label>` +
    (edit ? `<div class="idCols" role="group" aria-label="Colour">${L.COLORS.map((c, i) => `<button type="button" data-col="${i}" style="background:${c}" aria-label="Colour ${i + 1}" aria-pressed="${i === n.c}"></button>`).join("")}</div>` : "") +
    `<div class="idTwo"><label>Area<select name="area"${dis}>${areas.map((a) => `<option value="${esc(a.id)}"${a.id === home ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>` +
    `<label>Link<input name="link" type="url" inputmode="url" placeholder="https://" maxlength="${L.LIMITS.link}" value="${esc(n.link)}" autocomplete="off"${dis}></label></div>` +
    `<div class="idPicRow" data-pic></div>` +
    `<div class="idBecame" data-became>${becameHtml(n, edit)}</div>` +
    `<fieldset class="idCm"><legend>Comments</legend><div data-cms>${cmHtml(n, pp, edit)}</div>` +
    (edit ? `<div class="idCmAdd"><input name="cm" type="text" maxlength="${L.LIMITS.comment}" placeholder="Write a comment" aria-label="Write a comment" autocomplete="off"><button type="button" class="idBtn" data-a="cmSend">Send</button></div>` : "") + `</fieldset>` +
    `<div class="idErr" data-err role="alert"></div>` +
    `<div class="idActs">${edit ? `<button type="button" class="idBtn bad" data-a="bin">Move to the Bin</button><button type="button" class="idBtn" data-a="turn">Turn into…</button>` : ""}<span class="idGap"></span>` +
    (edit ? `<button type="button" class="idBtn" data-a="x">Cancel</button><button type="submit" class="idBtn pri">Save</button>` : `<button type="button" class="idBtn pri" data-a="x">Close</button>`) + `</div>`, "Idea");
  const form = el.querySelector("form"), f = form.elements;
  const d = S.dlg = { kind: "note", nid, el, prev: document.activeElement, base: { text: n.text, c: n.c, link: n.link, did: n.did, img: n.img, area: home }, c: n.c, pic: { did: n.did, img: n.img }, busy: false, sig: "" };
  const err = (m) => { el.querySelector("[data-err]").textContent = m || ""; };
  const drawPic = () => {
    const src = d.pic.did ? picSrc(d.pic.did) : d.pic.img;
    const has = !!(d.pic.did || d.pic.img);
    el.querySelector("[data-pic]").innerHTML = (src ? `<img alt="Picture on this idea" referrerpolicy="no-referrer" src="${esc(src)}"${d.pic.did ? ` data-did="${esc(d.pic.did)}"` : ""}>` : has ? `<small>${S.pics[d.pic.did] === "bad" ? "The picture is kept in Drive, but it can’t be shown here." : "Fetching the picture…"}</small>` : "") +
      (edit ? `<button type="button" class="idBtn sm" data-a="pic"${d.busy ? " disabled" : ""}>${d.busy ? "Adding the picture…" : has ? "Change the picture" : "Add a picture"}</button>` + (has && !d.busy ? `<button type="button" class="idBtn sm" data-a="noPic">Remove the picture</button>` : "") : "");
  };
  drawPic(); d.drawPic = drawPic;
  const dirty = () => edit && (L.clean(f.text.value) !== d.base.text || d.c !== d.base.c || L.safeLink(f.link.value) !== d.base.link || d.pic.did !== d.base.did || d.pic.img !== d.base.img || f.area.value !== d.base.area || !!L.clean(f.cm.value));
  const tryClose = async () => {
    if(dirty() && !(await H().confirm("Close without saving?", "Your changes to this idea haven’t been saved.", "Close without saving", true))) return;
    if(S.dlg === d) closeDlg();
  };
  const send = () => {
    const t = L.clean(f.cm.value); if(!t) { f.cm.focus(); return; }
    const ch = L.addComment(ideas(), nid, L.newId(), { by: me(), t, at: Date.now() });
    if(!ch){ err("This idea has been deleted for good, so the comment can’t be added."); return; }
    f.cm.value = ""; commit(ch); f.cm.focus();
  };
  const file = document.createElement("input"); file.type = "file"; file.accept = "image/*"; file.hidden = true; form.appendChild(file);
  const setPic = async (fl) => {
    if(!fl || d.busy) return;
    d.busy = true; err(""); drawPic();
    const pic = await keepPicture(fl);
    d.busy = false;
    if(S.dlg !== d) return;
    if(pic) d.pic = pic; else err("That picture couldn’t be added. Try a JPEG or PNG.");
    drawPic();
  };
  file.onchange = () => { setPic(file.files && file.files[0]); file.value = ""; };
  form.addEventListener("paste", (e) => { const fl = edit && e.clipboardData && Array.from(e.clipboardData.files || []).find((x) => /^image\//.test(x.type)); if(fl){ e.preventDefault(); setPic(fl); } });
  el.addEventListener("error", (e) => { if(e.target && e.target.tagName === "IMG") picFailed(e.target); }, true);
  form.addEventListener("click", (e) => {
    const col = e.target.closest("[data-col]");
    if(col){ d.c = Number(col.dataset.col); form.querySelectorAll("[data-col]").forEach((x) => x.setAttribute("aria-pressed", String(x === col))); return; }
    const b = e.target.closest("[data-a]"); if(!b) return;
    const a = b.dataset.a;
    if(a === "x") tryClose();
    else if(a === "cmSend") send();
    else if(a === "cmDel") commit(L.removeComment(ideas(), nid, b.dataset.c), { say: "Comment deleted" });
    else if(a === "pic") file.click();
    else if(a === "noPic"){ d.pic = { did: "", img: "" }; drawPic(); }
    else if(a === "go") goTurn(nid, b.dataset.t);
    else if(a === "unTurn") commit(L.removeTurn(ideas(), nid, b.dataset.t));
    else if(a === "bin"){ closeDlg(); binNote(nid); }
    else if(a === "turn"){ if(dirty()){ err("Save your changes first, then turn it into something."); return; } closeDlg(); openTurn(nid); }
  });
  if(edit) f.cm.addEventListener("keydown", (e) => { if(e.key === "Enter" && !e.isComposing){ e.preventDefault(); send(); } });
  el.addEventListener("mousedown", (e) => { if(e.target === el && !dirty()) closeDlg(); });
  el.addEventListener("keydown", (e) => { if(e.key === "Escape"){ e.stopPropagation(); e.preventDefault(); tryClose(); } });
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); if(!edit || d.busy) return;
    const data = ideas(), cur = L.getNote(data, nid, me()), text = f.text.value, link = L.oneLine(f.link.value);
    if(!cur){ err("This idea has been deleted for good by someone else. Copy your words if you still need them."); return; }
    if(link && !L.safeLink(link)){ err("That link doesn’t look like a web address. It should start with https://"); f.link.focus(); return; }
    if(!L.clean(text) && !d.pic.did && !d.pic.img && !L.safeLink(link)){ err("An idea needs some words, a picture or a link."); f.text.focus(); return; }
    // someone else reworded it while this window was open
    if(L.clean(text) !== d.base.text && cur.text !== d.base.text && cur.text !== L.clean(text)){
      if(!(await H().confirm("Someone changed this idea while you had it open", "Their words: “" + snip(cur.text, 280) + "”. Replace them with yours?", "Use mine", false))) return;
      if(S.dlg !== d) return;
    }
    const v = {};                                                             // only what was changed here is written
    if(L.clean(text) !== d.base.text) v.text = text;
    if(d.c !== d.base.c) v.c = d.c;
    if(L.safeLink(link) !== d.base.link) v.link = link;
    if(d.pic.did !== d.base.did || d.pic.img !== d.base.img){ v.did = d.pic.did; v.img = d.pic.img; }
    let ch = L.editNote(ideas(), nid, v);
    if(f.area.value !== d.base.area) ch = L.merge(ch, L.moveNote(ideas(), nid, f.area.value, null));
    const cm = L.clean(f.cm.value);
    if(cm) ch = L.merge(ch, L.addComment(ideas(), nid, L.newId(), { by: me(), t: cm, at: Date.now() }));
    closeDlg();
    if(ch) commit(ch, { say: "Idea saved" });
  });
  setTimeout(() => { try{ (toComments && edit ? f.cm : edit && matchMedia("(hover:hover) and (pointer:fine)").matches ? f.text : form.querySelector("[data-a=x]")).focus({ preventScroll: true }); }catch(_e){} }, 20);
  syncDialog();
}
// Keep an open idea's comments (and what it became) up to date while teammates add to it
function syncDialog(){
  const d = S.dlg; if(!d || d.kind !== "note") return;
  const n = L.getNote(ideas(), d.nid, me()), edit = canEdit();
  if(!n){ d.el.querySelector("[data-err]").textContent = "This idea has just been deleted for good by someone else."; return; }
  const pp = people(), sig = JSON.stringify([n.cm, n.to, pp.sig, n.del]);
  if(sig === d.sig) return; d.sig = sig;
  d.el.querySelector("[data-cms]").innerHTML = cmHtml(n, pp, edit);
  d.el.querySelector("[data-became]").innerHTML = becameHtml(n, edit);
  if(n.del) d.el.querySelector("[data-err]").textContent = "Someone has just moved this idea to the Bin. It can be put back from there.";
}

// ---------- the Bin ----------
function openBin(){
  closeMenu(); closeDlg();
  const el = shade(`<div class="idDH"><h2>Bin</h2><span class="idMeta"></span><button type="button" class="idIc line" data-a="x" aria-label="Close">${ICON.x}</button></div>` +
    `<p>Deleted ideas stay here, with their votes and comments, until someone deletes them for good.</p><div data-list></div>` +
    `<div class="idActs" style="margin-top:14px"><button type="button" class="idBtn bad" data-a="empty">Empty the Bin…</button><span class="idGap"></span><button type="button" class="idBtn pri" data-a="x">Close</button></div>`, "Bin");
  const d = S.dlg = { kind: "bin", el, prev: document.activeElement };
  const edit = canEdit();
  d.draw = () => {
    const list = L.binOf(ideas(), me());
    if(!list.length){ closeDlg(); return; }
    el.querySelector("[data-list]").innerHTML = list.map((n) => `<div class="idBinI"><div><b>${esc(noteTitle(n))}</b><small>Deleted ${esc(L.when(n.del))}${n.votes ? " · " + n.votes + " vote" + (n.votes === 1 ? "" : "s") : ""}${n.cm.length ? " · " + n.cm.length + " comment" + (n.cm.length === 1 ? "" : "s") : ""}</small></div>` +
      (edit ? `<button type="button" class="idBtn sm" data-a="back" data-n="${esc(n.id)}">Put back</button><button type="button" class="idBtn sm bad" data-a="gone" data-n="${esc(n.id)}" aria-label="Delete for good">Delete</button>` : "") + `</div>`).join("");
    el.querySelector("[data-a=empty]").hidden = !edit;
  };
  d.draw();
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); if(!b) return;
    const a = b.dataset.a, nid = b.dataset.n;
    if(a === "x") closeDlg();
    else if(a === "back"){ await commit(L.restoreNote(ideas(), nid), { say: "Put back" }); if(S.dlg === d) d.draw(); }
    else if(a === "gone"){
      const n = L.getNote(ideas(), nid, me()); if(!n) return;
      if(!(await H().confirm("Delete this idea for good?", "“" + noteTitle(n) + "” and its comments will be gone for everyone. This can’t be undone.", "Delete for good", true))) return;
      await commit(L.purgeNotes(ideas(), [nid]), { undo: false }); if(S.dlg === d) d.draw();
    }
    else if(a === "empty"){
      const ids = L.binOf(ideas(), me()).map((n) => n.id);
      if(!(await H().confirm("Empty the Bin?", ids.length + (ids.length === 1 ? " idea" : " ideas") + " will be gone for everyone, with their comments. This can’t be undone.", "Empty the Bin", true))) return;
      await commit(L.purgeNotes(ideas(), ids), { undo: false }); if(S.dlg === d) closeDlg();
    }
  });
  el.addEventListener("mousedown", (e) => { if(e.target === el) closeDlg(); });
  el.addEventListener("keydown", (e) => { if(e.key === "Escape"){ e.stopPropagation(); closeDlg(); } });
  setTimeout(() => { try{ el.querySelector("[data-a=x]").focus(); }catch(_e){} }, 20);
}

// ---------- turning an idea into a scene, a role or a location ----------
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); return true; }
  catch(_e){
    const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0;left:0;top:0"; document.body.appendChild(ta); ta.select();
    let ok = false; try{ ok = document.execCommand("copy"); }catch(_e2){}
    ta.remove(); return ok;
  }
}
const boardReady = () => !!(window.CampBoard && window.CampBoard.canAddGroup && typeof window.CampBoard.addGroup === "function");
function openTurn(nid, kind){
  closeMenu(); closeDlg();
  const hub = H(), p = proj(), n = L.getNote(ideas(), nid, me()); if(!n || !p || !canEdit()) return;
  const scripts = (hub.scriptIds ? hub.scriptIds(p) : []).map((id) => ({ id, name: hub.scriptTitle ? hub.scriptTitle(id) : "Script" })).sort((a, b) => a.name.localeCompare(b.name));
  const owner = !!(hub.isOwner && hub.isOwner(p)), board = boardReady();
  kind = kind || "scene";
  const kinds = [["scene", "A scene in the script"]].concat(board ? [["cast", "A role on the Board"], ["loc", "A location on the Board"]] : []);
  const opt = (list, v) => list.map((x) => `<option value="${esc(x[0])}"${x[0] === v ? " selected" : ""}>${esc(x[1])}</option>`).join("");
  let body = "";
  if(kind === "scene"){
    body = `<div class="idTwo"><label>Inside or outside<select name="ie">${opt(L.PLACES)}</select></label><label>Time<select name="time">${opt(L.TIMES.map((t) => [t, t.charAt(0) + t.slice(1).toLowerCase()]))}</select></label></div>` +
      `<label>Where<input name="where" type="text" maxlength="80" placeholder="The old shed" autocomplete="off"></label><div class="idPrev" data-prev aria-label="Scene heading"></div>` +
      (scripts.length > 1 ? `<label>Script<select name="script">${opt(scripts.map((s) => [s.id, s.name]))}</select></label>` : "") +
      (scripts.length ? `<p>Camp copies this heading with the idea under it. In the script, click where the scene belongs and paste. Nothing is added to the script until you paste it.</p>`
        : `<p>This project has no script yet. ${owner && hub.startScript ? "Start one with this scene as its first, or just copy the scene for later." : "An owner can start one on the Scripts tab. You can copy the scene for later."}</p>`);
  } else {
    body = `<label>Name<input name="name" type="text" maxlength="60" placeholder="${kind === "cast" ? "Radio host" : "The old shed"}" autocomplete="off"></label>` +
      `<p>It’s added to the Board as your own ${kind === "cast" ? "role" : "location"}, with this idea as its brief.</p>`;
  }
  const acts = kind === "scene"
    ? (scripts.length ? `<button type="button" class="idBtn" data-a="copy">Just copy</button><button type="submit" class="idBtn pri">Copy and open the script</button>`
      : `<button type="button" class="idBtn${owner && hub.startScript ? "" : " pri"}" data-a="copy">${owner && hub.startScript ? "Just copy" : "Copy the scene"}</button>` + (owner && hub.startScript ? `<button type="submit" class="idBtn pri">Start a script with this scene</button>` : ""))
    : `<button type="submit" class="idBtn pri">Add to the Board</button>`;
  const el = shade(`<div class="idDH"><h2>${kinds.length > 1 ? "Turn this idea into…" : "Turn this idea into a scene"}</h2><span class="idMeta"></span><button type="button" class="idIc line" data-a="x" aria-label="Close">${ICON.x}</button></div>` +
    `<div class="idQuote">${esc(n.text || noteTitle(n))}</div>` +
    (kinds.length > 1 ? `<label>What<select name="kind">${opt(kinds, kind)}</select></label>` : "") + body +
    `<p>The idea stays where it is, with a link to what it became.</p><div class="idErr" data-err role="alert"></div>` +
    `<div class="idActs"><span class="idGap"></span><button type="button" class="idBtn" data-a="x">Cancel</button>${acts}</div>`, "Turn this idea into");
  const form = el.querySelector("form"), f = form.elements, d = S.dlg = { kind: "turn", el, prev: document.activeElement, busy: false };
  const err = (m) => { el.querySelector("[data-err]").textContent = m || ""; };
  const heading = () => L.sceneHeading({ ie: f.ie.value, where: f.where.value, time: f.time.value });
  const prev = () => { const h = heading(), b = el.querySelector("[data-prev]"); b.textContent = h || "INT. … - DAY"; b.style.opacity = h ? "1" : ".45"; };
  const busy = (on) => { d.busy = on; form.querySelectorAll("button, input, select").forEach((x) => { x.disabled = on; }); };
  if(kind === "scene"){ prev(); ["input", "change"].forEach((ev) => form.addEventListener(ev, prev)); }
  if(f.kind) f.kind.onchange = () => openTurn(nid, f.kind.value);
  // the heading (and where it went) is remembered on the idea; the write gets a moment to land before the page changes
  const remember = (t) => { const ch = L.addTurn(ideas(), nid, L.newId(), Object.assign({ at: Date.now() }, t)); return ch ? Promise.race([commit(ch, { undo: false }), new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve(); };
  const scene = async (open) => {
    const h = heading(); if(!h){ err("Say where the scene happens."); f.where.focus(); return; }
    const fid = f.script ? f.script.value : (scripts[0] && scripts[0].id) || "";
    err("");
    if(open && !scripts.length){                                              // no script yet: start one with this scene in it
      const title = await hub.prompt("Start a script", "Title", p.name || ""); if(!title) return;
      busy(true);
      try{
        let k = 0; const made = await hub.startScript(S.pid, title, L.sceneLines(h, n.text, () => "l_" + L.newId() + (k++)));
        await remember({ k: "scene", n: h, f: made });
        closeDlg(); location.href = hub.scriptHref(made);
      }catch(e){ busy(false); err((e && e.message) || "The script couldn’t be made."); }
      return;
    }
    const ok = await copyText(L.sceneText(h, n.text));
    if(!ok){ err("Your browser didn’t allow copying. Select the heading above and copy it yourself."); return; }
    busy(true);
    await remember(fid && open ? { k: "scene", n: h, f: fid } : { k: "scene", n: h });
    closeDlg();
    if(open && fid && hub.scriptHref) location.href = hub.scriptHref(fid);
    else say("Scene copied. Paste it into the script where it belongs.");
  };
  const group = async () => {
    const name = L.oneLine(f.name.value); if(!name){ err("Give it a name."); f.name.focus(); return; }
    busy(true); err("");
    try{
      const r = await window.CampBoard.addGroup(S.pid, { kind, name, brief: n.text });
      const stored = (r && r.name) || name.toUpperCase();
      await remember({ k: kind, n: stored });
      closeDlg(); say("Added to the Board: " + stored, { go: ["Open the Board", () => showOnBoard(kind, stored)] });
    }catch(e){ busy(false); err((e && e.message) || "The Board couldn’t add it."); try{ f.name.focus(); }catch(_e){} }
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); if(d.busy) return; if(kind === "scene") scene(true); else group(); });
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if(!b || d.busy) return; if(b.dataset.a === "x") closeDlg(); else if(b.dataset.a === "copy") scene(false); });
  el.addEventListener("mousedown", (e) => { if(e.target === el && !d.busy) closeDlg(); });
  el.addEventListener("keydown", (e) => { if(e.key === "Escape"){ e.stopPropagation(); if(!d.busy) closeDlg(); } });
  setTimeout(() => { try{ (kind === "scene" ? f.where : f.name).focus({ preventScroll: true }); }catch(_e){} }, 20);
}
function showOnBoard(kind, name){
  const hub = H(); if(!hub.openTab) return;
  hub.openTab("board");
  setTimeout(() => { try{ if(window.CampBoard && window.CampBoard.show) window.CampBoard.show(kind, name); }catch(_e){} }, 0);
}
function goTurn(nid, tid){
  const hub = H(), n = L.getNote(ideas(), nid, me()), t = n && n.to.find((x) => x.id === tid); if(!t) return;
  if(t.k !== "scene"){ closeDlg(); showOnBoard(t.k, t.n); return; }
  const ids = hub.scriptIds ? hub.scriptIds(proj()) : [], fid = t.f && ids.indexOf(t.f) >= 0 ? t.f : (!t.f && ids.length === 1 ? ids[0] : "");
  if(fid && hub.scriptHref){ location.href = hub.scriptHref(fid); return; }
  if(t.f) say("That script isn’t in this project any more.", { err: true });
  else if(hub.openTab){ closeDlg(); hub.openTab("scripts"); }
}

// ---------- events ----------
function wire(pane){
  const box = pane.querySelector("#idAreas"), q = pane.querySelector("#idQ"), file = pane.querySelector("#idFile");
  let pickFor = "";
  q.addEventListener("input", () => { S.q = q.value; draw(); });
  pane.addEventListener("error", (e) => { if(e.target && e.target.tagName === "IMG") picFailed(e.target); }, true);
  file.addEventListener("change", () => {
    const sec = box.querySelector(`.idArea[data-area="${cssEsc(pickFor)}"]`), ta = sec && sec.querySelector(".idAdd textarea"), text = ta ? ta.value : "", files = Array.from(file.files || []);
    file.value = ""; if(!files.length) return;
    addPictures(pickFor, files, text).then((ok) => { if(ok && ta && ta.isConnected && ta.value === text){ ta.value = ""; grow(ta); } });
  });
  pane.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]"); if(!b) return;
    const a = b.dataset.a, card = b.closest(".idNote"), nid = card && card.dataset.n, sec = b.closest(".idArea"), aid = sec && sec.dataset.area;
    if(a === "sort"){ S.sort = !S.sort; lsSet(SORT_KEY, S.sort ? "1" : "0"); draw(); }
    else if(a === "undo") undoLast();
    else if(a === "bin") openBin();
    else if(a === "retry"){ delete S.denied[S.pid]; draw(true); }
    else if(a === "newArea") newArea();
    else if(a === "amore") areaMenu(b, aid);
    else if(a === "pick"){ if(S.denied[S.pid]){ say(NO_RULE, { err: true }); return; } pickFor = aid; file.click(); }
    else if(!nid) return;
    else if(a === "open") openNote(nid, !!b.dataset.cm);
    else if(a === "vote"){ const n = L.getNote(ideas(), nid, me()); if(n && canEdit()) commit(L.vote(ideas(), nid, me(), !n.mine), { undo: false }); }
    else if(a === "turn") openTurn(nid);
    else if(a === "more") noteMenu(b, nid);
    else if(a === "go") goTurn(nid, b.dataset.t);
  });
  pane.addEventListener("submit", (e) => { const f = e.target.closest(".idAdd"); if(f){ e.preventDefault(); addFrom(f); } });
  pane.addEventListener("keydown", (e) => {
    const t = e.target;
    if(t.matches && t.matches(".idAdd textarea") && e.key === "Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); addFrom(t.closest(".idAdd")); }
    else if(t.matches && t.matches("input.idAName") && e.key === "Enter"){ e.preventDefault(); t.blur(); }
    else if(t.matches && t.matches("input.idAName") && e.key === "Escape"){ e.stopPropagation(); const a = L.areasOf(ideas()).find((x) => x.id === t.dataset.name); t.value = a ? a.name : L.FIRST_AREA_NAME; t.blur(); }
  });
  pane.addEventListener("input", (e) => { if(e.target.matches && e.target.matches(".idAdd textarea")) grow(e.target); });
  pane.addEventListener("paste", (e) => {
    const ta = e.target.closest && e.target.closest(".idAdd textarea"); if(!ta || !e.clipboardData) return;
    const files = Array.from(e.clipboardData.files || []).filter((x) => /^image\//.test(x.type)); if(!files.length) return;
    e.preventDefault(); const text = ta.value;
    addPictures(ta.closest(".idAdd").dataset.add, files, text).then((ok) => { if(ok && ta.isConnected && ta.value === text){ ta.value = ""; grow(ta); } });
  });
  pane.addEventListener("change", (e) => {
    const t = e.target; if(!t.matches || !t.matches("input.idAName")) return;
    const aid = t.dataset.name, a = L.areasOf(ideas()).find((x) => x.id === aid), old = a ? a.name : L.FIRST_AREA_NAME;
    const ch = L.renameArea(ideas(), aid, t.value);
    if(ch) commit(ch); else t.value = old;
  });

  // dragging a note (mouse): onto an area, before or after the note it is dropped on
  const clear = () => box.querySelectorAll(".over, .dropA, .dropB, .drag").forEach((x) => x.classList.remove("over", "dropA", "dropB", "drag"));
  const spot = (e) => {
    const sec = e.target.closest(".idArea"); if(!sec) return null;
    const cards = [...sec.querySelectorAll(".idNote")].filter((c) => c.dataset.n !== S.drag);
    let before = null, after = null;
    for(const c of cards){ const r = c.getBoundingClientRect(); if(e.clientY < r.top + r.height / 2){ before = c; break; } after = c; }
    return { sec, before, after };
  };
  box.addEventListener("dragstart", (e) => {
    const c = e.target.closest && e.target.closest(".idNote"); if(!c || !canEdit()) return;
    S.drag = c.dataset.n; closeMenu();
    try{ e.dataTransfer.setData("text/plain", c.querySelector(".idTx").textContent || ""); e.dataTransfer.effectAllowed = "move"; }catch(_e){}
    setTimeout(() => c.classList.add("drag"), 0);
  });
  box.addEventListener("dragover", (e) => {
    if(!S.drag) return; const s = spot(e); if(!s) return;
    e.preventDefault(); try{ e.dataTransfer.dropEffect = "move"; }catch(_e){}
    box.querySelectorAll(".over, .dropA, .dropB").forEach((x) => x.classList.remove("over", "dropA", "dropB"));
    s.sec.classList.add("over");
    if(!S.sort && !S.q){ if(s.before) s.before.classList.add("dropB"); else if(s.after) s.after.classList.add("dropA"); }
  });
  box.addEventListener("drop", (e) => {
    if(!S.drag) return; const s = spot(e); if(!s) return;
    e.preventDefault();
    const nid = S.drag, aid = s.sec.dataset.area, free = !S.sort && !S.q;
    S.drag = null; clear();
    const n = L.getNote(ideas(), nid, me()); if(!n) return;
    if(!free && homeOf(n) === aid){ if(S.pending){ S.pending = false; draw(); } return; }           // sorted or searching: only moves between areas mean something
    S.pending = false;
    const ch = L.moveNote(ideas(), nid, aid, free && s.before ? s.before.dataset.n : null);
    if(ch) commit(ch); else draw();
  });
  box.addEventListener("dragend", () => { S.drag = null; clear(); if(S.pending){ S.pending = false; draw(); } });
}
function newArea(){
  const id = L.newId(), ch = L.addArea(ideas(), id, "New area");
  if(!ch){ say("That’s as many areas as fit. Remove one first.", { err: true }); return; }
  commit(ch).then(() => {});
  const box = document.getElementById("idAreas"), inp = box && box.querySelector(`input.idAName[data-name="${cssEsc(id)}"]`);
  if(inp){ inp.scrollIntoView({ block: "nearest", inline: "nearest" }); inp.focus(); inp.select(); }
}
// Ctrl/Cmd+Z takes back this person's last change here, when they aren't typing
document.addEventListener("keydown", (e) => {
  if(!S.mounted || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
  const pane = document.getElementById("ideasPane"); if(!pane || pane.classList.contains("hidden") || !pane.offsetParent) return;
  const t = e.target, typing = /^(input|textarea|select)$/i.test((t && t.tagName) || "") || (t && t.isContentEditable);
  if(typing || S.dlg || document.querySelector(".shade") || !(S.undo[S.pid] || []).length) return;
  e.preventDefault(); undoLast();
});

function render(pid){
  const hub = H(); if(!hub || !pid || !hub.project(pid)) return;
  const pane = document.getElementById("ideasPane"); if(!pane) return;
  if(S.pid !== pid){ closeMenu(); closeDlg(); hideSay(); S.pid = pid; S.q = ""; S.areaSig = ""; S.listSig = {}; S.barSig = ""; const q = document.getElementById("idQ"); if(q) q.value = ""; }
  if(!S.mounted || !pane.querySelector("#idAreas")){ if(!mount()) return; }
  draw();
  if(S.dlg && S.dlg.kind === "bin" && S.dlg.draw) S.dlg.draw();
}

window.CampIdeas = Object.assign(window.CampIdeas || {}, { render, _state: S });
})();
