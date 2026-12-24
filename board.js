/* board.js — the logic behind the hub's Board tab (casting and location options as photo cards).
   Pure functions, no DOM: the same code runs in the browser (window.CampBoard) and in the tests (node).

   The data is whatever the script's Production Docs Sheet holds (read by Code.gs "boarddata"):
     { cast:[{ name, type, candidates:[{ key, n, row, actor, photo, phone, email, status, notes }] }],
       locations:[{ name, type, candidates:[{ key, n, row, address, photo, phone, email, status, notes }] }],
       statuses:{ cast:[...], loc:[...] } }
   A candidate also carries what the Board keeps in the Sheet's "Board Details" tab: showreel, audition, photos[], fav, order;
   a group carries its brief.
   A group that isn't one of the script's says so: own (someone added it on the Board) or gone (the script had it once; it is
   kept because it still holds options, until they are moved or deleted). data.groupOps is set when the Google script can add,
   keep, move and remove those (Code.gs v44 and later); without it the Board is exactly what it was.
   Nothing is stored here: the Sheet is the one source of truth. */
(function (root) {
"use strict";

// The status that settles a role / location, and the order statuses are listed in
const DONE = { cast: "Cast", loc: "Confirmed" };
const PASSED = "Passed";
const KINDS = { cast: { list: "cast", field: "actor", noun: "role", nouns: "roles", done: "cast" }, loc: { list: "locations", field: "address", noun: "location", nouns: "locations", done: "confirmed" } };

const clean = (s) => String(s == null ? "" : s).replace(/[​﻿ ]/g, " ").replace(/\s+/g, " ").trim();

// ---------- links (every link that reaches the page goes through safeUrl) ----------
// Only web links are ever used as a link target: "javascript:", "data:", "mailto:" and the like come back empty.
function safeUrl(u){
  u = clean(u); if(!u || /\s/.test(u)) return "";
  if(!/^https?:\/\//i.test(u)){
    if(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(u)) return "";                  // some other scheme
    if(!/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(u)) return "";
    u = "https://" + u;                                                   // "imdb.com/name/nm1" pasted without https
  }
  try{ const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && /\.[a-z]{2,}$/i.test(x.hostname) ? x.href : ""; }catch(_e){ return ""; }
}
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); }catch(_e){ return ""; } }
function driveId(u){
  const m = /drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=|uc\?(?:[^#]*&)?id=|thumbnail\?(?:[^#]*&)?id=)([A-Za-z0-9_-]{10,})/i.exec(u)
    || /drive\.google\.com\/file\/u\/\d+\/d\/([A-Za-z0-9_-]{10,})/i.exec(u);
  return m ? m[1] : "";
}
const IMG_EXT = /\.(jpe?g|png|webp|gif|avif)$/i;
// A link the page can show as a picture, or "" when it can't (a Google Photos page, a folder, a website).
// Drive files show through Drive's thumbnail address; the file needs "anyone with the link" to display.
function photoSrc(u){
  u = safeUrl(u); if(!u) return "";
  const id = driveId(u); if(id) return "https://drive.google.com/thumbnail?id=" + id + "&sz=w900";
  const x = new URL(u), h = x.hostname.replace(/^www\./, "").toLowerCase();
  if(/(^|\.)googleusercontent\.com$/.test(h)) return u;
  if(!IMG_EXT.test(x.pathname)) return "";
  if(h === "dropbox.com"){ x.searchParams.delete("dl"); x.searchParams.set("raw", "1"); return x.href; }
  return u;
}
// A video link as the address its player can be embedded from, or "" for any other link.
// YouTube, Vimeo, Loom, Streamable, Dailymotion, Instagram reels/posts and TikTok always; a Google Drive file only
// when opts.drive is set (a showreel or audition tape), since a Drive link in the notes is as likely a photo or a PDF.
function embedUrl(u, opts){
  u = safeUrl(u); if(!u) return "";
  let x; try{ x = new URL(u); }catch(e){ return ""; }
  const h = x.hostname.replace(/^(www|m)\./i, "").toLowerCase(), p = x.pathname; let id = "", m;
  const ok = (v, re) => re.test(v) ? v : "";
  if(opts && opts.drive){ const d = driveId(u); if(d) return "https://drive.google.com/file/d/" + d + "/preview"; }
  if(h === "loom.com" && (m = p.match(/^\/(?:share|embed)\/([0-9a-f]{20,40})/i))) return "https://www.loom.com/embed/" + m[1];
  if(h === "streamable.com" && (m = p.match(/^\/(?:e\/|o\/)?([a-z0-9]{4,12})\/?$/i))) return "https://streamable.com/e/" + m[1];
  if(h === "dai.ly" && (m = p.match(/^\/([a-z0-9]{5,12})\/?$/i))) return "https://www.dailymotion.com/embed/video/" + m[1];
  if(h === "dailymotion.com" && (m = p.match(/^\/(?:embed\/)?video\/([a-z0-9]{5,12})/i))) return "https://www.dailymotion.com/embed/video/" + m[1];
  if(h === "instagram.com" && (m = p.match(/^\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]{5,20})/))) return "https://www.instagram.com/" + (m[1] === "reels" ? "reel" : m[1]) + "/" + m[2] + "/embed";
  if(h === "tiktok.com" && (m = p.match(/^\/@[\w.-]+\/video\/(\d{8,25})/))) return "https://www.tiktok.com/embed/v2/" + ok(m[1], /^\d+$/);
  if(h === "youtu.be") id = p.slice(1).split("/")[0];
  else if(h === "youtube.com" || h === "youtube-nocookie.com"){
    if(p === "/watch") id = x.searchParams.get("v") || "";
    else if((m = p.match(/^\/(?:embed|shorts|live|v)\/([^/?]+)/))) id = m[1];
  }
  if(id) return /^[\w-]{6,20}$/.test(id) ? "https://www.youtube-nocookie.com/embed/" + id : "";
  if(h === "vimeo.com" || h === "player.vimeo.com"){
    m = p.match(/^\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{8,}))?\/?$/i);
    if(m) return "https://player.vimeo.com/video/" + m[1] + (m[2] ? "?h=" + m[2] : "");
  }
  return "";
}
// The embed address with the player trimmed down: the title, sound and quality controls stay, the extras (suggestions, branding, share, like, fullscreen) go.
function playerUrl(u, opts){
  const e = embedUrl(u, opts); if(!e) return "";
  if(!/youtube|vimeo/.test(e)) return e;
  const q = /youtube/.test(e) ? "rel=0&modestbranding=1&iv_load_policy=3&fs=0&playsinline=1&cc_load_policy=0" : "title=1&byline=0&portrait=0&badge=0&like=0&watchlater=0&share=0&dnt=1";
  return e + (e.indexOf("?") < 0 ? "?" : "&") + q;
}
function mapUrl(address){ address = clean(address); return address ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address) : ""; }
function telUrl(phone){ phone = clean(phone); const d = phone.replace(/[^\d+]/g, ""); return d.replace(/\D/g, "").length >= 6 ? "tel:" + d : ""; }
function mailUrl(email){ email = clean(email); return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email) ? "mailto:" + email : ""; }

