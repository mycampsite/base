// Tests for the scheduling engine (production.js). Run: node tests/production.test.js
"use strict";
const assert = require("assert");
const P = require("../production.js");

let passed = 0, failed = 0;
function test(name, fn){ try{ fn(); passed++; console.log("  ok  " + name); }catch(e){ failed++; console.log("  FAIL " + name + "\n       " + (e && e.message)); } }

// A small breakdown in the shape breakdown.js returns
const bd = {
  scenes: [
    { n: 1, id: "s1", loc: "HOUSE", dn: "D", eighths: 16, cast: ["ANA", "BEN"] },
    { n: 2, id: "s2", loc: "PARK", dn: "D", eighths: 12, cast: ["ANA"] },
    { n: 3, id: "s3", loc: "HOUSE", dn: "N", eighths: 10, cast: ["BEN"] },
    { n: 4, id: "s4", loc: "HOUSE", dn: "D", eighths: 6, cast: ["ANA", "CAL"] },
    { n: 5, id: "s5", loc: "CAR", dn: "N", eighths: 3, cast: ["CAL"] },
    { n: 6, id: "s6", loc: "PARK", dn: "D", eighths: 30, cast: ["BEN", "CAL"] }
  ],
  cast: [{ name: "ANA" }, { name: "BEN" }, { name: "CAL" }]
};
const total = bd.scenes.reduce((a, s) => a + s.eighths, 0);
const allPlaced = (plan) => plan.days.reduce((a, d) => a.concat(d.scenes), []);

console.log("Scheduling engine");

test("page lengths print as Final Draft does (4 3/8, 1/2, 7)", () => {
  assert.deepStrictEqual([0, 1, 4, 8, 35, 56, 6, 2].map(P.fmtEighths), ["0", "1/8", "1/2", "1", "4 3/8", "7", "3/4", "1/4"]);
});

test("shoot dates skip weekends on a 5-day week, Sundays on a 6-day week", () => {
  // 2026-11-06 is a Friday
  assert.deepStrictEqual(P.shootDates("2026-11-06", 3, 5), ["2026-11-06", "2026-11-09", "2026-11-10"]);
  assert.deepStrictEqual(P.shootDates("2026-11-06", 3, 6), ["2026-11-06", "2026-11-07", "2026-11-09"]);
  assert.deepStrictEqual(P.shootDates("2026-11-07", 2, 5), ["2026-11-09", "2026-11-10"]);   // starts on a Saturday
  assert.deepStrictEqual(P.shootDates("2026-11-07", 2, 7), ["2026-11-07", "2026-11-08"]);
  assert.deepStrictEqual(P.shootDates("", 2, 5), ["", ""]);
});

test("daylight saving changes don't shift dates (AEDT starts 2026-10-04)", () => {
  assert.deepStrictEqual(P.shootDates("2026-10-02", 2, 5), ["2026-10-02", "2026-10-05"]);
});

test("database oddities are cleaned: missing arrays, object-arrays, duplicate scenes", () => {
  const p = P.normalize({ settings: { days: 3 }, days: { 0: { id: "a", scenes: { 0: "s1", 1: "s2" } }, 1: { id: "b" }, 2: { id: "c", scenes: ["s2", "s3"] } } });
  assert.deepStrictEqual(p.days.map((d) => d.scenes), [["s1", "s2"], [], ["s3"]]);
});

test("more shoot days = empty days added; fewer = scenes go back to Unscheduled, none lost", () => {
  let { plan } = P.autoSchedule({ settings: { days: 4, maxEighths: 40 } }, bd);
  const before = allPlaced(plan).sort();
  const grow = P.resizeDays(plan, 6);
  assert.strictEqual(grow.plan.days.length, 6); assert.strictEqual(grow.moved.length, 0);
  const shrink = P.resizeDays(plan, 2);
  const after = allPlaced(shrink.plan).concat(shrink.moved.map((m) => m.id)).sort();
  assert.deepStrictEqual(after, before);
  assert.strictEqual(shrink.plan.settings.days, 2);
});

test("auto-schedule places every scene once, never over the page limit when it fits", () => {
  const { plan, unplaced } = P.autoSchedule({ settings: { days: 4, maxEighths: 32 } }, bd);
  const placed = allPlaced(plan);
  assert.strictEqual(new Set(placed).size, placed.length);
  assert.strictEqual(placed.length + unplaced.length, bd.scenes.length);
  const byId = P.sceneMap(bd);
  plan.days.forEach((d) => assert.ok(P.dayStats(d, byId, 32).eighths <= 32));
});

test("auto-schedule keeps a location together and shoots day before night", () => {
  const { plan } = P.autoSchedule({ settings: { days: 4, maxEighths: 40 } }, bd);
  const dayOf = (id) => plan.days.findIndex((d) => d.scenes.indexOf(id) >= 0);
  assert.strictEqual(dayOf("s1"), dayOf("s4"));                       // HOUSE day scenes together
  const house = plan.days[dayOf("s1")].scenes;
  assert.ok(house.indexOf("s1") < house.indexOf("s3") || dayOf("s3") !== dayOf("s1"));
});

test("a scene longer than a day still gets an empty day (and is flagged)", () => {
  const big = { scenes: [{ n: 1, id: "x", loc: "A", dn: "D", eighths: 60, cast: [] }], cast: [] };
  const { plan, unplaced } = P.autoSchedule({ settings: { days: 2, maxEighths: 40 } }, big);
  assert.strictEqual(unplaced.length, 0);
  assert.ok(P.validate(plan, big).some((w) => w.code === "OVER"));
});

test("not enough days: leftovers are reported, not dropped", () => {
  const { plan, unplaced } = P.autoSchedule({ settings: { days: 1, maxEighths: 20 } }, bd);
  assert.strictEqual(allPlaced(plan).length + unplaced.length, bd.scenes.length);
  assert.ok(unplaced.length > 0);
});

test("script changes: a deleted scene comes off its day, a new scene is Unscheduled", () => {
  const plan = { settings: { days: 2 }, days: [{ id: "a", scenes: ["s1", "gone"] }, { id: "b", scenes: ["s2"] }] };
  const r = P.reconcile(plan, bd);
  assert.deepStrictEqual(r.removed, [{ id: "gone", day: 1 }]);
  assert.deepStrictEqual(r.plan.days[0].scenes, ["s1"]);
  assert.deepStrictEqual(r.unscheduled.sort(), ["s3", "s4", "s5", "s6"]);
});

test("renumbered scenes stay on their day (ids, not numbers)", () => {
  const renum = { scenes: bd.scenes.map((s) => Object.assign({}, s, { n: s.n + 10 })), cast: bd.cast };
  const r = P.reconcile({ settings: { days: 1 }, days: [{ id: "a", scenes: ["s3"] }] }, renum);
  assert.deepStrictEqual(r.plan.days[0].scenes, ["s3"]); assert.strictEqual(r.removed.length, 0);
});

