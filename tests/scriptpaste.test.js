// Pasting scripts: what each app puts on the clipboard must come out as the script that was written.
// Run: node tests/scriptpaste.test.js   (HTML from Word, Google Docs and other scripts is checked in pages.smoke.js, in a real browser)
"use strict";
const fs = require("fs"), path = require("path"), P = require("../scriptpaste.js"), Typo = require("../spell/typo.js");
const D = path.join(__dirname, "..", "spell", "en_AU."), typo = new Typo("en_AU", fs.readFileSync(D + "aff", "utf8"), fs.readFileSync(D + "dic", "utf8"));
const known = (w) => typo.check(w) || typo.check(w.toLowerCase()) || typo.check(w.replace(/’/g, "'")) || /^[A-Z]{2,}$/.test(w);
let ok = 0, bad = 0;
const CAPS = { scene: 1, character: 1, transition: 1 }, text = (l) => l.runs.map((r) => r.t).join("");
const read = (got, prev) => P.read(typeof got === "string" ? { plain: got } : got, prev || "", known).lines;
// "type|words", formatting shown as {b:words}; blank lines left out unless asked for
const show = (lines, o) => lines.filter((l) => (o && o.blanks) || text(l).trim()).map((l) => l.type + "|" + (CAPS[l.type] ? text(l).toUpperCase() : l.runs.map((r) => { const f = ["b", "i", "u"].filter((k) => r[k]).join(""); return f ? `{${f}:${r.t}}` : r.t; }).join("")));
const test = (name, got, want) => { const a = JSON.stringify(got, null, 1), b = JSON.stringify(want, null, 1); if(a === b){ ok++; console.log("  ok  " + name); }else{ bad++; console.log("  FAIL " + name); for(let i = 0; i < Math.max(got.length, want.length); i++) if(got[i] !== want[i]){ console.log("       want " + want[i] + "\n       got  " + got[i]); break; } } };

// The script as written: [element, words], with [words, format] pieces where part of a line is bold, italic or underlined
const SCRIPT = [
 ["action", "FADE IN:"],
 ["scene", "EXT. COUNTRY ROAD - NIGHT"],
 ["action", "Rain hammers a lonely stretch of bitumen. A battered red 1978 Holden ute tears around the bend, headlights flaring."],
 ["action", "Behind the wheel, MAGGIE REID (40s), soaked, mascara streaked, grips a crumpled MAP — the one from the pub.  A thermos rattles on the dash."],
 ["action", "A KANGAROO bounds into the headlights."],
 ["action", "SUPER: “Ten years earlier…”"],
 ["scene", "INT. UTE - CONTINUOUS"],
 ["action", [ [  "Steam hisses from the bonnet. ",   "" ],  [  "Nobody",   "i" ],  [  " moves. ",   "" ],  [  "BANG!",   "b" ],  [  " The door swings.",   "" ]]],
 ["action", "Her phone buzzes on the seat. The screen reads: DAD."],
 ["character", "MAGGIE"],
 ["dialogue", "Not now."],
 ["action", "She throws it in the back."],
 ["scene", "INT. RIVERBEND PUB - UPSTAIRS ROOM - LATER"],
 ["action", "It was silent, not even a bird singing."],
 ["character", "TOM (O.S.)"],
 ["dialogue", "Kitchen’s closed, love. Kitchen’s been closed since the flood, and the flood was a long time before you were born."],
 ["character", "MAGGIE"],
 ["parenthetical", "(not looking up)"],
 ["dialogue", "I just need a phone."],
 ["parenthetical", "(beat, then quieter, almost to herself)"],
 ["dialogue", [ [  "I ",   "" ],  [  "really",   "u" ],  [  " need a phone.",   "" ]]],
 ["action", "Tom slides a battered landline across the bar. Maggie dials."],
 ["character", "DR. PATEL (ON PHONE)"],
 ["dialogue", "Who is this?"],
 ["character", "COP #2"],
 ["dialogue", "She’s got a half-finished story and a well-rehearsed smile. The Reids were always like that. Always."],
 ["action", "Maggie hangs up."],
 ["character", "ZOË"],
 ["dialogue", "The horse is gone--"],
 ["character", "MAGGIE"],
 ["dialogue", "Gone where?"],
 ["transition", "CUT TO:"],
 ["scene", "INT./EXT. HOLDEN UTE - DAWN"],
 ["action", "They drive. The sun comes up."],
 ["action", "Maggie turns the wheel hard and the old ute, which has been held together with wire and hope for the better part of twenty years, finally gives in and rolls to a stop beside the weather-beaten gate."],
 ["character", "MAGGIE (V.O.)"],
 ["dialogue", "Dad used to say the river keeps what it takes. I never believed him, not until the winter I turned nine and we went down to the bank together, him with the torch and me with the rope."],
 ["action", "She gets out."],
 ["scene", "EXT. RIVERBANK - DAWN"],
 ["action", "Mist. The water is brown and fast."],
 ["character", "LIAM McCALL"],
 ["dialogue", "You came back."],
 ["character", "MAGGIE"],
 ["dialogue", "I came for the horse."],
 ["action", "He laughs. She doesn’t."],
 ["transition", "FADE OUT."]
];
const runs = (r) => typeof r === "string" ? [[r, ""]] : r, words = (r) => runs(r).map((x) => x[0]).join("");
const want = SCRIPT.map(([t, r]) => t + "|" + (CAPS[t] ? words(r).toUpperCase() : runs(r).map(([x, f]) => f ? `{${f}:${x}}` : x).join(""))), bare = SCRIPT.map(([t, r]) => t + "|" + (CAPS[t] ? words(r).toUpperCase() : words(r)));
const inSpeech = (t) => t === "dialogue" || t === "parenthetical";

