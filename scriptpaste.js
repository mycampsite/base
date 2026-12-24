// Reads what is on the clipboard and turns it into script lines, keeping the words exactly as written.
// Camp's own copies carry the script itself. Final Draft and Word bring element names or indents (RTF, HTML).
// PDFs bring only the printed lines, so paragraphs are put back together from the standard column widths.
// The only text ever left out is page furniture from PDFs: page numbers, (MORE), CONTINUED and scene numbers.
// Used by editor.html as window.CampPaste; tests/scriptpaste.test.js covers it.
(function(root){
"use strict";
const TYPES = ["scene", "action", "character", "dialogue", "parenthetical", "transition", "shot", "dual"];
const CAPS = { scene: 1, character: 1, transition: 1, shot: 1 };   // shown in capitals by the page itself
const FLAGS = ["b", "i", "u", "s", "c"];
const run = (t, f) => { const r = { t }; for(const k of FLAGS) r[k] = !!(f && f[k]); return r; };
const same = (a, b) => FLAGS.every((k) => !!a[k] === !!b[k]) && (a.n || "") === (b.n || "");
const textOf = (runs) => (runs || []).map((r) => r.t || "").join("");
const isSpeech = (t) => t === "dialogue" || t === "parenthetical";
function addRun(list, r){ if(!r.t) return; const l = list[list.length - 1]; if(l && same(l, r)) l.t += r.t; else list.push(Object.assign({}, r)); }
function joinRuns(a, b){ const out = []; for(const r of a) addRun(out, r); for(const r of b) addRun(out, r); return out; }
function cutRuns(runs, from, to){ const out = []; let at = 0; for(const r of runs){ const s = Math.max(from - at, 0), e = Math.min(to - at, r.t.length); if(e > s) addRun(out, Object.assign({}, r, { t: r.t.slice(s, e) })); at += r.t.length; } return out; }
function trimRuns(runs){ const t = textOf(runs), a = t.length - t.trimStart().length; return cutRuns(runs, a, Math.max(a, t.trimEnd().length)); }
// Characters nobody typed: soft hyphens, zero-width marks, special spaces. Quotes, dashes and double spaces stay as they are.
const tidy = (t) => String(t == null ? "" : t).replace(/[\u00AD\u200B\u2060\uFEFF]/g, "").replace(/[\u00A0\u2007\u202F]/g, " ")
  .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"));

// ---------- What a line looks like ----------
const upper = (s) => { const l = s.replace(/\bMa?c(?=\p{Lu})/gu, "").match(/\p{L}/gu) || []; return l.length > 0 && l.filter((c) => c === c.toUpperCase()).length / l.length >= 0.85; };
const isScene = (s) => /^(INT|EXT|EST)\.?\s*\/\s*(INT|EXT)\.?\s+\S|^(INT|EXT|EST)\.\s*\S|^I\s*\/\s*E\.?\s+\S/i.test(s) || (/^(INT|EXT|EST)\s+\S/.test(s) && upper(s));
const isTransition = (s) => s.length <= 40 && upper(s) && (/\bTO:$/.test(s) || /^(FADE OUT|FADE TO \w+|(\w+ )?CUT TO BLACK|FADE TO BLACK)[.:]?$/.test(s) || /^(INTERCUT WITH|TIME CUT):$/.test(s));
const isParen = (s) => /^\(/.test(s);
const nameOf = (s) => s.replace(/(\s*\([^)]*\))+\s*$/, "").trim();
const NOT_NAMES = /^((MOMENTS?|SECONDS?|MINUTES|HOURS|DAYS|WEEKS|MONTHS|YEARS|SHORT TIME|MUCH)? ?LATER|CONTINUOUS|THE END|END|(END )?(OF )?(INTERCUT|MONTAGE|FLASHBACK|DREAM|SERIES OF SHOTS)( ENDS?)?|BACK TO (SCENE|PRESENT)|SAME( TIME)?|BLACK|SILENCE|TITLE CARD|CREDITS|(COLD OPEN|TEASER|TAG|ACT (ONE|TWO|THREE|FOUR|FIVE)))$/;
const isName = (s) => { const b = nameOf(s); return !!b && b.length <= 38 && !NOT_NAMES.test(b) && !/[.:,;!?…"“”]/.test(b.replace(/\b(MRS?|MS|DR|ST|SGT|DET|PROF|CAPT|LT|JR|SR|NO|\p{Lu})\./gu, "$1")) && !/[-–—]$/.test(b) && b.split(/\s+/).length <= 5 && upper(b); };
const ended = (s) => /[.!?…:]["”’')]*$|[-–—]{2,}$|—$/.test(s);
const narrates = (s) => /^(Her|His|Their|She|He|They|The|A|An|Outside|Inside|In|On|At|With)\s/.test(s) && !/\b(I|I['’]\w+|me|my|you|you['’]\w+|your|we|we['’]\w+|our|us)\b/i.test(s);

// "Helen stands." "Cop #1 says nothing.": somebody doing something, which is action far more often than speech
const someoneActs = (s) => /^\p{Lu}[\p{L}'’]+(\s#?\d+)?\s+\p{Ll}{2,}s\b/u.test(s) && !/^(That|This|What|Who|It|There|Here|Where|When|How|Nobody|Everybody|Everyone|Someone|Something|Nothing|God|Mum|Mom|Dad)\b/.test(s) && !/^\S+(\s#?\d+)?\s+(was|has|does|his|its|this|yes|always|perhaps|less|unless|ours|yours|theirs|makes)\b/.test(s);

// ---------- Working out the elements ----------
// rows: { runs, ind (characters from the left, or null), hint, right, gap (blank lines above) }
// how: { wrapped: may be printed lines, prev: the element the caret is under, spaced: gaps can be trusted }
function build(rows, how){
  rows = rows.map((r) => Object.assign({}, r, { runs: trimRuns(r.runs) })).filter((r, i, all) => { const ok = !!textOf(r.runs); if(!ok && all[i + 1]) all[i + 1].gap = (all[i + 1].gap || 0) + (r.gap || 0) + 1; return ok; });
  const hinted = rows.some((r) => r.hint);
  const long = rows.filter((r) => textOf(r.runs).length > 74).length;
  const runsOn = rows.filter((r, i) => { const a = i ? textOf(rows[i - 1].runs) : ""; return a.length > 24 && a.length < 75 && !r.gap && !ended(a) && /^\p{Ll}/u.test(textOf(r.runs)); }).length;   // sentences broken over two lines
  const wrapped = how.wrapped && !hinted && rows.length >= 2 && (long <= Math.max(rows.length >= 12 ? 1 : 0, rows.length * 0.06) || (long <= rows.length / 4 && runsOn >= 2));
  if(wrapped){ rows = furniture(rows, runsOn >= 2); if(how.known && !rows.some((r) => r.gap)) rows = hyphens(rows, how.known); }
  for(const r of rows){   // scene numbers belong to the page, not to the heading
    const s = textOf(r.runs), m = s.match(/^([A-Z]?\d{1,4}[A-Z]{0,2})[.)]?\s+(.+)$/);
    if(m && isScene(m[2])){ let a = s.length - m[2].length, b = s.length; const e = m[2].match(/\s+([A-Z]?\d{1,4}[A-Z]{0,2})$/); if(e && e[1] === m[1]) b -= e[0].length; r.runs = cutRuns(r.runs, a, b); }
    r.s = textOf(r.runs); r.end = r.tail ? r.s.slice(-r.tail) : r.s;
  }
  if(!rows.length) return [];
  const n = rows.length, inds = rows.filter((r) => r.ind != null).map((r) => r.ind);
  // A title page above the script ("Written by") is kept as plain lines
  const start = rows.findIndex((r) => isScene(r.s) || /^FADE (IN|UP)\b/.test(r.s)), by = rows.findIndex((r) => /^((screenplay|teleplay|story|script|written|created|directed)( and \w+)? )?by\b/i.test(r.s));
  if(by >= 0 && by < Math.min(start, 12)) rows.slice(0, start).forEach((r) => { r.title = true; });
  // Column positions, measured from the names and the speech under them
  let base = inds.length ? Math.min(...inds) : 0, useInd = false;
  if(inds.length === n){
    const votes = {};
    for(let i = 0; i + 1 < n; i++){ const a = rows[i], b = rows[i + 1]; if(isName(a.s) && !b.gap && !isParen(b.s) && a.ind - b.ind >= 4 && a.ind - b.ind <= 16){ const k = Math.round(b.ind); votes[k] = (votes[k] || 0) + 1; } }
    const dlg = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
    if(dlg != null){ useInd = true; base = dlg - 10; }
    else useInd = Math.max(...inds) - base >= 6;
  }
  const spaced = how.spaced || rows.filter((r, i) => i && r.gap).length >= Math.max(1, n * 0.12);
  // Widths of the printed columns: the standard ones, unless the lines themselves show others
  const W = { action: 61, scene: 61, dialogue: 35, parenthetical: 25, transition: 20 };
  if(wrapped){
    const under = rows.filter((r, i) => i && isName(rows[i - 1].s) && !r.gap && !isParen(r.s) && !isScene(r.s)).map((r) => r.s.length).filter((x) => x <= 46);
    if(under.length){ const m = Math.max(...under); if(under.filter((x) => x > 35).length > 1) W.dialogue = m; else if(under.length >= 12 && m >= 25 && m <= 31) W.dialogue = m; }
    const wide = rows.map((r) => r.s.length).filter((x) => x <= 70 && x > 48);
    if(wide.length){ const m = Math.max(...wide); if(wide.filter((x) => x > 61).length > 1) W.action = m; else if(wide.length >= 12 && m <= 57) W.action = m; }
  }
  const full = (a, b, type) => { const w = (b.match(/^\S+?[-–—]+(?=\w)|^\S+/) || [""])[0].length; return a.length + (/[-–—]$/.test(a) ? 0 : 1) + w > (W[type] || 61); };
  const names = new Set(rows.filter((r, i) => isName(r.s) && rows[i + 1] && !rows[i + 1].gap).map((r) => nameOf(r.s).split(/\s+/)[0]));
  const opensOnName = (s) => { const m = s.match(/^(\p{Lu}[\p{L}’'-]+)(?:['’]s)?\s+\p{Ll}/u); return !!m && names.has(m[1].toUpperCase()); };

  // One element for each row; rows marked "join" carry on the paragraph above
  let prev = how.prev || "", dual = null;
  const els = [];
  rows.forEach((r, i) => {
    const s = r.s, above = rows[i - 1], next = rows[i + 1], gap = r.gap > 0, last = els[els.length - 1];
    let type = "", join = false;
    if(useInd && !r.hint && !r.right){   // two speakers side by side
      const line = " ".repeat(Math.max(0, Math.round(r.ind - base))) + s, L = line.slice(0, 31).trim(), R = line.slice(31).trim();
      if(gap) dual = null;
      if(/\S\s{3,}\S/.test(s) && L && R && line.search(/\S/) >= 4 && isName(L) && isName(R)){ dual = { left: { c: L, d: "" }, right: { c: R, d: "" } }; els.push({ type: "dual", dual, gap: r.gap }); prev = "dual"; return; }
      if(dual && L && R && !/\S\s{3,}\S/.test(s) && line[30] !== " ") dual = null;
      if(dual){ for(const [k, v] of [["left", L], ["right", R]]) if(v){ if(!dual[k].d && /^\((CONT['’]?D|V\.?O\.?|O\.?[SC]\.?)\)$/i.test(v)) dual[k].c += " " + v; else dual[k].d += (dual[k].d ? " " : "") + v; } return; }
    }
    const open = last && last.type === "parenthetical" && !gap && !/\)$/.test(last.s);
    const speech = prev === "character" || isSpeech(prev), rel = r.ind == null ? 0 : r.ind - base;
    if(r.hint) type = r.hint;
    else if(r.title || (/^FADE (IN|UP)[.:]?$/.test(s) && !r.right)) type = "action";
    else if(r.keep){ type = "dialogue"; join = !!last && last.type === "dialogue"; }
    else if(isScene(s) && !(speech && !gap && !upper(s))) type = "scene";
    else if(r.right) type = "transition";
    else if(useInd){
      if(open) type = "parenthetical";
      else if(isName(s) && next && !next.gap && r.ind - next.ind >= 3) type = "character";
      else if(spaced && speech && !gap && rel < 6) type = isParen(s) ? "parenthetical" : "dialogue";   // a page that lost its margin
      else if(rel >= 30) type = upper(s) ? "transition" : "dialogue";
      else if(rel >= 17) type = isParen(s) ? "parenthetical" : isName(s) || upper(s) ? "character" : "dialogue";
      else if(rel >= 6) type = isParen(s) ? "parenthetical" : "dialogue";
      else type = isTransition(s) ? "transition" : "action";
      if(isSpeech(type) && gap && !speech) type = "action";
    }else{
      const under = next && !next.gap && !isScene(next.s);   // a name always has its words right below it
      const nextFits = next && (!wrapped || next.s.length <= W.dialogue);
      if(isTransition(s)) type = "transition";
      else if(open) type = "parenthetical";
      else if(isParen(s) && speech && !gap && (/\)$/.test(s) || wrapped)) type = "parenthetical";
      else if(isName(s) && prev !== "character" && !open && (gap || !i || !spaced || prev === "scene") && under && nextFits) type = "character";
      else if((prev === "character" || prev === "parenthetical") && !gap) type = "dialogue";
      else if(prev === "dialogue" && !gap){
        if(!wrapped) type = spaced ? "dialogue" : "action";   // unspaced text has a line for each paragraph
        else if(above && !ended(above.s) && /^[\p{Ll}\d]/u.test(s) && full(above.end, s, "dialogue")) type = "dialogue";   // the middle of a sentence
        else if(s.length > W.dialogue) type = "action";
        else if(!above || !last) type = "dialogue";
        else if(!full(above.end, s, "dialogue")) type = spaced ? "dialogue" : "action";
        else type = !spaced && ended(above.s) && (narrates(s) || opensOnName(s) || someoneActs(s) || (next && next.s.length > W.dialogue && full(s, next.s, "action"))) ? "action" : "dialogue";
      }else type = "action";
    }
    if(!r.hint && !r.title && wrapped && last && last.type === type && !gap && !join){
      if(type === "action" || type === "dialogue") join = full(above.end, s, type) || (above.s.length > 24 && !ended(above.s) && /^\p{Ll}/u.test(s));
      else if(type === "parenthetical") join = open;
    }
    if(!join && wrapped && type === "action" && last && last.type === "scene" && !gap && !spaced && upper(s) && above.s.length > 40 && full(above.s, s, "scene")) { type = "scene"; join = true; }
    if(join){ const glue = /[^\s\-–—][\-–—]$/.test(last.s) || (/--$/.test(last.s) && /^\p{Ll}/u.test(s)) ? "" : " "; last.runs = joinRuns(joinRuns(last.runs, glue ? [Object.assign({}, last.runs[last.runs.length - 1], { t: glue })] : []), r.runs); last.s += glue + s; }
    else els.push({ type, runs: r.runs, s, gap: r.gap });
    prev = type;
  });
  // Lines, with one blank line between blocks (or the writer's own spacing when it came along)
  const out = [], blank = () => out.push({ type: "action", runs: [run("")] });
  const plainList = !hinted && !useInd && !spaced && !els.some((e) => e.type !== "action") && els.length === rows.length;
  els.forEach((e, i) => {
    if(i){
      const p = els[i - 1], within = isSpeech(e.type) && (p.type === "character" || isSpeech(p.type));
      if(how.spaced || (spaced && !wrapped)){ let g = within ? Math.min(e.gap || 0, 1) : Math.max(e.gap || 0, e.type === "action" && p.type === "action" ? 0 : 1); if(e.type === "scene") g = 1; while(g-- > 0) blank(); }
      else if(!within && !plainList && !(how.tight && !e.gap && e.type === "action" && p.type === "action")) blank();
    }
    if(e.type === "dual"){ const side = (d) => ({ characterRuns: [run(d.c)], dialogueRuns: [run(d.d)] }); out.push({ type: "dual", dual: { left: side(e.dual.left), right: side(e.dual.right) }, runs: [run("")] }); }
    else out.push({ type: e.type, runs: CAPS[e.type] ? e.runs.map((r) => Object.assign({}, r, { c: false })).reduce((a, r) => (addRun(a, r), a), []) : e.runs });
  });
  if(out[0].type === "dual") out.unshift({ type: "action", runs: [run("")] });
  if(out[out.length - 1].type === "dual") blank();
  return out;
}

// Chrome's PDF viewer throws away a hyphen that ends a printed line, and the line break with it:
// "I was going to-" above MAGGIE arrives as "I was going toMAGGIE", and "wood-fired" can arrive as "woodfired".
// Both leave a mark: a capital inside a word, or a line longer than the column. known(word) is the spelling list.
const OWN_CAPITALS = /^(Mc|Mac|O['’]|De|La|Le|Van|Di|Du)\p{Lu}|^(YouTube|FaceTime|PlayStation|LinkedIn|GoPro|WhatsApp|TikTok|PowerPoint|SnapChat|AirPods?|FedEx|MasterCard|PayPal|WiFi|DoorDash|JetSki|StarCraft|BluRay)$/u;
function hyphens(rows, known){
  const kept = rows.filter((r) => /\p{L}-$/u.test(textOf(r.runs))).length > 1;   // this copy kept its hyphens
  const word = (w) => w.length > 1 && known(w), out = [];
  const split = (r, at) => { const len = textOf(r.runs).length, a = cutRuns(r.runs, 0, at); addRun(a, Object.assign({}, a[a.length - 1], { t: "-" })); return [Object.assign({}, r, { runs: a }), Object.assign({}, r, { runs: cutRuns(r.runs, at, len), gap: 0 })]; };
  const glued = (s) => {
    for(const m of s.matchAll(/[\p{L}'’]+/gu)){
      const c = m[0].match(/^(.*?\p{Ll})(\p{Lu}.*)$/u); if(!c || OWN_CAPITALS.test(m[0])) continue;
      const rest = s.slice(m.index + c[1].length);
      if(word(c[1]) && (isName(rest) || isScene(rest) || isTransition(rest) || word(c[2]) || /^[IA]$|['’]/.test(c[2]))) return m.index + c[1].length;
    }
    return 0;
  };
  // Where a line that is too long for its column was joined: the word that crosses the edge, cut into two real words
  const joined = (s, W, sure) => {
    for(const m of s.matchAll(/[\p{L}\p{N}'’]+/gu)){
      if(m.index > W - 3 || m.index + m[0].length + 1 <= W) continue;
      let best = 0, score = 0;
      if(sure || !known(m[0])) for(let k = 2; k <= m[0].length - 2 && m.index + k < W; k++){ const v = Math.min(k, m[0].length - k); if(v > score && word(m[0].slice(0, k)) && word(m[0].slice(k))){ best = k; score = v; } }
      return { at: best ? m.index + best : 0, tail: s.length - m.index };
    }
    return null;
  };
  const queue = rows.slice(); let speech = false;
  while(queue.length){
    const r = queue.shift(), s = textOf(r.runs), last = out[out.length - 1], above = last ? textOf(last.runs).slice(last.tail ? -last.tail : 0) : "";
    const g = glued(s); if(g){ queue.unshift(...split(r, g)); continue; }
    const under = !!last && isName(above) && !isScene(s);
    speech = under || r.keep || (speech && !isScene(s) && !isName(s) && (/^\(/.test(above) || /^\(/.test(s) || above.length <= 36 && above.length + 1 + s.match(/^\S*/)[0].length > 35));
    const j = !kept && speech && s.length > 35 && s.length <= 71 ? joined(s, 35, under || (!ended(above) && /^\p{Ll}/u.test(s))) : null;
    const k = (j && j.at) ? j : !kept && s.length > 62 ? joined(s, 61, true) : null;
    if(k && k.at){ queue.unshift(...split(r, k.at)); out.push(queue.shift()); continue; }
    if(k) r.tail = k.tail;
    out.push(r);
  }
  return out;
}

// Page numbers, running headers, (MORE), NAME (CONT'D) and CONTINUED, which a PDF prints but nobody wrote.
// The same words can be part of the script ("3." in a countdown, "Day 2." in an outline), so a line is only left
// out when what is around it shows a printed page; anything doubtful stays. printed: sentences run over the lines.
const PAGE = 15;   // the fewest lines there can be from one page number to the next
function furniture(rows, printed){
  const S = rows.map((r) => textOf(r.runs)), out = [], drop = new Set(), page = new Set();
  const mark = (i) => { const m = (S[i] || "").match(/^(|\S.*?\s)(\d{1,3})\.$/); return m && { lead: m[1], n: Number(m[2]) }; };
  const scene = (i) => isScene((S[i] || "").replace(/^\d{1,4}[A-Z]?\.?\s+/, ""));
  const cont = (i) => /^(\(CONTINUED\)|CONTINUED:(\s*\(\d+\))?)$/.test(S[i] || "");
  const at = []; let line = 0; rows.forEach((r, i) => { line += (r.gap || 0) + 1; at[i] = line; });
  // (MORE), the page turn, then the same speaker again
  let cue = "";
  S.forEach((s, i) => {
    if(/^\(MORE\)$/i.test(s) && cue){
      let j = i + 1; while(j < S.length && j < i + 5 && (mark(j) || cont(j))) j++;
      if(j < S.length && isName(S[j]) && nameOf(S[j]) === cue && (/\(CONT['’]?D\)/i.test(S[j]) || j > i + 1)){
        for(let k = i; k <= j; k++){ drop.add(k); if(k > i && k < j) page.add(k); }
        rows[j + 1] && (rows[j + 1] = Object.assign({}, rows[j + 1], { keep: true, gap: 0 }));
      }
    }
    if(isName(s)) cue = nameOf(s);
  });
  // Numbers that count up a page apart, alone or after the same heading; never the words of a speech
  if(printed){
    const leads = new Map(); S.forEach((s, i) => { const m = mark(i); if(m) leads.set(m.lead, (leads.get(m.lead) || []).concat({ i, n: m.n })); });
    for(const [lead, all] of leads){
      const ends = (i) => i > 0 && !ended(S[i - 1]) && !/^\p{Ll}/u.test(S[i + 1] || "") && !cont(i - 1) && !scene(i - 1);   // "... the year was / 42."
      const free = all.filter((m) => page.has(m.i) || (!(m.i && !(rows[m.i].gap) && isName(S[m.i - 1]) && !scene(m.i - 1)) && !/^\(.*\)$/.test(cont(m.i - 1) ? "" : S[m.i - 1] || "")));
      if(lead ? free.length < 2 : free.length === 1 && !page.has(free[0].i) && ends(free[0].i)) continue;
      if(free.length && free.every((m, k) => !k || (m.n > free[k - 1].n && at[m.i] - at[free[k - 1].i] >= PAGE * (m.n - free[k - 1].n)))) for(const m of free){ drop.add(m.i); page.add(m.i); }
    }
  }
  for(const i of Array.from(page)) for(const d of [-1, 1]) for(let k = i + d; cont(k); k += d) drop.add(k);
  let turned = false;
  rows.forEach((r, i) => {
    if(drop.has(i)){ turned = true; return; }
    const row = Object.assign({}, r);
    if(turned && !row.keep && !(row.gap && out.length && ended(textOf(out[out.length - 1].runs)))) row.gap = 0;
    turned = false; out.push(row);
  });
  return out;
}

// ---------- Plain text ----------
function fromPlain(text, prev, known){
  // Chrome's PDF viewer swaps a hyphen at the end of a printed line for U+FFFE and drops the line break
  let t = tidy(String(text || "").replace(/\r\n?/g, "\n").replace(/[\uFFFE\u0002]\s*/g, "-\n").replace(/[\u2028\u2029\v\f]/g, "\n"));
  if(!/\n/.test(t.trim()) && t.length >= 140) t = unflatten(t);
  const lines = t.split("\n").map((l) => l.replace(/\t/g, "     ").trimEnd());
  if(lines.filter((l) => l).length === 1){ const l = lines.find((x) => x.trim()); return { lines: build([{ runs: [run(l)], ind: 0, gap: 0 }], { prev }), raw: [run(lines.length === 1 ? t.replace(/\t/g, " ") : l)] }; }
  let gap = 0; const rows = [];
  for(const l of lines){ if(!l.trim()){ gap++; continue; } rows.push({ runs: [run(l.trim())], ind: l.length - l.trimStart().length, gap: rows.length ? gap : 0 }); gap = 0; }
  // A page copied with its double line gap above each scene still means one blank line
  return { lines: build(rows, { wrapped: true, prev, known }) };
}
// A whole page that arrived as one line: put breaks back before headings and transitions
function unflatten(t){
  if(!/\s(INT|EXT|EST|INT\.?\/EXT)\.\s/.test(t) && !/\s[A-Z ]{3,30}TO:\s/.test(t)) return t;
  return t.replace(/\s+(?=(?:INT\.?\/EXT|INT|EXT|EST|I\/E)\.\s+[A-Z])/g, "\n").replace(/\s+(?=(?:SMASH |MATCH |JUMP )?(?:CUT|DISSOLVE|WIPE|FADE) TO:)/g, "\n").replace(/(TO:)\s+/g, "$1\n");
}

// ---------- Element names from Final Draft, Word styles and other script apps ----------
const HINTS = { sceneheading: "scene", slugline: "scene", slug: "scene", scene: "scene", action: "action", description: "action", general: "action", character: "character", charactername: "character", dialogue: "dialogue", dialog: "dialogue", parenthetical: "parenthetical", paren: "parenthetical", wryly: "parenthetical", transition: "transition", shot: "shot" };
const hintOf = (name) => HINTS[String(name || "").toLowerCase().replace(/[^a-z]/g, "")] || "";

// ---------- HTML ----------
const inches = (v) => { const m = String(v || "").match(/(-?[\d.]+)\s*(in|cm|mm|pt|px|pc|em|rem)?/); if(!m) return 0; const u = { in: 1, cm: 1 / 2.54, mm: 1 / 25.4, pt: 1 / 72, px: 1 / 96, pc: 1 / 6, em: 1 / 6, rem: 1 / 6 }[m[2]]; return parseFloat(m[1]) * (u || 1 / 96) || 0; };
const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TABLE|TBODY|THEAD|TR|TD|TH|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ADDRESS|DL|DT|DD|HR|CENTER)$/;
function fromHTML(html, prev){
  const doc = new DOMParser().parseFromString(html, "text/html"), rules = [];
  for(const st of doc.querySelectorAll("style")) try{ const sh = new CSSStyleSheet(); sh.replaceSync(st.textContent.replace(/<!--|-->/g, "")); for(const r of sh.cssRules) if(r.selectorText) rules.push(r); }catch(_e){}
  const seen = new Map(), prop = (el, name) => {
    let m = seen.get(el); if(!m) seen.set(el, m = {});
    if(name in m) return m[name];
    let v = el.style ? el.style.getPropertyValue(name) : "";
    if(!v) for(const r of rules) try{ if(el.matches(r.selectorText)) v = r.style.getPropertyValue(name) || v; }catch(_e){}
    return m[name] = v;
  };
  const near = (el, name) => { for(let e = el; e && e.nodeType === 1; e = e.parentElement){ const v = prop(e, name); if(v && v !== "inherit") return v; } return ""; };
  const fmt = (el) => {
    const f = {}; let b = null, i = null;
    for(let e = el; e && e.nodeType === 1; e = e.parentElement){
      const w = prop(e, "font-weight"), st = prop(e, "font-style"), d = prop(e, "text-decoration") + " " + prop(e, "text-decoration-line"), tag = e.tagName;
      if(b === null) b = w ? /bold|[6-9]00/.test(w) : /^(B|STRONG|H[1-6]|TH)$/.test(tag) ? true : null;
      if(i === null) i = st ? /italic|oblique/.test(st) : /^(I|EM|CITE)$/.test(tag) ? true : null;
      if(tag === "U" || tag === "INS" || /underline/.test(d)) f.u = true;
      if(/^(S|STRIKE|DEL)$/.test(tag) || /line-through/.test(d)) f.s = true;
      if(e.dataset && e.dataset.caps === "1") f.c = true;
    }
    if(/uppercase/.test(near(el, "text-transform"))) f.c = true;
    f.b = !!b; f.i = !!i; return f;
  };
  const rows = []; let cur = null, gap = 0, after = 0, margins = false;
  const open = (el) => {
    let left = 0, hint = "", align = near(el, "text-align"), top = 0;
    for(let e = el; e && e.nodeType === 1; e = e.parentElement){
      left += (inches(prop(e, "margin-left")) || 0) + (inches(prop(e, "padding-left")) || 0);
      if(!hint) hint = (e.dataset && TYPES.includes(e.dataset.type) && e.dataset.type !== "dual" && e.dataset.type) || hintOf(e.getAttribute("class")) || (e.getAttribute("class") || "").split(/\s+/).map(hintOf).find(Boolean) || "";
    }
    left += Math.max(0, inches(prop(el, "text-indent")));
    top = inches(prop(el, "margin-top"));
    cur = { runs: [], left, hint, right: /right|end/.test(align || (el.getAttribute && el.getAttribute("align")) || ""), top, el, br: false };
  };
  const close = (br) => {
    if(!cur) return;
    const c = cur; cur = null;
    const text = textOf(c.runs);
    if(!text.trim()){ if(c.any || br) gap++; if(br) open(c.el); return; }
    const lead = text.length - text.trimStart().length;
    const space = Math.max(c.top, after) >= 0.06; if(space) margins = true;
    rows.push({ runs: c.runs, ind: c.left * 10 + (lead > 2 ? lead : 0), hint: c.hint, right: c.right, gap: rows.length ? Math.max(gap, space && !c.soft ? 1 : 0) : 0 });
    gap = 0; after = br ? 0 : inches(prop(c.el, "margin-bottom"));
    if(br){ open(c.el); cur.soft = true; cur.top = 0; }
  };
  (function walk(node){
    for(const c of Array.from(node.childNodes)){
      if(c.nodeType === 3){
        const pre = /pre/.test(near(c.parentElement, "white-space")) || !!c.parentElement.closest("pre");
        const host = () => { let e = c.parentElement; while(e && !BLOCK.test(e.tagName) && e !== doc.body) e = e.parentElement; return e || doc.body; };
        const parts = pre ? c.data.replace(/\r\n?/g, "\n").split("\n") : [c.data.replace(/[ \t\r\n]+/g, " ")];
        parts.forEach((p, i) => {
          if(i){ if(!cur) open(host()); close(true); }
          if(!p) return;
          if(!cur){ if(!pre && p === " ") return; open(host()); }
          const had = textOf(cur.runs); if(!pre && /^ /.test(p) && (/ $/.test(had) && !/\u00A0$/.test(cur.end || "") || !had)) p = p.slice(1);
          if(!p) return;
          cur.any = true; cur.end = p; addRun(cur.runs, run(tidy(p).replace(/\t/g, "     "), fmt(c.parentElement)));
        });
        continue;
      }
      if(c.nodeType !== 1 || /^(STYLE|SCRIPT|TITLE|META|LINK|HEAD|TEMPLATE)$/.test(c.tagName) || /none/.test(prop(c, "display"))) continue;
      if(c.tagName === "BR"){ if(!cur){ let e = c.parentElement; while(e && !BLOCK.test(e.tagName) && e !== doc.body) e = e.parentElement; open(e || doc.body); } cur.any = true; const alone = BLOCK.test(c.parentElement.tagName) && c.parentElement.textContent.trim() === "" && c.parentElement.querySelectorAll("br").length === 1; if(alone){ close(false); }else{ const last = !textOf(cur.runs).trim(); if(last) gap++; close(true); if(last) gap--; } continue; }
      const block = BLOCK.test(c.tagName);
      if(block){ close(false); }
      if(block && /^(P|LI|H[1-6]|DIV|DT|DD|TD|TH)$/.test(c.tagName) && !c.childNodes.length) gap++;
      walk(c);
      if(block) close(false);
    }
  })(doc.body);
  close(false);
  return pack(rows, margins, prev);
}
function pack(rows, margins, prev){
  const hints = rows.filter((r) => r.hint && r.hint !== "action").length, spread = rows.length ? Math.max(...rows.map((r) => r.ind)) - Math.min(...rows.map((r) => r.ind)) : 0;
  const strong = hints > 0 || spread >= 6 || margins;
  if(!hints) rows.forEach((r) => { r.hint = ""; });   // everything called "Action" or "General" says nothing
  if(rows.length === 1) return { lines: build(rows, { prev }), raw: rows[0].runs, strong };
  // Lines with no spacing, indents or names at all are printed lines, as a PDF reader copies them
  return { lines: build(rows, { wrapped: !strong, prev, spaced: margins, tight: true }), strong, rows };
}

// ---------- RTF (Final Draft on Windows puts the element names and indents here) ----------
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const RTF_WORDS = { lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", emdash: "—", endash: "–", bullet: "•", tab: "\t", emspace: " ", enspace: " ", qmspace: " " };
function fromRTF(src, prev){
  const SKIP = /^(fonttbl|colortbl|info|pict|header[lrf]?|footer[lrf]?|footnote|generator|object|listtable|listoverridetable|rsidtbl|themedata|datastore|latentstyles|xmlnstbl|fldinst|bkmkstart|bkmkend|pgdsctbl|filetbl|revtbl)$/;
  const PARD = { li: 0, fi: 0, ri: 0, sb: 0, sa: 0, right: false, style: null };
  let st = Object.assign({ skip: false, sheet: false, uc: 1, f: {} }, PARD), stack = [], drop = 0, runs = [], any = false;
  const styles = {}, rows = []; let name = "", after = 0, gap = 0, margins = false, m;
  const put = (t) => { if(drop > 0){ drop--; return; } if(st.skip) return; if(st.sheet){ name += t; return; } any = true; addRun(runs, run(tidy(t).replace(/\t/g, "     "), st.f)); };
  const endPara = (soft) => {
    const text = textOf(runs), lead = text.length - text.trimStart().length;
    if(!text.trim()) gap++;
    else{ const space = !soft && (st.sb >= 90 || after >= 90); if(space) margins = true;
      rows.push({ runs, ind: (st.li + Math.max(0, st.fi)) / 144 + (lead > 2 ? lead : 0), hint: hintOf(styles[st.style]), right: st.right, gap: rows.length ? Math.max(gap, space ? 1 : 0) : 0 }); gap = 0; after = st.sa; }
    runs = []; any = false;
  };
  const re = /\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|([^\\{}]+)/g;
  while((m = re.exec(src))){
    if(m[5] === "{"){ stack.push(Object.assign({}, st, { f: Object.assign({}, st.f) })); continue; }
    if(m[5] === "}"){ if(st.sheet && name){ if(!st.skip) styles[st.style == null ? 0 : st.style] = name.replace(/;.*$/, "").trim(); name = ""; } st = stack.pop() || st; drop = 0; continue; }
    if(m[6] != null){ let t = m[6].replace(/[\r\n]+/g, ""); while(drop > 0 && t){ t = t.slice(1); drop--; } if(t) put(t); continue; }
    if(m[3]){ const c = parseInt(m[3], 16); put(c >= 128 && c < 160 ? CP1252[c - 128] : String.fromCharCode(c)); continue; }
    if(m[4]){ const c = m[4]; if(c === "*") st.skip = true; else if(c === "~") put(" "); else if(c === "_") put("-"); else if(/[\\{}]/.test(c)) put(c); else if(c === "\n" || c === "\r") endPara(); continue; }
    const w = m[1], v = m[2] == null ? null : Number(m[2]), on = v !== 0;
    if(w === "stylesheet"){ st.sheet = true; continue; }
    if(SKIP.test(w)){ st.skip = true; continue; }
    if(w === "u"){ drop = 0; put(String.fromCharCode(v < 0 ? v + 65536 : v)); drop = st.uc; continue; }
    if(w === "uc") st.uc = v || 0;
    else if(w === "bin"){ re.lastIndex += v || 0; }
    else if(w === "s") st.style = v;
    else if(st.sheet || st.skip) continue;
    else if(w === "pard") Object.assign(st, PARD);
    else if(w === "par" || w === "sect" || w === "row") endPara();
    else if(w === "line") endPara(true);
    else if(w === "plain") st.f = {};
    else if(w === "b" || w === "i") st.f[w] = on;
    else if(w === "strike") st.f.s = on;
    else if(w === "caps") st.f.c = on;
    else if(w === "ulnone") st.f.u = false;
    else if(/^ul(d|db|w|dash)?$/.test(w)) st.f.u = on;
    else if(w === "li" || w === "fi" || w === "ri" || w === "sb" || w === "sa") st[w] = v || 0;
    else if(w === "lin") st.li = v || 0;
    else if(w === "qr") st.right = true;
    else if(w === "ql" || w === "qc" || w === "qj") st.right = false;
    else if(RTF_WORDS[w]) put(RTF_WORDS[w]);
  }
  if(textOf(runs).trim()) endPara();
  if(!rows.length) return null;
  return pack(rows, margins, prev);
}

// ---------- Camp's own copies ----------
// The lines travel inside the copied HTML, so another tab or another script gets them unchanged.
const MARK = "data-camp-script";
const pack64 = (o) => { const b = new TextEncoder().encode(JSON.stringify(o)); let s = ""; for(let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); };
const unpack64 = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
const cleanRuns = (runs) => { const out = []; for(const r of Array.isArray(runs) ? runs : []) if(r && typeof r.t === "string"){ const x = run(r.t.replace(/[\r\n]+/g, " "), r); if(typeof r.n === "string" && r.n) x.n = r.n; addRun(out, x); } return out.length ? out : [run("")]; };
function fromCamp(html){
  const m = String(html || "").match(new RegExp(MARK + '="([A-Za-z0-9+/=]+)"')); if(!m) return null;
  try{
    const o = unpack64(m[1]); if(!o || o.v !== 1 || !Array.isArray(o.lines) || !o.lines.length) return null;
    const lines = o.lines.map((l) => {
      const type = TYPES.includes(l && l.type) ? l.type : "action";
      if(type !== "dual") return { type, runs: cleanRuns(l.runs) };
      const side = (d) => ({ characterRuns: cleanRuns(d && d.characterRuns), dialogueRuns: cleanRuns(d && d.dialogueRuns) });
      return { type, dual: { left: side(l.dual && l.dual.left), right: side(l.dual && l.dual.right) }, runs: [run("")] };
    });
    return { lines, exact: true, startPart: !!o.startPart, endPart: !!o.endPart, doc: String(o.doc || "") };
  }catch(_e){ return null; }
}
const shown = (r, type) => r.c || CAPS[type] ? r.t.toUpperCase() : r.t;
// What to put on the clipboard for these lines: { html, text }
function toClipboard(o){
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const LEFT = { character: 2, dialogue: 1, parenthetical: 1.5 }, RIGHT = { dialogue: 1.45, parenthetical: 1.95 };
  const row = (type, runs) => ({ type, text: runs.map((r) => shown(r, type)).join(""), html: runs.map((r) => { let h = esc(shown(r, type)); for(const [k, t] of [["b", "b"], ["i", "i"], ["u", "u"], ["s", "s"]]) if(r[k]) h = `<${t}>${h}</${t}>`; return h; }).join("") });
  const rows = [];
  for(const l of o.lines) if(l.type === "dual") for(const d of [l.dual.left, l.dual.right]){ rows.push(row("character", d.characterRuns), row("dialogue", d.dialogueRuns), row("action", [run("")])); } else rows.push(row(l.type, l.runs));
  const p = rows.map((r) => `<p style="margin:0 ${RIGHT[r.type] || 0}in 0 ${LEFT[r.type] || 0}in;${r.type === "transition" ? "text-align:right;" : ""}font-family:'Courier Prime','Courier New',Courier,monospace;font-size:12pt;white-space:pre-wrap">${r.html || "<br>"}</p>`);
  const data = pack64({ v: 1, doc: o.doc || "", startPart: !!o.startPart, endPart: !!o.endPart, lines: o.lines });
  return { html: rows.length === 1 && o.startPart ? `<span ${MARK}="${data}">${rows[0].html}</span>` : `<div ${MARK}="${data}">${p.join("")}</div>`, text: rows.map((r) => r.text).join("\n") };
}

// ---------- The clipboard as a whole ----------
// got: { html, rtf, plain }; prev: the element the caret is under, for a speech pasted below a name
// known(word) says whether a word is in the spelling list, once that has loaded
function read(got, prev, known){
  const camp = fromCamp(got.html); if(camp) return camp;
  const attempt = (f) => { try{ const r = f(); return r && r.lines.length ? r : null; }catch(_e){ return null; } };
  const html = got.html && got.html !== got.plain && /<(p|div|li|br|b|strong|i|em|u|s|strike|span|h[1-6]|table|pre)\b/i.test(got.html) ? attempt(() => fromHTML(got.html, prev)) : null;
  if(html && html.strong) return html;
  const rtf = got.rtf ? attempt(() => fromRTF(got.rtf, prev)) : null;
  if(rtf && rtf.strong) return rtf;
  const plain = got.plain ? attempt(() => fromPlain(got.plain, prev, known)) : null;
  if((html || rtf) && plain && /\n[ \t]{6,}\S/.test(got.plain)) return plain;   // only the plain copy kept the columns
  return html || rtf || plain || { lines: [] };
}

const api = { read, fromPlain, fromRTF, fromCamp, toClipboard, isScene, isName, isTransition };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampPaste = api;
})(typeof window !== "undefined" ? window : this);