test("day totals: pages add up and match the script total when everything is scheduled", () => {
  const { plan } = P.autoSchedule({ settings: { days: 6, maxEighths: 40 } }, bd);
  const byId = P.sceneMap(bd);
  const sum = plan.days.reduce((a, d) => a + P.dayStats(d, byId, 40).eighths, 0);
  assert.strictEqual(sum, total);
});

test("auto-schedule: night scenes get their own day when there's room (no turnaround)", () => {
  const b = { scenes: [
    { n: 1, id: "a", loc: "HOUSE", dn: "D", eighths: 8, cast: ["ANA"] },
    { n: 2, id: "b", loc: "HOUSE", dn: "N", eighths: 8, cast: ["ANA"] },
    { n: 3, id: "c", loc: "PARK", dn: "D", eighths: 8, cast: ["ANA"] },
    { n: 4, id: "d", loc: "STREET", dn: "N", eighths: 8, cast: ["ANA"] }], cast: [{ name: "ANA" }] };
  const { plan } = P.autoSchedule({ settings: { days: 2, maxEighths: 40 } }, b);
  const dayOf = (id) => plan.days.findIndex((d) => d.scenes.indexOf(id) >= 0);
  assert.strictEqual(dayOf("a"), dayOf("c")); assert.strictEqual(dayOf("b"), dayOf("d")); assert.notStrictEqual(dayOf("a"), dayOf("b"));
  assert.ok(!P.validate(plan, b).some((w) => w.code === "DAYNIGHT"));
});

test("auto-schedule: after the biggest location comes the one sharing its cast", () => {
  const b = { scenes: [
    { n: 1, id: "a", loc: "BIG", dn: "D", eighths: 20, cast: ["ANA"] },
    { n: 2, id: "b", loc: "OTHER", dn: "D", eighths: 10, cast: ["ZED"] },
    { n: 3, id: "c", loc: "SMALL", dn: "D", eighths: 4, cast: ["ANA"] }], cast: [] };
  assert.deepStrictEqual(P.stripOrder(b.scenes).map((s) => s.id), ["a", "c", "b"]);
});

test("auto-schedule: scenes needing the same special requirement share a day", () => {
  const b = { scenes: [
    { n: 1, id: "a", loc: "FARM", dn: "D", eighths: 8, cast: ["ANA"], flags: ["animals"] },
    { n: 2, id: "b", loc: "SHOP", dn: "D", eighths: 8, cast: ["BEN"] },
    { n: 3, id: "c", loc: "ROAD", dn: "D", eighths: 8, cast: ["CAL"], flags: ["animals"] }], cast: [] };
  const plan = P.normalize({ settings: { days: 2, maxEighths: 16 }, days: [{ id: "x", scenes: ["a"] }, { id: "y", scenes: ["b"] }] });
  const r = P.autoSchedule(plan, b);
  assert.ok(r.plan.days[0].scenes.indexOf("c") >= 0);   // with the other animal scene, not the shop day
});

test("a day mixing day and night scenes is noted", () => {
  const plan = { settings: { days: 1, maxEighths: 40 }, days: [{ id: "a", scenes: ["s1", "s3"] }] };
  assert.ok(P.validate(plan, bd).some((w) => w.code === "DAYNIGHT" && w.level === "info"));
});

test("suggested day for a new scene: same location with room first", () => {
  const plan = { settings: { days: 3, maxEighths: 40 }, days: [{ id: "a", scenes: ["s2"] }, { id: "b", scenes: ["s1"] }, { id: "c", scenes: [] }] };
  assert.strictEqual(P.suggestDay("s4", plan, bd), 1);   // HOUSE is on day 2
  assert.strictEqual(P.suggestDay("s5", plan, bd), 2);   // CAR: lightest day with room
});

test("Day Out of Days: start, hold, finish marks and counts", () => {
  const plan = { settings: { days: 4 }, days: [{ id: "1", scenes: ["s1"] }, { id: "2", scenes: ["s5"] }, { id: "3", scenes: ["s2"] }, { id: "4", scenes: ["s3"] }] };
  const rows = P.dood(plan, bd), row = (n) => rows.find((r) => r.name === n);
  assert.deepStrictEqual(row("ANA").marks, ["SW", "H", "WF", ""]);
  assert.strictEqual(row("ANA").workDays, 2); assert.strictEqual(row("ANA").holdDays, 1);
  assert.deepStrictEqual(row("BEN").marks, ["SW", "H", "H", "WF"]);
  assert.deepStrictEqual(row("CAL").marks, ["", "SWF", "", ""]);
});

test("a child on a shoot day is flagged, and a night scene with one is a warning", () => {
  const kidBd = { scenes: bd.scenes, cast: [{ name: "ANA" }, { name: "BEN", minor: true, age: 9 }, { name: "CAL", minor: true, minorHint: true, age: null }] };
  const plan = P.normalize({ settings: { days: 3, maxEighths: 80 }, days: [{ scenes: ["s1", "s2"] }, { scenes: ["s3"] }, { scenes: ["s4", "s5"] }] });
  const w = P.validate(plan, kidBd).filter((x) => x.code === "MINOR");
  assert.strictEqual(w.length, 3);
  assert.strictEqual(w[0].level, "info");                       // day 1: BEN in a day scene
  assert.strictEqual(w[1].level, "warn");                       // day 2: BEN in a night scene
  assert.ok(/BEN \(9\)/.test(w[0].text) && /Night scene 3/.test(w[1].text));
  assert.ok(/CAL \(age\?\)/.test(w[2].text));                // day 3: CAL, age unknown
});

test("shoot dates skip weekends and days off, and a pinned date moves the days after it", () => {
  // Fri 2026-11-06 start, Mon–Fri, Tue 10th off, day 4 pinned to Mon 16th
  const plan = P.normalize({ settings: { days: 5, start: "2026-11-06", perWeek: 5, off: ["2026-11-10"] }, days: [{}, {}, {}, { date: "2026-11-16" }, {}] });
  assert.deepStrictEqual(P.planDates(plan), ["2026-11-06", "2026-11-09", "2026-11-11", "2026-11-16", "2026-11-17"]);
  // no start date: days after a pinned one carry on from it
  const p2 = P.normalize({ settings: { days: 2 }, days: [{ date: "2026-12-01" }, {}] });
  assert.deepStrictEqual(P.planDates(p2), ["2026-12-01", "2026-12-02"]);
  // days off survive the database turning the list into an object
  assert.deepStrictEqual(P.normalize({ settings: { off: { 0: "2026-11-10", 1: "bad" } } }).settings.off, ["2026-11-10"]);
});