console.log("Final Draft");
const NAMES = { scene: "Scene Heading", action: "Action", character: "Character", dialogue: "Dialogue", parenthetical: "Parenthetical", transition: "Transition" }, LEFT = { character: 2880, dialogue: 1440, parenthetical: 2160, transition: 5760 };
const rtfText = (s) => Array.from(s).map((c) => /[\\{}]/.test(c) ? "\\" + c : c === "’" ? "\\'92" : c === "“" ? "\\ldblquote " : c.charCodeAt(0) > 127 ? `\\u${c.charCodeAt(0)}?` : c).join("");
const rtf = (styles, indents) => "{\\rtf1\\ansi{\\fonttbl{\\f0 Courier;}}" + (styles ? "{\\stylesheet" + Object.values(NAMES).map((n, i) => `{\\s${i + 1} ${n};}`).join("") + "}" : "") + SCRIPT.map(([t, r]) => `\r\n\\pard\\plain${styles ? "\\s" + (Object.keys(NAMES).indexOf(t) + 1) : ""}${indents ? "\\li" + (LEFT[t] || 0) : ""}\\sb${inSpeech(t) ? 0 : 240} ` + runs(r).map(([x, f]) => f === "u" ? `\\ul ${rtfText(x)}\\ulnone ` : f ? `{\\${f} ${rtfText(x)}}` : rtfText(x)).join("") + "\\par").join("") + "}";
test("with element names", show(read({ rtf: rtf(true, true) })), want);
test("with indents only", show(read({ rtf: rtf(false, true) })), want);
const plain = (gaps, tabs) => SCRIPT.map(([t, r], i) => (i && gaps && !inSpeech(t) ? "\r\n" : "") + (tabs ? "\t".repeat((LEFT[t] || 0) / 720) : "") + (CAPS[t] ? words(r).toUpperCase() : words(r))).join("\r\n");
test("plain words with blank lines", show(read(plain(true))), bare);
test("plain words without blank lines", show(read(plain(false))), bare);
test("plain words with tabs", show(read(plain(false, true))), bare);
test("one blank line between blocks, none inside a speech", show(read({ rtf: rtf(true, true) }), { blanks: true }), want.flatMap((l, i) => i && !inSpeech(SCRIPT[i][0]) ? ["action|", l] : [l]));

