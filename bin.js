/* bin.js — the Bin for deleted storyboards, and the box that lists what's in a Bin (layouts.js uses the same box for layouts).
   A storyboard is its drawings, 3D sets, set locks, frame, shot order and Deleted shots, all in rooms/<room>/storyboard. Its scenes
   and shots are rows in the Shot List Sheet, which stays when a storyboard is deleted. So deleting moves the first lot here:
     rooms/<room>/storyboardBin/info/<id>    when, how many drawings, and how the Shot List read at that moment
     rooms/<room>/storyboardBin/boards/<id>  the storyboard itself, whole
   and putting it back moves it out again. Everything in the Bin stays until someone deletes it for good.
   What keeps this from losing work:
   - The copy is written first, and the storyboard is only cleared if it still reads exactly like the copy (one transaction).
   - A storyboard made since is never written over: it takes the old one's place in the Bin.
   - Drawings are kept by shot number. If shots were added, moved or deleted in between, each drawing goes to its own shot, and one
     whose shot can't be told goes to the storyboard's Deleted shots.
   Needs shotkeys.js. The database and Drive are handed in (io), so tests/bin.test.js runs this without either:
     io: { get(path), update({ path: value }), change(path, fn) -> true if it was written, post(body), shots(), now(), uid, lockId } */