test("cast types survive the database and reach the breakdown options", () => {
  const p = P.normalize({ castType: { 0: { name: "ANA", t: "Lead" }, 1: { name: "BEN", t: "Hero" }, 2: { t: "Lead" } } });
  assert.deepStrictEqual(p.castType, [{ name: "ANA", t: "Lead" }]);
  assert.deepStrictEqual(P.analyzeOpts(p).types, { ANA: "Lead" });
  assert.strictEqual(P.analyzeOpts(P.normalize({})).types, undefined);
});

test("places: group, join, chain, rename, take out and split", () => {
  const m = (pl) => Object.fromEntries(pl.locMerge.map((x) => [x.from, x.to]));
  let pl = P.normalize({});
  P.groupLocs(pl, ["KITCHEN", "BEDROOM"], "house");
  assert.deepStrictEqual(m(pl), { BEDROOM: "HOUSE", KITCHEN: "HOUSE" });
  // the place itself (a script location) goes into a bigger place: its areas come with it
  P.groupLocs(pl, ["HOUSE", "BACKYARD"], "PROPERTY");
  assert.deepStrictEqual(m(pl), { BACKYARD: "PROPERTY", BEDROOM: "PROPERTY", HOUSE: "PROPERTY", KITCHEN: "PROPERTY" });
  // naming a location that's already in a place joins that place, never a loop
  P.groupLocs(pl, ["GARAGE"], "KITCHEN");
  assert.strictEqual(m(pl).GARAGE, "PROPERTY");
  P.groupLocs(pl, ["PROPERTY"], "KITCHEN");
  assert.ok(pl.locMerge.every((x) => P.locRoot(m(pl), x.from) === "PROPERTY"));
  // rename a pure group name; then rename one that is itself a location
  P.renamePlace(pl, "PROPERTY", "FARM", false);
  assert.ok(Object.values(m(pl)).every((v) => v === "FARM") && !m(pl).PROPERTY);
  P.ungroupLoc(pl, "GARAGE"); assert.strictEqual(m(pl).GARAGE, undefined);
  P.splitPlace(pl, "FARM"); assert.deepStrictEqual(pl.locMerge, []);
  // an old save with a loop doesn't hang
  assert.ok(["A", "B"].indexOf(P.locRoot({ A: "B", B: "A" }, "A")) >= 0);
});

test("elements shape the plan: shared specials group together, warnings use the needs", () => {
  const mk = (id, n, loc, extra) => Object.assign({ id, n, loc, set: loc, dn: "D", eighths: 8, cast: [], flags: [], needs: {}, specials: [] }, extra);
  const bd = { fromElements: true, cast: [{ name: "KID", minor: true, age: 9 }], totals: { eighths: 32 }, scenes: [
    mk("a", 1, "BARN", { specials: ["animals|horse"], needs: { animals: ["Horse"] } }),
    mk("b", 2, "HOUSE", { specials: [], needs: {} }),
    mk("c", 3, "FIELD", { specials: ["animals|horse"], needs: { animals: ["Horse"] }, cast: ["KID"] }),
    mk("d", 4, "SHOP", { specials: [], needs: {} })] };
  const plan = P.normalize({ days: [{ scenes: ["a"] }, { scenes: ["b"] }], settings: { days: 2, maxEighths: 16 } });
  assert.ok(P.fitScore(bd.scenes[2], [bd.scenes[0]]) > P.fitScore(bd.scenes[2], [bd.scenes[1]]), "the same horse on one day scores higher");
  assert.deepStrictEqual(P.dayStats({ scenes: ["a", "c"] }, P.sceneMap(bd), 24).needs.animals, ["Horse"]);
  const w = P.validate(P.normalize({ days: [{ scenes: ["c"] }], settings: { days: 1 } }), bd).map((x) => x.code);
  assert.ok(w.indexOf("NOWRANGLER") >= 0, "animals with no wrangler tagged");
  const bd2 = JSON.parse(JSON.stringify(bd)); bd2.scenes[2].needs.weapons = ["Shotgun"];
  assert.ok(P.validate(P.normalize({ days: [{ scenes: ["c"] }], settings: { days: 1 } }), bd2).some((x) => x.code === "KIDWEAPON"));
  void plan;
});

test("company moves: going back to a location counts again", () => {
  const byId = {
    a: { id: "a", n: 1, loc: "BACKYARD", eighths: 8, dn: "D", cast: [] },
    b: { id: "b", n: 2, loc: "BATHROOM", eighths: 8, dn: "D", cast: [] },
    c: { id: "c", n: 3, loc: "BACKYARD", eighths: 8, dn: "D", cast: [] }
  };
  assert.strictEqual(P.dayStats({ scenes: ["a", "b", "c"] }, byId, 40).moves, 2, "backyard → bathroom → backyard");
  assert.strictEqual(P.dayStats({ scenes: ["a", "c", "b"] }, byId, 40).moves, 1, "both backyard scenes together");
  assert.strictEqual(P.dayStats({ scenes: ["a", "c"] }, byId, 40).moves, 0);
});

test("a day of night scenes gets its own call, worked back from sunset when the shoot has a place", () => {
  const byId = {
    n1: { id: "n1", n: 1, loc: "KITCHEN", eighths: 8, dn: "N", cast: [], est: 60 },
    n2: { id: "n2", n: 2, loc: "KITCHEN", eighths: 8, dn: "N", cast: [], est: 60 },
    d1: { id: "d1", n: 3, loc: "YARD", eighths: 8, dn: "D", cast: [], est: 60 }
  };
  const night = { scenes: ["n1", "n2"] }, mixed = { scenes: ["n1", "d1"] };
  assert.strictEqual(P.dayTimes(night, byId, { call: "07:00" }).call, "16:00", "the night call setting");
  assert.strictEqual(P.dayTimes(mixed, byId, { call: "07:00" }).call, "07:00", "any daylight and the normal call stands");
  assert.strictEqual(P.dayTimes({ scenes: ["n1"], call: "22:00" }, byId, { call: "07:00" }).call, "22:00", "a call typed in by hand wins");
  assert.strictEqual(P.dayTimes(night, byId, { call: "07:00", nightCall: "15:30" }).call, "15:30");
  // Melbourne in November: the sun sets about 20:00, so the crew is called an hour before for the first shot
  const where = { name: "Melbourne", lat: -37.81, lng: 144.96, tz: "Australia/Melbourne" };
  const sun = P.dayTimes(night, byId, { call: "07:00", where }, "2026-11-09").call;
  assert.ok(/^(18|19|20):/.test(sun), "call worked back from sunset, got " + sun);
});