console.log("PDF (copied from Chrome's own PDF viewer, which keeps no indents, blank lines or double spaces)");
const VIEWER = "FADE IN:\nEXT. COUNTRY ROAD - NIGHT\nRain hammers a lonely stretch of bitumen. A battered red 1978\nHolden ute tears around the bend, headlights flaring.\nBehind the wheel, MAGGIE REID (40s), soaked, mascara\nstreaked, grips a crumpled MAP — the one from the pub. A\nthermos rattles on the dash.\nA KANGAROO bounds into the headlights.\nSUPER: “Ten years earlier…”\nINT. UTE - CONTINUOUS\nSteam hisses from the bonnet. Nobody moves. BANG! The door\nswings.\nHer phone buzzes on the seat. The screen reads: DAD.\nMAGGIE\nNot now.\nShe throws it in the back.\nINT. RIVERBEND PUB - UPSTAIRS ROOM - LATER\nIt was silent, not even a bird singing.\nTOM (O.S.)\nKitchen’s closed, love. Kitchen’s\nbeen closed since the flood, and\nthe flood was a long time before\nyou were born.\nMAGGIE\n(not looking up)\nI just need a phone.\n(beat, then quieter,\nalmost to herself)\nI really need a phone.\nTom slides a battered landline across the bar. Maggie dials.\nDR. PATEL (ON PHONE)\nWho is this?\n2.\nCOP #2\nShe’s got a half-finished story and\na well-rehearsed smile. The Reids\nwere always like that. Always.\nMaggie hangs up.\nZOË\nThe horse is gone--\nMAGGIE\nGone where?\nCUT TO:\nINT./EXT. HOLDEN UTE - DAWN\nThey drive. The sun comes up.\nMaggie turns the wheel hard and the old ute, which has been\nheld together with wire and hope for the better part of\ntwenty years, finally gives in and rolls to a stop beside the\nweather-beaten gate.\nMAGGIE (V.O.)\nDad used to say the river keeps\nwhat it takes. I never believed\nhim, not until the winter I turned\nnine and we went down to the bank\ntogether, him with the torch and me\nwith the rope.\nShe gets out.\nEXT. RIVERBANK - DAWN\nMist. The water is brown and fast.\nLIAM MCCALL\nYou came back.\nMAGGIE\nI came for the horse.\nHe laughs. She doesn’t.\nFADE OUT.";
test("printed lines become paragraphs again", show(read(VIEWER)), bare.map((l) => l.replace(/ {2,}/g, " ")));
// The viewer drops a hyphen at the end of a line, and joins the next line on: "I was going toMAGGIE"
const HYPHENS = "INT. A - DAY\nTOM\nI was going toMAGGIE\nNo. You were on the half-finished\nveranda, half-asleep, with the\nwell-worn boots and a semiautomatic smile, weren't youHe's gone.\nTOM\nDon’t—\nA long line of action that runs along to the edge and then\nhalf-stops at a self-made fence near the old re-covered chair\nwith a hand-made cushion and worn-out springs beside a stockand-station agent's sign.";
test("hyphens the viewer dropped come back", show(read(HYPHENS)), [
 "scene|INT. A - DAY",
 "character|TOM",
 "dialogue|I was going to-",
 "character|MAGGIE",
 "dialogue|No. You were on the half-finished veranda, half-asleep, with the well-worn boots and a semi-automatic smile, weren't you-",
 "action|He's gone.",
 "character|TOM",
 "dialogue|Don’t—",
 "action|A long line of action that runs along to the edge and then half-stops at a self-made fence near the old re-covered chair with a hand-made cushion and worn-out springs beside a stock-and-station agent's sign."
]);
test("names with a capital inside are left alone", show(read("INT. A - DAY\nLIAM McCALL looks at YouTube on the iPhone McKenzie gave him\nand laughs.")), ["scene|INT. A - DAY", "action|LIAM McCALL looks at YouTube on the iPhone McKenzie gave him and laughs."]);
test("(MORE), page numbers and scene numbers are left out", show(read("12A INT. A - DAY 12A\nTOM\nI was there when they took the\nhouse apart, every last\n(MORE)\n14.\nTOM (CONT'D)\nboard of it, and I never said.\nHe sits.")), ["scene|INT. A - DAY", "character|TOM", "dialogue|I was there when they took the house apart, every last board of it, and I never said.", "action|He sits."]);
test("a speech on its own, under a name", show(read("Dad used to say the river keeps\nwhat it takes. I never believed\nhim.", "character")), ["dialogue|Dad used to say the river keeps what it takes. I never believed him."]);

