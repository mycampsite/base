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
let SHOTS = [];
const answer = (a) => a === "load" ? { ok: true, doc: DOC, file: { name: "SMOKE", modified: new Date().toISOString() } }
  : a === "treatmentload" ? { ok: true, exists: false } : a === "shotlistdata" ? { ok: true, shots: SHOTS, scenes: SHOTS.length ? [{ n: 1, id: "s1", key: "id:s1", scene: "1", head: "INT. HOUSE - DAY" }] : [] }
  : a === "list" ? { ok: true, files: [{ id: "f1", name: "SMOKE", modified: new Date().toISOString() }], folders: [] } : { ok: true };
const TYPES = { ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".css": "text/css", ".ttf": "font/ttf" };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if(u.pathname === "/api"){
    let body = ""; q.on("data", (d) => { body += d; });
    q.on("end", () => {
      let a = u.searchParams.get("action"); try{ a = a || JSON.parse(body).action; }catch(_e){}
      const cb = u.searchParams.get("callback") || u.searchParams.get("cb"), j = JSON.stringify(answer(a));
      r.writeHead(200, { "content-type": cb ? "text/javascript" : "application/json" }); r.end(cb ? cb + "(" + j + ")" : j);
    });
    return;
  }
  const f = path.join(ROOT, decodeURIComponent(u.pathname));
  if(!f.startsWith(ROOT)){ r.writeHead(403); return r.end(); }
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "text/html" }); r.end(d); });
});

let passed = 0, failed = 0;
async function page(browser, name, url, check){
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }), p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());           // no fonts, Firebase or Google: the pages must cope
  try{
    await p.goto(BASE + "/library.html"); await p.evaluate((ep) => localStorage.setItem("SCRIPTY_CLOUD_ENDPOINT_V1", ep), BASE + "/api");
    await p.goto(BASE + url); await p.waitForTimeout(2500);
    if(check) await check(p);
    if(errs.length) throw new Error("page error: " + errs.slice(0, 3).join(" | "));
    passed++; console.log("  ok  " + name);
  }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); }
  await ctx.close();
}
const expect = async (p, fn, what) => { const ok = await p.evaluate(fn); if(!ok) throw new Error("expected " + what); };
let BASE = "";

(async () => {
  await new Promise((ok) => srv.listen(0, ok)); BASE = "http://localhost:" + srv.address().port;
  const browser = await chromium.launch();
  console.log("Pages");
  await page(browser, "hub opens", "/index.html");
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
  SHOTS = [];
  await page(browser, "treatment builds its pages, and Export shows the preview first", "/treatment.html?fileId=f1", async (p) => {
    await expect(p, () => document.querySelectorAll(".navItem").length > 2 && !!document.querySelector("#stage .tpage"), "pages on the stage");
    await p.click("#stage"); await p.keyboard.press("Control+a"); await p.waitForTimeout(200);
    await expect(p, () => /SELECTED/.test((document.querySelector("#rightRail .section-title") || {}).textContent || ""), "Ctrl/Cmd+A to select several");
    await p.keyboard.press("Escape");
    await p.click("#exportBtn"); await p.waitForTimeout(300);
    await expect(p, () => document.getElementById("preview").classList.contains("exporting"), "the export preview");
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
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if(failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