test("timetable: call, shoot and wrap per scene with the meal at six hours (matches a real day)", () => {
  // Day 1 of a real schedule: call 6:00, scenes of 2h30, 2h, 1h30, 2h; meal 12:00-12:30; wrap 5:00 pm
  const by = { a: { id: "a", n: 12, loc: "DINER", est: 150 }, b: { id: "b", n: 14, loc: "DINER", est: 120 }, c: { id: "c", n: 1, loc: "DINER", est: 90 }, d: { id: "d", n: 21, loc: "DINER", est: 120 } };
  const t = P.dayTimes({ scenes: ["a", "b", "c", "d"], call: "06:00" }, by, { call: "07:00" });
  const sc = t.rows.filter((r) => r.type === "scene");
  assert.deepStrictEqual(sc.map((r) => [r.call, r.shoot, r.wrap]), [["06:00", "07:00", "09:30"], ["09:30", "10:00", "12:00"], ["12:30", "13:00", "14:30"], ["14:30", "15:00", "17:00"]]);
  const meal = t.rows.find((r) => r.type === "meal");
  assert.deepStrictEqual([meal.start, meal.end], ["12:00", "12:30"]);
  assert.strictEqual(t.rows.indexOf(meal), 2);
  assert.strictEqual(t.call, "06:00"); assert.strictEqual(t.wrap, "17:00"); assert.strictEqual(t.est, 480);
});
test("timetable: the meal comes early rather than after six hours when the next scene is long (day 3)", () => {
  const by = { a: { id: "a", loc: "HWY", est: 120 }, b: { id: "b", loc: "HWY", est: 105 }, c: { id: "c", loc: "HWY", est: 120 } };
  const t = P.dayTimes({ scenes: ["a", "b", "c"], call: "06:00" }, by, { call: "07:00", times: { prep: 30 } });
  const meal = t.rows.find((r) => r.type === "meal");
  assert.deepStrictEqual([meal.start, meal.end], ["10:45", "11:15"]);
  assert.strictEqual(t.rows.filter((r) => r.type === "scene")[2].shoot, "11:45");
});
test("timetable: a company move when the location changes; settings, defaults and empty days", () => {
  const by = { a: { id: "a", loc: "STREET", est: 60 }, b: { id: "b", loc: "BRIDGE", est: 60 }, c: { id: "c", loc: "BRIDGE", eighths: 12 } };
  const t = P.dayTimes({ scenes: ["a", "b", "c"] }, by, { call: "07:00" });
  const mv = t.rows.find((r) => r.type === "move");
  assert.deepStrictEqual([mv.from, mv.to, mv.start, mv.end], ["STREET", "BRIDGE", "09:00", "09:30"]);
  assert.strictEqual(t.rows.filter((r) => r.type === "scene")[2].est, 90);   // no Est.: about an hour a page (1 4/8 pages)
  assert.ok(!P.dayTimes({ scenes: ["a", "b"] }, by, { call: "07:00", times: { move: 0 } }).rows.some((r) => r.type === "move"));
  const e = P.dayTimes({ scenes: [] }, by, { call: "07:00" }); assert.strictEqual(e.wrap, ""); assert.strictEqual(e.rows.length, 0);
  assert.deepStrictEqual(P.timeSettings({ times: { prep: "45", turn: -5, meal: "x" } }), Object.assign({}, P.TIME_DEFAULTS, { prep: 45 }));
  assert.strictEqual(P.toHM(25 * 60 + 5), "01:05");
  const tt = P.timetable({ settings: { days: 2, call: "07:00" }, days: [{ scenes: ["a"] }, { scenes: [] }] }, by);
  assert.strictEqual(tt.length, 2); assert.strictEqual(tt[0].rows[0].shoot, "08:00"); assert.strictEqual(tt[1].wrap, "");
});
test("timetable: a meal pinned after a scene, and an automatic move switched off", () => {
  const by = { a: { id: "a", loc: "STREET", est: 60 }, b: { id: "b", loc: "BRIDGE", est: 60 }, c: { id: "c", loc: "BRIDGE", est: 60 } };
  const t = P.dayTimes({ scenes: ["a", "b", "c"], mealAfter: "a", lunch: "13:00" }, by, { call: "07:00" });
  const kinds = t.rows.map((r) => r.type === "scene" ? r.id : r.type);
  assert.deepStrictEqual(kinds, ["a", "meal", "move", "b", "c"]);
  const meal = t.rows.find((r) => r.type === "meal"); assert.ok(meal.pinned); assert.deepStrictEqual([meal.start, meal.end], ["09:00", "09:30"]);
  assert.strictEqual(t.rows.find((r) => r.type === "move").before, "b");
  // the pinned scene leaves the day: back to the usual rules (here the lunch time)
  assert.ok(!P.dayTimes({ scenes: ["b", "c"], mealAfter: "a" }, by, { call: "07:00" }).rows.some((r) => r.pinned));
  // no automatic move before b; a hand move elsewhere keeps its minutes
  const t2 = P.dayTimes({ scenes: ["a", "b", "c"], noMove: ["b"], extras: [{ id: "m", k: "move", min: 30, after: "b" }] }, by, { call: "07:00" });
  assert.deepStrictEqual(t2.rows.map((r) => r.type === "scene" ? r.id : r.type), ["a", "b", "extra", "c"]);
  assert.strictEqual(t2.rows[3].shoot, "11:30");
  // the plan keeps both through normalize
  const n = P.normalize({ settings: { days: 1 }, days: [{ scenes: ["a"], mealAfter: "a", noMove: ["b", "b", ""] }] });
  assert.strictEqual(n.days[0].mealAfter, "a"); assert.deepStrictEqual(n.days[0].noMove, ["b"]);
});