console.log("Words");
test("lines of a song stay lines", show(read("MAGGIE\nRoses are red\nViolets are blue\n\nShe bows.")), ["character|MAGGIE", "dialogue|Roses are red", "dialogue|Violets are blue", "action|She bows."]);
test("capitals on their own are not a name", show(read("She waits.\n\nSILENCE\n\nLATER\n\nMAGGIE\nHi.")), ["action|She waits.", "action|SILENCE", "action|LATER", "character|MAGGIE", "dialogue|Hi."]);
test("a plain list stays as typed", show(read("apples\nbread\nmilk\ntea"), { blanks: true }), ["action|apples", "action|bread", "action|milk", "action|tea"]);


console.log("Page furniture is only left out of a printed page");
const every = (name, t, prev) => { const w = (x) => x.replace(/\s+/g, " ").trim(); test(name, [w(read(t, prev).map(text).join(" "))], [w(t)]); };
every("numbers as speech", "INT. BUNKER - NIGHT\n\nTOM\n3.\n\nMAGGIE\n2.\n\nTOM\n(quietly)\n1.");
every("an outline of days", "Day 1.\nWe meet Tom at the farm.\nDay 2.\nTom leaves for the city.\nDay 3.\nHe comes back.");
every("a list of takes, and a numbered list", "Take 1.\nTake 2.\nTake 3.\n1.\n2.\n3.");
every("CONTINUED on a screen", "The screen reads:\n\nCONTINUED\n\nTom groans.");
every("(MORE) before somebody else's line", "MAGGIE\nI want\n(MORE)\nTOM\nYou always want more.");
every("a number that ends a sentence of printed lines", "Maggie turns the wheel hard and the old ute, which has been\nheld together with wire and hope since she was only a girl of\n12.\nShe gets out and she looks at the gate for a long time, as if\nit might open.");
const PRINTED = (n) => Array.from({ length: 24 }, (_, i) => i % 2 ? `held together with wire for ${n} years, rolls to a stop.` : "Maggie turns the wheel hard and the old ute, which has been").join("\n");
const paged = (a, b) => [PRINTED("ten"), a, PRINTED("six"), "TOM\n3.", b, PRINTED("two")].join("\n"), kept = (t) => read(t).map(text).join("\n");
test("page numbers go, a count in the same PDF stays", [/^[23]\.$/m.test(kept(paged("2.", "3.")).replace(/^3\.$/m, "")), /^3\.$/m.test(kept(paged("2.", "3.")))], [false, true]);
test("running headers and (CONTINUED) go", [/BLUE|CONTINUED/.test(kept(paged("(CONTINUED)\nBLUE REV. 14.\nCONTINUED: (2)", "BLUE REV. 15.")))], [false]);

console.log("From one Camp script to another");
const R = (t, f) => Object.assign({ t, b: false, i: false, u: false, s: false, c: false }, f);
const camp = [{ type: "scene", runs: [R("Int. Pub")] }, { type: "action", runs: [R("")] }, { type: "action", runs: [R("Two  spaces — “"), R("bold", { b: true }), R("”.")] }, { type: "action", runs: [R("MAGGIE")] }, { type: "shot", runs: [R("Close on 🐎")] }, { type: "dual", dual: { left: { characterRuns: [R("TOM")], dialogueRuns: [R("Hi")] }, right: { characterRuns: [R("ANA")], dialogueRuns: [R("Ho")] } }, runs: [R("")] }];
const copied = P.toClipboard({ lines: camp, startPart: false, endPart: true, doc: "f1" }), back = P.read({ html: "<meta charset='utf-8'>" + copied.html, plain: copied.text }, "", known);
test("every line, element and format is the same", back.lines.map((l) => JSON.stringify(l)), camp.map((l) => JSON.stringify(l)));
test("it knows where the copy stopped", [back.exact, back.startPart, back.endPart, back.doc], [true, false, true, "f1"]);
test("other apps get the words, in capitals where Camp shows them", copied.text.split("\n").slice(0, 5), ["INT. PUB", "", "Two  spaces — “bold”.", "MAGGIE", "CLOSE ON 🐎"]);
test("a broken copy falls back to the words", show(read({ html: '<div data-camp-script="AAAA">x</div>', plain: "INT. A - DAY" })).slice(0, 1).length ? ["read"] : [], ["read"]);

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
