/* attach.js — lines up a storyboard that was started without a script with the scenes of a script that's already written.
   Pure functions, used by storyboard.html. The Google script does the attaching (sb_attach in Code.gs); this only
   suggests which scene is which and works out the order to show before anyone confirms. */
(function(root){
"use strict";
const words = (v) => String(v == null ? "" : v).toUpperCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// How alike two scenes are: the same place, then the same Int / Ext and time of day. 0: not worth suggesting.
function alike(a, b){
  const x = words(a.set), names = [words(b.set), words(b.was)].filter(Boolean); if(!x || !names.length) return 0;
  const inside = (big, small) => small.length >= 4 && (" " + big + " ").includes(" " + small + " ");
  const place = names.includes(x) ? 4 : names.some((y) => inside(y, x) || inside(x, y)) ? 2 : 0;
  return place ? place + (a.ie === b.ie ? 1 : 0) + (a.dn === b.dn ? 0.5 : 0) : 0;
}
// scenes: the storyboard's; script: the script's. Returns { its scene: the script's scene }, each of the script's used once.
// The most alike pairs go first. Between two that are as good, the one nearest to where the storyboard has got to.
function suggest(scenes, script){
  const all = [], out = {}, used = {};
  scenes.forEach((a, i) => { if(!a.removed) script.forEach((b, j) => { const s = alike(a, b); if(s) all.push({ a: a.key, b: b.key, s, i, d: Math.abs(j / script.length - i / scenes.length) }); }); });
  all.sort((p, q) => q.s - p.s || p.i - q.i || p.d - q.d).forEach((p) => { if(out[p.a] || used[p.b]) return; out[p.a] = p.b; used[p.b] = 1; });
  return out;
}
// Where the scenes that stay on their own go: behind the scene they followed on the storyboard, or in front of the first one
// that lines up. With nothing to go by they're left out, which puts them last. Returns { its scene: the scene it goes behind, "" for first }.
function places(scenes, script, match){
  const out = {}, here = scenes.filter((x) => !x.removed), first = here.findIndex((x) => match[x.key]); if(first < 0) return out;
  const at = script.findIndex((x) => x.key === match[here[first].key]); let prev = at > 0 ? script[at - 1].key : "";
  here.forEach((x) => { if(match[x.key]) prev = match[x.key]; else{ out[x.key] = prev; prev = x.key; } });
  return out;
}
// The board as it will be, in order: [{ script: scene or null, mine: [scenes of the storyboard] }]
function preview(scenes, script, match){
  const rows = script.map((s) => ({ script: s, mine: scenes.filter((x) => !x.removed && match[x.key] === s.key) })), at = places(scenes, script, match);
  scenes.filter((x) => !x.removed && !match[x.key]).forEach((x) => {
    const row = { script: null, mine: [x] }; if(!(x.key in at)){ rows.push(row); return; }
    rows.splice(at[x.key] === "" ? 0 : rows.findIndex((r) => (r.script ? r.script.key : r.mine[0].key) === at[x.key]) + 1, 0, row);
  });
  return rows;
}
const api = { alike, suggest, places, preview };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampAttach = api;
})(typeof window !== "undefined" ? window : this);