test("sunrise and sunset: known places and dates, and no sunrise at the pole in summer", () => {
  const hm = (iso, lat, lng, tz) => { const t = P.sunTimes(iso, lat, lng); return [P.hmIn(t.rise, tz), P.hmIn(t.set, tz)]; };
  const near = (a, b) => Math.abs(P.toMin(a) - P.toMin(b)) <= 3;
  const [r1, s1] = hm("2026-06-21", 51.5072, -0.1276, "Europe/London"); assert.ok(near(r1, "04:43") && near(s1, "21:21"), r1 + " " + s1);
  const [r2, s2] = hm("2024-11-04", 34.0522, -118.2437, "America/Los_Angeles"); assert.ok(near(r2, "06:15") && near(s2, "16:58"), r2 + " " + s2);
  const [r3, s3] = hm("2026-11-04", -37.8136, 144.9631, "Australia/Melbourne"); assert.ok(near(r3, "06:10") && near(s3, "19:57"), r3 + " " + s3);
  assert.strictEqual(P.sunTimes("2026-06-21", 78.2, 15.6), null);
  assert.strictEqual(P.sunTimes("", 1, 1), null);
});
test("plan keeps day timing, places and scene status; drops junk", () => {
  const pl = P.normalize({ settings: { times: { prep: 45, turn: "", meal: -1 }, where: { name: "Melbourne", lat: -37.81, lng: 144.96, tz: "Australia/Melbourne" } },
    days: [{ scenes: ["a"], where: { name: "Geelong", lat: -38.15, lng: 144.36 } }, { scenes: [], where: { name: "" } }],
    status: [{ id: "a", s: "Shot" }, { id: "b", s: "Scheduled" }, { id: "c", s: "bogus" }] });
  assert.deepStrictEqual(pl.settings.times, { prep: 45 });
  assert.strictEqual(pl.settings.where.tz, "Australia/Melbourne");
  assert.strictEqual(pl.days[0].where.name, "Geelong"); assert.ok(!pl.days[1].where);
  assert.strictEqual(P.whereOf(pl, 0).name, "Geelong"); assert.strictEqual(P.whereOf(pl, 1).name, "Melbourne");
  assert.deepStrictEqual(pl.status, [{ id: "a", s: "Shot" }]);
  assert.strictEqual(P.statusOf(pl, "a"), "Shot"); assert.strictEqual(P.statusOf(pl, "z"), "Scheduled");
  P.setStatus(pl, "a", "Scheduled"); assert.deepStrictEqual(pl.status, []);
  P.setStatus(pl, "a", "Part shot"); assert.strictEqual(P.statusOf(pl, "a"), "Part shot");
  assert.strictEqual(P.cleanWhere({ name: "X", lat: 0, lng: 0 }).lat, undefined);
  assert.strictEqual(P.cleanWhere({ name: "X", tz: "bad tz!" }).tz, undefined);
  // the timetable reads the settings that were kept
  assert.strictEqual(P.dayTimes({ scenes: ["a"] }, { a: { id: "a", est: 60 } }, pl.settings).rows[0].shoot, "07:45");
});

test("lunch and wrap can be set by hand", () => {
  const byId = {}; ["a","b","c","d"].forEach((id, i) => { byId[id] = { id, n: i + 1, est: 60, loc: "X" }; });
  const day = { scenes: ["a","b","c","d"], call: "07:00", lunch: "12:00", wrapAt: "19:30" };
  const T = P.dayTimes(day, byId, { call: "07:00" });
  const meal = T.rows.find((r) => r.type === "meal");
  assert.ok(meal && meal.manual && meal.start >= "11:00" && meal.start <= "13:00");
  assert.strictEqual(T.wrap, "19:30"); assert.ok(T.wrapManual);
  const pl = P.normalize({ settings: { days: 1 }, days: [{ scenes: ["a"], lunch: "12:15", wrapAt: "bad" }] });
  assert.strictEqual(pl.days[0].lunch, "12:15"); assert.strictEqual(pl.days[0].wrapAt, undefined);
});


/* ---------- stripboard ---------- */
test("several scenes move together, keeping their order", () => {
  const pl = { days: [{ scenes: ["a", "b", "c"] }, { scenes: ["d", "e"] }] };
  let r = P.moveManyIn(JSON.parse(JSON.stringify(pl)), ["c", "a"], 1, "e");
  assert.deepStrictEqual(r.plan.days.map((d) => d.scenes), [["b"], ["d", "c", "a", "e"]]);
  assert.deepStrictEqual(r.from, { a: 0, c: 0 });
  r = P.moveManyIn(JSON.parse(JSON.stringify(pl)), ["a", "d"], 0, null);
  assert.deepStrictEqual(r.plan.days.map((d) => d.scenes), [["b", "c", "a", "d"], ["e"]]);
  r = P.moveManyIn(JSON.parse(JSON.stringify(pl)), ["b", "e"], -1);
  assert.deepStrictEqual(r.plan.days.map((d) => d.scenes), [["a", "c"], ["d"]]);
  r = P.moveManyIn(JSON.parse(JSON.stringify(pl)), ["a", "b"], 0, "b");   // dropped on one of its own: goes to the end
  assert.deepStrictEqual(r.plan.days[0].scenes, ["c", "a", "b"]);
});
test("a day sorts by location, by light or by scene number", () => {
  const byId = { a: { n: 3, loc: "PARK", dn: "N" }, b: { n: 1, loc: "HOUSE", dn: "D" }, c: { n: 2, loc: "PARK", dn: "D" }, d: { n: 4, loc: "HOUSE", dn: "M" } };
  const pl = () => ({ days: [{ scenes: ["a", "b", "c", "d"] }] });
  assert.deepStrictEqual(P.sortDay(pl(), 0, "loc", byId).days[0].scenes, ["c", "a", "b", "d"]);
  assert.deepStrictEqual(P.sortDay(pl(), 0, "dn", byId).days[0].scenes, ["b", "c", "d", "a"]);
  assert.deepStrictEqual(P.sortDay(pl(), 0, "n", byId).days[0].scenes, ["b", "c", "a", "d"]);
  assert.deepStrictEqual(P.sortDay(pl(), 5, "n", byId).days[0].scenes, ["a", "b", "c", "d"]);   // no such day: untouched
});
test("strips match search and filters", () => {
  const s = { n: 12, ie: "INT./EXT.", dn: "N", heading: "INT./EXT. CAR - NIGHT", set: "CAR", loc: "CAR", syn: "Ana drives away", cast: ["ANA", "BEN"] };
  assert.ok(P.stripMatch(s, {})); assert.ok(P.stripMatch(s, { ie: "EXT" })); assert.ok(P.stripMatch(s, { ie: "INT" }));
  assert.ok(!P.stripMatch(s, { dn: "D" })); assert.ok(P.stripMatch(s, { dn: "N", cast: "BEN" })); assert.ok(!P.stripMatch(s, { cast: "CAL" }));
  assert.ok(P.stripMatch(s, { q: "ana drives" })); assert.ok(P.stripMatch(s, { q: "12" })); assert.ok(!P.stripMatch(s, { q: "house" }));
  assert.ok(!P.stripMatch(null, {}));
});
test("cast ID numbers come from the breakdown, else the cast order", () => {
  assert.deepStrictEqual(P.castIds({ castNo: [5, 2], cast: ["X"] }, []), [5, 2]);
  assert.deepStrictEqual(P.castIds({ cast: ["BEN", "ANA", "ZED"] }, [{ name: "ANA" }, { name: "BEN" }]), [1, 2]);
});


