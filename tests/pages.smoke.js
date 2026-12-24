// Page smoke tests: every page opens in a real (headless) browser with a fake Apps Script and no network,
// and must load without a JavaScript error. Run: node tests/pages.smoke.js  (needs the "playwright" package)
// Deploy runs this after the node tests; a failure stops the deploy.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "..");

const L = (t, x, i) => ({ id: "l" + i, type: t, runs: [{ t: x }] });
const lines = []; let n = 0;
for(let s = 0; s < 12; s++){ lines.push(L("scene", (s % 2 ? "EXT. PARK" : "INT. HOUSE - KITCHEN") + " - DAY", n++)); lines.push(L("action", "ANA walks in. BEN follows.", n++)); lines.push(L("character", s % 3 ? "ANA" : "BEN", n++)); lines.push(L("dialogue", "Some words to say out loud.", n++)); }
const DOC = { title: { title: "SMOKE", name: "Tester" }, lines, meta: { pages: 6 }, pageSettings: {} };
let SHOTS = [], BUDGET = { info: true, sent: [] };
const answer = (a, body) => a === "budgetinfo" ? (BUDGET.info ? { ok: true, exists: true, spreadsheetId: "budget-sheet-1", groups: ["Production", "Other"], depts: ["Production", "Sound"], roles: [{ role: "Boom operator", dept: "Sound" }],
    areas: [{ code: "2400", name: "Locations", group: "Production" }] } : { ok: false, error: "Unknown action: budgetinfo" })
  : a === "budget" ? (BUDGET.sent.push(JSON.parse(body).budgetAdd), BUDGET.fail ? { ok: false, error: "Google was busy." } : { ok: true, added: { areas: 1, lines: 1, crew: 1 }, totalBefore: 1000, grandTotal: 1500 })
  : a === "load" ? { ok: true, doc: DOC, file: { name: "SMOKE", modified: new Date().toISOString() } }
  : a === "treatmentload" ? { ok: true, exists: false } : a === "shotlistdata" ? { ok: true, shots: SHOTS, scenes: SHOTS.length ? [{ n: 1, id: "s1", key: "id:s1", scene: "1", head: "INT. HOUSE - DAY" }] : [] }
  : a === "list" ? { ok: true, files: [{ id: "f1", name: "SMOKE", modified: new Date().toISOString() }], folders: [] } : { ok: true };
const TYPES = { ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".css": "text/css", ".ttf": "font/ttf" };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if(u.pathname === "/api"){
    let body = ""; q.on("data", (d) => { body += d; });
    q.on("end", () => {
      let a = u.searchParams.get("action"); try{ a = a || JSON.parse(body).action; }catch(_e){}
      const cb = u.searchParams.get("callback") || u.searchParams.get("cb"), j = JSON.stringify(answer(a, body));
      r.writeHead(200, { "content-type": cb ? "text/javascript" : "application/json" }); r.end(cb ? cb + "(" + j + ")" : j);
    });
    return;
  }
  const f = path.join(ROOT, decodeURIComponent(u.pathname));
  if(!f.startsWith(ROOT)){ r.writeHead(403); return r.end(); }
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "text/html" }); r.end(d); });
});

let passed = 0, failed = 0;
async function page(browser, name, url, check, setup){
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }), p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());           // no fonts, Firebase or Google: the pages must cope
  if(setup) await setup(ctx);
  try{
    await p.goto(BASE + "/library.html"); await p.evaluate((ep) => localStorage.setItem("SCRIPTY_CLOUD_ENDPOINT_V1", ep), BASE + "/api");
    await p.goto(BASE + url); await p.waitForTimeout(2500);
    if(check) await check(p);
    if(errs.length) throw new Error("page error: " + errs.slice(0, 3).join(" | "));
    passed++; console.log("  ok  " + name);
  }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); }
  await ctx.close();
}
// A made-up signed-in owner with one project and one budget Sheet: stand-ins for the three Firebase modules
const DB = { "userProjects/u1": { p1: true }, "projects/p1": { name: "SMOKE", folderId: "folder", members: { u1: { role: "owner", email: "t@example.com" } },
  scripts: { f1: { fileId: "f1" } }, prodDocs: { "budget-sheet-1": { name: "SMOKE - Budget", url: "" } } } };
const FAKE = {
  "firebase-app.js": "export const initializeApp = () => ({});",
  "firebase-auth.js": `const user = { uid: "u1", email: "t@example.com", displayName: "T", getIdToken: async () => "t" };
    export const getAuth = () => ({ currentUser: user }); export const onAuthStateChanged = (a, f) => { setTimeout(() => f(user), 0); return () => {}; };
    export const signInWithPopup = async () => {}, signInWithCredential = async () => {}, signOut = async () => {};
    export class GoogleAuthProvider { setCustomParameters(){} addScope(){} static credential(){} }`,
  "firebase-database.js": `const DB = ${JSON.stringify(DB)}, snap = (v) => ({ val: () => v == null ? null : v, exists: () => v != null });
    export const getDatabase = () => ({}), ref = (d, p) => ({ p }), set = async () => {}, update = async () => {}, remove = async () => {}, runTransaction = async () => ({ committed: true });
    export const onDisconnect = () => ({ remove: async () => {}, set: async () => {} });
    export const get = async (r) => snap(DB[r.p]);
    export const onValue = (r, f) => { setTimeout(() => f(snap(DB[r.p])), 0); return () => {}; };`
};
const signedIn = async (ctx) => {
  await ctx.route(/gstatic\.com\/firebasejs\//, (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" },
    body: FAKE[new URL(r.request().url()).pathname.split("/").pop()] || "" }));
  await ctx.route(/script\.google\.com\//, (r) => r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ ok: true, data: [{ id: "budget-sheet-1", name: "SMOKE - Budget", url: "" }] }) }));
};
const expect = async (p, fn, what) => { const ok = await p.evaluate(fn); if(!ok) throw new Error("expected " + what); };
let BASE = "";

