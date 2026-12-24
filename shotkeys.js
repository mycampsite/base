/* shotkeys.js — which drawing belongs to which shot when shots are added, deleted or moved.
   A drawing is stored under its shot's key, "shot:<scene>:<n>", and the Shot List counts n down the scene (sb_removeshot
   in Code.gs): take a row out and every shot below it answers to the key of the one above, so their drawings have to
   follow. These compare a scene's rows before and after. Pure functions, used by storyboard.html. */
(function(root){
"use strict";
const FIELDS = ["size", "angle", "move", "lens", "equip", "status", "cast", "desc", "notes"];   // what sb_editshot can write
const TYPED = ["size", "angle", "move", "lens", "equip", "desc", "notes"];   // blank until someone fills them in (cast and status start filled, and a rebuild can refill cast from the script)
const tidy = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
function sig(sh, skip){ return JSON.stringify(TYPED.map((f) => (skip && skip.includes(f) ? "" : tidy(sh && sh[f])))); }
const row = (sh) => ({ key: String(sh.key), sig: sig(sh) });
function sceneKey(key){ const m = /^shot:(.+):\d+$/.exec(String(key || "")); return m ? m[1] : String(key || "").split(":")[1] || ""; }

// before / after: a scene's rows ({ key, sig }) in order; key: the shot taken out. Returns
//   { moves: { newKey: oldKey }, clear: [keys left with no drawing], lost: [other shots that went too] },
//   { none: true } if nothing was taken out, or null when it can't be told.
function removed(before, after, key){
  const i = before.findIndex((x) => x.key === key); if(i < 0) return null;
  const A = new Set(after.map((x) => x.key)), rest = before.filter((_x, j) => j !== i);
  if(!A.has(key) && rest.every((x) => A.has(x.key))) return { moves: {}, clear: [key], lost: [] };
  if(!after.every((x, j) => !before[j] || x.key === before[j].key)) return null;
  let stay = rest;
  if(after.length >= before.length){   // as many rows as ever: only a shift if the words say so (someone added one at the same moment)
    if(before.every((x, j) => after[j].sig === x.sig)) return { none: true };
    if(!rest.every((x, j) => after[j].sig === x.sig)) return null;
  }else if(after.length < rest.length){   // more than one went: blank rows off the end, or the same request landing twice
    const gone = rest.length - after.length, fits = (l) => l.every((x, j) => x.sig === after[j].sig);
    stay = [rest.slice(0, after.length), before.filter((_x, j) => j < i || j > i + gone)].find((l) => l.length === after.length && fits(l));
    if(!stay) return null;
  }
  const moves = {}, kept = new Set(stay);
  stay.forEach((x, j) => { if(before[j].key !== x.key) moves[before[j].key] = x.key; });
  return { moves, clear: before.slice(stay.length).map((x) => x.key), lost: rest.filter((x) => !kept.has(x)).map((x) => x.key) };
}
// The key of the row just added, or "" (a new row always lands last in its scene)
function added(before, after){
  const had = new Set(before.map((x) => x.key)), fresh = after.filter((x) => !had.has(x.key));
  return fresh.length ? fresh[fresh.length - 1].key : "";
}
// An edit held back by an outage: which row is that shot now? key if it's still the same shot, another key if the
// shot moved, "" if it can't be told. was: the shot as it stood; skip: its fields that are being changed.
function findAgain(shots, was, skip){
  const want = sig(was, skip), at = shots.find((x) => x.key === was.key);
  if(at && sig(at, skip) === want) return was.key;
  const hits = shots.filter((x) => sceneKey(x.key) === sceneKey(was.key) && sig(x, skip) === want);
  return hits.length === 1 && want !== sig({}) ? hits[0].key : "";
}
// Stroke ids sort by time in plain character order only. (localeCompare mixes upper and lower case, which replayed
// old eraser strokes over newer lines, and lines over erasers.) Ids still uploading start with "l" and come last.
function strokeOrder(a, b){ return a < b ? -1 : a > b ? 1 : 0; }

const api = { FIELDS, TYPED, tidy, sig, row, sceneKey, removed, added, findAgain, strokeOrder };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampShotKeys = api;
})(typeof window !== "undefined" ? window : this);