test("breaks, moves and notes added by hand go in the day's timetable", () => {
  const byId = { a: { id: "a", n: 1, loc: "HOUSE", eighths: 8 }, b: { id: "b", n: 2, loc: "PARK", eighths: 8 } };
  const day = { scenes: ["a", "b"], extras: [{ id: "x1", after: "a", k: "move", min: 45, label: "Drive to the park" }, { id: "x2", after: "", k: "note", label: "Safety talk" }, { id: "x3", after: "gone", k: "break", min: 15 }] };
  const tt = P.dayTimes(day, byId, { call: "07:00" });
  assert.deepStrictEqual(tt.rows.map((r) => r.type === "extra" ? r.k : r.type), ["note", "scene", "move", "scene", "break"]);   // the hand move replaces the automatic one; the orphan goes last
  const plain = P.dayTimes({ scenes: ["a", "b"] }, byId, { call: "07:00" });
  assert.ok(tt.rows.find((r) => r.type === "scene" && r.id === "b").shoot > plain.rows.find((r) => r.type === "scene" && r.id === "b").shoot);
  const n = P.normalize({ days: [{ scenes: [], extras: [{ k: "break", min: 9999, label: "x".repeat(99) }, { k: "bogus" }] }] });
  assert.strictEqual(n.days[0].extras.length, 1); assert.strictEqual(n.days[0].extras[0].min, 600); assert.strictEqual(n.days[0].extras[0].label.length, 60);
});


test("a day's meal can be moved, made longer or removed", () => {
  const byId = {}; const ids = []; for(let i = 1; i <= 8; i++){ byId["s" + i] = { id: "s" + i, n: i, loc: "HOUSE", eighths: 8 }; ids.push("s" + i); }
  const meals = (d) => P.dayTimes(Object.assign({ scenes: ids }, d), byId, { call: "07:00" }).rows.filter((r) => r.type === "meal");
  assert.strictEqual(meals({}).length, 1);
  assert.strictEqual(meals({ noMeal: true }).length, 0);
  assert.strictEqual(meals({ mealMin: 60 })[0].min, 60);
  const n = P.normalize({ days: [{ scenes: [], noMeal: true }, { scenes: [], mealMin: 999 }, { scenes: [] }] });
  assert.strictEqual(n.days[0].noMeal, true); assert.strictEqual(n.days[1].mealMin, 240); assert.strictEqual(n.days[2].mealMin, undefined);
});

test("hours flags: long day, late meal, short turnaround, child hours, six days in a row", () => {
  const sc = (id, n, est, extra) => Object.assign({ id, n, loc: "HOUSE", dn: "D", eighths: 8, est, cast: [] }, extra || {});
  const big = { scenes: [sc("a", 1, 300), sc("b", 2, 300), sc("c", 3, 300), sc("k", 4, 120, { cast: ["KID"] })], cast: [{ name: "KID", minor: true, age: 9 }] };
  const codes = (plan, b) => P.validate(P.normalize(plan), b).map((w) => w.code);
  const long = codes({ settings: { days: 1, maxEighths: 200, start: "2026-11-02" }, days: [{ scenes: ["a", "b", "c"] }] }, big);
  assert.ok(long.indexOf("LONGDAY") >= 0);
  const kid = codes({ settings: { days: 1, maxEighths: 200, start: "2026-11-02" }, days: [{ scenes: ["a", "b", "k"] }] }, big);
  assert.ok(kid.indexOf("KIDHOURS") >= 0);
  const turn = P.validate(P.normalize({ settings: { days: 2, maxEighths: 200, start: "2026-11-02", call: "07:00" }, days: [{ scenes: ["a", "b", "c"] }, { scenes: ["k"] }] }), big);
  assert.ok(turn.some((w) => w.code === "TURNAROUND" && w.day === 2));
  const easy = codes({ settings: { days: 2, maxEighths: 200, start: "2026-11-02" }, days: [{ scenes: ["k"] }, { scenes: ["a"] }] }, big);
  assert.ok(easy.indexOf("TURNAROUND") < 0 && easy.indexOf("LONGDAY") < 0 && easy.indexOf("SIXDAYS") < 0);
  const six = codes({ settings: { days: 6, maxEighths: 200, start: "2026-11-02", perWeek: 7 }, days: [1, 2, 3, 4, 5, 6].map((n) => ({ scenes: ["x" + n] })) }, { scenes: [1, 2, 3, 4, 5, 6].map((n) => sc("x" + n, n, 60)), cast: [] });
  assert.ok(six.indexOf("SIXDAYS") >= 0);
});