(function (root) {
"use strict";
const KEYS = typeof module !== "undefined" && module.exports ? require("./shotkeys.js") : root.CampShotKeys;
const BATCH = 4e6;          // characters per write: Firebase refuses a single write over 16 MB
const LOCK_MS = 90000;      // how long storyboard.html takes a lock to last
const HERE_MS = 80000;      // and how long it counts someone as still there
const HALF_MS = 120000;     // a copy whose delete never finished (the tab closed) is shown after this
const obj = (v) => (v && typeof v === "object" ? v : {});
const fbKey = (s) => String(s || "").replace(/[.#$\[\]\/]/g, "_") || "k";   // how storyboard.html names a shot's drawing
const drawn = (x) => !!(x && (x.strokes || x.blocking || x.ref));
const isBin = (k) => /^bin_/.test(k);
const parse = (s) => { try{ return JSON.parse(s); }catch(_e){ return null; } };
const newId = (now) => now.toString(36) + Math.random().toString(36).slice(2, 7);

// What Firebase holds, written one fixed way (no empty parts, keys in order), without the lock, so two readings can be compared
function same(board){
  const tidy = (v) => {
    if(v === null || v === undefined) return null;
    if(typeof v !== "object") return v;
    const out = {}; let n = 0;
    Object.keys(v).sort().forEach((k) => { const x = tidy(v[k]); if(x !== null){ out[k] = x; n++; } });
    return n ? out : null;
  };
  const b = Object.assign({}, obj(board)); delete b.lock;
  return JSON.stringify(tidy(b));
}
// Is there anything on it worth keeping? (A frame shape or a shot order alone is not.)
const hasWork = (b) => ["panels", "blockSets", "setLocks"].some((k) => Object.keys(obj(b && b[k])).length || typeof (b && b[k]) === "string");
const count = (b) => { const p = obj(b && b.panels); return Object.keys(p).filter((k) => !isBin(k) && drawn(p[k])).length; };

// After a password or privacy change some drawings may still wait in an older room. They are folded in the way storyboard.html
// does when it's next opened (adoptOldRooms): the first board wins, older ones only fill gaps.
function fold(boards){
  const all = boards.filter((b) => b && typeof b === "object"); if(!all.length) return null;
  const m = JSON.parse(JSON.stringify(all[0]));
  all.slice(1).forEach((old) => {
    ["aspect", "blockSets"].forEach((k) => { if(!m[k] && old[k]) m[k] = old[k]; });
    ["order", "setLocks"].forEach((k) => { if(old[k]) m[k] = Object.assign({}, old[k], obj(m[k])); });
    Object.keys(obj(old.panels)).forEach((k) => {
      m.panels = obj(m.panels);
      const src = obj(old.panels[k]), dst = m.panels[k] = obj(m.panels[k]);
      if(src.strokes) dst.strokes = Object.assign({}, src.strokes, obj(dst.strokes));
      ["ref", "blocking", "meta", "name"].forEach((f) => { if(!dst[f] && src[f]) dst[f] = src[f]; });
    });
  });
  delete m.lock;
  return m;
}

/* ---------------- which drawing belongs to which shot now ---------------- */
// A reading of the Shot List, small enough to keep: every shot in order, scenes taken off the storyboard included
function listOf(sl){
  if(!sl || !Array.isArray(sl.shots)) return null;
  const title = {}; (sl.scenes || []).concat(sl.removed || []).forEach((sc) => { title[sc.n] = "SC " + (sc.no || sc.n) + (sc.set ? " · " + sc.set : ""); });
  return sl.shots.concat(...(sl.removed || []).map((sc) => sc.shots || [])).map((sh) => {
    const f = {}; KEYS.FIELDS.forEach((x) => { if(sh[x]) f[x] = String(sh[x]); });
    return { key: String(sh.key), shot: String(sh.shot || ""), scene: title[sh.scene] || "", f };
  });
}
// The only way `after` can be `before` with some rows taken out: [index in before, ...], or null if there is none or more than one
function onlyWay(before, after){
  const first = [], last = [];
  let i = 0; for(const s of after){ while(i < before.length && before[i] !== s) i++; if(i === before.length) return null; first.push(i++); }
  i = before.length - 1; for(let j = after.length - 1; j >= 0; j--){ while(before[i] !== after[j]) i--; last[j] = i--; }
  return first.every((x, j) => x === last[j]) ? first : null;   // the earliest fit and the latest fit agree
}
// Could one row be the other, reworded? A blank one may have been filled in or emptied; otherwise the description must share half its words.
function alike(a, b){
  const blank = KEYS.sig({}); if(a === b || a === blank || b === blank) return true;
  const d = KEYS.TYPED.indexOf("desc"), A = parse(a), B = parse(b), words = (t) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)), x = words(A[d]), y = words(B[d]);
  if(x.size && y.size) return [...x].filter((w) => y.has(w)).length * 2 >= Math.min(x.size, y.size);
  return A.filter((v, i) => i !== d && v && v === B[i]).length > 1;
}
// One scene's rows, then and now ({ key, sig }): Map of old key -> new key, "" if the shot is gone, null if it can't be told
function follow(before, after){
  const to = new Map(), blank = KEYS.sig({});
  const pair = (b, a) => to.set(b.key, a.sig === blank && b.sig !== blank ? "" : a.key);   // a scene's only shot is emptied when it's deleted, not taken out
  if(after.length >= before.length && before.every((x, i) => after[i].sig === x.sig)){ before.forEach((x, i) => pair(x, after[i])); return to; }   // the same, or shots added (they always land last)
  // A gap in the numbers means the Shot List kept each shot's own number when one was taken out, so the numbers say who's who
  const nr = (x) => Number(String(x.key).split(":").pop()) || 0;
  if(after.length && Math.max(...after.map(nr)) > after.length){
    before.forEach((x) => { const a = after.find((y) => y.key === x.key); if(!a) to.set(x.key, ""); else if(alike(x.sig, a.sig)) pair(x, a); else to.set(x.key, null); });
    return to;
  }
  const way = onlyWay(before.map((x) => x.sig), after.map((x) => x.sig));
  if(way){ before.forEach((x) => to.set(x.key, "")); way.forEach((i, j) => pair(before[i], after[j])); return to; }
  // Some words changed too. Shots that read the same are fixed points; what lies between two of them is matched only if it can be told
  const times = (rows, s) => rows.filter((x) => x.sig === s).length, sure = (s) => s !== blank && times(before, s) === 1 && times(after, s) === 1;
  const spots = before.map((x, i) => [i, sure(x.sig) ? after.findIndex((y) => y.sig === x.sig) : -1]).filter((x) => x[1] >= 0);
  spots.forEach(([i, j]) => pair(before[i], after[j]));
  const inOrder = spots.every((x, n) => !n || x[1] > spots[n - 1][1]);
  let bi = 0, ai = 0;
  (inOrder ? spots : []).concat([[before.length, after.length]]).forEach(([i, j], n, all) => {
    const b = before.slice(bi, i).filter((x) => !to.has(x.key)), taken = new Set(to.values()), a = after.slice(ai, j).filter((x) => !taken.has(x.key));
    bi = i + 1; ai = j + 1;
    if(!b.length) return;
    const lastGap = inOrder && n === all.length - 1, fit = onlyWay(b.map((x) => x.sig), a.map((x) => x.sig));
    if(lastGap && a.length >= b.length) b.forEach((x, k) => { if(alike(x.sig, a[k].sig)) pair(x, a[k]); else to.set(x.key, null); });   // rewritten, or deleted with new ones added after it: the words decide
    else if(b.length === a.length) b.forEach((x, k) => pair(x, a[k]));   // new shots only ever land last, so these were rewritten in place
    else if(!a.length) b.forEach((x) => to.set(x.key, ""));
    else if(fit){ b.forEach((x) => to.set(x.key, "")); fit.forEach((x, k) => pair(b[x], a[k])); }
    else b.forEach((x) => to.set(x.key, null));
  });
  return to;
}
// board: a storyboard from the Bin. was / now: listOf() then and now. Returns { board, moved, aside }: how many drawings followed
// their shot to another number, and how many went to Deleted shots.
function realign(board, was, now, at){
  if(!was || !now) return { board, moved: 0, aside: 0 };
  const out = JSON.parse(JSON.stringify(board)), src = obj(board.panels), panels = out.panels = {}, to = new Map(), sceneOf = (x) => KEYS.sceneKey(x.key);
  const row = (x) => ({ key: x.key, sig: KEYS.sig(x.f) });
  new Set(was.map(sceneOf)).forEach((sk) => { follow(was.filter((x) => sceneOf(x) === sk).map(row), now.filter((x) => sceneOf(x) === sk).map(row)).forEach((v, k) => to.set(k, v)); });
  const byKey = {}, nowKeys = new Set(now.map((x) => fbKey(x.key))); was.forEach((x) => { byKey[fbKey(x.key)] = x; });
  let moved = 0, aside = 0;
  const setAside = (k, sh, old) => {
    if(!drawn(src[k])) return;
    // the same note storyboard.html leaves on a deleted shot (binMeta), so its Deleted shots list can show it and put it back
    const p = Object.assign({}, src[k]); delete p.name;
    p.meta = JSON.stringify({ st: "done", at, key: sh.key, shot: old ? "Drawing from Shot " + (sh.shot || "?") : sh.shot, sceneKey: sceneOf(sh), scene: sh.scene, f: sh.f, old: !!old, pos: old ? -1 : was.filter((x) => sceneOf(x) === sceneOf(sh)).indexOf(sh) });
    panels["bin_back_" + at.toString(36) + "_" + aside++] = p;
  };
  Object.keys(src).forEach((k) => {
    const sh = byKey[k];
    if(isBin(k)) panels[k] = src[k];
    else if(!sh){ if(nowKeys.has(k)) setAside(k, { key: k, shot: "", scene: "", f: {} }, true); else panels[k] = src[k]; }   // it belonged to no shot then, so it's no newer shot's drawing now
    else if(to.get(sh.key)){ const n = fbKey(to.get(sh.key)); panels[n] = src[k]; if(n !== k && drawn(src[k])) moved++; }
    else setAside(k, sh, to.get(sh.key) === null);
  });
  Object.keys(obj(out.order)).forEach((sk) => { const o = out.order[sk]; out.order[sk] = (Array.isArray(o) ? o : Object.values(obj(o))).map((k) => (to.has(k) ? to.get(k) : k)).filter(Boolean); });
  return { board: out, moved, aside };
}

/* ---------------- moving it in and out ---------------- */
const at = (room, path) => "rooms/" + room + "/" + path;
// A storyboard as [path, value] pairs under `to`, its panels one by one, cut into writes of a safe size
async function put(io, to, board, beat){
  const pairs = [];
  Object.keys(board).forEach((k) => { if(k === "panels") Object.keys(obj(board.panels)).forEach((p) => pairs.push([to + "/panels/" + p, board.panels[p]])); else if(k !== "lock" && board[k] != null) pairs.push([to + "/" + k, board[k]]); });
  let cur = {}, n = 0;
  for(const [p, v] of pairs){
    const len = p.length + JSON.stringify(v).length;
    if(n && n + len > BATCH){ await io.update(cur); if(beat) await beat(); cur = {}; n = 0; }
    cur[p] = v; n += len;
  }
  if(n) await io.update(cur);
}
const BUSY = "Someone is adding, moving or deleting shots on this storyboard right now. Try again in a minute.";
const mark = (io) => ({ id: io.lockId, u: io.uid || "", at: io.now() });
const lock = async (io, room) => { if(!(await io.change(at(room, "storyboard/lock"), (cur) => (cur && cur.id !== io.lockId && io.now() - Number(cur.at || 0) < LOCK_MS ? undefined : mark(io))))) throw new Error(BUSY); };
const unlock = (io, room) => io.change(at(room, "storyboard/lock"), (cur) => (cur && cur.id !== io.lockId ? undefined : null)).catch(() => {});

// Moves what's on the board now into the Bin, with the lock held. Returns its id, or "" if there was nothing worth keeping.
async function takeOff(io, room, prev, list, notes){
  const rooms = [room].concat(prev), read = async (r) => { try{ return await io.get(at(r, "storyboard")); }catch(err){ if(r === room) throw err; return null; } };   // an older room nobody can open: storyboard.html can't read it either
  const id = newId(io.now()), info = at(room, "storyboardBin/info/" + id), copy = at(room, "storyboardBin/boards/" + id);
  const drop = () => io.update({ [info]: null, [copy]: null }).catch(() => {});
  for(let go = 0; go < 5; go++){
    const boards = []; for(const r of rooms) boards.push(await read(r));
    const whole = fold(boards), keep = hasWork(whole), was = same(boards[0]);
    if(Object.values(obj(whole && whole.panels)).some((p) => (parse(p && p.meta) || {}).st === "pending")) throw new Error("A shot on this storyboard is still being deleted. Open the storyboard for a moment so it can finish, then try again.");
    try{
      if(keep){
        await io.update({ [info]: { st: "pending", at: io.now(), by: io.uid || "", drawings: count(whole), list: list ? JSON.stringify(list) : null }, [copy]: null });
        await put(io, copy, whole, () => lock(io, room));
      }
      // Only if it still reads like the copy: a line drawn in the meantime means copying again
      if(!(await io.change(at(room, "storyboard"), (cur) => (same(cur) === was ? { lock: mark(io) } : cur === null ? null : undefined)))) continue;
    }catch(err){ if(keep) await drop(); throw err; }
    for(let i = 1; i < rooms.length; i++) if(boards[i]) try{ await io.update({ [at(rooms[i], "storyboard")]: null }); }catch(_e){ notes.push("An older copy of this storyboard couldn't be cleared, so its drawings may come back when the storyboard is next opened."); }
    if(keep) await io.update({ [info + "/st"]: "done" }).catch(() => {});   // if this is lost, the copy still shows in two minutes
    return keep ? id : "";
  }
  await drop();
  throw new Error("Someone is drawing on this storyboard right now, so nothing was changed. Try again when they've stopped.");
}
async function shotsNow(io){
  const sl = await io.shots();
  if(sl && sl.ok === false && /^(none|missing|trashed)$/.test(sl.reason || "")) return null;   // no Shot List Sheet: nothing to compare with
  const l = sl && sl.ok !== false ? listOf(sl) : null;
  if(!l) throw new Error("Camp couldn't read the Shot List, so nothing was changed. Try again in a minute.");
  return l;
}
// Older rooms may have a Bin of their own: bring it into the room in use, so nobody with only the old key can read it
async function gather(io, room, prev){
  for(const r of prev || []) try{
    const old = await io.get(at(r, "storyboardBin")); if(!old) continue;
    for(const id of Object.keys(obj(old.info))){
      const b = obj(old.boards)[id]; if(!b) continue;
      await put(io, at(room, "storyboardBin/boards/" + id), b);
      await io.update({ [at(room, "storyboardBin/info/" + id)]: old.info[id] });
    }
    await io.update({ [at(r, "storyboardBin")]: null });
  }catch(_e){}   // left where it is, and tried again next time
}
// Newest first: [{ id, at, drawings }]
async function list(io, room, prev){
  await gather(io, room, prev);
  const all = obj(await io.get(at(room, "storyboardBin/info")));
  return Object.keys(all).filter((id) => all[id] && (all[id].st === "done" || io.now() - Number(all[id].at || 0) > HALF_MS)).map((id) => ({ id, at: Number(all[id].at) || 0, drawings: Number(all[id].drawings) || 0 })).sort((a, b) => b.at - a.at);
}
// Deletes a storyboard: everything on it goes to the Bin. Returns { id, notes }; id is "" if there was nothing on it to keep.
async function toss(io, room, prev){
  const notes = [], shots = await shotsNow(io);
  await gather(io, room, prev);
  await lock(io, room);
  try{ return { id: await takeOff(io, room, prev || [], shots, notes), notes }; }
  finally{ await unlock(io, room); }
}
// Puts one back. Returns { drawings, moved, aside, swapped (the one that was there went to the Bin), notes }
async function back(io, room, prev, id){
  const notes = [], here = obj(await io.get(at(room, "storyboardPresence")));
  if(Object.values(here).some((x) => x && x.s && io.now() - Number(x.h || 0) < HERE_MS)) throw new Error("Someone has a shot open on this storyboard, maybe you in another tab. Close it, then try again.");
  const now = await shotsNow(io), info = await io.get(at(room, "storyboardBin/info/" + id)), kept = await io.get(at(room, "storyboardBin/boards/" + id));
  if(!info || !kept) throw new Error("It isn't in the Bin any more: someone else has just put it back or deleted it.");
  const r = realign(kept, info.list ? parse(info.list) : null, now, io.now());
  await lock(io, room);
  try{
    const m = await io.post({ action: "sb_mark" });   // lists it in the project again. First, so a refusal changes nothing
    if(!m || m.ok !== true) throw new Error((m && m.error) || "Drive didn't answer, so nothing was changed. Try again in a minute.");
    const swapped = !!(await takeOff(io, room, prev || [], now, notes));
    await put(io, at(room, "storyboard"), r.board, () => lock(io, room));
    await io.update({ [at(room, "storyboardBin/info/" + id)]: null, [at(room, "storyboardBin/boards/" + id)]: null });
    return { drawings: count(r.board), moved: r.moved, aside: r.aside, swapped, notes };
  }finally{ await unlock(io, room); }
}
const forget = (io, room, id) => io.update({ [at(room, "storyboardBin/info/" + id)]: null, [at(room, "storyboardBin/boards/" + id)]: null });

/* ---------------- the box ---------------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const css = `.cbBox{ width:min(520px,100%); display:flex; flex-direction:column; max-height:min(640px,calc(100dvh - 32px)); }
.cbList{ overflow:auto; margin:0 -6px; padding:0 6px; }
.cbRow{ display:flex; align-items:center; gap:12px; padding:10px 0; border-top:1px solid rgba(255,255,255,.09); }
.cbRow:first-child{ border-top:0; }
.cbPic{ flex:none; width:84px; height:56px; border-radius:7px; overflow:hidden; background:#151515; } .cbPic svg{ display:block; width:100%; height:100%; pointer-events:none; }
.cbTx{ flex:1; min-width:0; } .cbTx b{ display:block; font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .cbTx span{ font-size:12px; color:rgba(255,255,255,.62); }
.cbActs{ flex:none; display:flex; gap:6px; } .cbActs .btn{ white-space:nowrap; }
.cbSay{ padding:14px 0; font-size:13px; color:rgba(255,255,255,.62); display:flex; gap:8px; align-items:center; }
.cbErr{ font-size:12.5px; color:#ff8b83; } .cbErr:not(:empty){ padding-top:10px; }
@media (max-width:520px){ .cbRow{ flex-wrap:wrap; } .cbActs{ width:100%; } .cbActs .btn{ flex:1; min-height:40px; justify-content:center; } }`;
// o: { title, text, load() -> [{ id, name, sub, pic }] , back(item), gone(item) or null, sure(item) -> true to go ahead, empty }
// load may also return { items, missed: [text] }. back and gone throw to say why not.
function openBox(o){
  if(!document.getElementById("cbCss")){ const st = document.createElement("style"); st.id = "cbCss"; st.textContent = css; document.head.appendChild(st); }
  const prev = document.activeElement, shade = document.createElement("div"); shade.className = "shade";
  shade.innerHTML = `<div class="box cbBox" role="dialog" aria-modal="true" aria-label="${esc(o.title)}"><h2>${esc(o.title)}</h2><p>${esc(o.text)}</p><div class="cbList" aria-live="polite"></div><div class="cbErr" role="alert"></div>
    <div class="acts2"><button type="button" class="btn" data-no>Close</button></div></div>`;
  const box = shade.querySelector(".cbList"), err = shade.querySelector(".cbErr"), no = shade.querySelector("[data-no]");
  let busy = false, items = [];
  const close = () => { if(busy) return; shade.remove(); try{ prev && prev.focus && prev.focus({ preventScroll: true }); }catch(_e){} };
  const say = (t, spin) => { box.innerHTML = `<div class="cbSay">${spin ? `<span class="spin"></span>` : ""}${esc(t)}</div>`; };
  const draw = () => {
    if(!items.length){ say(o.empty); return; }
    box.innerHTML = items.map((x, i) => `<div class="cbRow" data-i="${i}">${x.pic ? `<div class="cbPic">${x.pic}</div>` : ""}<div class="cbTx"><b>${esc(x.name)}</b><span>${esc(x.sub)}</span></div>
      <div class="cbActs"><button type="button" class="btn sm primary" data-b="back">Put back</button>${o.gone ? `<button type="button" class="btn sm" data-b="gone">Delete for good</button>` : ""}</div></div>`).join("");
  };
  const refresh = async () => {
    try{ const r = await o.load(); items = Array.isArray(r) ? r : r.items; draw(); err.textContent = (r.missed || []).join(" "); }
    catch(e){ say("The Bin couldn't be opened: " + ((e && e.message) || e)); }
  };
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-b]"); if(!b || busy) return;
    const x = items[Number(b.closest(".cbRow").dataset.i)], gone = b.dataset.b === "gone";
    if(gone && !(await o.sure(x))) return;
    busy = true; err.textContent = ""; const label = b.textContent;
    shade.querySelectorAll("button").forEach((n) => { n.disabled = true; }); b.textContent = gone ? "Deleting…" : "Putting back…";
    try{
      await (gone ? o.gone : o.back)(x);
      busy = false; no.disabled = false;
      if(!gone){ close(); return; }
      await refresh();
    }catch(ex){ busy = false; shade.querySelectorAll("button").forEach((n) => { n.disabled = false; }); b.textContent = label; err.textContent = (ex && ex.message) || String(ex); }
  });
  no.onclick = close;
  shade.addEventListener("mousedown", (e) => { if(e.target === shade) close(); });
  shade.addEventListener("keydown", (e) => { if(e.key === "Escape"){ e.stopPropagation(); close(); } });
  document.body.appendChild(shade); no.focus({ preventScroll: true });
  say("Looking in the Bin…", true); refresh();
}
const api = { toss, back, list, forget, gather, realign, follow, listOf, fold, same, openBox };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampBin = api;
})(typeof window !== "undefined" ? window : this);