// Links typed into the notes become buttons ("Showreel https://youtu.be/…"); the rest stays as text.
// A word just before the link ("Showreel", "IMDb", "Audition") names the button; otherwise the site does.
const WORDS = { showreel: "Showreel", reel: "Showreel", audition: "Audition", tape: "Audition", "self-tape": "Audition", selftape: "Audition", imdb: "IMDb", website: "Website", portfolio: "Portfolio",
  spotlight: "Spotlight", listing: "Listing", map: "Map", photo: "Photo", photos: "Photos", instagram: "Instagram", insta: "Instagram", drive: "Drive", youtube: "YouTube", vimeo: "Vimeo" };
const URL_RE = new RegExp("(?:\\b(showreel|reel|audition|self[- ]?tape|tape|imdb|website|portfolio|spotlight|listing|map|photos?|instagram|insta|drive|youtube|vimeo)\\b[\\s:\u2013\u2014-]*)?((?:https?:\\/\\/|www\\.|(?:imdb\\.com|youtu\\.be|youtube\\.com|vimeo\\.com|instagram\\.com)\\/)[^\\s<>\"')\\]]+)", "gi");
function siteLabel(u){
  const h = hostOf(u);
  if(/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return "YouTube";
  if(/(^|\.)vimeo\.com$/.test(h)) return "Vimeo";
  if(/(^|\.)imdb\.com$/.test(h)) return "IMDb";
  if(/(^|\.)instagram\.com$/.test(h)) return "Instagram";
  if(/(^|\.)loom\.com$/.test(h)) return "Loom";
  if(/(^|\.)tiktok\.com$/.test(h)) return "TikTok";
  if(/(^|\.)streamable\.com$/.test(h)) return "Streamable";
  if(/(^|\.)(dailymotion\.com|dai\.ly)$/.test(h)) return "Dailymotion";
  if(/(^|\.)(drive\.google\.com|docs\.google\.com)$/.test(h)) return "Drive";
  if(/(^|\.)(photos\.app\.goo\.gl|photos\.google\.com)$/.test(h)) return "Photos";
  if(/(^|\.)(maps\.app\.goo\.gl|google\.[a-z.]+)$/.test(h) && /maps/.test(u)) return "Map";
  const venue = /(?:^|\.)(airbnb|peerspace|giggster)\./.exec(h);
  if(venue) return venue[1].replace(/^./, (c) => c.toUpperCase());
  return h || "Link";
}
// ---------- tags and websites (kept inside the notes, so the Sheet needs no new columns) ----------
// "#agent #freelance" on its own line is a row of tags; a "Website https://…" line is a website. Both are lifted out of the
// notes for display and written back at the end of the notes when saved. Anyone reading the Sheet sees them as plain text.
const TAG_PRESETS = { cast: ["Agent", "Freelance", "Union", "Under 18", "Stunt trained"], loc: ["Owner", "Agent", "Permit needed", "Free"] };
const MAX_TAGS = 12;
function tagSlug(t){ return clean(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 25); }
function tagLabel(slug){ const t = String(slug || "").replace(/-/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); }
const TAG_LINE = /^[ \t]*(?:#[a-z][a-z0-9-]{0,24}[ \t]*)+$/i;
const SITE_LINE = /^[ \t]*website[ \t]*[:\-\u2013\u2014]?[ \t]*(\S+)[ \t]*$/i;
function parseNotes(notes){
  const tags = [], sites = [], keep = [];
  String(notes == null ? "" : notes).split(/\r?\n/).forEach((line) => {
    if(TAG_LINE.test(line)){ line.match(/#[a-z][a-z0-9-]{0,24}/gi).forEach((t) => { const l = tagLabel(tagSlug(t)); if(l && tags.indexOf(l) < 0) tags.push(l); }); return; }
    const m = SITE_LINE.exec(line), u = m && safeUrl(m[1].replace(/[.,;:!?]+$/, ""));
    if(u){ if(sites.indexOf(u) < 0) sites.push(u); return; }
    keep.push(line);
  });
  return { tags, sites, rest: keep.join("\n").replace(/^\s*\n+|\n+\s*$/g, "") };
}
// The notes as they are saved: the text, then the websites, then one line of tags
function joinNotes(rest, tags, sites){
  const out = [];
  const r = String(rest == null ? "" : rest).replace(/\s+$/, ""); if(r.trim()) out.push(r);
  (sites || []).forEach((u) => { const x = safeUrl(u); if(x) out.push("Website " + x); });
  const t = (tags || []).map(tagSlug).filter((x, i, a) => x && a.indexOf(x) === i).slice(0, MAX_TAGS);
  if(t.length) out.push(t.map((x) => "#" + x).join(" "));
  return out.join("\n");
}
function notesParts(notes){
  const links = [], seen = {};
  const pn = parseNotes(notes);
  const text = pn.rest.replace(URL_RE, (m, word, rawUrl) => {
    const raw = rawUrl.replace(/[.,;:!?]+$/, ""), url = safeUrl(raw);   // a comma or full stop after the link isn't part of it
    if(!url) return m;
    if(!seen[url]){ seen[url] = 1; links.push({ url, label: (word && WORDS[word.toLowerCase().replace(/[\s]+/g, "-")]) || siteLabel(url) }); }
    return " ";
  });
  const sites = pn.sites.map((url) => ({ url, label: pn.sites.length > 1 ? siteLabel(url) : "Website" }));
  sites.forEach((l) => { if(!seen[l.url]) seen[l.url] = 1; });
  return { text: clean(text).replace(/(?:\s*[,;])+(?=\s*(?:[,;.]|$))/g, "").replace(/\s+([.,;])/g, "$1").replace(/^[\s\-\u2013\u2014\u00b7:,;]+|[\s\-\u2013\u2014\u00b7:,;]+$/g, ""), links: sites.concat(links.filter((l) => !sites.some((x) => x.url === l.url))), tags: pn.tags, sites: pn.sites };
}

// ---------- turning the Sheet's rows into cards ----------
function isFilled(kind, c){ return !!(c && [c[KINDS[kind].field], c.photo, c.phone, c.email, c.status, c.notes].some((v) => clean(v))); }
// The status a new option starts with: "Considering" when the Sheet has it, else none
function startStatus(statuses){ const s = (statuses || []).find((x) => /^consider/i.test(String(x))); return s ? String(s) : ""; }
function statusList(data, kind){
  const s = data && data.statuses && data.statuses[kind]; if(Array.isArray(s) && s.length) return s.map(String);
  return kind === "cast" ? ["Passed", "Considering", "Callback", "Offered", "Cast"] : ["Passed", "Considering", "Scouted", "Confirmed"];
}
// ---------- photos: the first one is the display photo; the rest are kept in order ----------
const MAX_PHOTOS = 12;
function viewSrc(u, big){ const s = photoSrc(u); return s && big ? s.replace(/sz=w\d+/, "sz=w1600") : s; }
// The list as it is saved: the display photo goes in "photo", the others in "photos"
function photoFields(list){
  const l = (list || []).map(safeUrl).filter((u, i, a) => u && a.indexOf(u) === i).slice(0, MAX_PHOTOS);
  return { photo: l[0] || "", photos: l.slice(1) };
}
function addPhotos(list, urls){ const f = photoFields((list || []).concat(urls || [])); return f.photo ? [f.photo].concat(f.photos) : []; }
function makeDisplay(list, url){ const i = (list || []).indexOf(url); if(i <= 0) return (list || []).slice(); const a = list.slice(); a.splice(i, 1); return [url].concat(a); }
function removePhoto(list, url){ return (list || []).filter((u) => u !== url); }
function samePhotos(a, b){ return JSON.stringify(photoFields(a)) === JSON.stringify(photoFields(b)); }
// "Is this one an image file the browser can read?" (checked before it is resized and uploaded)
function imageOk(type, size){ return /^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(String(type || "")) && size > 0 && size <= 40 * 1024 * 1024; }

// Favourite cards from every visible group, in group order (they also stay in their own group)
function favoritesOf(groups){ const out = []; groups.forEach((g) => g.cards.forEach((c) => { if(c.fav) out.push(c); })); return out; }
// The keys of a group's cards after moving one: to a position before another card, or one step earlier / later
function reorder(keys, key, to){
  const a = keys.slice(), i = a.indexOf(key); if(i < 0) return a;
  let j;
  if(to === -1 || to === 1) j = i + to;
  else{ j = a.indexOf(to); if(j < 0) return a; if(j > i) j--; }
  if(j < 0 || j >= a.length || j === i) return a;
  a.splice(i, 1); a.splice(j, 0, key); return a;
}
// Two cards trade places
function swap(keys, a, b){ const k = keys.slice(), i = k.indexOf(a), j = k.indexOf(b); if(i < 0 || j < 0 || i === j) return k; k[i] = b; k[j] = a; return k; }
function withOrder(data, kind, keys){
  const list = KINDS[kind].list, out = Object.assign({}, data);
  out[list] = ((data && data[list]) || []).map((g) => Object.assign({}, g, { candidates: (g.candidates || []).map((c) => { const i = keys.indexOf(c.key); return i < 0 ? c : Object.assign({}, c, { order: i + 1 }); }) }));
  return out;
}
// Move a role / location up (dir -1) or down (+1) among the visible names; returns every group name in its new order
function moveGroup(names, name, dir){
  const out = names.slice(), i = out.indexOf(name), j = i + dir;
  if(i < 0 || j < 0 || j >= out.length) return out;
  out.splice(i, 1); out.splice(j, 0, name);
  return out;
}
// The data with the groups numbered in this order (what the Sheet's Board Details tab keeps)
function withGroupOrder(data, kind, names){
  const list = KINDS[kind].list, out = Object.assign({}, data);
  out[list] = ((data && data[list]) || []).map((g) => { const i = names.indexOf(g.name); return Object.assign({}, g, { order: i < 0 ? 0 : i + 1 }); });
  return out;
}
function withBrief(data, kind, group, text){
  const list = KINDS[kind].list, out = Object.assign({}, data);
  out[list] = ((data && data[list]) || []).map((g) => g.name === group ? Object.assign({}, g, { brief: text }) : g);
  return out;
}

// ---------- editing (the Board writes back to the Sheet through Code.gs "boardsave") ----------
// Casting also has a showreel and an audition tape; a location has neither (just its map link and notes)
function fieldsOf(kind){ return [KINDS[kind].field, "photo", "phone", "email", "status", "notes"].concat(kind === "cast" ? ["showreel", "audition"] : []); }
const LINK_FIELDS = ["photo"];
const MULTI_FIELDS = ["showreel", "audition", "phone", "email"];   // several values each, one per line in the Sheet
const LINK_MULTI = ["showreel", "audition"];
function linesOf(v){ return String(v == null ? "" : v).split(/\n/).map((x) => x.trim()).filter(Boolean); }
// The Sheet's own text for each field (notes keep their line breaks), used as the starting point of an edit
function rawOf(kind, c){ const o = {}; fieldsOf(kind).forEach((f) => { o[f] = String(c && c[f] != null ? c[f] : "").trim(); }); return o; }
// A web link is tidied ("imdb.com/x" becomes https://imdb.com/x); anything else is returned untouched
function tidyValues(kind, vals){
  const o = {}; fieldsOf(kind).forEach((f) => { if(vals && f in vals) o[f] = String(vals[f] == null ? "" : vals[f]).trim(); });
  LINK_FIELDS.forEach((f) => { if(o[f]){ const u = safeUrl(o[f]); if(u) o[f] = u; } });
  MULTI_FIELDS.forEach((f) => { if(f in o) o[f] = linesOf(o[f]).map((x) => LINK_MULTI.indexOf(f) >= 0 ? (safeUrl(x) || x) : x).filter((u, i, a) => a.indexOf(u) === i).join("\n"); });
  return o;
}
// "" when fine, else what to tell the person
function checkEdit(kind, vals, statuses, needSomething){
  const v = tidyValues(kind, vals);
  if(v.status && statuses.indexOf(v.status) < 0) return "“" + v.status + "” isn't a status the Sheet knows.";
  if(v.photo && !safeUrl(v.photo)) return "The photo needs to be a web link, like https://… or a Drive share link.";
  if(linesOf(v.showreel).some((x) => !safeUrl(x))) return "Each showreel needs to be a web link.";
  if(linesOf(v.audition).some((x) => !safeUrl(x))) return "Each audition tape needs to be a web link.";
  if(linesOf(v.email).some((x) => !mailUrl(x))) return "That email address doesn't look right.";
  if(needSomething && !fieldsOf(kind).some((f) => f !== "status" && v[f])) return "Type something first.";
  return "";
}
// Only the fields that differ from what the Board last showed
function changes(kind, base, vals){
  const v = tidyValues(kind, vals), b = rawOf(kind, base), out = {};
  Object.keys(v).forEach((f) => { if(v[f] !== b[f]) out[f] = v[f]; });
  return out;
}
const keyRe = /^(cast|loc):(.+):(\d+)$/;
function keyParts(key){ const m = keyRe.exec(String(key || "")); return m ? { kind: m[1], group: m[2], n: Number(m[3]) } : null; }
// A copy of the data with one saved option put in place (replaced by key, or added to its role / location)
function withCandidate(data, kind, cand){
  const list = KINDS[kind].list, kp = keyParts(cand.key), out = Object.assign({}, data);
  out[list] = ((data && data[list]) || []).map((g) => {
    const has = (g.candidates || []).some((c) => c.key === cand.key);
    if(has) return Object.assign({}, g, { candidates: g.candidates.map((c) => c.key === cand.key ? Object.assign({}, c, cand) : c) });
    if(kp && g.name === kp.group) return Object.assign({}, g, { candidates: (g.candidates || []).concat([cand]) });
    return g;
  });
  return out;
}
// A copy with one option emptied (its slot stays) or gone altogether
function withoutCandidate(data, kind, key, removed){
  const list = KINDS[kind].list, f = fieldsOf(kind), out = Object.assign({}, data);
  out[list] = ((data && data[list]) || []).map((g) => Object.assign({}, g, { candidates: (g.candidates || []).reduce((a, c) => {
    if(c.key !== key){ a.push(c); return a; }
    if(!removed){ const e = Object.assign({}, c); f.forEach((k) => { e[k] = ""; }); e.photos = []; e.fav = false; e.order = 0; a.push(e); }
    return a;
  }, []) }));
  return out;
}

// One card from one filled candidate row
function cardOf(kind, group, c, fileId){
  const f = KINDS[kind].field, main = clean(c[f]), np = notesParts(c.notes);
  const title = main || (kind === "cast" ? "Unnamed" : "No address yet");
  // On the card: the map (a place), the showreel and audition tape (an actor), then any link typed in the notes.
  // Phone and email are only in the detail view (contact).
  const links = [], contact = [];
  if(kind === "loc" && mapUrl(main)) links.push({ kind: "map", label: "Map", url: mapUrl(main) });
  const seen = {};
  const many = (v, label) => { const l = linesOf(v).map(safeUrl).filter((u) => u && !seen[u] && (seen[u] = 1)); l.forEach((u, i) => links.push({ kind: "web", label: l.length > 1 ? label + " " + (i + 1) : label, url: u })); };
  many(c.showreel, "Showreel"); many(c.audition, "Audition");
  np.links.forEach((l) => { if(!seen[l.url]) links.push({ kind: "web", label: l.label, url: l.url }); });
  const phones = linesOf(c.phone), emails = linesOf(c.email);
  phones.forEach((v, i) => { const u = telUrl(v); if(u) contact.push({ kind: "tel", label: phones.length > 1 ? "Call " + (i + 1) : "Call", url: u, value: v }); });
  emails.forEach((v, i) => { const u = mailUrl(v); if(u) contact.push({ kind: "mail", label: emails.length > 1 ? "Email " + (i + 1) : "Email", url: u, value: v }); });
  const photoLink = safeUrl(c.photo);
  const photos = [c.photo].concat(Array.isArray(c.photos) ? c.photos : []).map(safeUrl).filter((u, i, a) => u && a.indexOf(u) === i);
  return { id: (fileId || "") + "|" + c.key, key: c.key, row: c.row, n: c.n, kind, group: group.name, groupType: clean(group.type), title, main,
    status: clean(c.status), phone: clean(c.phone), email: clean(c.email), notes: np.text, tags: np.tags, phones, emails, photo: photoSrc(c.photo), photoLink, photos, links, contact, raw: rawOf(kind, c),
    fav: !!c.fav, order: Number(c.order) || 0, passed: clean(c.status) === PASSED, done: clean(c.status) === DONE[kind] };
}
// All cards for one tab, grouped by role / location in the Sheet's order. Passed options sink to the end of their group.
function groupsOf(data, kind, fileId){
  const list = (data && data[KINDS[kind].list]) || [];
  // roles / locations the director moved up or down come first in that order, the rest follow in the Sheet's order
  const idx = list.map((g, i) => ({ g, i, o: Number(g.order) || 0 }));
  idx.sort((a, b) => (a.o && b.o ? a.o - b.o : a.o ? -1 : b.o ? 1 : 0) || a.i - b.i);
  const out = idx.map((x) => x.g).map((g) => {
    const cards = (g.candidates || []).filter((c) => isFilled(kind, c)).map((c) => cardOf(kind, g, c, fileId));
    // the order the director set (then the Sheet's order); passed options sink to the end
    const byOrder = (a, b) => (a.order && b.order ? a.order - b.order : a.order ? -1 : b.order ? 1 : 0) || a.n - b.n;
    cards.sort(byOrder);
    const keep = cards.filter((c) => !c.passed).concat(cards.filter((c) => c.passed));
    return { name: g.name, type: clean(g.type), brief: String(g.brief || "").trim(), cards: keep, slots: (g.candidates || []).length, settled: keep.some((c) => c.done), own: !!g.own, gone: !!g.gone };
  });
  // one the script no longer has comes first: it is waiting for someone to say where its options go
  return out.filter((g) => g.gone).concat(out.filter((g) => !g.gone));
}
// ---------- roles and locations that aren't in the script ----------
// A typed name as it is stored: capitals like the script's own names, single spaces, no ":" or "|" (Code.gs does the same)
const MAX_NAME = 60;
function groupName(v){ return clean(String(v == null ? "" : v).replace(/[:|]+/g, " ")).toUpperCase().slice(0, MAX_NAME).trim(); }
// "" when the name can be used for a new role / location, else what to tell the person. `except` is the one being renamed.
function checkGroupName(data, kind, name, except){
  const n = groupName(name);
  if(!n) return "Type a name first.";
  if(except && n === except) return "That's the name it already has.";
  const list = (data && data[KINDS[kind].list]) || [];
  if(list.some((g) => String(g.name).toUpperCase() === n)) return "“" + n + "” is already on the Board.";
  return "";
}
// Where a group's options can go: every other role / location, the script's own first, with how many more each can take
function moveTargets(groups, from, max){
  const g = groups.find((x) => x.name === from), need = g ? g.cards.length : 0;
  return groups.filter((x) => x.name !== from).map((x, i) => ({ name: x.name, own: x.own, gone: x.gone, room: (max || 12) - x.cards.length, fits: x.cards.length + need <= (max || 12), i }))
    .sort((a, b) => (a.gone - b.gone) || (a.own - b.own) || a.i - b.i);
}
// What the notice on a group that is no longer in the script says
function goneText(kind, g){
  const k = KINDS[kind], n = g.cards.length, what = kind === "cast" ? "actor" : "place";
  return { title: g.name + " isn’t in the script any more.", text: n ? "Nothing was deleted. Where should " + (n === 1 ? "this " + what : "these " + n + " " + what + "s") + " go?" : "Nothing is left under it.", noun: k.noun };
}
// The visible groups for a status chip ("All" | a status | "Unfilled") and a search
function filterGroups(groups, status, q){
  q = clean(q).toLowerCase();
  const hit = (c) => !q || [c.title, c.group, c.status, c.notes, c.phone, c.email, (c.tags || []).join(" ")].some((v) => String(v || "").toLowerCase().indexOf(q) >= 0);
  const out = [];
  groups.forEach((g) => {
    if(status === "Unfilled"){ if(!g.cards.length && !g.gone && (!q || g.name.toLowerCase().indexOf(q) >= 0)) out.push(Object.assign({}, g)); return; }
    const nameHit = q && g.name.toLowerCase().indexOf(q) >= 0;
    const cards = g.cards.filter((c) => (status === "All" || !status || c.status === status) && (nameHit || hit(c)));
    if(cards.length) out.push(Object.assign({}, g, { cards }));
    else if(status === "All" && !q) out.push(Object.assign({}, g, { cards }));   // an unfilled role still shows, so nothing looks missing
  });
  return out;
}
// Numbers for the chips and the progress line
function counts(groups, statuses){
  const by = {}; statuses.forEach((s) => { by[s] = 0; }); by.none = 0;
  let all = 0;
  groups.forEach((g) => g.cards.forEach((c) => { all++; if(c.status && by[c.status] != null) by[c.status]++; else if(c.status) by[c.status] = 1; else by.none++; }));
  const real = groups.filter((g) => !g.gone);   // one that is no longer in the script isn't a role left to cast
  return { all, by, groups: real.length, unfilled: real.filter((g) => !g.cards.length).length, settled: real.filter((g) => g.settled).length };
}
function progressText(kind, c){
  if(!c.groups) return "";
  const k = KINDS[kind];
  return c.settled + " of " + c.groups + " " + (c.groups === 1 ? k.noun : k.nouns) + " " + k.done + (c.unfilled ? " · " + c.unfilled + " with no options yet" : "");
}
// The card before / after this one in the visible order (for the detail view's arrow keys)
function neighbour(groups, id, dir){
  const flat = []; groups.forEach((g) => g.cards.forEach((c) => flat.push(c.id)));
  const i = flat.indexOf(id); if(i < 0) return "";
  return flat[i + dir] || "";
}

const api = { DONE, KINDS, clean, safeUrl, hostOf, driveId, photoSrc, embedUrl, playerUrl, mapUrl, telUrl, mailUrl, siteLabel, notesParts, isFilled, statusList, startStatus, parseNotes, joinNotes, tagSlug, tagLabel, TAG_PRESETS, MAX_TAGS, cardOf, groupsOf, filterGroups, counts, progressText, neighbour, fieldsOf, rawOf, tidyValues, checkEdit, changes, keyParts, withCandidate, withoutCandidate, favoritesOf, reorder, swap, linesOf, withOrder, withBrief, moveGroup, withGroupOrder, groupName, checkGroupName, moveTargets, goneText, MAX_NAME, MAX_PHOTOS, viewSrc, photoFields, addPhotos, makeDisplay, removePhoto, samePhotos, imageOk };
if(typeof module !== "undefined" && module.exports) module.exports = api; else root.CampBoard = Object.assign(root.CampBoard || {}, { logic: api });
})(typeof window !== "undefined" ? window : this);