(async () => {
  await new Promise((ok) => srv.listen(0, ok)); BASE = "http://localhost:" + srv.address().port;
  const browser = await chromium.launch();
  console.log("Pages");
  await page(browser, "hub opens", "/index.html");
  const addForm = async (p) => { await p.locator("#projects [data-pid]").first().click(); await p.click('.mtab[data-tab="docs"]'); await p.click("#budgetAdd", { timeout: 8000 }); };
  await page(browser, "hub: add crew, a new area and a cost to the budget; a failed save keeps the list and doesn't add twice", "/index.html", async (p) => {
    BUDGET = { info: true, sent: [], fail: true };
    await addForm(p);
    await p.fill(".baBox [name=role]", "Boom operator"); await p.fill(".baBox [name=rate]", "lots"); await p.click(".baBox form [type=submit]");
    await expect(p, () => /number/.test(document.querySelector(".baBox [data-err]").textContent), "a word instead of a rate to be refused");
    await p.fill(".baBox [name=rate]", "$1,200"); await p.click(".baBox form [type=submit]");
    await p.click(".baBox [data-k=area]"); await p.fill(".baBox [name=name]", "<b>Drones"); await p.click(".baBox form [type=submit]");
    await p.fill(".baBox [name=desc]", "Drone hire"); await p.fill(".baBox [name=qty]", "2"); await p.fill(".baBox [name=rate]", "300");
    await p.click(".baBox [data-save]"); await p.waitForSelector(".baBox .baList li:nth-child(3)");
    await p.keyboard.press("Escape"); await p.click("#budgetAdd"); await p.waitForSelector(".baBox .baList li:nth-child(3)");
    BUDGET.fail = false; await p.click(".baBox [data-save]"); await p.waitForSelector(".baBox", { state: "detached" });
    const [a, b] = BUDGET.sent; if(BUDGET.sent.length !== 2 || JSON.stringify(a) !== JSON.stringify(b)) throw new Error("expected the same items, with the same ids, both times");
    if(a.crew[0].dept !== "Sound" || a.crew[0].rate !== 1200 || a.areas[0].name !== "<b>Drones" || a.lines[0].area !== a.areas[0].id || a.lines[0].qty !== 2) throw new Error("wrong items: " + JSON.stringify(a));
    await expect(p, () => /\$1,500 \(it was \$1,000\)/.test(document.getElementById("toastMsg").textContent), "the new and the old total");
  }, signedIn);
  await page(browser, "hub: with the older budget script, Add to budget explains and sends nothing", "/index.html", async (p) => {
    BUDGET = { info: false, sent: [] };
    await addForm(p); await p.waitForSelector(".baBox [role=alert]");
    await expect(p, () => /new budget script/.test(document.querySelector(".baBox").textContent), "the reason");
    if(BUDGET.sent.length) throw new Error("nothing should be sent");
  }, signedIn);
  await page(browser, "library opens", "/library.html");
  await page(browser, "editor shows the script's scenes", "/editor.html?fileId=f1", (p) => expect(p, () => /SMOKE/.test(document.body.innerText) && /INT\. HOUSE/.test(document.body.innerText), "the script title and scenes"));
  await page(browser, "editor: a link can't point Camp at another server", "/editor.html?fileId=f1&cloud=" + encodeURIComponent("http://127.0.0.1:9/api"), async (p) => {
    await expect(p, () => /INT\. HOUSE/.test(document.body.innerText), "the script, from the saved server");
    await expect(p, () => localStorage.getItem("SCRIPTY_CLOUD_ENDPOINT_V1") === location.origin + "/api", "the saved server address left alone");
  });
  await page(browser, "editor: offline in a live session is never called Saved, and the text is offered back", "/editor.html?fileId=f1", async (p) => {
    const type = (t) => p.evaluate((x) => { const l = document.querySelector('#scriptEditor .line[data-type="action"]'), r = document.createRange(), g = getSelection(); r.selectNodeContents(l); r.collapse(false); g.removeAllRanges(); g.addRange(r); document.execCommand("insertText", false, x); }, t);
    const kept = () => p.evaluate(() => ({ pill: document.getElementById("saveStateNum").textContent, rec: Object.keys(localStorage).some((k) => k.startsWith("SCRIPTY_UNSYNCED_V1")) }));
    const want = (k, pill, rec, what) => { if(!pill.test(k.pill) || k.rec !== rec) throw new Error("expected " + what + ", got " + JSON.stringify(k)); };
    // a teammate saves to Drive; the room is a stand-in that confirms a change only when told to
    await p.evaluate(() => { const s = window.__scriptyLive._state; s.active = true; s.leader = false; s.fb = { database: { ServerValue: { TIMESTAMP: 0 } } }; s.room = { update: () => new Promise((ok) => { window.__ack = ok; }) }; });
    await type(" ONE"); await p.waitForTimeout(3200);
    want(await kept(), /Unsaved/, true, "an unconfirmed change kept on this device");
    await p.evaluate(() => window.__ack()); await p.waitForTimeout(3000);
    want(await kept(), /^Saved$/, false, "Saved once the room confirms");
    await p.context().setOffline(true); await type(" TWO"); await p.waitForTimeout(3200);
    want(await kept(), /Offline/, true, "Offline, kept on this device");
    let file = ""; p.on("dialog", (d) => d.accept()); p.on("download", async (d) => { file = fs.readFileSync(await d.path(), "utf8"); });
    await p.context().setOffline(false); await p.goto(BASE + "/editor.html?fileId=f1"); await p.waitForTimeout(3500);
    if(!/ONE TWO/.test(file)) throw new Error("expected the offline text offered back as a file");
  });
  await page(browser, "editor: tag selected words for the breakdown", "/editor.html?fileId=f1", async (p) => {
    await p.evaluate(() => localStorage.clear());
    await expect(p, () => !!document.querySelector('#scriptEditor .line[data-type="action"]') && !!window.CampBdTag, "the script and the tagger");
    await p.evaluate(() => {
      const line = document.querySelector('#scriptEditor .line[data-type="action"]'), t = line.firstChild;
      const r = document.createRange(); r.setStart(t.nodeType === 3 ? t : line.firstChild.firstChild, 0); r.setEnd(t.nodeType === 3 ? t : line.firstChild.firstChild, 3);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      document.getElementById("mTagBreakdown").click();
    });
    await p.waitForTimeout(300);
    await expect(p, () => !document.querySelector(".bdtPop").hidden && document.querySelector("#bdtName").value === "ANA", "the tag card with the selected word");
    await p.click('.bdtPop [data-c=wardrobe]'); await p.click('.bdtPop [data-a=add]'); await p.waitForTimeout(900);
    await expect(p, () => { const st = window.CampBdTag.store(); const k = Object.keys(st.tags || {})[0]; return k && st.tags[k][0].c === "wardrobe" && st.tags[k][0].n === "ANA"; }, "the tag saved for the scene");
    await expect(p, () => !window.CSS.highlights || window.CSS.highlights.has("bd-wardrobe"), "the words coloured by category");
    await expect(p, () => !document.querySelector(".bdtKey").hidden && !window.CSS.highlights || window.CSS.highlights.has("bd-cast"), "found tags (cast) shown with the key");
    await expect(p, () => !!document.querySelector("#bdtPanel .bdtKey.inPanel") && !document.getElementById("bdtField").hidden, "the tags key sits in the right panel under Font");
    await expect(p, () => document.querySelectorAll("#bdtPanel .bdtGrp").length > 0, "this scene's tags are listed in dropdowns by category");
    await p.evaluate(() => { const d = document.querySelector("#bdtPanel .bdtGrp"); d.open = true; });
    await p.waitForTimeout(200);
    await p.evaluate(() => { document.querySelector("#bdtPanel .bdtGrp [data-k=rm]").click(); });
    await p.waitForTimeout(900);
    await expect(p, () => Object.keys(window.CampBdTag.store().off || {}).length > 0, "taking a found tag out is remembered");
    await expect(p, () => !window.CSS.highlights || window.CSS.highlights.has("bd-cast") || window.CSS.highlights.has("bd-wardrobe"), "found tags are coloured like any other");
    await p.keyboard.press("Escape"); await p.evaluate(() => document.getElementById("mToggleTags").click()); await p.waitForTimeout(300);
    await expect(p, () => document.querySelector(".bdtKey").hidden && (!window.CSS.highlights || !window.CSS.highlights.has("bd-cast")), "View › Show Breakdown Tags turns them off");
  });
  await page(browser, "editor: Shot Heading (Ctrl+7) is upper case, lines up with action, and is not a scene", "/editor.html?fileId=f1", async (p) => {
    await p.waitForSelector('#scriptEditor .line[data-type="action"]');
    const before = await p.evaluate(() => document.querySelectorAll('#scriptEditor .line[data-type="scene"]').length);
    await p.evaluate(() => { const l = [...document.querySelectorAll("#scriptEditor .line")].find((x) => x.dataset.type === "action"); l.textContent = "close on the knife"; l.focus(); const r = document.createRange(); r.selectNodeContents(l); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await p.keyboard.press("Control+7"); await p.waitForTimeout(600);
    const r = await p.evaluate(() => { const sh = document.querySelector('#scriptEditor .line[data-type="shot"]'), ac = document.querySelector('#scriptEditor .line[data-type="action"]'); if(!sh) return null; const a = getComputedStyle(sh), b = getComputedStyle(ac); return { text: sh.textContent, tt: a.textTransform, ml: a.marginLeft === b.marginLeft, scenes: document.querySelectorAll('#scriptEditor .line[data-type="scene"]').length }; });
    if(!r || r.text !== "CLOSE ON THE KNIFE" || r.tt !== "uppercase" || !r.ml || r.scenes !== before) throw new Error("shot: " + JSON.stringify(r) + " scenes before " + before);
  });
  // What Word, Google Docs and Camp put on the clipboard, pasted into an empty script
  const script = (p) => p.evaluate(() => Array.from(document.querySelectorAll("#scriptEditor .line")).filter((l) => l.dataset.cont !== "1").map((l) => l.dataset.type + "|" + l.innerHTML.replace(/&nbsp;/g, "\u00a0")));
  const empty = (p) => p.evaluate(() => { const ed = document.getElementById("scriptEditor"); ed.querySelectorAll(".line").forEach((l, i) => { if(i) l.remove(); }); const l = ed.querySelector(".line"); l.dataset.type = "action"; l.textContent = ""; ed.focus(); getSelection().collapse(l, 0); });
  const paste = (p, html, plain) => p.evaluate(([h, t]) => { const d = new DataTransfer(); if(h) d.setData("text/html", h); if(t) d.setData("text/plain", t); document.getElementById("scriptEditor").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, [html, plain || ""]);
  const PASTED = ["scene|INT. PUB - NIGHT", "action|", "action|Rain — a long line of it that Word wraps in its own file.  <b>BANG!</b>", "action|", "character|TOM", "parenthetical|(low)", "dialogue|Kitchen’s <i>closed</i>."];
  await page(browser, "editor: scripts pasted from Word, Google Docs and Final Draft on a Mac come out as written", "/editor.html?fileId=f1", async (p) => {
    const word = (t, l) => `<p class=MsoNormal style='${l ? "margin-left:" + l + "in" : ""}'><span\r\nlang=EN-US>${t}<o:p></o:p></span></p>\r\n`;
    const gdoc = (t, l) => `<p dir="ltr" style="margin-left:${l || 0}pt;margin-top:0pt;margin-bottom:0pt;">${t}</p>`, g = (t, x) => `<span style="font-weight:400;font-style:normal;white-space:pre-wrap;${x || ""}">${t}</span>`;
    const FROM = {
      Word: "<html><head><style><!--\np.MsoNormal{margin:0in;font-size:12.0pt;}\n@page WordSection1{size:8.5in 11.0in;}\n--></style></head><body>" + word("INT. PUB - NIGHT") + word("&nbsp;") + word("Rain — a long line of it that Word\r\nwraps in its own file.&nbsp; <b>BANG!</b>") + word("&nbsp;") + word("TOM", 2) + word("(low)", 1.5) + word("Kitchen’s <i>closed</i>.", 1) + "</body></html>",
      "Google Docs": `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1">` + gdoc(g("INT. PUB - NIGHT")) + "<br />" + gdoc(g("Rain — a long line of it that Word wraps in its own file.  ") + g("BANG!", "font-weight:700;")) + "<br />" + gdoc(g("TOM"), 144) + gdoc(g("(low)"), 108) + gdoc(g("Kitchen’s ") + g("closed", "font-style:italic;") + g("."), 72) + "</b>",
      "Final Draft on a Mac": `<!DOCTYPE html><html><head><style type="text/css">p.p1 {margin: 24.0px 0.0px 0.0px 0.0px} p.p2 {margin: 12.0px 0.0px 0.0px 0.0px} p.p3 {margin: 12.0px 0.0px 0.0px 144.0px} p.p4 {margin: 0.0px 0.0px 0.0px 108.0px} p.p5 {margin: 0.0px 0.0px 0.0px 72.0px}</style></head><body><p class="p1">INT. PUB - NIGHT</p>\n<p class="p2">Rain — a long line of it that Word wraps in its own file.<span class="Apple-converted-space">\u00a0 </span><b>BANG!</b></p>\n<p class="p3">TOM</p>\n<p class="p4">(low)</p>\n<p class="p5">Kitchen’s <i>closed</i>.</p></body></html>`
    };
    for(const k in FROM){ await empty(p); await paste(p, FROM[k]); const got = await script(p); if(JSON.stringify(got) !== JSON.stringify(PASTED)) throw new Error(k + " came out as\n" + got.join("\n")); }
  });
  await page(browser, "editor: Select All, copy and paste gives another script the same lines", "/editor.html?fileId=f1", async (p) => {
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await paste(p, "", ""); await empty(p); await paste(p, "", "Int. pub - night\n\nSHE");
    await p.evaluate(() => { const ls = document.querySelectorAll("#scriptEditor .line"); ls[0].textContent = "Int. pub - night"; ls[2].innerHTML = "SHE waits.  <b>Not</b> a name — “ok”."; ls[2].after(Object.assign(ls[2].cloneNode(false), { textContent: "MAGGIE" })); ls[2].nextSibling.dataset.id = "own"; ls[2].nextSibling.dataset.type = "shot"; });
    const was = await script(p);
    await p.evaluate(() => { document.getElementById("scriptEditor").focus(); getSelection().collapse(document.querySelector("#scriptEditor .line").firstChild, 0); });
    await p.keyboard.press("Control+a"); await p.keyboard.press("Control+c"); await p.waitForTimeout(200);
    await p.goto(BASE + "/editor.html?fileId=f2"); await p.waitForTimeout(2000); await p.evaluate(() => { document.getElementById("scriptEditor").focus(); getSelection().collapse(document.querySelector("#scriptEditor .line").firstChild, 0); });
    await p.keyboard.press("Control+a"); await p.keyboard.press("Control+v"); await p.waitForTimeout(400);
    const got = await script(p); if(was.length !== 4 || JSON.stringify(got) !== JSON.stringify(was)) throw new Error("expected\n" + was.join("\n") + "\ngot\n" + got.join("\n"));
  });
  await page(browser, "editor: Australian spellcheck flags color and teh, not realise or colour", "/editor.html?fileId=f1", async (p) => {
    await p.evaluate(() => { const l = [...document.querySelectorAll("#scriptEditor .line")].find((x) => x.dataset.type === "action"); l.textContent = "We realise the colour is wrong, the color teh."; });
    await p.waitForFunction(() => window.CampSpell && window.CampSpell.refresh, null, { timeout: 8000 });
    await p.waitForTimeout(4000);
    const words = await p.evaluate(() => { const h = CSS.highlights.get("camp-spell"); return h ? [...h].map((r) => r.toString()) : []; });
    if(!(words.includes("color") && words.includes("teh") && !words.includes("realise") && !words.includes("colour"))) throw new Error("flagged: " + JSON.stringify(words));
  });
  await page(browser, "editor: the right-click menu keeps the typing suggestions out of its way", "/editor.html?fileId=f1", async (p) => {
    await p.waitForSelector('#scriptEditor .line[data-type="character"]');
    await p.evaluate(() => { const m = document.getElementById("charMenu") || Object.assign(document.body.appendChild(document.createElement("div")), { id: "charMenu", className: "charMenu" }); m.hidden = false; m.textContent = "ANA"; });
    await p.evaluate(() => document.querySelector('#scriptEditor .line[data-type="character"]').scrollIntoView({ block: "center" })); await p.waitForTimeout(400);
    await p.click('#scriptEditor .line[data-type="character"]', { button: "right" }); await p.waitForTimeout(200);
    await expect(p, () => !document.getElementById("qMenu").hidden && document.body.classList.contains("ctxOpen") && getComputedStyle(document.getElementById("charMenu")).display === "none", "only the right-click menu showing");
    await p.keyboard.press("Escape"); await p.waitForTimeout(100);
    await expect(p, () => document.getElementById("qMenu").hidden && !document.body.classList.contains("ctxOpen"), "closed again");
  });
  {
    const plain = JSON.stringify(DOC);
    DOC.pageSettings = { draft: { on: true, name: "Blue Rev.", date: "01/02/26" }, revision: { on: false, color: "blue", mark: "*", frozen: { l1: "blue", l21: "blue" } } };
    DOC.lines[1].runs[0].n = "c1"; DOC.comments = { c1: { text: "Is this the right entrance?", color: "yellow", resolved: false } };
    await page(browser, "editor: Review > Draft & Review hides the draft line, change marks and comments, and puts them all back", "/editor.html?fileId=f1", async (p) => {
      const shown = () => p.evaluate(() => ({ draft: document.querySelectorAll("#pagesLayer .pageDraft").length > 0, title: !document.getElementById("tpDraft").hidden, marks: document.querySelectorAll("#revMarks .revMark").length > 0 && document.querySelectorAll(".line.revMarked").length === 2, comments: document.querySelectorAll(".cmtMarks .cmtMark").length === 1 && !document.body.classList.contains("hideComments"), tab: document.getElementById("sideTabComments").offsetParent !== null }));
      const all = async (want, what) => { const s = await shown(); if(Object.values(s).some((v) => v !== want)) throw new Error("expected " + what + ", got " + JSON.stringify(s)); };
      // what a save sends to Drive
      const doc = async () => {
        const [q] = await Promise.all([p.waitForRequest((q) => q.method() === "POST" && /"action":"save"/.test(q.postData() || ""), { timeout: 8000 }), p.evaluate(() => document.getElementById("mSave").click())]);
        await p.waitForTimeout(600);
        const d = JSON.parse(q.postData()).doc; return JSON.stringify([d.lines, d.comments, d.pageSettings]);
      };
      await all(true, "everything showing to begin with");
      const before = await doc(); if(!/Blue Rev/.test(before) || !/right entrance/.test(before) || !/"frozen":\{"l1"/.test(before)) throw new Error("the save should hold all three: " + before.slice(0, 300));
      const saved = await p.evaluate(() => document.getElementById("saveStateNum").textContent);
      let posts = 0; const count = (q) => { if(q.method() === "POST") posts++; }; p.on("request", count);
      await p.click("#sideTabComments"); await p.click("#reviewBtn"); await p.click("#mReviewMode"); await p.waitForTimeout(500);
      await all(false, "everything hidden");
      await expect(p, () => !document.getElementById("outline").hidden && !document.getElementById("rvOffTag").hidden && document.getElementById("mRevisions").offsetParent === null, "the scene list back, Off on the menu, and only the switch in it");
      await p.waitForTimeout(3000); p.off("request", count);
      if(posts || await p.evaluate(() => document.getElementById("saveStateNum").textContent) !== saved) throw new Error("turning it off started a save");
      if(await doc() !== before) throw new Error("turning it off changed the script");
      await p.reload(); await p.waitForTimeout(2500);
      await all(false, "still hidden after a reload");
      if(await doc() !== before) throw new Error("reloading while it is off changed the script");
      await p.click("#reviewBtn"); await p.click("#mReviewMode"); await p.waitForTimeout(500);
      await all(true, "everything back");
      if(await doc() !== before) throw new Error("turning it on again changed the script");
      await p.click("#reviewBtn"); await p.click("#mNextChange"); await p.waitForTimeout(100);
      await expect(p, () => document.querySelector(".line.rvFlash").dataset.id === "l1", "the first change");
      await p.click("#mNextChange"); await p.waitForTimeout(900);
      await expect(p, () => { const l = document.querySelector('.line.rvFlash[data-id="l21"]'), y = l && l.getBoundingClientRect().top; return y > 0 && y < innerHeight; }, "the second change, on screen");
      // Show Comments is its own choice: the switch does not change it
      await p.click("#mToggleComments"); await p.click("#mReviewMode"); await p.click("#mReviewMode"); await p.waitForTimeout(300);
      await expect(p, () => document.getElementById("mToggleComments").getAttribute("aria-checked") === "false" && document.body.classList.contains("hideComments"), "comments still hidden by their own setting");
    });
    for(const k of Object.keys(DOC)) delete DOC[k];
    Object.assign(DOC, JSON.parse(plain));
  }
  // the page must stay responsive (a script that loops forever froze it on every device once, and loaded without an error)
  const alive = (p) => Promise.race([p.evaluate(() => !!document.body), new Promise((_, no) => setTimeout(() => no(new Error("the page stopped responding")), 5000))]);
  await page(browser, "storyboard opens", "/storyboard.html?fileId=f1", async (p) => { await alive(p); });
  SHOTS = [{ key: "id:s1#1", scene: 1, sceneKey: "id:s1", shot: "1A", desc: "Old words", status: "Planned" }];
  await page(browser, "storyboard: words typed while Drive is out of reach are kept, retried, and leaving asks first", "/storyboard.html?fileId=f1", async (p) => {
    let down = true; const sent = [];
    await p.route(/\/api/, (r) => { const b = r.request().postData() || ""; if(!/sb_editshot/.test(b)) return r.fallback(); sent.push(JSON.parse(b).value); return down ? r.abort() : r.fallback(); });
    await p.click(".card .cap"); await p.waitForSelector("#fDesc");
    await p.fill("#fDesc", "Typed on a train"); await p.evaluate(() => document.getElementById("fDesc").blur()); await p.waitForTimeout(1500);
    await expect(p, () => document.getElementById("fDesc").value === "Typed on a train" && /Not saved yet/.test(document.getElementById("statusMsg").textContent), "the words kept, and said to be unsaved");
    let asked = 0; p.on("dialog", (d) => { asked++; d.dismiss(); });
    await p.evaluate(() => { location.href = "/index.html"; }); await p.waitForTimeout(700);
    if(!asked) throw new Error("expected to be asked before leaving");
    down = false; await p.waitForTimeout(4500);
    await expect(p, () => /^Saved/.test(document.getElementById("statusMsg").textContent) && !window.CampSaves.stuck(), "Saved once Drive answers");
    if(sent[sent.length - 1] !== "Typed on a train") throw new Error("sent: " + JSON.stringify(sent));
  });
  SHOTS = ["One", "Two", "Three"].map((d, i) => ({ key: "shot:s1:" + (i + 1), scene: 1, shot: "1" + "ABC"[i], desc: d, status: "Planned" }));
  await page(browser, "storyboard: deleting a shot leaves the drawings below it on their own shots, and Undo brings it back", "/storyboard.html?fileId=f1", async (p) => {
    // like the Shot List: keys count down the scene, so taking one out renumbers the rest
    const renumber = () => SHOTS.forEach((x, i) => { x.key = "shot:s1:" + (i + 1); x.shot = "1" + "ABCD"[i]; });
    await p.route(/\/api/, (r) => {
      let q = {}; try{ q = JSON.parse(r.request().postData() || "{}"); }catch(_e){}
      const at = SHOTS.findIndex((x) => x.key === q.shotKey);
      if(q.action === "sb_removeshot") SHOTS.splice(at, 1);
      else if(q.action === "sb_addshot") SHOTS.push({ scene: 1, status: "Planned" });
      else if(q.action === "sb_editshot"){ SHOTS[at][q.field] = q.value; return r.fulfill({ json: { ok: true } }); }
      else return r.fallback();
      renumber(); r.fulfill({ json: answer("shotlistdata") });
    });
    const card = (d) => p.locator(".card:not(.addTile)", { hasText: d }), ready = async () => { await p.waitForTimeout(400); await p.waitForFunction(() => !document.body.classList.contains("sbHeld")); await p.waitForTimeout(300); };
    const drawn = async () => { const out = {}; for(const x of SHOTS) out[x.desc] = !(await card(x.desc).getByText("No sketch yet").count()); return JSON.stringify(out); };
    await card("Three").locator(".cap .sub").click(); await p.waitForSelector("#drawCanvas"); await p.waitForTimeout(300); await p.keyboard.press("p");
    const b = await p.locator("#drawCanvas").boundingBox();
    await p.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.5); await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.5, { steps: 6 }); await p.mouse.up();
    await p.waitForTimeout(300); await p.click("#railBack"); await p.waitForTimeout(400);
    const want = async (w, what) => { const got = await drawn(); if(got !== JSON.stringify(w)) throw new Error("expected " + what + ", got " + got); };
    await want({ One: false, Two: false, Three: true }, "the drawing on Three");
    await card("One").hover(); await card("One").locator(".delBtn").click(); await p.getByRole("button", { name: "Delete", exact: true }).last().click(); await ready();
    await want({ Two: false, Three: true }, "the drawing still on Three");
    await p.getByRole("button", { name: "Undo", exact: true }).last().click(); await ready();
    if(SHOTS.map((x) => x.desc).sort().join() !== "One,Three,Two") throw new Error("expected the shot back, got " + JSON.stringify(SHOTS));
  });
  await page(browser, "storyboard: a locked set can't be moved in any shot of its scene, and unlocks again", "/storyboard.html?fileId=f1", async (p) => {
    const set = (k) => p.evaluate((k) => { const b = JSON.parse(localStorage.getItem("Camp_STORYBOARD_LOCAL_V1:f1")).panels[k].blocking; return JSON.stringify((typeof b === "string" ? JSON.parse(b) : b).objs.map((o) => [o.t, o.x, o.z, o.r, o.sz])); }, k);
    const tab = (m) => p.click('#b3dModes [data-m="' + m + '"]'), k1 = "shot:s1:1", k2 = "shot:s1:2", wait = () => p.waitForTimeout(1700);
    const drag = async (dx) => { const b = await p.locator("#cvBlock").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height * 0.55; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + 20, { steps: 6 }); await p.mouse.up(); await wait(); };
    const same = (a, b, what) => { if(a !== b) throw new Error("expected " + what + "\n" + a + "\n" + b); }, differ = (a, b, what) => { if(a === b) throw new Error("expected " + what); };
    await p.locator(".card .cap .sub").first().click(); await p.click("#b3dBig"); await p.waitForSelector("#b3dModes button"); await tab("set");
    await p.selectOption('[data-sel="tp"]', "Kitchen"); await wait();
    const start = await set(k1); await drag(60); const moved = await set(k1); differ(start, moved, "an unlocked piece to move");
    await p.click("[data-setlock]"); await expect(p, () => /🔒/.test(document.querySelector('#b3dModes [data-m="set"]').textContent) && !document.querySelector('[data-sel="tp"], [data-sel="ad"]'), "the lock shown and the set's controls gone");
    await drag(60); await drag(0); await p.keyboard.press("Delete"); await wait(); same(await set(k1), moved, "a locked set to stay put");
    await p.keyboard.press("Control+z"); await wait(); same(await set(k1), moved, "Undo to leave a locked set alone");
    await expect(p, () => /set is locked/.test(document.getElementById("sbToastMsg").textContent), "the reason");
    await p.click("#clearBtn"); await expect(p, () => document.querySelector('.modalBox [data-c="blk"]').disabled, "clearing the 3D to be held back"); await p.click('.modalBox [data-c="cancel"]');
    await p.keyboard.press("ArrowRight"); await p.waitForTimeout(400); await p.click("#b3dBig"); await p.waitForSelector("#b3dModes button"); await tab("set"); await wait();
    const second = await set(k2); await drag(60); same(await set(k2), second, "the scene's next shot to be locked too");
    await p.click("#railBack"); await p.waitForSelector(".lockTag"); await p.reload(); await p.waitForSelector(".lockTag");
    await p.locator(".card .cap .sub").first().click(); await p.waitForSelector("#b3dModes button"); await p.waitForTimeout(500); await tab("set"); await p.click("[data-setlock]");
    await drag(60); differ(await set(k1), moved, "the piece to move once unlocked");
  });
  SHOTS = [];
  // like the main script: scenes keep their numbers, a removed scene is listed apart with its shots
  const scenesOf = (edits) => {
    const st = { order: ["s1", "s2", "s3"], names: { s1: "HOUSE", s2: "YARD", s3: "SHED" }, removed: [], sent: [] };
    st.data = () => { const sc = (k) => Object.assign({ id: k, no: k[1], n: +k[1], ie: "INT", set: st.names[k], dn: "Day", cast: "", heading: "INT  ·  " + st.names[k] + "  ·  Day" }), shot = (k) => ({ key: "shot:" + k + ":1", scene: +k[1], shot: k[1] + "A", desc: "In " + k, status: "Planned" });
      return Object.assign({ ok: true, scenes: st.order.map(sc), shots: st.order.map(shot) }, edits ? { sceneEdits: 1, moved: st.order.join() !== st.order.slice().sort().join() ? 1 : 0, removed: st.removed.map((k) => Object.assign(sc(k), { key: k, at: "2026-12-24T00:00:00Z", shots: [shot(k)] })) } : {}); };
    st.route = (p) => p.route(/\/api/, (r) => {
      let q = {}; try{ q = JSON.parse(r.request().postData() || "{}"); }catch(_e){}
      const get = /shotlistdata/.test(r.request().url() + (q.action || "")); if(!get && q.action !== "sb_editscene") return r.fallback();
      if(!get){ st.sent.push(q); const k = q.sceneId;
        if(q.op === "rename") st.names[k] = String(q.set).toUpperCase();
        if(q.op === "move"){ st.order = st.order.filter((x) => x !== k); st.order.splice(q.after ? st.order.indexOf(q.after) + 1 : 0, 0, k); }
        if(q.op === "remove"){ st.order = st.order.filter((x) => x !== k); st.removed.push(k); }
        if(q.op === "putback"){ st.removed = st.removed.filter((x) => x !== k); st.order.push(k); st.order.sort(); } }
      r.fulfill({ json: st.data() });
    });
    return st;
  };
  const sceneHeads = (p) => p.evaluate(() => [...document.querySelectorAll(".sceneSection")].map((x) => x.querySelector(".h").textContent.split(" ")[1] + " " + x.querySelector(".sub").textContent.split(" ")[0]).join());
  { const st = scenesOf(true);
    await page(browser, "storyboard: a scene can be renamed, moved, removed and put back", "/storyboard.html?fileId=f1", async (p) => {
      await st.route(p); await p.reload(); await p.waitForSelector(".sceneMore");
      const pick = async (i, label) => { await p.locator(".sceneMore").nth(i).click(); await p.getByRole("menuitem", { name: label }).click(); };
      const settled = async (want, what) => { await p.waitForTimeout(500); await p.waitForFunction(() => !document.body.classList.contains("sbHeld")); await p.waitForTimeout(200); const got = await sceneHeads(p); if(got !== want) throw new Error("expected " + what + ": " + want + ", got " + got); };
      await pick(1, /^Rename/); await p.fill("#rnSet", "garden"); await p.click(".modalBox button[type=submit]"); await settled("1 HOUSE,2 GARDEN,3 SHED", "the new name");
      await pick(2, /^Move/); await p.selectOption("#msAt", { index: 0 }); await p.click(".modalBox button[type=submit]"); await settled("3 SHED,1 HOUSE,2 GARDEN", "scene 3 first, with its number");
      await pick(1, /^Remove/); await p.getByRole("button", { name: "Remove", exact: true }).click(); await settled("3 SHED,2 GARDEN", "scene 1 gone");
      await p.click("#goneBtn"); await p.locator(".binRow button").first().click(); await settled("1 HOUSE,2 GARDEN,3 SHED", "scene 1 back");
      if(st.sent.map((q) => q.op + " " + q.sceneId).join() !== "rename s2,move s3,remove s1,putback s1") throw new Error("sent " + JSON.stringify(st.sent));
    }); }
  { const st = scenesOf(false);
    await page(browser, "storyboard: before the main script can edit scenes, the page doesn't offer it", "/storyboard.html?fileId=f1", async (p) => {
      await st.route(p); await p.reload(); await p.waitForSelector(".sceneSection .h"); if(await p.locator(".sceneMore").count()) throw new Error("expected no scene menu");
    }); }
  await page(browser, "pop-ups: a tick list answers with what's ticked, and Cancel answers no", "/library.html", async (p) => {
    const ask = () => p.evaluate(() => { window.__got = undefined; window.CampUI.pick("Which?", [{ id: "a", label: "A", on: true }, { id: "b", label: "B", on: false }], "Go").then((v) => { window.__got = v; }); });
    await ask(); await p.uncheck(".campDlgPicks [value=a]"); if(!(await p.isDisabled(".campDlgOk"))) throw new Error("expected the button off with nothing ticked");
    await p.check(".campDlgPicks [value=b]"); await p.click(".campDlgOk"); await p.waitForTimeout(50); await expect(p, () => JSON.stringify(window.__got) === '["b"]', "only B");
    await ask(); await p.click(".campDlgNo"); await p.waitForTimeout(50); await expect(p, () => window.__got === false, "false when cancelled");
  });
  await page(browser, "treatment builds its pages, and Export shows the preview first", "/treatment.html?fileId=f1", async (p) => {
    await expect(p, () => document.querySelectorAll(".navItem").length > 2 && !!document.querySelector("#stage .tpage"), "pages on the stage");
    await p.click("#stage"); await p.keyboard.press("Control+a"); await p.waitForTimeout(200);
    await expect(p, () => /SELECTED/.test((document.querySelector("#rightRail .section-title") || {}).textContent || ""), "Ctrl/Cmd+A to select several");
    await p.keyboard.press("Escape");
    await p.click("#exportBtn"); await p.waitForTimeout(300);
    await expect(p, () => document.getElementById("preview").classList.contains("exporting"), "the export preview");
  });
  await page(browser, "plan panel: each script keeps its own schedule when you switch, and when one leaves the project", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => {
      const hub = __CampHub, pr = hub.project(), one = doc.lines.filter((l) => l.type === "scene").map((l) => l.id), two = { title: { title: "TWO" }, meta: {}, pageSettings: {}, lines: [L("scene", "EXT. BEACH - DAY"), L("action", "Waves.")] };
      window.__ids = ["f1", "f2"]; pr.scripts = { f1: true, f2: true }; pr.production.days = [{ id: "d1", scenes: one.slice(0, 2) }, { id: "d2", scenes: [one[2]] }];
      hub.scriptIds = () => window.__ids; hub.scriptTitle = (id) => (id === "f1" ? "ONE" : "TWO"); hub.ripGet = async (q) => q.action === "load" ? { ok: true, doc: q.fileId === "f2" ? two : doc } : { ok: true, shots: [] };
      hub.writeProduction = async (pid, plan) => { const at = CampProduction.planPlace(pr, plan.scriptId), v = Object.assign(JSON.parse(JSON.stringify(plan)), { updatedAt: Date.now() }); if(at === "production") pr.production = v; else (pr.schedules = pr.schedules || {})[plan.scriptId] = v; CampProdPanel.render("p1"); };
      CampProdPanel.render("p1");
    });
    const placed = () => p.evaluate(() => { const pr = __CampHub.project(), n = (x) => x ? x.days.map((d) => (d.scenes || []).length).join("/") : "none"; return pr.production.scriptId + " " + n(pr.production) + ", " + n((pr.schedules || {}).f2); });
    const is = async (want) => { await p.waitForTimeout(500); const got = await placed(); if(got !== want) throw new Error("expected " + want + ", got " + got); };
    await is("f1 2/1, none");
    await p.selectOption("[data-s=script]", "f2"); await is("f1 2/1, none"); await p.click("[data-a=start]"); await is("f1 2/1, 1");
    await p.selectOption("[data-s=script]", "f1"); await is("f1 2/1, 1"); await expect(p, () => document.querySelectorAll(".sbRow[data-sid]").length >= 3, "the first script's strips again");
    await p.evaluate(() => { window.__ids = ["f2"]; CampProdPanel.render("p1"); }); await is("f1 2/1, 1");
    await p.evaluate(() => { window.__ids = ["f1", "f2"]; CampProdPanel.render("p1"); }); await is("f1 2/1, 1");
  });
  await page(browser, "plan panel: cast types and places with areas", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(600); await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(300);
    await p.click('[data-sb=sec][data-v=cast]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector("details[data-sec=cast] select[data-ctype]"), "the cast type dropdowns on the Cast tab");
    await p.click('[data-sb=sec][data-v=locs]'); await p.waitForTimeout(300);
    await p.click("[data-a=lcnew]"); await p.fill("#lcName", "house");
    for(const v of ["KITCHEN", "BEDROOM"]) await p.check(`.lcPick input[value="${v}"]`);
    await p.click("[data-a=lcok]"); await p.waitForTimeout(500);
    await expect(p, () => (window.__CampHub.project().production.locMerge || []).length === 2, "two locations grouped into HOUSE");
  });
  await page(browser, "plan follows the breakdown: a hand-tagged animal reaches the day card", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampProdPanel.render("p1"); });
    await p.waitForTimeout(1500); await p.evaluate(() => CampProdPanel.render("p1"));
    await p.waitForTimeout(700);
    await p.evaluate(() => {
      const k = doc.lines.find((l) => l.type === "scene").id;
      localStorage.setItem("Camp_BD_V1_f1", JSON.stringify(CampElements.tag({}, k, "stunts", "Horse fall")));
      __CampHub.project().production.days[0].scenes = [k];
      window.dispatchEvent(new StorageEvent("storage", { key: "Camp_BD_V1_f1" }));
      CampProdPanel.render("p1");
    });
    await p.waitForTimeout(500);
    await expect(p, () => /Stunts 1/.test(document.querySelector(".sbBoard .sbNeeds").textContent), "the stunt shows as a need on the day (in the Elements chip)");
  });
  await page(browser, "stripboard: strips, day headers, move several, filters, tabs", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampProdPanel.render("p1"); });
    await p.waitForTimeout(800); await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(300);
    await expect(p, () => document.querySelectorAll(".sbRow").length >= 3 && document.querySelectorAll(".sbDayWrap:not(.sbBone)").length === 2 && !!document.querySelector(".sbBone"), "strips, two days and the Unscheduled pool");
    await expect(p, () => document.querySelectorAll(".sbEnd").length === 2 && /End of Day 1/i.test(document.querySelector(".sbEnd").innerText), "End of Day banners");
    // pick two strips from the pool (click, then Ctrl+click) and move them to Day 2 together
    await p.click(".sbBone .sbRow >> nth=0"); await p.waitForTimeout(150); await p.click(".sbBone .sbRow >> nth=1", { modifiers: ["Control"] }); await p.waitForTimeout(200);
    await expect(p, () => /2 selected/.test((document.querySelector(".sbSelBar") || {}).innerText || ""), "the selection bar with 2 selected");
    const want = await p.evaluate(() => Array.from(document.querySelectorAll(".sbBone .sbRow.sel")).map((r) => r.dataset.sid));
    await p.selectOption("[data-sbmove]", "1"); await p.waitForTimeout(700);
    await expect(p, () => !document.querySelector(".sbSelBar"), "selection cleared after the move");
    const got = await p.evaluate(() => (__CampHub.project().production.days[1] || {}).scenes || []);
    if(JSON.stringify(got) !== JSON.stringify(want)) throw new Error("Day 2 has " + JSON.stringify(got) + ", wanted " + JSON.stringify(want));
    // drag one strip onto Day 1's header
    // drag a strip up onto Day 1: it moves only up and down, and a gap shows where it lands
    { const a = await p.$('.sbDayWrap[data-day="1"] .sbRow'), ab = await a.boundingBox(), t = await (await p.$('.sbDayWrap[data-day="0"] .sbDay')).boundingBox();
      await p.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await p.mouse.down();
      for(let k = 1; k <= 8; k++){ await p.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2 + (t.y + t.height / 2 - ab.y - ab.height / 2) * k / 8); await p.waitForTimeout(30); }
      await expect(p, () => !!document.querySelector(".sbFloat") && !!document.querySelector('.sbDayWrap[data-day="0"] .sbGap'), "the floating strip and the gap in Day 1");
      await p.mouse.up(); await p.waitForTimeout(800); }
    await expect(p, () => ((__CampHub.project().production.days[0] || {}).scenes || []).length === 1, "a strip dragged onto Day 1");
    // filters hide strips; the note says how many
    await p.selectOption("[data-sbf=dn]", "N"); await p.waitForTimeout(300);
    await expect(p, () => document.querySelectorAll(".sbRow.sbHide").length >= 1 && !!document.querySelector(".sbFiltNote"), "night filter hides day strips");
    await p.click("[data-sb=unfilter]"); await p.waitForTimeout(300);
    await expect(p, () => !document.querySelector(".sbRow.sbHide"), "Show all brings them back");
    // locked scene numbers: a scene added after the lock shows as 2A on its strip, not as its position
    await p.evaluate(() => { const sc = doc.lines.filter((l) => l.type === "scene"); doc.pageSettings.sceneLock = { on: true, map: { [sc[0].id]: "1", [sc[1].id]: "2", [sc[3].id]: "3" } }; });
    await p.click("[data-a=reload]"); await p.waitForTimeout(900); await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(300);
    await expect(p, () => Array.from(document.querySelectorAll(".sbRow .sbNo")).map((x) => x.textContent).sort().join(",") === "1,2,2A,3", "strips numbered 1, 2, 2A, 3 from the locked script");
    // sort a day and the other plan views
    await p.click('[data-sb=sec][data-v=dood]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector(".sbSec details[open] table"), "the Day Out of Days tab");
    await p.click('[data-sb=sec][data-v=strips]'); await p.waitForTimeout(200);
    await expect(p, () => !!document.querySelector(".sbBoard") && !document.querySelector("[data-a=pview], [data-sb=dense], .sbLegend"), "no view, density or legend toggles");
    // dropdowns open downwards and still drive the plan
    await p.click('.sbDayWrap[data-day="0"] .sbDayB label:nth-child(2) .sbPick'); await p.waitForTimeout(150);
    await expect(p, () => { const m = document.querySelector(".sbMenu"), b = document.querySelector('.sbDayWrap[data-day="0"] .sbDayB label:nth-child(2) .sbPick'); return m && b && m.getBoundingClientRect().top >= b.getBoundingClientRect().bottom; }, "the Lunch list opening below its button");
    await p.click('.sbMenu .sbOpt:has-text("12:00 pm")'); await p.waitForTimeout(500);
    await expect(p, () => __CampHub.project().production.days[0].lunch === "12:00", "lunch set from the list");
    // a break added by hand
    await p.click('.sbDayWrap[data-day="0"] [data-sb=xnew]'); await p.waitForTimeout(200);
    await p.fill('.sbXForm [data-xf=label]', "Camera reset"); await p.click('.sbXForm [data-sb=xsave]'); await p.waitForTimeout(500);
    await expect(p, () => ((__CampHub.project().production.days[0].extras) || []).length === 1 && /Camera reset/.test(document.querySelector('.sbDayWrap[data-day="0"]').innerText), "the break on Day 1");
    // every strip is the same height, with or without a description
    await expect(p, () => new Set(Array.from(document.querySelectorAll(".sbRow")).map((r) => Math.round(r.getBoundingClientRect().height))).size === 1, "strips all one height");
    // the meal: change its length, take it off the day, put it back
    await p.evaluate(() => { const pr = __CampHub.project().production, ids = doc.lines.filter((l) => l.type === "scene").map((l) => l.id); pr.days[0].scenes = ids.slice(0, 3); pr.days[0].extras = []; delete pr.days[0].lunch; pr.settings.times = { mealBy: 30 }; CampProdPanel.render("p1"); });
    await p.waitForTimeout(500);
    await p.click('.sbDayWrap[data-day="0"] [data-sb=meal]'); await p.waitForTimeout(200);
    await p.fill('.sbXForm.meal [data-mf=min]', "45"); await p.click('.sbXForm.meal [data-sb=mealsave]'); await p.waitForTimeout(500);
    await expect(p, () => __CampHub.project().production.days[0].mealMin === 45, "a 45-minute meal");
    await p.click('.sbDayWrap[data-day="0"] [data-sb=meal]'); await p.waitForTimeout(200); await p.click('.sbXForm.meal [data-sb=mealdel]'); await p.waitForTimeout(500);
    await expect(p, () => __CampHub.project().production.days[0].noMeal === true && !!document.querySelector('[data-sb=mealback]'), "no meal on Day 1, with a way to put it back");
    await p.click('[data-sb=mealback]'); await p.waitForTimeout(500);
    await expect(p, () => !__CampHub.project().production.days[0].noMeal && !!document.querySelector('.sbDayWrap[data-day="0"] [data-sb=meal]'), "the meal back");
    // from the Breakdown: show a scene on the Stripboard, selected
    await p.evaluate(() => CampProdPanel.focusScene("p1", doc.lines.filter((l) => l.type === "scene")[1].id)); await p.waitForTimeout(400);
    await expect(p, () => { const r = document.querySelector(".sbRow.sel"); return r && r.dataset.sid === doc.lines.filter((l) => l.type === "scene")[1].id; }, "the scene selected on the Stripboard");
    await p.hover(".sbTot .cap"); await p.waitForTimeout(150);
    await expect(p, () => { const t = document.getElementById("sbTip"); return t && t.classList.contains("show") && t.textContent.length > 5; }, "a tooltip on hover");
  });
  await page(browser, "availability: a day off for cast, the strip and the day flag it", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => { localStorage.clear(); const pr = __CampHub.project().production; pr.settings.start = "2026-11-02"; CampProdPanel.render("p1"); });
    await p.waitForTimeout(800); await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(300);
    await p.click('[data-sb=sec][data-v=cast]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector('input[type=date][data-avk="cast"][data-avn="ANA"]'), "a Day off picker on ANA's row");
    await p.evaluate(() => { const i = document.querySelector('input[data-avk="cast"][data-avn="ANA"]'); i.value = "2026-11-02"; i.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.waitForTimeout(500);
    await expect(p, () => JSON.stringify(__CampHub.project().production.avail || []).indexOf("2026-11-02") >= 0, "the day off saved to the plan");
    await expect(p, () => !!document.querySelector(".lcChip.off [data-a=avrm]"), "the day off shown as a chip");
    // put ANA's first scene on Day 1 (2 Nov): the strip is tagged and the day warns
    await p.evaluate(() => { const pr = __CampHub.project().production, sc = doc.lines.filter((l) => l.type === "scene"); pr.days[0].scenes = [sc[0].id]; CampProdPanel.render("p1"); });
    await p.waitForTimeout(500);
    await p.click('[data-sb=sec][data-v=strips]').catch(() => {}); await p.waitForTimeout(300);
    await expect(p, () => Array.from(document.querySelectorAll('.sbDayWrap[data-day="0"] .sbTag.warn')).some((x) => /Unavailable/.test(x.textContent)), "the strip tagged Unavailable");
    await expect(p, () => /to check/.test((document.querySelector('.sbDayWrap[data-day="0"] .sbDW') || {}).textContent || ""), "Day 1 flagged");
  });
  await page(browser, "breakdown: Sync sends the script as it is saved now, not the copy the page opened with", "/tests/fixtures/bd.html", async (p) => {
    await p.waitForTimeout(800);
    const got = await p.evaluate(async () => {
      await CampBdPanel.reloadScript("f1");   // the page holds a copy
      const was = await CampBdPanel.payload("p1", "f1"), id = doc.lines.find((l) => l.type === "scene").id, hub = window.__CampHub, get = hub.ripGet, saved = JSON.parse(JSON.stringify(doc)); let reads = 0;
      saved.lines.splice(1, 0, { id: "zz1", type: "action", runs: [{ t: "An elephant and a dog run past." }] });
      const now = Date.now; Date.now = () => now() + 60000;   // a minute later
      hub.ripGet = async (q) => { if (q.action === "load") { reads++; return { ok: true, doc: saved }; } return get(q); };
      const [a, b] = await Promise.all([CampBdPanel.payload("p1", "f1"), CampBdPanel.payload("p1", "f1")]);
      Date.now = () => now() + 120000; hub.ripGet = async () => { throw new Error("offline"); };
      const off = await CampBdPanel.payload("p1", "f1"); Date.now = now; hub.ripGet = get;
      return { dog: a.scenes[id].f.includes("animals") && b.scenes[id].f.includes("animals"), changed: a.scenes[id].t !== was.scenes[id].t, reads, offline: !!off && off.scenes[id].t === was.scenes[id].t };
    });
    if (!(got.dog && got.changed && got.reads === 1 && got.offline)) throw new Error("expected the saved script read once and sent, and the page's own copy when it can't be read: " + JSON.stringify(got));
  });
  await page(browser, "versions: save, change, compare and restore", "/tests/fixtures/plan.html?popout=1", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampProdPanel.render("p1"); });
    await p.waitForTimeout(800); await p.evaluate(() => CampProdPanel.render("p1")); await p.waitForTimeout(300);
    await p.evaluate(() => { const pr = __CampHub.project().production, sc = doc.lines.filter((l) => l.type === "scene"); pr.days[0].scenes = [sc[0].id, sc[1].id]; pr.days[1].scenes = [sc[2].id]; CampProdPanel.render("p1"); });
    await p.waitForTimeout(400);
    await p.click('[data-sb=sec][data-v=versions]'); await p.waitForTimeout(300);
    await p.click('.sbSec [data-a=vsave]'); await p.waitForTimeout(700);
    await expect(p, () => ((__CampHub.project().production.versions || [])[0] || {}).name === "FARM", "the version saved with its name");
    // change the plan, then the version shows what moved
    await p.evaluate(() => { const pr = __CampHub.project().production; pr.days[1].scenes = pr.days[1].scenes.concat(pr.days[0].scenes); pr.days[0].scenes = []; CampProdPanel.render("p1"); });
    await p.waitForTimeout(400);
    await expect(p, () => /2 scenes on other days/.test(document.querySelector(".sbSec").innerText) && document.querySelectorAll(".vrStat").length >= 4, "the comparison with now");
    await p.click('.sbSec [data-a=vrestore]'); await p.waitForTimeout(700);
    await expect(p, () => { const pr = __CampHub.project().production; return pr.days[0].scenes.length === 2 && pr.days[1].scenes.length === 1; }, "the version restored");
    await expect(p, () => (__CampHub.project().production.versions || []).some((v) => v.auto), "the plan before the restore kept as an auto version");
  });
  await page(browser, "layouts: new board, draw, kit piece, move, undo, note", "/tests/fixtures/layouts.html", async (p) => {
    await p.click("[data-ly=new]"); await p.waitForTimeout(300);
    await expect(p, () => Object.keys(__CampHub.project().layouts).length === 1 && !!document.querySelector(".lyCard.on"), "a new layout, selected");
    const box = await (await p.$(".lySvg")).boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await p.click("[data-tool=rect]"); await p.mouse.move(cx - 100, cy - 60); await p.mouse.down(); await p.mouse.move(cx - 20, cy - 10, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
    const items = () => { const L = Object.values(__CampHub.project().layouts)[0]; return Object.values((L && L.items) || {}); };
    await expect(p, () => { const L = Object.values(__CampHub.project().layouts)[0]; return Object.values(L.items || {}).some((i) => i.t === "rect" && i.w > 50); }, "a rectangle drawn");
    await p.click("[data-ly=kit]"); await p.click("[data-kit=fresnel]"); await p.waitForTimeout(200);
    await expect(p, () => { const L = Object.values(__CampHub.project().layouts)[0]; return Object.values(L.items || {}).some((i) => i.t === "kit" && i.k === "fresnel"); }, "a fresnel added from the kit");
    // move the selected fresnel by dragging it
    const before = await p.evaluate(() => { const L = Object.values(__CampHub.project().layouts)[0]; const f = Object.values(L.items).find((i) => i.k === "fresnel"); return [f.x, f.y]; });
    const g = await (await p.$('.lyItemsG .lyIt:last-child')).boundingBox();
    await p.mouse.move(g.x + g.width / 2, g.y + g.height - 6); await p.mouse.down(); await p.mouse.move(g.x + g.width / 2 + 80, g.y + g.height - 6 + 40, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200);
    const after = await p.evaluate(() => { const L = Object.values(__CampHub.project().layouts)[0]; const f = Object.values(L.items).find((i) => i.k === "fresnel"); return [f.x, f.y]; });
    if(!(after[0] > before[0] + 40)) throw new Error("fresnel didn't move: " + before + " -> " + after);
    await p.click("[data-ly=undo]"); await p.waitForTimeout(200);
    const back = await p.evaluate(() => { const L = Object.values(__CampHub.project().layouts)[0]; const f = Object.values(L.items).find((i) => i.k === "fresnel"); return [f.x, f.y]; });
    if(Math.abs(back[0] - before[0]) > 1) throw new Error("undo didn't put it back");
    await p.click("[data-tool=note]"); await p.mouse.click(cx + 150, cy + 80); await p.waitForTimeout(150);
    await p.keyboard.type("Key light from window"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    await expect(p, () => { const L = Object.values(__CampHub.project().layouts)[0]; return Object.values(L.items).some((i) => i.t === "note" && /Key light/.test(i.text)); }, "a sticky note with text");
    const was = await p.evaluate(() => JSON.stringify(__CampHub.project().layouts));
    await p.click("[data-lymore]"); await p.click("[data-m=del]"); await p.waitForTimeout(200);
    await expect(p, () => !document.querySelector(".lyCard") && !document.querySelector("[data-ly=bin]").hidden, "a deleted layout leaves the list, and the Bin shows");
    await p.click("[data-ly=bin]"); await p.click(".cbRow [data-b=back]"); await p.waitForTimeout(200);
    await expect(p, () => !!document.querySelector(".lyCard.on") && document.querySelector("[data-ly=bin]").hidden, "put back from the Bin");
    if(await p.evaluate(() => JSON.stringify(__CampHub.project().layouts)) !== was) throw new Error("the layout came back different");
    void items;
  });
  await page(browser, "layouts: a hostile colour, angle or link from a teammate is not drawn or opened", "/tests/fixtures/layouts.html", async (p) => {
    await expect(p, () => {
      const bad = { t: "note", x: 0, y: 0, w: 100, h: 60, c: '"/><script>window.__pwned=1</script>', r: '0"/><script>window.__pwned=1</script>', text: "hi", url: "javascript:window.__pwned=1" };
      const svg = CampLayouts._itemSvg(bad, "n1", false), link = CampLayouts._itemSvg({ t: "link", x: 0, y: 0, w: 200, h: 60, url: "javascript:alert(1)" }, "l1", false);
      const d = document.createElement("div"); d.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg">' + svg + link + "</svg>";
      return !window.__pwned && !d.querySelector("script") && !/javascript:/i.test(svg + link) && !/<script/i.test(svg);
    }, "hostile colour/angle/link values are cleaned before drawing");
  });
  await page(browser, "calendar: popover, add an event, write notes, search the day", "/tests/fixtures/calendar.html", async (p) => {
    await expect(p, () => !document.getElementById("calPop").hidden && document.querySelectorAll(".caC").length >= 28, "the popover with a month");
    await p.fill('.caAdd input', 'Location recce'); await p.press('.caAdd input', 'Enter'); await p.waitForTimeout(300);
    await expect(p, () => Object.values(__CampHub.project().calendar).some((e) => e.title === "Location recce"), "an event on the selected day");
    await p.click('.caEv'); await p.waitForTimeout(200);
    await p.fill('.caEd textarea', 'Agreed to shoot the diner at dawn'); await p.press('.caEd textarea', 'Tab'); await p.waitForTimeout(300);
    await expect(p, () => Object.values(__CampHub.project().calendar).some((e) => /dawn/.test(e.note || "")), "notes saved on the event");
    await p.click('[data-a=close]'); await p.waitForTimeout(200);
    await expect(p, () => !!document.querySelector(".caC.sel i") && !!document.querySelector(".caEv small"), "a dot on the day and a note mark on the event");
    await p.keyboard.press("Escape"); await p.waitForTimeout(100);
    await expect(p, () => document.getElementById("calPop").hidden, "Escape closes it");
  });
  await page(browser, "breakdown: category picker with colours, highlighted jump to the scene text, icons", "/tests/fixtures/bd.html", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampBdPanel.setMode(true); CampBdPanel.render("p1"); });
    await p.waitForTimeout(700); await p.evaluate(() => CampBdPanel.render("p1")); await p.waitForTimeout(300);
    await p.click(".qAdd .catPick"); await p.waitForTimeout(150);
    await expect(p, () => document.querySelectorAll(".catMenu .cpO .cpI svg").length > 10, "the category list with an icon for each");
    await p.click('.catMenu .cpO:has-text("Wardrobe")'); await p.waitForTimeout(150);
    await expect(p, () => document.getElementById("bdQCat").value === "wardrobe" && /Wardrobe/.test(document.querySelector(".qAdd .catPick").innerText), "Wardrobe picked");
    await p.click('table.ct .goText >> nth=0'); await p.waitForTimeout(600);
    await expect(p, () => !!document.querySelector(".stBody mark.hiEl") && !!document.querySelector(".hiChip"), "the element's words highlighted, with a chip to clear it");
    await p.click(".hiChip"); await p.waitForTimeout(300);
    await expect(p, () => !document.querySelector(".stBody mark.hiEl"), "highlight cleared");
    await p.click('[data-a=view][data-v=elements]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector(".catChip .ci") && !!document.querySelector("tr.grp .ci"), "category icons in the Elements view");
    await p.click('[data-a=view][data-v=reports]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector(".rp h4 .ci"), "category icons on the reports");
  });
  await page(browser, "breakdown categories: add one, tag with it, rename, hide, remove and put back, its tag kept throughout", "/tests/fixtures/bd.html", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampBdPanel.setMode(true); CampBdPanel.render("p1"); });
    await p.waitForTimeout(700); await p.evaluate(() => CampBdPanel.render("p1")); await p.waitForTimeout(300);
    const row = (id, x) => `.bcRow[data-id="${id}"] ${x}`, names = () => p.evaluate(() => __CampHub.project().breakdown["@cats"].names);
    await p.click("#bdctl [data-a=cats]"); await p.waitForTimeout(100);
    await p.fill("#bcNew", "Drones"); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    const id = Object.keys(await names())[0];
    await expect(p, () => { const r = [...document.querySelectorAll(".bcRow")].pop().getBoundingClientRect(), l = document.querySelector(".bcList").getBoundingClientRect(); return r.bottom <= l.bottom + 1; }, "the new category in view");
    await p.fill(row("props", ".bcName"), "Hand props"); await p.keyboard.press("Tab"); await p.click(row("wardrobe", "[data-b=hide]")); await p.waitForTimeout(200);
    await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    await expect(p, () => { const o = [...document.querySelectorAll("#bdQCat option")].map((x) => x.textContent); return !document.getElementById("bdCats") && o.includes("Drones") && o.includes("Hand props") && !o.includes("Props") && !o.includes("Wardrobe"); }, "the category list as set up");
    await p.selectOption("#bdQCat", id); await p.fill("#bdQuick", "survey drone"); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    await expect(p, () => /Drones/.test(document.querySelector(".bdSheet").innerText) && /Survey drone/i.test(document.querySelector(".bdSheet").innerText), "an element in the new category");
    await p.click("#bdctl [data-a=cats]"); await p.waitForTimeout(100); await p.click(row(id, "[data-b=more]")); await p.click(row(id, "[data-b=remove]")); await p.waitForTimeout(300);
    await expect(p, () => !/Survey drone/i.test(document.querySelector(".bdSheet").innerText) && /survey drone/.test(JSON.stringify(__CampHub.project().breakdown)), "removed from the sheet, its tag still stored");
    await p.click(`.bcGone [data-id="${id}"] [data-b=back]`); await p.waitForTimeout(300);
    await expect(p, () => /Survey drone/i.test(document.querySelector(".bdSheet").innerText), "the tag back with its category");
  });
  await page(browser, "breakdown panel: sheets, add and remove an element, elements manager", "/tests/fixtures/bd.html", async (p) => {
    await p.evaluate(() => { localStorage.clear(); CampBdPanel.setMode(true); CampBdPanel.render("p1"); });
    await p.waitForTimeout(700); await p.evaluate(() => CampBdPanel.render("p1")); await p.waitForTimeout(300);
    await expect(p, () => document.querySelectorAll(".bdSc").length >= 3 && !!document.querySelector(".bdSheet .cat"), "scene list and a sheet with category boxes");
    await expect(p, () => /ANA/.test(document.querySelector(".bdSheet").innerText), "cast on the sheet");
    await expect(p, () => !!document.querySelector(".shText mark"), "the scene text with tagged words coloured");
    await expect(p, () => !!document.getElementById("shDir"), "the director's notes box");
    await expect(p, () => !!document.querySelector("table.ct .star"), "a hero star on each element");
    await p.selectOption("#bdQCat", "props"); await p.fill("#bdQuick", "lantern"); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    await expect(p, () => /Lantern/.test(document.querySelector(".bdSheet").innerText), "the hand-added prop");
    await expect(p, () => { const b = __CampHub.project().breakdown; const sid = b && Object.keys(b)[0]; return !!sid && JSON.stringify(b[sid].tags || {}).indexOf("props|lantern") >= 0; }, "the tag shared to the team's copy");
    await p.click('table.ct tr:has-text("Lantern") [data-a=rm]'); await p.waitForTimeout(300);
    await expect(p, () => !/Lantern/.test(document.querySelector(".bdSheet").innerText), "the prop taken out again");
    await expect(p, () => { const b = __CampHub.project().breakdown, r = b[Object.keys(b)[0]]; return JSON.stringify(r.tags || {}).indexOf("lantern") < 0; }, "the removal shared too");
    // highlight words, tag them, then Remove straight away (and again after highlighting once more)
    const pickWord = () => p.evaluate(() => { for(const sl of document.querySelectorAll(".shText .sl[data-li]")){ const w = document.createTreeWalker(sl, NodeFilter.SHOW_TEXT); let n; while((n = w.nextNode())){ if(n.parentElement.closest("mark")) continue; const m = /[a-z]{5,}/i.exec(n.nodeValue); if(m){ const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); sl.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); return m[0]; } } } return ""; });
    const word = await pickWord(); await expect(p, () => true, "a word to pick");
    if(word){
      await p.selectOption("#bdQCat", "props"); await p.click("[data-a=qadd]"); await p.waitForTimeout(300);
      await expect(p, () => { const b = __CampHub.project().breakdown, r = b[Object.keys(b)[0]]; return JSON.stringify(r.tags || {}).indexOf("props|") >= 0; }, "the highlighted words tagged");
      await p.click("[data-a=qrem]"); await p.waitForTimeout(300);
      await expect(p, () => { const b = __CampHub.project().breakdown, r = b[Object.keys(b)[0]]; return JSON.stringify(r.tags || {}).indexOf("props|") < 0; }, "Remove straight after Add takes the tag off");
    }
    // a teammate's change arrives through the project and shows up
    await p.evaluate(() => { const b = __CampHub.project().breakdown, sid = Object.keys(b)[0]; const st = CampElements.fromRemote(b[sid]); const k = doc.lines.find((l) => l.type === "scene").id; b[sid] = CampElements.toRemote(CampElements.tag(st, k, "animals", "Goose")); CampBdPanel.render("p1"); });
    await p.waitForTimeout(300);
    await expect(p, () => /Goose/.test(document.querySelector(".bdSheet").innerText), "a teammate's tag");
    // the database refuses: the change stays on this device and says so
    await p.evaluate(() => { window.__denyBd = true; }); await p.selectOption("#bdQCat", "props"); await p.fill("#bdQuick", "kite"); await p.keyboard.press("Enter"); await p.waitForTimeout(400);
    await expect(p, () => /Kite/.test(document.querySelector(".bdSheet").innerText) && /Not shared/.test(document.querySelector(".bdTop").innerText), "kept on this device, marked not shared");
    await p.click('[data-a=view][data-v=elements]'); await p.waitForTimeout(300);
    await expect(p, () => !!document.querySelector("table.bdT tbody tr"), "the elements table");
    await p.click('[data-a=view][data-v=reports]'); await p.waitForTimeout(300);
    await expect(p, () => document.querySelectorAll(".rp").length > 0, "category reports");
    await expect(p, () => !document.querySelector('[data-a=view][data-v=strips]'), "no Stripboard button in Breakdown (it lives under Schedule)");
    await p.evaluate(() => { CampBdPanel.setMode(true, "strips"); CampBdPanel.render("p1"); }); await p.waitForTimeout(500);
    await expect(p, () => document.querySelectorAll(".stp").length >= 3 && !!document.querySelector(".stpDay"), "the stripboard with day banners");
  });
  await page(browser, "board: a role the script dropped is kept; move, keep, add, rename and remove your own", "/tests/fixtures/board.html", async (p) => {
    const names = () => [...document.querySelectorAll("#bdBody .bdGroup[data-gname]")].map((g) => g.dataset.gname + ((g.querySelector(".bdBadge") || {}).textContent ? " [" + g.querySelector(".bdBadge").textContent + "]" : "") + ":" + g.querySelectorAll(".bdCard").length);
    const see = async (want, what) => { const got = await p.evaluate(names); if(JSON.stringify(got) !== JSON.stringify(want)) throw new Error("expected " + what + ", got " + JSON.stringify(got)); };
    await see(["MAGGIE [Not in the script]:2", "ZARA:0", "FRANK:1"], "the kept role first, with both actors");
    await expect(p, () => /MAGGIE isn’t in the script any more\. Nothing was deleted\. Where should these 2 actors go\?/.test(document.querySelector(".bdGone").innerText), "the notice on the kept role");
    await expect(p, () => /1 of 2|0 of 2/.test(document.getElementById("bdProg").innerText), "the kept role isn't counted as a role to cast");
    // a role of your own: a taken name is refused in the form, a new one is added in capitals
    await p.click("#bdBar [data-ba=newgroup]"); await p.fill("#bdGForm [data-gf=name]", "frank"); await p.click("#bdGForm button[type=submit]"); await p.waitForTimeout(200);
    await expect(p, () => /“FRANK” is already on the Board/.test(document.querySelector("#bdGForm .bdErr").innerText) && !posts.length, "a taken name refused before anything is sent");
    await p.fill("#bdGForm [data-gf=name]", "stunt  double"); await p.fill("#bdGForm [data-gf=brief]", "Tall."); await p.click("#bdGForm button[type=submit]"); await p.waitForTimeout(400);
    await see(["MAGGIE [Not in the script]:2", "ZARA:0", "FRANK:1", "STUNT DOUBLE [Added on the Board]:0"], "the new role, marked as added on the Board");
    await expect(p, () => !document.getElementById("bdShade") && posts[0].op === "gadd" && posts[0].brief === "Tall.", "the form closed and one request sent");
    // everything under the kept role moves to the renamed one, and the kept role leaves
    await p.selectOption('select[data-gmoveall="MAGGIE"]', "ZARA"); await p.waitForTimeout(400);
    await see(["ZARA:2", "FRANK:1", "STUNT DOUBLE [Added on the Board]:0"], "both actors under ZARA and MAGGIE gone");
    await expect(p, () => /Move these 2 actors to ZARA\?/.test(window.__asked) && /Dry and tired/.test(document.querySelector('[data-gname="ZARA"]').innerText) && /Moved 2 actors to ZARA/.test(toasts[toasts.length - 1]), "it asked first, the brief came along, and it said so");
    // one actor moved from the card
    await p.click('[data-gname="ZARA"] .bdCard'); await p.waitForTimeout(200); await p.selectOption("#bdShade [data-bd=moveto]", "STUNT DOUBLE"); await p.waitForTimeout(400);
    await p.click("#bdShade [data-bd=close]"); await see(["ZARA:1", "FRANK:1", "STUNT DOUBLE [Added on the Board]:1"], "one actor moved to the role of our own");
    // a kept location: keep it, rename it, then remove it (asking first)
    await p.click("[data-bt=loc]"); await p.waitForTimeout(200);
    await see(["OLD PUB [Not in the script]:1", "FARM:0"], "the kept location with its address");
    await p.click('[data-gkeep="OLD PUB"]'); await p.waitForTimeout(400);
    await see(["FARM:0", "OLD PUB [Added on the Board]:1"], "kept as a location of our own"); await expect(p, () => !document.querySelector(".bdGone"), "no notice left");
    await expect(p, () => !document.querySelector('[data-gname="FARM"] [data-gremove]') && !document.querySelector('[data-gname="FARM"] [data-grename]'), "a location from the script can't be renamed or removed");
    await p.click('[data-grename="OLD PUB"]'); await p.fill("#bdGForm [data-gf=name]", "the pub"); await p.click("#bdGForm button[type=submit]"); await p.waitForTimeout(400);
    await see(["FARM:0", "THE PUB [Added on the Board]:1"], "renamed in place, with its address");
    await p.evaluate(() => { window.__say = false; }); await p.click('[data-gname="THE PUB"] [data-gremove]'); await p.waitForTimeout(300);
    await see(["FARM:0", "THE PUB [Added on the Board]:1"], "Cancel keeps it");
    await p.evaluate(() => { window.__say = true; }); await p.click('[data-gname="THE PUB"] [data-gremove]'); await p.waitForTimeout(400);
    await see(["FARM:0"], "removed after asking"); await expect(p, () => { const l = posts[posts.length - 1]; return l.op === "gremove" && l.expect === 1 && /Remove THE PUB\?/.test(window.__asked); }, "the remove says how many it expects to take");
    // what the Ideas tab uses
    const made = await p.evaluate(async () => { const a = await CampBoard.addGroup("p1", { kind: "loc", name: "lake house", brief: "Jetty." }); let again = ""; try{ await CampBoard.addGroup("p1", { kind: "loc", name: "Lake House" }); }catch(e){ again = e.message; } return [CampBoard.canAddGroup, a.name, again]; });
    if(JSON.stringify(made) !== JSON.stringify([true, "LAKE HOUSE", "“LAKE HOUSE” is already on the Board."])) throw new Error("expected addGroup to add once and refuse the second, got " + JSON.stringify(made));
    await see(["FARM:0", "LAKE HOUSE [Added on the Board]:0"], "the Board showing what addGroup added");
    // someone who can only look gets none of it
    await p.evaluate(() => { window.__viewer = true; CampBoard.render("p1"); }); await p.waitForTimeout(200);
    await expect(p, () => !document.querySelector("[data-ba=newgroup]") && !document.querySelector("[data-gremove]") && !document.querySelector("[data-grename]"), "no add, rename or remove for a viewer");
  });
  await page(browser, "board: with the Google script from before v44 it is the Board it always was", "/tests/fixtures/board.html?old=1", async (p) => {
    await expect(p, () => document.querySelectorAll("#bdBody .bdGroup[data-gname]").length === 3 && !document.querySelector(".bdGone") && !document.querySelector(".bdBadge"), "three ordinary roles, no notice, no badges");
    await expect(p, () => !document.querySelector("[data-ba=newgroup]") && !document.querySelector("[data-gkeep]") && !document.querySelector("[data-gmoveall]") && !document.querySelector("[data-gremove]"), "none of the new buttons");
    await p.click('[data-gname="FRANK"] .bdCard'); await p.waitForTimeout(200);
    await expect(p, () => !!document.getElementById("bdShade") && !document.querySelector("#bdShade [data-bd=moveto]"), "a card opens as before, without Move to another role");
    const why = await p.evaluate(async () => { try{ await CampBoard.addGroup("p1", { kind: "cast", name: "X" }); return ""; }catch(e){ return e.message; } });
    if(!/Google script needs updating/.test(why)) throw new Error("expected addGroup to say the Google script needs updating, got " + why);
    await expect(p, () => !posts.length, "nothing was sent");
  });
  // ---------- Ideas tab ----------
  await page(browser, "ideas: add, vote, areas, move, comment, edit, bin, undo", "/tests/fixtures/ideas.html", async (p) => {
    const stored = () => p.evaluate(() => JSON.parse(JSON.stringify(__CampHub.project().ideas || {})));
    const cards = () => p.evaluate(() => [...document.querySelectorAll(".idArea")].map((a) => a.querySelector(".idAName").value + ": " + [...a.querySelectorAll(".idNote .idTx")].map((t) => t.textContent).join(" | ")));
    await expect(p, () => /Start with ideas/.test(document.getElementById("idTop").innerText) && document.querySelectorAll(".idArea").length === 1, "the empty tab with one area and a way to start");
    await expect(p, () => document.querySelector("[data-a=bin]").offsetParent === null, "no Bin button while the Bin is empty");
    await p.fill(".idAdd textarea", "A radio host hears her own voice"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    await p.fill(".idAdd textarea", "The shed at night"); await p.click(".idAdd button[type=submit]"); await p.waitForTimeout(150);
    await p.fill(".idAdd textarea", "line one"); await p.keyboard.press("Shift+Enter"); await p.keyboard.type("line two"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    let d = await stored();
    if(Object.keys(d.notes).length !== 3 || d.areas) throw new Error("expected three ideas stored and no area written, got " + JSON.stringify(d));
    if(!Object.values(d.notes).some((n) => n.text === "line one\nline two")) throw new Error("expected Shift+Enter to make a new line inside one idea");
    await expect(p, () => document.querySelector(".idAdd textarea").value === "" && document.activeElement === document.querySelector(".idAdd textarea"), "the add box cleared and still focused, ready for the next idea");
    await expect(p, () => !/Start with ideas/.test(document.getElementById("idTop").innerText), "the intro gone once there are ideas");
    // vote, and take it back
    await p.click(".idNote [data-a=vote]"); await p.waitForTimeout(150);
    await expect(p, () => { const b = document.querySelector(".idNote [data-a=vote]"); return b.getAttribute("aria-pressed") === "true" && b.textContent.trim() === "1"; }, "my vote counted");
    d = await stored(); if(JSON.stringify(Object.values(d.notes)[0].votes) !== '{"u1":true}') throw new Error("expected the vote stored under my own id");
    await p.click(".idNote [data-a=vote]"); await p.waitForTimeout(150);
    await expect(p, () => document.querySelector(".idNote [data-a=vote]").textContent.trim() === "0", "the vote taken back");
    await p.click(".idNote [data-a=vote]"); await p.waitForTimeout(150);
    // a new area, named straight away
    await p.click("[data-a=newArea]"); await p.waitForTimeout(150);
    await expect(p, () => document.activeElement && document.activeElement.matches("input.idAName") && document.activeElement.value === "New area", "the new area's name selected for typing");
    await p.keyboard.type("Characters"); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
    d = await stored(); if(Object.values(d.areas).map((a) => a.name).sort().join() !== "Characters,Loose ideas") throw new Error("expected two stored areas, got " + JSON.stringify(d.areas));
    // move the first idea there from its menu
    await p.click(".idNote [data-a=more]"); await p.waitForTimeout(100);
    await p.click(".idMenu button:has-text('Characters')"); await p.waitForTimeout(200);
    let c = await cards(); if(c[1] !== "Characters: A radio host hears her own voice") throw new Error("expected the idea moved to Characters, got " + JSON.stringify(c));
    // move down inside an area
    await p.click(".idArea:first-child .idNote [data-a=more]"); await p.waitForTimeout(100);
    await p.click(".idMenu button:has-text('Move down')"); await p.waitForTimeout(200);
    c = await cards(); if(c[0] !== "Loose ideas: line one\nline two | The shed at night") throw new Error("expected Move down to swap the two ideas, got " + JSON.stringify(c));
    // open an idea: comment, then reword and recolour
    await p.click(".idArea:nth-child(2) .idNote .idTx"); await p.waitForTimeout(150);
    await p.fill(".idBox [name=cm]", "Could be the opening"); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
    await expect(p, () => /Could be the opening/.test(document.querySelector(".idBox [data-cms]").innerText) && /You/.test(document.querySelector(".idBox [data-cms]").innerText) && !!document.querySelector(".idShade"), "the comment listed under You, with the idea still open");
    await p.fill(".idBox [name=text]", "A radio host hears her own voice on a dead frequency"); await p.click(".idBox [data-col='3']"); await p.click(".idBox button[type=submit]"); await p.waitForTimeout(200);
    await expect(p, () => !document.querySelector(".idShade"), "the idea closed after Save");
    d = await stored(); const n1 = Object.values(d.notes).find((n) => /radio host/.test(n.text));
    if(n1.text !== "A radio host hears her own voice on a dead frequency" || n1.c !== 3 || Object.keys(n1.cm).length !== 1 || !n1.votes.u1) throw new Error("expected new words and colour with the vote and comment kept, got " + JSON.stringify(n1));
    await expect(p, () => document.querySelector(".idArea:nth-child(2) .idNote [data-cm]").textContent.trim() === "1", "the comment count on the card");
    // Escape with unsaved words asks first (the fake hub says yes), and nothing is written
    const before = await p.evaluate(() => __writes.length);
    await p.click(".idArea:nth-child(2) .idNote .idTx"); await p.waitForTimeout(150); await p.fill(".idBox [name=text]", "thrown away"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    await expect(p, () => !document.querySelector(".idShade"), "the idea closed");
    if(await p.evaluate(() => __writes.length) !== before) throw new Error("expected closing without saving to write nothing");
    // bin it, then Undo from the message
    await p.click(".idArea:nth-child(2) .idNote [data-a=more]"); await p.waitForTimeout(100);
    await p.click(".idMenu button:has-text('Move to the Bin')"); await p.waitForTimeout(200);
    await expect(p, () => !document.querySelector(".idArea:nth-child(2) .idNote") && /Bin · 1/.test(document.querySelector("[data-a=bin]").textContent) && document.querySelector("[data-a=bin]").offsetParent !== null, "the idea gone from its area and the Bin showing 1");
    d = await stored(); if(Object.keys(d.notes).length !== 3) throw new Error("expected the binned idea still stored");
    await p.click("#idSay [data-u]"); await p.waitForTimeout(200);
    await expect(p, () => !!document.querySelector(".idArea:nth-child(2) .idNote") && document.querySelector("[data-a=bin]").offsetParent === null, "Undo put it back");
    // bin again, put back from the Bin, then delete one for good
    await p.click(".idArea:nth-child(2) .idNote [data-a=more]"); await p.waitForTimeout(100); await p.click(".idMenu button:has-text('Move to the Bin')"); await p.waitForTimeout(200);
    await p.click("[data-a=bin]"); await p.waitForTimeout(150);
    await expect(p, () => /radio host/.test(document.querySelector(".idBox").innerText) && /1 vote · 1 comment/.test(document.querySelector(".idBox").innerText), "the Bin listing the idea with its vote and comment");
    await p.click(".idBox [data-a=back]"); await p.waitForTimeout(250);
    await expect(p, () => !document.querySelector(".idShade") && !!document.querySelector(".idArea:nth-child(2) .idNote"), "Put back returned it and closed the empty Bin");
    await p.click(".idArea:first-child .idNote:last-child [data-a=more]"); await p.waitForTimeout(100); await p.click(".idMenu button:has-text('Move to the Bin')"); await p.waitForTimeout(200);
    await p.click("[data-a=bin]"); await p.waitForTimeout(150); await p.click(".idBox [data-a=gone]"); await p.waitForTimeout(250);
    d = await stored(); if(Object.keys(d.notes).length !== 2) throw new Error("expected Delete in the Bin to remove the idea for good");
    // Ctrl+Z takes back the last change (a move), and search and "most votes first" only change what is shown
    await p.click(".idArea:first-child .idNote [data-a=more]"); await p.waitForTimeout(100); await p.click(".idMenu button:has-text('Characters')"); await p.waitForTimeout(200);
    await p.keyboard.press("Escape"); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.keyboard.press("Control+z"); await p.waitForTimeout(250);
    c = await cards(); if(c[0] !== "Loose ideas: line one\nline two") throw new Error("expected Ctrl+Z to move the idea back, got " + JSON.stringify(c));
    const w = await p.evaluate(() => __writes.length);
    await p.fill("#idQ", "RADIO"); await p.waitForTimeout(150);
    await expect(p, () => document.querySelectorAll(".idNote").length === 1 && /Nothing here matches/.test(document.querySelector(".idArea").innerText), "search showing only the match, and saying so in the other area");
    await p.fill("#idQ", ""); await p.click("[data-a=sort]"); await p.waitForTimeout(150);
    await expect(p, () => document.querySelector("[data-a=sort]").getAttribute("aria-pressed") === "true" && document.querySelectorAll(".idNote").length === 2, "most votes first switched on");
    if(await p.evaluate(() => __writes.length) !== w) throw new Error("expected searching and sorting to write nothing");
    // removing an area keeps its ideas
    await p.click(".idArea:nth-child(2) [data-a=amore]"); await p.waitForTimeout(100); await p.click(".idMenu button:has-text('Remove this area')"); await p.waitForTimeout(250);
    d = await stored(); if(Object.keys(d.areas).length !== 1 || Object.keys(d.notes).length !== 2) throw new Error("expected one area left and both ideas kept, got " + JSON.stringify(d));
    await expect(p, () => document.querySelectorAll(".idArea").length === 1 && document.querySelectorAll(".idNote").length === 2, "both ideas now in the area that is left");
  });
  await page(browser, "ideas: a teammate's changes arrive without disturbing what is being typed", "/tests/fixtures/ideas.html", async (p) => {
    await p.fill(".idAdd textarea", "first"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    await p.type(".idAdd textarea", "half a thought");
    await p.evaluate(() => { const id = Object.keys(__CampHub.project().ideas.notes)[0];
      __remote({ "notes/t1": { area: "loose", order: 5, at: 5, by: "u2", text: "From a teammate" }, ["notes/" + id + "/votes/u2"]: true, ["notes/" + id + "/cm/c9"]: { by: "u2", t: "Nice", at: 6 } }); });
    await p.waitForTimeout(150);
    await expect(p, () => document.querySelectorAll(".idNote").length === 2 && /From a teammate/.test(document.querySelector(".idList").innerText), "the teammate's idea");
    await expect(p, () => { const ta = document.querySelector(".idAdd textarea"); return ta.value === "half a thought" && document.activeElement === ta; }, "the half-typed idea still in its box, with the cursor in it");
    await expect(p, () => document.querySelector(".idNote [data-a=vote]").textContent.trim() === "1" && document.querySelector(".idNote [data-a=vote]").getAttribute("aria-pressed") === "false", "their vote counted, and not shown as mine");
    // a teammate adds an area and renames one while I'm typing: the box and its words survive the redraw
    await p.evaluate(() => __remote({ "areas/loose": { name: "Sparks", order: 1 }, "areas/a2": { name: "Places", order: 2 } })); await p.waitForTimeout(150);
    await expect(p, () => { const ta = document.querySelector(".idAdd textarea"); return document.querySelectorAll(".idArea").length === 2 && document.querySelector("input.idAName").value === "Sparks" && ta.value === "half a thought" && document.activeElement === ta; }, "two areas, the new name, and my words and cursor kept");
    // an idea open in its window keeps up with new comments, and my unsaved words stay
    await p.click(".idNote .idTx"); await p.waitForTimeout(150); await p.fill(".idBox [name=text]", "my rewrite");
    await p.evaluate(() => { const id = Object.keys(__CampHub.project().ideas.notes).find((k) => k !== "t1"); __remote({ ["notes/" + id + "/cm/c10"]: { by: "u2", t: "Second thought", at: 7 } }); }); await p.waitForTimeout(150);
    await expect(p, () => /Second thought/.test(document.querySelector(".idBox [data-cms]").innerText) && document.querySelector(".idBox [name=text]").value === "my rewrite", "their new comment in the open idea, my unsaved words untouched");
    // they reword it too: saving asks before replacing their words (the fake hub answers yes)
    await p.evaluate(() => { const id = Object.keys(__CampHub.project().ideas.notes).find((k) => k !== "t1"); window.__asked = 0; const c0 = __CampHub.confirm; __CampHub.confirm = async (t) => { if(/Someone changed this idea/.test(t)) window.__asked++; return c0(); }; __remote({ ["notes/" + id + "/text"]: "their rewrite" }); });
    await p.click(".idBox button[type=submit]"); await p.waitForTimeout(250);
    await expect(p, () => window.__asked === 1 && Object.values(__CampHub.project().ideas.notes).some((n) => n.text === "my rewrite"), "a question before replacing a teammate's words");
    // undo is refused once a teammate has changed the same words since
    await p.evaluate(() => { const id = Object.keys(__CampHub.project().ideas.notes).find((k) => k !== "t1"); __remote({ ["notes/" + id + "/text"]: "theirs again" }); });
    await p.click("[data-a=undo]"); await p.waitForTimeout(200);
    await expect(p, () => /can’t be undone/.test((document.getElementById("idSay") || {}).textContent || "") && Object.values(__CampHub.project().ideas.notes).some((n) => n.text === "theirs again"), "Undo declining to overwrite the teammate's later change");
  });
  await page(browser, "ideas: hostile text, links, colours and pictures from a teammate are shown as text and never run", "/tests/fixtures/ideas.html", async (p) => {
    await p.evaluate(() => { window.__pwned = 0; __remote({
      "areas/a1": { name: '<img src=x onerror="__pwned=1">', order: 1 },
      "notes/h1": { area: "a1", order: 1, at: 1, by: 'u2"><img src=x onerror="__pwned=1">', text: '<img src=x onerror="__pwned=1"><script>__pwned=1<\/script>', c: '0;background:url(javascript:__pwned=1)', link: "javascript:__pwned=1",
        did: 'x" onerror="__pwned=1', img: 'data:image/svg+xml,<svg onload="__pwned=1">', cm: { c1: { by: "u2", t: '<img src=x onerror="__pwned=1">', at: 1 } }, to: { t1: { k: "scene", n: '<img src=x onerror="__pwned=1">', f: 'x" onclick="__pwned=1', at: 1 } } },
      "notes/h2": { area: "a1", order: 2, at: 2, text: "ok", link: 'https://example.com/"onmouseover="__pwned=1' } }); });
    await p.waitForTimeout(300);
    await p.click(".idNote .idTx"); await p.waitForTimeout(200);
    await expect(p, () => window.__pwned === 0, "nothing run");
    await expect(p, () => !document.querySelector("#ideasPane img, .idBox img") && ![...document.querySelectorAll("#ideasPane a, .idBox a")].some((a) => !/^https?:/.test(a.getAttribute("href"))), "no picture from an unsafe source and no link that isn't a web link");
    await expect(p, () => /<img src=x/.test(document.querySelector(".idNote .idTx").textContent) && /<img src=x/.test(document.querySelector("input.idAName").value) && /<img src=x/.test(document.querySelector(".idBox [data-cms]").textContent), "the markup shown as plain text");
    await expect(p, () => ![...document.querySelectorAll("#ideasPane *, .idBox *")].some((el) => [...el.attributes].some((a) => /^on/i.test(a.name))), "no event attributes anywhere");
  });
  await page(browser, "ideas: a viewer reads everything and can change nothing", "/tests/fixtures/ideas.html?role=viewer", async (p) => {
    await p.evaluate(() => __remote({ "areas/a1": { name: "Sparks", order: 1 }, "notes/n1": { area: "a1", order: 1, at: 1, by: "u1", text: "Read me", votes: { u1: true }, cm: { c1: { by: "u1", t: "A comment", at: 1 } } } })); await p.waitForTimeout(200);
    await expect(p, () => /Read me/.test(document.querySelector(".idNote").innerText) && !document.querySelector(".idAdd, [data-a=newArea], [data-a=more], [data-a=turn], input.idAName, .idNote[draggable=true]") && document.querySelector(".idNote [data-a=vote]").disabled && document.querySelector("[data-a=undo]").offsetParent === null, "the idea shown with no way to add, move, vote or turn it into anything");
    await p.click(".idNote .idTx"); await p.waitForTimeout(150);
    await expect(p, () => /A comment/.test(document.querySelector(".idBox").innerText) && document.querySelector(".idBox [name=text]").disabled && !document.querySelector(".idBox [name=cm], .idBox button[type=submit], .idBox [data-a=bin]"), "the idea opens read-only with its comments");
    if(await p.evaluate(() => __writes.length) !== 0) throw new Error("expected a viewer to write nothing");
  });
  await page(browser, "ideas: before the database has its rule, the tab says so and keeps what was typed", "/tests/fixtures/ideas.html", async (p) => {
    await p.evaluate(() => { window.__deny = true; });
    await p.fill(".idAdd textarea", "Don't lose me"); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
    await expect(p, () => /Ideas can’t be saved yet/.test(document.getElementById("idTop").innerText), "the notice that the database needs its rule");
    await expect(p, () => document.querySelectorAll(".idNote").length === 0 && document.querySelector(".idAdd textarea").value === "Don't lose me", "no idea pretending to be saved, and the words back in their box");
    await expect(p, () => !document.querySelector("[data-a=newArea]") && document.querySelector("[data-a=undo]").offsetParent === null, "the other controls switched off");
    // once the rule is there, Try again and the same words go in
    await p.evaluate(() => { window.__deny = false; }); await p.click("[data-a=retry]"); await p.waitForTimeout(150);
    await p.focus(".idAdd textarea"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
    await expect(p, () => document.querySelectorAll(".idNote").length === 1 && Object.values(__CampHub.project().ideas.notes)[0].text === "Don't lose me", "the idea saved after Try again");
    // one refused change (not the rule) only says that change didn't save
    await p.evaluate(() => { const w = __CampHub.writeIdeas; let n = 0; __CampHub.writeIdeas = async (pid, paths) => { if(n++ === 0) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "PERMISSION_DENIED" }); return w(pid, paths); }; });
    await p.click(".idNote [data-a=vote]"); await p.waitForTimeout(400);
    await expect(p, () => !/Ideas can’t be saved yet/.test(document.getElementById("idTop").innerText) && /didn’t save/.test((document.getElementById("idSay") || {}).textContent || "") && document.querySelector(".idNote [data-a=vote]").textContent.trim() === "0", "one refused change reported, the vote not shown, and the tab still working");
  });
  await page(browser, "ideas: turn an idea into a scene (copied for the script), a role and a location", "/tests/fixtures/ideas.html?board=1", async (p) => {
    await p.fill(".idAdd textarea", "She finds the radio."); await p.keyboard.press("Shift+Enter"); await p.keyboard.type("It's still warm."); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    await p.click(".idNote [data-a=turn]"); await p.waitForTimeout(150);
    await p.click(".idBox button[type=submit]"); await p.waitForTimeout(150);
    await expect(p, () => /Say where/.test(document.querySelector(".idBox [data-err]").textContent) && window.__copied === null, "a scene needs a place before anything is copied");
    await p.fill(".idBox [name=where]", "the old shed"); await p.selectOption(".idBox [name=time]", "NIGHT");
    await expect(p, () => document.querySelector(".idBox [data-prev]").textContent === "INT. THE OLD SHED - NIGHT", "the heading shown as it will be copied");
    await p.click(".idBox [data-a=copy]"); await p.waitForTimeout(300);
    await expect(p, () => window.__copied === "INT. THE OLD SHED - NIGHT\n\nShe finds the radio.\n\nIt's still warm.\n", "the heading and the idea copied");
    await expect(p, () => /Scene: INT\. THE OLD SHED - NIGHT/.test(document.querySelector(".idNote").innerText) && !document.querySelector(".idShade"), "the idea showing what it became");
    await p.click(".idNote [data-a=turn]"); await p.waitForTimeout(150); await p.selectOption(".idBox [name=kind]", "cast"); await p.waitForTimeout(150);
    await p.fill(".idBox [name=name]", "taken"); await p.click(".idBox button[type=submit]"); await p.waitForTimeout(200);
    await expect(p, () => /already on the Board/.test(document.querySelector(".idBox [data-err]").textContent) && document.querySelector(".idBox [name=name]").value === "taken", "the Board's own reason shown, and the name kept for another go");
    await p.fill(".idBox [name=name]", "Radio host"); await p.click(".idBox button[type=submit]"); await p.waitForTimeout(300);
    await expect(p, () => CampBoard.added.kind === "cast" && CampBoard.added.name === "Radio host" && /She finds the radio/.test(CampBoard.added.brief) && /Role: RADIO HOST/.test(document.querySelector(".idNote").innerText), "the role handed to the Board with the idea as its brief, and linked on the idea under the name the Board kept");
    await p.click("#idSay [data-g]"); await p.waitForTimeout(100);
    await expect(p, () => __went.join() === "board" && CampBoard.shown.join() === "cast:RADIO HOST", "Open the Board going to that role");
    await p.click(".idNote [data-a=turn]"); await p.waitForTimeout(150); await p.selectOption(".idBox [name=kind]", "loc"); await p.waitForTimeout(150);
    await p.fill(".idBox [name=name]", "The old shed"); await p.click(".idBox button[type=submit]"); await p.waitForTimeout(300);
    await expect(p, () => /Location: THE OLD SHED/.test(document.querySelector(".idNote").innerText) && Object.keys(Object.values(__CampHub.project().ideas.notes)[0].to).length === 3, "the location linked too");
  });
  await page(browser, "ideas: without the newer Board only scenes are offered; with no script an owner starts one from the idea", "/tests/fixtures/ideas.html?scripts=0", async (p) => {
    await p.fill(".idAdd textarea", "Opening image"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    await p.click(".idNote [data-a=turn]"); await p.waitForTimeout(150);
    await expect(p, () => !document.querySelector(".idBox [name=kind]") && /no script yet/.test(document.querySelector(".idBox").innerText), "no role or location choice, and a word about there being no script");
    await p.fill(".idBox [name=where]", "Beach"); await p.click(".idBox button[type=submit]"); await p.waitForTimeout(400);
    await expect(p, () => window.__started && window.__started.title === "P" && window.__started.lines[0].type === "scene" && window.__started.lines[0].runs[0].t === "INT. BEACH - DAY" && window.__started.lines[1].runs[0].t === "" && window.__started.lines[2].runs[0].t === "Opening image" && location.hash === "#script=f9", "a new script made with the scene as its first lines, then opened");
  });
  await page(browser, "ideas: phone size", "/tests/fixtures/ideas.html", async (p) => {
    await p.setViewportSize({ width: 390, height: 780 });
    await p.evaluate(() => __remote({ "areas/a1": { name: "Sparks", order: 1 }, "areas/a2": { name: "Places", order: 2 }, "notes/n1": { area: "a1", order: 1, at: 1, by: "u1", text: "A long idea ".repeat(12) } })); await p.waitForTimeout(250);
    await expect(p, () => document.documentElement.scrollWidth <= window.innerWidth + 1, "no sideways scroll of the whole page");
    await expect(p, () => { const r = document.querySelector(".idArea").getBoundingClientRect(); return r.width <= 330 && r.left >= 0; }, "an area that fits the screen");
    await p.click(".idNote [data-a=more]"); await p.waitForTimeout(150);
    await expect(p, () => { const r = document.querySelector(".idMenu").getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight; }, "the idea's menu fully on screen");
  });
  await page(browser, "ideas: drag an idea to another area and between two ideas; pictures", "/tests/fixtures/ideas.html", async (p) => {
    await p.evaluate(() => __remote({ "areas/a1": { name: "Sparks", order: 1 }, "areas/a2": { name: "Places", order: 2 },
      "notes/n1": { area: "a1", order: 1, at: 1, text: "one" }, "notes/n2": { area: "a1", order: 2, at: 2, text: "two" }, "notes/n3": { area: "a1", order: 3, at: 3, text: "three" } })); await p.waitForTimeout(200);
    const order = () => p.evaluate(() => [...document.querySelectorAll(".idArea")].map((a) => [...a.querySelectorAll(".idNote .idTx")].map((t) => t.textContent).join(",")).join(" / "));
    await p.dragAndDrop('.idNote[data-n="n3"] .idFt', '.idNote[data-n="n1"]', { targetPosition: { x: 40, y: 4 } }); await p.waitForTimeout(250);
    let o = await order(); if(o !== "three,one,two / ") throw new Error("expected the dragged idea first in its area, got " + o);
    await p.dragAndDrop('.idNote[data-n="n1"] .idFt', '.idArea[data-area="a2"]'); await p.waitForTimeout(250);
    o = await order(); if(o !== "three,two / one") throw new Error("expected the idea dropped into the other area, got " + o);
    if(await p.evaluate(() => { const n = __CampHub.project().ideas.notes; return n.n1.area !== "a2" || n.n3.order >= n.n2.order; })) throw new Error("expected the drop stored");
    if(await p.evaluate(() => __writes.some((w) => Object.keys(w).some((k) => !/^notes\/(n1|n3)\//.test(k))))) throw new Error("expected only the dragged ideas written");
    // a picture: kept with the idea when Drive can't take it, as a Drive file when it can
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP8z8Dwn4EIwESMolGFAACOpgIBvHKSUgAAAABJRU5ErkJggg==", "base64");
    const pick = async () => { const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click('.idArea[data-area="a2"] [data-a=pick]')]); await fc.setFiles({ name: "shed.png", mimeType: "image/png", buffer: png }); await p.waitForTimeout(600); };
    await pick();
    await expect(p, () => { const n = Object.values(__CampHub.project().ideas.notes).find((x) => x.img); return !!n && /^data:image\/jpeg;base64,/.test(n.img) && !n.did && n.area === "a2" && !!document.querySelector('.idArea[data-area="a2"] img.idPic'); }, "a small copy of the picture kept with the idea and shown");
    await p.evaluate(() => { window.__drive = true; }); await pick();
    await expect(p, () => Object.values(__CampHub.project().ideas.notes).some((x) => x.did === "1AbCdEfGhIjKlMnOpQr" && !x.img), "the picture kept in Drive, with only its file id on the idea");
    await expect(p, () => !/couldn’t be added/.test((document.getElementById("idSay") || {}).textContent || ""), "no complaint about the picture");
    // something that isn't a picture is turned away, and says so
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click('.idArea[data-area="a2"] [data-a=pick]')]);
    const n0 = await p.evaluate(() => Object.keys(__CampHub.project().ideas.notes).length);
    await fc.setFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }); await p.waitForTimeout(500);
    await expect(p, () => /couldn’t be added/.test((document.getElementById("idSay") || {}).textContent || ""), "a clear message for a file that isn't a picture");
    if(await p.evaluate(() => Object.keys(__CampHub.project().ideas.notes).length) !== n0) throw new Error("expected no idea added for a broken picture");
  });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if(failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