test("availability: days off are kept tidy, flagged when booked, and auto-schedule works around them", () => {
  const sc = (id, n, loc, cast) => ({ id, n, loc, dn: "D", eighths: 8, cast });
  const b = { scenes: [sc("a", 1, "HOUSE", ["ANA"]), sc("b", 2, "PARK", ["BEN"]), sc("c", 3, "HOUSE", ["ANA", "BEN"])], cast: [{ name: "ANA" }, { name: "BEN" }] };
  let plan = P.normalize({ settings: { days: 3, maxEighths: 80, start: "2026-11-02", perWeek: 7 }, days: [{ scenes: [] }, { scenes: [] }, { scenes: [] }],
    avail: [{ k: "cast", name: "ANA", off: ["2026-11-02", "bad", "2026-11-02"] }, { k: "nope", name: "X", off: ["2026-11-02"] }, { k: "loc", name: "PARK", off: [] }] });
  assert.deepStrictEqual(plan.avail, [{ k: "cast", name: "ANA", off: ["2026-11-02"] }]);
  P.setAvail(plan, "loc", "PARK", ["2026-11-03", "2026-11-04"], true);
  assert.deepStrictEqual(P.availRuns(P.availOff(plan, "loc", "PARK")), [["2026-11-03", "2026-11-04"]]);
  const r = P.autoSchedule(plan, b, { all: true }).plan;
  const dayOf = (id) => r.days.findIndex((d) => d.scenes.indexOf(id) >= 0);
  assert.ok(dayOf("a") !== 0 && dayOf("c") !== 0, "ANA's scenes aren't on 2 Nov");
  assert.strictEqual(dayOf("b"), 0, "the park scene can only go on 2 Nov");
  r.days[0].scenes.push("a");
  const w = P.validate(r, b).filter((x) => x.code === "CASTOFF");
  assert.ok(w.length === 1 && /ANA isn't available/.test(w[0].text) && w[0].day === 1);
  P.setAvail(r, "cast", "ANA", ["2026-11-02"], false);
  assert.strictEqual(r.avail.filter((x) => x.k === "cast").length, 0);
  assert.ok(!P.validate(r, b).some((x) => x.code === "CASTOFF"));
});

test("auto-schedule: an hours limit cuts days, and the tidy pass keeps limits and saves cast days", () => {
  const sc = (id, n, loc, est, cast, dn) => ({ id, n, loc, dn: dn || "D", eighths: 4, est, cast });
  const b = { scenes: [sc("a", 1, "HOUSE", 180, ["ANA"]), sc("b", 2, "HOUSE", 180, ["ANA"]), sc("c", 3, "HOUSE", 180, ["ANA"]), sc("d", 4, "PARK", 60, ["BEN"])], cast: [{ name: "ANA" }, { name: "BEN" }] };
  const r = P.autoSchedule({ settings: { days: 3, maxEighths: 80, maxHours: 8 }, days: [] }, b, { all: true }).plan;
  const byId = P.sceneMap(b);
  r.days.forEach((d) => assert.ok(d.scenes.length <= 1 || P.dayFits(d, d.scenes, byId, r.settings), "every day within 8 hours"));
  assert.ok(r.days.every((d) => d.scenes.filter((id) => byId[id].loc === "HOUSE").length <= 2), "three 3-hour scenes don't fit one 8-hour day");
  assert.strictEqual(P.normalize({ settings: { maxHours: 99 } }).settings.maxHours, 24);
  assert.strictEqual(P.normalize({}).settings.maxHours, 12);
  // the tidy pass: ANA's two scenes split across days 1 and 3 come together
  const b2 = { scenes: [sc("x", 1, "HOUSE", 60, ["ANA"]), sc("y", 2, "PARK", 60, ["BEN"]), sc("z", 3, "HOUSE", 60, ["ANA"])], cast: [] };
  const pl = P.normalize({ settings: { days: 3, maxEighths: 80 }, days: [{ scenes: ["x"] }, { scenes: ["y"] }, { scenes: ["z"] }] });
  const before = P.planCost(pl.days.map((d) => d.scenes), P.sceneMap(b2));
  P.improvePlan(pl, P.sceneMap(b2), new Set(["x", "y", "z"]), () => true);
  assert.ok(P.planCost(pl.days.map((d) => d.scenes), P.sceneMap(b2)) < before);
  assert.ok(pl.days.some((d) => d.scenes.indexOf("x") >= 0 && d.scenes.indexOf("z") >= 0), "the HOUSE scenes end up on one day");
  // scenes not in the movable set stay put
  const pl2 = P.normalize({ settings: { days: 3, maxEighths: 80 }, days: [{ scenes: ["x"] }, { scenes: ["y"] }, { scenes: ["z"] }] });
  P.improvePlan(pl2, P.sceneMap(b2), new Set(), () => true);
  assert.deepStrictEqual(pl2.days.map((d) => d.scenes), [["x"], ["y"], ["z"]]);
});

test("versions: save, compare, restore (keeping everything else), cap at 10, and undo leaves them alone", () => {
  const b = { scenes: [{ id: "a", n: 1, loc: "HOUSE", dn: "D", eighths: 8, cast: ["ANA"] }, { id: "b", n: 2, loc: "PARK", dn: "D", eighths: 8, cast: ["ANA"] }], cast: [{ name: "ANA" }] };
  const plan = P.normalize({ settings: { days: 3, maxEighths: 40 }, days: [{ scenes: ["a"] }, { scenes: [] }, { scenes: ["b"] }], castType: [{ name: "ANA", t: "Lead" }] });
  P.saveVersion(plan, "Spread", "me@x", 1000);
  assert.strictEqual(plan.versions.length, 1);
  const v = plan.versions[0];
  plan.days = [{ scenes: ["a", "b"] }, { scenes: [] }, { scenes: [] }].map((d, i) => Object.assign({}, plan.days[i], d));
  const c = P.compareVersion(plan, v, b);
  assert.strictEqual(c.moved, 1);
  assert.strictEqual(c.now.castDays, 1); assert.strictEqual(c.then.castDays, 3);   // two work days and a hold
  P.saveVersion(plan, "auto 1", "", 2000, true); P.saveVersion(plan, "auto 2", "", 3000, true);
  assert.deepStrictEqual(plan.versions.map((x) => x.name), ["Spread", "auto 2"], "one auto version at a time");
  P.restoreVersion(plan, v.id);
  assert.deepStrictEqual(plan.days.map((d) => d.scenes), [["a"], [], ["b"]]);
  assert.deepStrictEqual(plan.castType, [{ name: "ANA", t: "Lead" }]);
  assert.strictEqual(P.normalize(plan).versions.length, 2, "kept through normalize");
  for(let i = 0; i < 12; i++) P.saveVersion(plan, "v" + i, "", 5000 + i);
  assert.strictEqual(plan.versions.length, P.VERSION_MAX);
  assert.ok(!plan.versions.some((x) => x.name === "Spread"), "the oldest goes first");
  // undo doesn't undo a saved version
  const h = P.histNew(); P.histRemember(h, plan, 10000);
  P.saveVersion(plan, "late", "", 9000); plan.days[1].scenes = ["a"];
  const back = P.histStep(h, plan, true);
  assert.ok(back.versions.some((x) => x.name === "late"));
});

test("banner: kept, takes no time even if minutes are given", () => {
  const n = P.normalize({ days: [{ scenes: [], extras: [{ id: "b1", k: "banner", min: 45, label: "  Farmhouse   interiors " }] }] });
  assert.deepStrictEqual(n.days[0].extras[0].k, "banner"); assert.strictEqual(n.days[0].extras[0].min, 0); assert.strictEqual(n.days[0].extras[0].label, "Farmhouse interiors");
});

/* ---------- two people planning at once ---------- */
const teamPlan = () => P.normalize({ scriptId: "doc", settings: { days: 3, start: "2027-02-01", maxEighths: 40 }, days: [
  { id: "d1", scenes: ["a", "b"] }, { id: "d2", scenes: ["c"], extras: [{ id: "x1", k: "move", min: 30 }] }, { id: "d3", scenes: ["d"] } ], castType: [{ name: "ANA", t: "Lead" }] });
const copy = (x) => JSON.parse(JSON.stringify(x)), sheet = (plan) => plan.days.map((d) => d.scenes);

test("two edits from the same starting point are both kept", () => {
  const base = teamPlan(), mine = copy(base), theirs = copy(base);
  mine.settings.maxEighths = 32; mine.days[1].call = "05:30"; mine.castType.push({ name: "BO", t: "Supporting" });
  theirs.settings.start = "2027-03-01"; theirs.days[1].extras[0].min = 45; theirs.days[2].where = { name: "Quarry" }; theirs.castType.push({ name: "CY", t: "Supporting" });
  const out = P.mergePlans(base, mine, theirs);
  assert.strictEqual(out.settings.maxEighths, 32); assert.strictEqual(out.settings.start, "2027-03-01");
  assert.strictEqual(out.days[1].call, "05:30"); assert.strictEqual(out.days[1].extras[0].min, 45);
  assert.strictEqual(out.days[2].where.name, "Quarry");
  assert.deepStrictEqual(out.castType.map((c) => c.name).sort(), ["ANA", "BO", "CY"]);
});
test("the same field changed by both: the later save wins, and nothing else moves", () => {
  const base = teamPlan(), mine = copy(base), theirs = copy(base);
  mine.settings.maxEighths = 24; theirs.settings.maxEighths = 48; theirs.settings.maxHours = 9;
  const out = P.mergePlans(base, mine, theirs);
  assert.strictEqual(out.settings.maxEighths, 24); assert.strictEqual(out.settings.maxHours, 9);
});
test("scenes moved by both: every scene stays on exactly one day", () => {
  const base = teamPlan();
  const mine = P.moveSceneIn(copy(base), "a", 1, -1).plan, theirs = P.moveSceneIn(copy(base), "d", 0, -1).plan;
  assert.deepStrictEqual(sheet(P.mergePlans(base, mine, theirs)).map((l) => l.slice().sort()), [["b", "d"], ["a", "c"], []]);
  // the same scene, two different days: where I put it
  const clash = P.mergePlans(base, P.moveSceneIn(copy(base), "a", 1, -1).plan, P.moveSceneIn(copy(base), "a", 2, -1).plan);
  assert.deepStrictEqual(sheet(clash).map((l) => l.slice().sort()), [["b"], ["a", "c"], ["d"]]);
});
test("a day added by a teammate survives my edit, and the day count follows", () => {
  const base = teamPlan(), theirs = P.resizeDays(copy(base), 4).plan, mine = copy(base);
  mine.days[0].call = "06:00";
  const out = P.mergePlans(base, mine, theirs);
  assert.strictEqual(out.days.length, 4); assert.strictEqual(out.settings.days, 4); assert.strictEqual(out.days[0].call, "06:00");
});
test("removing a day doesn't lose a scene a teammate just put there", () => {
  const base = P.moveSceneIn(teamPlan(), "d", -1).plan;   // day 3 is empty
  const mine = P.resizeDays(copy(base), 2).plan, theirs = P.moveSceneIn(copy(base), "d", 2, -1).plan;
  assert.deepStrictEqual(sheet(P.mergePlans(base, mine, theirs)), [["a", "b"], ["c"], ["d"]]);
});
test("starting cases: nothing stored yet, both starting a plan, and another script's plan", () => {
  const base = teamPlan(), mine = copy(base); mine.settings.maxHours = 9;
  assert.strictEqual(P.mergePlans(null, mine, null), mine);
  assert.strictEqual(P.mergePlans(base, mine, null), mine);
  assert.deepStrictEqual(sheet(P.mergePlans(null, P.normalize({ days: [{ scenes: ["z"] }] }), base)), sheet(base), "the plan already there stands");
  const other = P.normalize({ scriptId: "doc2", days: [{ scenes: ["q"] }] });
  assert.deepStrictEqual(P.mergePlans(base, other, copy(base)), base, "one script's plan is never written over another's");
});
const twoScripts = () => ({ scripts: { doc: true, doc2: true }, production: teamPlan(), schedules: { doc2: P.normalize({ scriptId: "doc2", settings: { days: 1 }, days: [{ scenes: ["q"] }] }) } });
test("each script has its own plan: the first stays where it always was, the others get their own place", () => {
  const p = twoScripts();
  assert.deepStrictEqual([P.planPlace(p, "doc"), P.planPlace(p, "doc2"), P.planPlace(p, "doc3")], ["production", "schedules/doc2", "schedules/doc3"]);
  assert.strictEqual(P.planAt(p, "doc"), p.production); assert.strictEqual(P.planAt(p, "doc2"), p.schedules.doc2); assert.strictEqual(P.planAt(p, "doc3"), null);
  assert.deepStrictEqual(P.plannedScripts(p), ["doc", "doc2"]);
  assert.strictEqual(P.planPlace({ scripts: { doc2: true } }, "doc2"), "production", "a project's first plan needs no new place");
  assert.deepStrictEqual([P.plannedScripts(null), P.planAt(null, "doc")], [[], null]);
});
test("a script that leaves the project keeps its plan, and no other script is handed it", () => {
  const p = twoScripts(); delete p.scripts.doc; delete p.schedules;
  assert.strictEqual(P.planAt(p, "doc2"), null); assert.strictEqual(P.planPlace(p, "doc2"), "schedules/doc2");
  p.scripts.doc = true; assert.deepStrictEqual(sheet(P.planAt(p, "doc")), sheet(teamPlan()));
});
test("an old save that doesn't name its script belongs to the project's first one", () => {
  const p = twoScripts(); delete p.schedules; delete p.production.scriptId;
  assert.strictEqual(P.planAt(p, "doc"), p.production); assert.strictEqual(P.planAt(p, "doc2"), null);
});
test("a tab from before this release that switched the script can't hide a script's own plan", () => {
  const p = twoScripts(); p.production = P.normalize({ scriptId: "doc2", days: [{ scenes: [] }] });
  assert.deepStrictEqual(sheet(P.planAt(p, "doc2")), [["q"]]); assert.strictEqual(P.planPlace(p, "doc"), "schedules/doc");
});
test("merging changes nothing when only one person edited", () => {
  const base = teamPlan(), mine = P.moveSceneIn(copy(base), "a", 2, 0).plan;
  assert.strictEqual(P.histKey(P.mergePlans(base, mine, copy(base))), P.histKey(P.normalize(mine)));
  assert.strictEqual(P.histKey(P.mergePlans(base, copy(base), mine)), P.histKey(P.normalize(mine)));
});
test("undo and redo take back my change and leave a teammate's alone", () => {
  const h = P.histNew(); let plan = teamPlan();
  P.histRemember(h, plan, 1000);
  plan = P.moveSceneIn(plan, "a", 1, -1).plan; P.histSaved(h, plan);
  plan = copy(plan); plan.settings.start = "2027-03-01"; plan.days[2].call = "04:45";      // Sam, meanwhile
  const back = P.histStep(h, plan, true);
  assert.deepStrictEqual(sheet(back), [["a", "b"], ["c"], ["d"]]);
  assert.strictEqual(back.settings.start, "2027-03-01"); assert.strictEqual(back.days[2].call, "04:45");
  const again = copy(back); again.settings.maxHours = 9;
  const fwd = P.histStep(h, again, false);
  assert.deepStrictEqual(sheet(fwd), [["b"], ["c", "a"], ["d"]]);
  assert.strictEqual(fwd.settings.start, "2027-03-01"); assert.strictEqual(fwd.settings.maxHours, 9);
});

console.log(`\n${passed} passed, ${failed} failed`);
if(failed) process.exit(1);
