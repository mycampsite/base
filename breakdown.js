/* breakdown.js — Camp's script breakdown engine (scenes, page eighths, cast per scene, locations, flags).
   This is the SAME code as budgetAnalyze_ and its helpers in the Main Apps Script (Code.gs), so the
   production docs and the in-app Production panel always agree. If you change one, copy it to the other;
   tests/breakdown.test.js checks the behaviour on every deploy.
   Browser: window.CampBreakdown.analyze(doc). Node: require("./breakdown.js").analyze(doc). */
(function (root) {
"use strict";
// Characters per line for each element, matching Final Draft and the Camp editor (Courier 12pt)
const BG_COLS_ = { scene: 61, action: 61, character: 38, dialogue: 35, parenthetical: 25, transition: 61, shot: 61, dual: 28 };
function runsText_(runs) {
  if (!Array.isArray(runs)) return "";
  return runs.map(function (r) { return String((r && r.t) || ""); }).join("");
}
function wrapRows_(text, width) {
  text = String(text || "").replace(/\s+/g, " ").trim();
  if (!text) return 1;
  const words = text.split(" ");
  let rows = 1, cur = 0;
  for (let i = 0; i < words.length; i++) {
    let w = words[i].length;
    while (w > width) { if (cur) { rows++; cur = 0; } w -= width; rows++; }
    if (cur === 0) cur = w;
    else if (cur + 1 + w <= width) cur += 1 + w;
    else { rows++; cur = w; }
  }
  return rows;
}
function estimatePages_(doc) {
  // Matches the editor: blank lines are real empty lines, scene headings get one extra line above.
  const lines = (doc && Array.isArray(doc.lines)) ? doc.lines : [];
  if (!lines.length) return 1;
  const size = String((doc.pageSettings && doc.pageSettings.pageSize) || "").toLowerCase();
  const perPage = size.indexOf("letter") >= 0 ? 54 : 58;
  const W = BG_COLS_;
  let pages = 1, y = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] || {};
    const t = String(l.type || "action");
    let rows;
    if (t === "dual") {
      const d = l.dual || {};
      const side = function (s) { s = s || {}; return 1 + wrapRows_(runsText_(s.dialogueRuns), BG_COLS_.dual); };
      rows = Math.max(side(d.left), side(d.right));
    } else {
      rows = wrapRows_(runsText_(l.runs), W[t] || BG_COLS_.action);
    }
    const gap = (y > 0 && (t === "scene" || t === "shot")) ? 1 : 0;
    if (y > 0 && y + gap + rows > perPage) { pages++; y = rows; }
    else y += gap + rows;
  }
  return pages;
}
function escapeRe_(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function bgClean_(s) { return String(s == null ? "" : s).replace(/[ ​﻿]/g, " ").replace(/\s+/g, " ").trim(); }
function bgOneLiner_(text) {
  let t = bgClean_(String(text || ""));
  if (t.length <= 90) return t;
  t = t.slice(0, 90);
  const sp = t.lastIndexOf(" ");
  if (sp > 40) t = t.slice(0, sp);
  return t + "…";
}
function bgPlain_(runs) { return bgClean_(runsText_(runs)); }
function bgWords_(s) { const m = String(s || "").match(/[A-Za-z0-9'’]+/g); return m ? m.length : 0; }

const BG_TIME_N_ = /^(NIGHT|MIDNIGHT|LATE NIGHT|EVENING|EARLY EVENING|NIGHTTIME|NIGHT TIME|PRE-DAWN|PREDAWN)$/;
const BG_TIME_M_ = /^(DAWN|DUSK|SUNSET|SUNRISE|MAGIC HOUR|TWILIGHT|GOLDEN HOUR|FIRST LIGHT)$/;
const BG_TIME_D_ = /^(DAY|MORNING|AFTERNOON|NOON|MIDDAY|LATE AFTERNOON|EARLY MORNING|DAYTIME|LATE MORNING|LUNCHTIME)$/;
const BG_TIME_C_ = /^(CONTINUOUS|CONT|CONT'D|LATER|MOMENTS LATER|A MOMENT LATER|SAME|SAME TIME|SIMULTANEOUS|MINUTES LATER|SECONDS LATER|HOURS LATER|FLASHBACK|PRESENT|INTERCUT|MONTAGE)$/;

function bgTimeClass_(t) {
  t = String(t || "").toUpperCase().replace(/[^A-Z' -]/g, "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (BG_TIME_N_.test(t)) return "N";
  if (BG_TIME_M_.test(t)) return "M";
  if (BG_TIME_D_.test(t)) return "D";
  if (BG_TIME_C_.test(t)) return "C";
  if (/\bNIGHT\b/.test(t)) return "N";
  if (/\b(DAWN|DUSK|SUNSET|SUNRISE)\b/.test(t)) return "M";
  if (/\b(DAY|MORNING|AFTERNOON)\b/.test(t)) return "D";
  if (/\b(LATER|CONTINUOUS|SAME)\b/.test(t)) return "C";
  return "";
}

// "INT. HOUSE - KITCHEN - NIGHT" -> { ie:"INT", set:"HOUSE - KITCHEN", primary:"HOUSE", time:"NIGHT", tcls:"N" }
function bgParseHeading_(raw) {
  let s = bgClean_(raw).toUpperCase().replace(/[–—]/g, "-");
  s = s.replace(/^[0-9]+[A-Z]?[.)]?\s+/, "").replace(/\s+[0-9]+[A-Z]?\s*$/, "");
  let ie = "";
  const m = s.match(/^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?)(\s+|$)/);
  if (m) {
    const p = m[1].replace(/\s+/g, "");
    ie = p.indexOf("/") >= 0 ? "INT/EXT" : (p.indexOf("INT") === 0 ? "INT" : "EXT");
    s = s.slice(m[0].length).trim();
  }
  const parts = s.split(/\s+-+\s+/).map(function (x) { return x.trim(); }).filter(String);
  let time = "", tcls = "";
  if (parts.length > 1) {
    const last = parts[parts.length - 1].replace(/[()]/g, "").trim();
    const cls = bgTimeClass_(last);
    if (cls) { time = last; tcls = cls; parts.pop(); }
  }
  let set = parts.join(" - ").replace(/\s*\((CONTINUOUS|CONT'D|CONT|LATER|FLASHBACK|PRESENT DAY|PRESENT|DAY|NIGHT)\)\s*/g, " ").trim();
  if (!set) set = "UNKNOWN LOCATION";
  let primary = (parts[0] || set).replace(/\s*\(.*?\)\s*/g, " ").replace(/[.,:;]+$/, "").replace(/\s+/g, " ").trim();
  if (!primary) primary = set;
  return { ie: ie, set: set, primary: primary, time: time, tcls: tcls };
}

// "SARAH (V.O.) (CONT'D)" -> { name:"SARAH", vo:true }
function bgCharName_(raw) {
  let s = bgClean_(raw).toUpperCase();
  const vo = /\(\s*V\.?\s*O\.?\s*\)|\(\s*VOICE\s*\)|\(\s*(ON|OVER)\s+(THE\s+)?(PHONE|RADIO|TV|SPEAKER|SPEAKERPHONE|INTERCOM|SCREEN)\s*\)|\(\s*PRE-?LAP\s*\)|\(\s*FILTERED\s*\)/.test(s);
  s = s.replace(/\(.*?\)/g, " ").replace(/\bCONT['’]?D\b/g, " ").replace(/[^A-Z0-9'’ .&#\-]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/[\s.\-]+$/, "");
  return { name: s, vo: vo };
}

// Cues that are a group speaking, not one person
const BG_GROUP_CUE_ = /^(EVERYONE|EVERYBODY|ALL|ALL OF THEM|CROWD|THE CROWD|AUDIENCE|THE AUDIENCE|KIDS|THE KIDS|CHILDREN|BOTH|TOGETHER|GROUP|THE GROUP|VOICES|OTHERS|GUESTS|PARENTS|TEAM|THE TEAM|CHORUS|PEOPLE|VARIOUS|MEN|WOMEN|STUDENTS|CLASS|THE CLASS)$/;
// Words that are also ordinary English, so "Will", "Hope", "Bill"… in normal case aren't taken as the
// character. Written in CAPITALS they always count.
const BG_COMMON_WORD_ = /^(WILL|MAY|JUNE|APRIL|AUGUST|HOPE|GRACE|FAITH|JOY|ROSE|IVY|LILY|DAISY|DAWN|SKY|STORM|RAIN|SUMMER|WINTER|AUTUMN|BILL|MARK|JACK|ART|BOB|PAT|ROB|SUE|RAY|MATT|NICK|WOODY|GUY|DREW|CHASE|HUNTER|PRINCE|KING|QUEEN|BISHOP|DEAN|JUSTICE|MAJOR|SARGE|DOC|BOSS|CHIEF|SON|BABY|KID|MAN|WOMAN|GIRL|BOY|FRANK|HARPER|MASON|CARTER|PARKER|CAMP|RIVER|STONE|WOLF|FOX|BEAR|DUCK|BIRD|PIP|TINY|SMALL|BIG|RED|BLUE|GREEN|BLACK|WHITE|GREY|GRAY|BROWN)$/;
// Does this scene's action name the character? CAPS always; Normal Case only for unambiguous names.
function bgMentionTest_(name, capsOnly) {
  name = String(name || "").trim();
  if (!name) return function () { return false; };
  const body = name.split(/\s+/).map(escapeRe_).join("\\s+");
  const up = new RegExp("(^|[^A-Za-z0-9])" + body + "(?![A-Za-z0-9])");
  const title = name.toLowerCase().replace(/(^|[\s\-'’])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
  const useTitle = !capsOnly && name.length >= 3 && !/^(THE|A|AN)\s/.test(name) && !BG_COMMON_WORD_.test(name) && /[A-Z]/.test(name);
  const tl = useTitle ? new RegExp("(^|[^A-Za-z0-9])" + title.split(/\s+/).map(escapeRe_).join("\\s+") + "(?![A-Za-z0-9])") : null;
  return function (txt) { return up.test(txt) || (!!tl && tl.test(txt)); };
}
const BG_VEHICLE_LOC_ = /\b(CAR(?![ -]?(PARK|WASH|YARD|DEALERSHIP))|CARS|VAN|TRUCK|BUS|TAXI|CAB|UTE|LIMO|LIMOUSINE|SEDAN|SUV|4WD|AMBULANCE|POLICE CAR|BOAT|YACHT|FERRY|TRAIN|TRAM|PLANE|AIRPLANE|AEROPLANE|HELICOPTER|CARAVAN|MOTORBIKE|MOTORCYCLE|CAMPERVAN|HEARSE)\b/;
const BG_PUBLIC_LOC_ = /\b(BAR|PUB|RESTAURANT|CAFE|CAFÉ|DINER|CLUB|NIGHTCLUB|HOSPITAL|WARD|SCHOOL|CLASSROOM|CORRIDOR|UNIVERSITY|LECTURE|OFFICE|OFFICES|MALL|SHOPPING|STATION|AIRPORT|TERMINAL|SUPERMARKET|STREET|STREETS|CHURCH|COURT|COURTROOM|PARTY|GYM|STADIUM|MARKET|LIBRARY|HOTEL LOBBY|LOBBY|WAITING ROOM|CANTEEN|CAFETERIA|FOOD COURT|CASINO|THEATRE|THEATER|CINEMA|BEACH|PARK|PLATFORM|POLICE STATION|PRECINCT|NEWSROOM|FACTORY|WAREHOUSE FLOOR|KITCHEN OF A RESTAURANT|BALLROOM|WEDDING|FUNERAL)\b/;
const BG_CROWD_ = /\b(crowd|crowds|audience|spectators|protesters|protestors|rally|festival|concert|stadium|parade|congregation|mourners|hundreds|dozens of|throng|mob|revellers|revelers|dance floor|mosh)\b/i;
const BG_SMALL_ = /\b(patrons|diners|customers|shoppers|passers-by|passersby|passer-by|pedestrians|commuters|students|guests|partygoers|party-goers|birthday party|kids['’]? party|children['’]?s party|onlookers|bystanders|tourists|workers|staff|nurses|doctors|police officers|officers|cops|soldiers|dancers|people|drinkers|punters|regulars|clients|travellers|travelers|passengers|classmates|colleagues|coworkers|co-workers|office workers|kids play|children play|families|couples|locals|villagers|inmates|prisoners|waiters|waitresses|bar staff|background|crowded|packed)\b/i;
// Private residential exterior spaces — filming here is on private property, so it's kept out of the
// public-outdoor-location permit count (unlike a street, park or other public exterior).
const BG_PRIVATE_EXT_ = /\b(BACK ?YARD|FRONT ?YARD|YARD|GARDEN|DRIVEWAY|PORCH|PATIO|DECK|BALCONY|CARPORT|GARAGE)\b/;
const BG_EMPTY_ = /\b(empty|deserted|abandoned|alone|closed for the night|after hours|not a soul|no one (?:around|about|here|else)|nobody (?:around|about|here|else))\b/i;

// ---------- What is really on screen ----------
// A word in the action isn't always a thing in the shot: "not even a bird singing", "he runs like a dog", "they talk about
// the car", "a photo of a horse", "a dog barks in the distance". bgReal_ returns the same text, letter for letter the same
// length, with those words blanked out (·), so every word list that reads it only sees what has to be there on the day.
// It is careful the other way too: "the dog doesn't move" and "no one sees the gun" keep the dog and the gun.
//   people = true: only what tells whether a PERSON is there (someone who is only heard still has to be cast)
//   heard  = an array to fill with sounds that come from out of shot ("Dog bark")
const BGR_BEAST_ = "dogs?|pupp(?:y|ies)|hounds?|cats?|kittens?|horses?|pon(?:y|ies)|birds?|parrots?|chickens?|chooks?|cows?|sheep|lambs?|goats?|pigs?|kangaroos?|wallab(?:y|ies)|koalas?|snakes?|spiders?|rabbits?|possums?|lizards?|cattle|ducks?|geese|goose|budgies?|cockatoos?|ferrets?|hamsters?|fish|goldfish|kelpies?|heelers?|labradors?|terriers?|poodles?|greyhounds?|sheepdogs?|mare|stallion|foal|bulls?|calf|calves|magpies?|crows?|galahs?|lorikeets?|emus?|wombats?|goannas?|camels?|donkeys?|alpacas?|mouse|mice|rats?|bees?|frogs?|crabs?|seagulls?|gulls?|owls?|roosters?|kookaburras?|wolf|wolves|bears?|lions?|tigers?|elephants?|dinosaurs?|dragons?|sharks?";
const BGR_RIDE_ = "cars?|trucks?|vans?|bus(?:es)?|taxis?|utes?|motorbikes?|motorcycles?|scooters?|tractors?|caravans?|ambulances?|boats?|ships?|yachts?|ferry|trams?|trains?|helicopters?|choppers?|planes?|jets?|fire (?:truck|engine)s?|police cars?|tanks?";
const BGR_ARMS_ = "guns?|pistols?|revolvers?|rifles?|shotguns?|handguns?|knife|knives|swords?|axes?|machetes?|crossbows?|grenades?";
const BGR_CRY_ = "bark(?:s|ing)?|howl(?:s|ing)?|yap(?:s|ping)?|meows?|meowing|yowl(?:s|ing)?|whinn(?:y|ies|ying)|neigh(?:s|ing)?|moo(?:s|ing)?|bleat(?:s|ing)?|baa(?:s|ing)?|cluck(?:s|ing)?|crow(?:s|ing)?|growl(?:s|ing)?|whimper(?:s|ing)?|whin(?:e|es|ing)|cry|cries|crying|wail(?:s|ing)?|scream(?:s|ing)?|chirp(?:s|ing)?|tweet(?:s|ing)?|twitter(?:s|ing)?|sing(?:s|ing)?|warbl(?:e|es|ing)|squawk(?:s|ing)?|caw(?:s|ing)?|cackl(?:e|es|ing)|screech(?:es|ing)?|honk(?:s|ing)?|hoot(?:s|ing)?|quack(?:s|ing)?|call(?:s|ing)?|rev(?:s|ving)?|rumbl(?:e|es|ing)|roar(?:s|ing)?|backfir(?:e|es|ing)|blar(?:e|es|ing)|crack(?:s|ing)?|ring(?:s|ing)?(?: out)?|echo(?:es|ing)?|sound(?:s|ing)?|go(?:es)? off";
const BGR_FAR_ = "in the distance|far off|far away|far-off|somewhere|off-?\\s?screen|off camera|o\\.s\\.|\\(o\\.?s\\.?\\)|outside|next door|(?:in|from) the next room|(?:from )?upstairs|(?:from )?downstairs|through the walls?|from (?:outside|somewhere|afar)|down the (?:street|road)";
const BGR_ADV_ = "(?:suddenly |faintly |softly |loudly |starts? |begins? |starts? to |begins? to |is |are |keeps? )?";
// Where a run of describing words and a noun stops
const BGR_STOP_ = /^(?:and|but|or|nor|as|while|when|then|than|so|because|if|unless|until|till|before|after|since|who|whom|whose|that|which|where|except|just|only|besides|in|on|at|with|by|from|to|into|onto|under|over|above|below|behind|beside|near|against|across|through|around|about|beyond|for|towards?|along|inside|outside|between|like|he|she|they|we|i|it|has|had|have|will|would|can|could)$/i;
const BGR_BE_ = /^(?:is|are|was|were|be|been)$/i;
const BGR_DET_ = /^(?:a|an|the|his|her|their|its|my|your|our|this|that|these|those|some|two|three|another|each|every)$/i;
// From `i`, how far one thing goes ("a wet dog chasing a car"). o.be: carry on over is/are ("no birds are singing").
function bgrThing_(t, i, o) {
  o = o || {};
  const re = /[A-Za-z0-9À-ɏ][A-Za-z0-9À-ɏ'’\-]*/g; let end = i, prev = "", n = 0, m;
  re.lastIndex = i;
  while ((m = re.exec(t)) !== null && n < 9) {
    const gap = t.slice(end, m.index), w = m[0];
    if (n ? !/^[ ]+$/.test(gap) : !/^[ "“'‘]*$/.test(gap)) break;
    if (BGR_STOP_.test(w)) break;
    if (!o.be && BGR_BE_.test(w)) break;
    if (n && BGR_DET_.test(w) && !/^of$|ing$/i.test(prev)) break;
    if (n && /^[A-Z]{2,}/.test(w) && !/^of$/i.test(prev) && !/^[A-Z]{2,}/.test(prev)) break;   // the next name starts
    if (o.sign && n && /^(?:signs?|stickers?|posters?)$/i.test(w)) return i;                       // a NO DOGS sign is a sign
    end = m.index + w.length; prev = w; n++;
  }
  return end;
}
// Sayings: nothing in them is on screen
const BGR_SAYINGS_ = [
  "wild goose chase", "elephant in the (?:room|corner)", "white elephant", "cat (?:has |'s )?got (?:his|her|your|their|the) tongue", "(?:lets? |letting )?the cat (?:is |'s )?(?:out of|outta) the bag",
  "hold(?:s|ing)? (?:his|her|your|their) horses", "butterflies in (?:his|her|their|my|the) (?:stomach|belly|tummy|gut)", "frog in (?:his|her|their) throat", "black sheep", "sitting ducks?", "lion['’]s share", "(?:in )?the dog ?house", "puppy (?:love|fat|dog eyes|eyes)",
  "pigs (?:might |may |will )?fly", "bull in a china shop", "fish out of water", "(?:other|bigger) fish to fry", "two birds with one stone", "beat(?:s|ing)? a dead horse", "crocodile tears", "straight from the horse['’]s mouth", "dog['’]s breakfast", "dog days", "smell(?:s|ing)? a rat", "rat race", "bird ?brain(?:ed)?", "crow['’]s feet", "as the crow flies", "deer in (?:the )?headlights", "kid in a (?:candy|lolly) (?:store|shop)", "eats? crow",
  "jump(?:s|ed|ing)? the gun", "stick(?:s|ing)? to (?:his|her|their) guns", "could (?:cut|slice) (?:it |the air |the tension |the atmosphere )?with a knife", "cut(?:s|ting)? the (?:tension|air|atmosphere|silence) with a knife", "knife[- ]edge", "smoking gun", "hold(?:s|ing)? a gun to (?:his|her) head and make", "smoke and mirrors", "(?:go|goes|gone|went|going) up in smoke",
  "(?:eyes|cheeks|heart|lungs|throat|mind|gut) (?:is |are |was |were )?(?:on fire|ablaze|burning)", "fire in (?:his|her|their) (?:eyes|belly)", "(?:burn(?:s|ing)?|ablaze|aflame) with (?:shame|rage|anger|embarrassment|desire|jealousy|envy|curiosity|hate|hatred|love|fever)", "fir(?:e|es|ed|ing) (?:him|her|them|the \\w+|his \\w+|her \\w+) (?:on the spot|from (?:the|his|her) job)",
  "(?:explod|erupt|burst)(?:e|es|s|ed|ing)? (?:with|into|in) (?:laughter|applause|tears|anger|rage|joy|song|cheers|giggles|a (?:laugh|grin|smile))", "(?:storm|hail|flood|floods|wave|waves|river|rivers|sea|ocean|avalanche|explosion|thunder|roar|burst|barrage) of (?:applause|laughter|tears|emotions?|relief|nausea|grief|anger|rage|faces|people|bodies|heads|hands|umbrellas|phones|abuse|questions|colou?r|light|memories|sound|noise|guilt|panic|sadness|heat)",
  "(?:memories|emotions?|relief|light|sunlight|colou?r|feelings?) flood(?:s|ed|ing)?(?: (?:back|in|out))?", "(?:his|her|their|the|[A-Z][A-Za-z]+['’]s) (?:own )?blood (?:drains?|drained|draining|runs? cold|ran cold|boils?|boiling|freezes|froze|rush(?:es|ing)?|pumps?|pounds?)", "in cold blood", "flesh and blood", "blood,? sweat and tears",
  "stab(?:s|bing)? (?:at (?:his|her|the|their) (?:food|plate|salad|dinner|keyboard|phone|screen|button|meal)|of (?:pain|guilt|jealousy|fear|regret))",
  "drown(?:s|ed|ing)? (?:in|under) (?:paperwork|work|debt|emails?|bills|guilt|grief|sorrow|tears|self-pity|admin|noise)", "drown(?:s|ed|ing)? (?:his|her|their) sorrows", "drown(?:s|ed|ing)? (?:him|her|them|it|everything|[a-z]+) out", "(?:shoot|fire|throw|flash|toss|dart|cast|give|shot|threw|gave)(?:s|es|ing)? (?:(?:him|her|them|it|each other|everyone|the \\w+|[A-Z][A-Za-z]+) )?(?:back )?(?:a|an|another) (?:[a-z\\-]+ ){0,2}(?:look|glance|smile|grin|glare|wink|nod|stare|smirk|frown|wave|text|message|email|question|hug|kiss)",
  "shoot(?:s|ing)? the (?:breeze|shit)", "shot (?:of|glass(?:es)?)", "photo ?shoots?", "chok(?:e|es|ed|ing) (?:up|back|down|on (?:his|her|their|the|a) (?:words|drink|coffee|tea|food|water|beer))", "air (?:guitar|quotes|drums?)", "finger[- ]guns?", "wolf[- ]whistles?", "cat[- ]?calls?", "waves? of", "piggy ?back(?:s|ing)?", "bear hugs?", "monkey bars", "horsing (?:around|about)", "baby of the family", "fight(?:s|ing)? a losing battle"
];
let BGR_RX_ = null;
function bgrRx_() {
  if (BGR_RX_) return BGR_RX_;
  const r = function (s, f) { return new RegExp(s, f || "gi"); };
  const D = "(?:a|an|the|his|her|their|its|my|our|some|two|three)";
  BGR_RX_ = {
    sayings: r("\\b(?:" + BGR_SAYINGS_.map(function (s) { return "(?:" + s + ")"; }).join("|") + ")(?![A-Za-z])"),
    none: r("\\b(?:not (?:even )?(?:a single|one single|a|an|one|any)|no|nor(?: (?:a|an|any))?|neither(?: (?:a|an))?|never (?:a|an|any)|never [a-z]+(?:ed|es|s) (?:a|an|any)|without(?: (?:a|an|any|his|her|their|its|the|so much as a))?|(?:isn|aren|wasn|weren|ain)['’]t (?:a|an|any|one)|(?:has|have|had)(?:n['’]t| not| never) been (?:a|an|any)|(?:does|do|did|has|have|had|can|could)(?:n['’]t|n['’]t| not|not) (?:have|own|got|see|hear|carry|need|want) (?:a|an|any)|(?:isn|aren|wasn|weren)['’]t (?:carrying|holding|wearing|driving|riding|hiding) (?:a|an|any)|(?:free|devoid|empty|clear) of)(?=\\s)"),
    lists: /^,\s*(?:[a-z\-]+(?: [a-z\-]+)?,\s*){0,4}[a-z\-]+(?: [a-z\-]+)?,?\s+or\s+[a-z\-]+(?: [a-z\-]+)?(?=\s*[.,;!?\n]|$)/i,
    like: r("\\b(?:like|unlike)(?=\\s)"),
    asAs: r("\\bas (?!soon|far|long|well|many|much|few|little)[a-z\\-]+ as(?=\\s)"),
    adjAs: r("\\b(?:quick|fast|swift|smooth|quiet|silent|big|large|huge|small|tiny|thin|skinny|fat|thick|heavy|light|white|black|red|pale|cold|cool|hot|warm|hard|soft|tough|strong|weak|stubborn|mad|blind|deaf|drunk|sick|proud|sly|cunning|busy|free|dead|dry|wet|clean|good|gentle|steady|sharp|straight|stiff|solid|tall|long|flat|old|happy|calm|still|loud|slippery|graceful|brave|mean|ugly|pretty|rare|sure|clear|bright|dark|deep|nervous|innocent|playful|slow|high|wide) as an?(?=\\s)"),
    than: r("\\b(?:(?:more|less) [a-z]+|rather|[a-z]+er|worse|less|more) than(?=\\s)"),
    kin: r("\\b(?:resembl(?:es?|ing)|reminiscent of|(?:reminds?|reminding) \\w+ of|(?:the|in the) (?:size|shape|colou?r|weight) of|instead of|rather than|anything but|posing as|pretend(?:s|ing)? to be)(?=\\s)"),
    asIf: r("\\b(?:as (?:if|though)|like (?:he|she|they|it|we|you)['’]?(?:s|re|d|ve)?|wish(?:es|ed|ing)?(?: that)?|pretend(?:s|ing)? to|mim(?:es|ing)|if only|(?:explain|tell|recount|describ|recall|remember|say|ask|wonder|confess|admit)(?:s|es|ing)? (?:(?:him|her|them|[A-Z][A-Za-z]+) )?(?:how|why|whether|what happened))(?=\\s)"),
    about: r("\\b(?:talk|chat|argu|jok|gossip|whisper|think|thought|dream|wonder|complain|brag|boast|lie|lying|reminisc|read|learn|sing|rant|ask|laugh|worr|forget|forgot|hear|heard|know|care|debat|bicker|squabbl|obsess|tell|told|warn|stor|tale|rumou?r|song|film|movie|documentar|book|article|poem|lecture|conversation|argument|question|theor|podcast|speech|report)[a-z]*\\s+(?:[A-Za-z'’]+\\s+){0,4}?about(?=\\s)"),
    ofIt: r("\\b(?:dream(?:s|t|ed|ing)?|think(?:s|ing)?|thoughts?|thought|memor(?:y|ies)|visions?|talk(?:s|ing)?|speak(?:s|ing)?|tales?|rumou?rs?|stor(?:y|ies)|legends?|accus(?:es|ed|ing) \\w+) of(?=\\s)"),
    ofAny: r("\\b(?:afraid|scared|terrified|frightened|fear|fond|smell(?:s|ing)?|stench|scent|whiff|stinks?|stinking|reeks?|reeking|tastes?|allergic|fans?|lovers?) (?:of|to)(?=\\s+(?!the\\b|his\\b|her\\b|their\\b|this\\b))"),
    mind: r("\\b(?:imagin(?:es?|ing)|remember(?:s|ing)?|recall(?:s|ing)?|envision(?:s|ing)?|fantasi[sz](?:es|ing) (?:about|of)|pictures (?=an?\\b|the\\b)|wants (?=an?\\b|some\\b)|craves|crav(?:es|ing)|longs? for|(?:mentions?|mentioning|describ(?:es?|ing))|used to (?:own|have|be|ride|drive|race|keep|breed|play|run)|(?:promis|ow)(?:es|ed) (?:him|her|them|the \\w+|[A-Z][A-Za-z]+) (?=an?\\b)|(?:sketch|doodl)(?:es|ing) (?=an?\\b)|(?:draw|paint)s (?=an? (?!" + "gun|pistol|revolver|knife|sword|weapon|blade|crowd|breath|card|bath" + ")))(?=\\s|\\b)"),
    pic: r("\\b(?:photos?|photographs?|polaroids?|snapshots?|pictures?|paintings?|drawings?|posters?|portraits?|images?|figurines?|statues?|statuettes?|cartoons?|sketch(?:es)?|prints?|ornaments?|tattoos?|models?|murals?|sculptures?|carvings?|engravings?|illustrations?|cut-?outs?|postcards?|wallpaper|tapestry) (?:of|(?:is|are) of|(?:is|are)(?=\\s+an?\\b)|shows?|showing|depicts?|depicting|features?|featuring)(?=\\s)"),
    picMore: /^\s+(?:(?:on|in|with|holding|riding|beside|next to|atop|under|by)\s+(?:an?|two|three|some|fire)\b|(?:on|in) (?=fire|flames)|(and)\s+(?:an?\b|two\b|[a-z]+(?=\s*[.,;!?\n]|$)))/i,
    printed: r("\\b(?:magazines?|calendars?|books?|t-?shirts?|tees?|shirts?|caps?|mugs?|jumpers?|hoodies?|cards?|posters?|box(?:es)?|labels?|postcards?|newspapers?|bags?|towels?|plates?|banners?|flags?|signs?|cakes?|jackets?|stamps?|lunch ?box(?:es)?|badges?|stickers?|pyjamas) (?:with|has|have|showing|featuring|covered in|decorated with)(?= )"),
    toy: r("\\b(?:(?:toy|model|miniature|plastic|rubber|cardboard|lego|matchbox|remote[- ]control(?:led)?|paper|origami|inflatable|imaginary|invisible|pretend|make-believe|cartoon|animated|nerf|water|cap|squirt) (?:" + BGR_BEAST_ + "|" + BGR_RIDE_ + ")|(?:lego|paper|origami|inflatable|imaginary|invisible|pretend|make-believe|cartoon|animated|nerf|water|squirt) (?:" + BGR_ARMS_ + ")|(?:stuffed|plush|cuddly|wooden|porcelain|ceramic|china|glass|chocolate|knitted|embroidered|painted|carved|bronze|stone|taxidermied|rocking|clay|balloon|missing|teddy|gummy) (?:" + BGR_BEAST_ + "))\\b"),
    beastThing: r("\\b(?:" + BGR_BEAST_ + ")(?:['’]s|s['’])?(?:-(?:like|shaped|sized|eyed)|[- ](?:bowls?|baths?|beds?|baskets?|cages?|carriers?|collars?|leads?|leash(?:es)?|food|biscuits?|treats?|flaps?|doors?|litter|hairs?|fur|shit|poos?|droppings|dung|manure|masks?|costumes?|suits?|onesies?|posters?|statues?|figurines?|ornaments?|prints?|patterns?|motifs?|tags?|kennels?|trailers?|floats?|boxes|box|blankets?|rugs?|saddles?|stalls?|racing|whistles?|feeders?|seed|toys?|tracks?|people|person|lovers?|shelters?|traps?|poison|turds?|skins?|leather|hides?|skulls?|bones?|feathers?|nests?|eggs?|soup|pies?|burgers?|milk|cheese|yards?|sheds?|pens?|tanks?|hooks?|sauce|fingers|market|shop|and chips|bar|pads?|mats?|catcher|house|houses|park|bite|bites|scratch|scratches|sign|signs|sticker|stickers))\\b|\\bbird(?:cages?|baths?|houses?|seed)\\b|\\b(?:mounted|roast|roasted|fried|grilled|frozen|dead|skeletal) (?:" + BGR_BEAST_ + ")(?= heads?\\b)"),
    written: r("\\b(?:reads?|reading|says|marked|labell?ed|stamped|spells?|spelling|titled|headlined|written|printed|scrawled|entitled|that say)\\b(?:\\s*:\\s*|\\s+(?=[A-Z][A-Z'’]+(?:\\s+[A-Z&0-9]|\\s*[.!?\\n]|$)))"),
    title: /\b(?:SUPER|SUPERIMPOSE|TITLE|TITLE CARD|CHYRON|CAPTION|SUBTITLE)\s*[:–—-]\s*/g,
    quoted: /["“]([^"“”\n]{1,120})["”]/g,
    hears: r("\\b(?:hears?|hearing|heard|listens? to|(?:sounds?|noises?|rumble|roar|hum|echo(?:es)?|bark(?:ing)?|cr(?:y|ies)|crack|blast|clatter|whine|wail|drone|growl|screech|howl) of|sounds? like)(?=\\s)"),
    farAfter: r("(?:\\b(?:an?|the|some|his|her|their)\\s+)?(?:[a-z\\-]+\\s+)?\\b(" + BGR_BEAST_ + "|bab(?:y|ies)|child|" + BGR_RIDE_ + "|gunshots?|guns?|gunfire|sirens?|alarms?)(?: horns?| alarms?| engines?)?\\s+" + BGR_ADV_ + "(" + BGR_CRY_ + ")\\s+(?:[a-z]+\\s+){0,2}?(?:" + BGR_FAR_ + ")(?![A-Za-z])"),
    farBefore: r("\\b(?:" + BGR_FAR_ + "|elsewhere|unseen)(?: (?:in|beyond|down|behind|past|up|across|over) (?:the |a )?[a-z]+)?\\s*,?\\s+(?:(?:an?|the|some|his|her|their)\\s+)?(?:[a-z\\-]+\\s+)?(" + BGR_BEAST_ + "|bab(?:y|ies)|child|" + BGR_RIDE_ + "|gunshots?|guns?|gunfire|sirens?|alarms?)\\s+" + BGR_ADV_ + "(" + BGR_CRY_ + ")(?![A-Za-z])"),
    distant: r("\\b(?:distant|far-off|faraway|muffled|off-?screen|unseen) (?:(gunshots?|gunfire|shots?|sirens?|explosions?|thunder|traffic|barking|birdsong|fireworks)|(?:[a-z]+ )?(" + BGR_BEAST_ + "|" + BGR_RIDE_ + "|bab(?:y|ies))['’]?s? (" + BGR_CRY_ + "|horns?|alarms?|engines?|traffic))(?![A-Za-z])"),
    dawn: r("\\b(birds?|seagulls?|gulls?|magpies?|kookaburras?|cockatoos?|crows?|galahs?|owls?|frogs?|roosters?) (?:are )?(chirp(?:s|ing)?|tweet(?:s|ing)?|twitter(?:s|ing)?|sing(?:s|ing)?|warbl(?:e|es|ing)|call(?:s|ing)?|caw(?:s|ing)?|cry|cries|crying|hoot(?:s|ing)?|croak(?:s|ing)?|crow(?:s|ing)?|laugh(?:s|ing)?|cackl(?:e|es|ing)|squawk(?:s|ing)?)(?![A-Za-z])"),
    gone: r("\\b(?:[Tt]he|[Hh]is|[Hh]er|[Tt]heir|[Ii]ts|my|our|[A-Z][A-Za-z]+['’]s)\\s+((?:[a-z\\-]+\\s+){0,2}?[a-z\\-]+)(?:['’]s|\\s+(?:is|are|was|were|has|have|had))\\s+(?:all\\s+|already\\s+|long\\s+|been\\s+|both\\s+)?(?:gone|missing|stolen|nowhere (?:in sight|to be (?:seen|found))|no longer (?:there|here)|not (?:there|here))\\b", "g"),
    was: r("\\bwhere\\s+" + D + "\\s+((?:[a-z\\-]+\\s+){0,2}?[a-z\\-]+)\\s+(?:used to|once|had been|was|were|should)\\b"),
    old: /\b(?:portraits?|photographs?|photos?|paintings?|pictures?|snapshots?|polaroids?|drawings?):/gi,
    verb: /\b([A-Z][A-Za-z]*|he|she|they|who) (ducks|flies|crabs|crows|birds|bulls)(?=\s*[.,;!?\n]|$|\s+(?:as|behind|under|below|out|back|past|into|through|down|low|away|and|just|before|when)\b)/g,
    verbless: /^\s+(?:one|longer|sooner|doubt|matter|wonder|ordinary|mere|normal|small|mean|fewer|less|more|other|only|bigger|smaller|older|good|to)\b/i,
    count: /^\s+(?:an? (?:dozen|few|couple|hundred|thousand|handful)|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|one|\d+|half|enough|usual|ever|before)\b/i
  };
  return BGR_RX_;
}
// Lines are read again on every keystroke while tags are showing, so each one is only worked out once.
let BGR_MEMO_ = {}, BGR_KEPT_ = 0;
function bgReal_(text, people, heard) {
  text = String(text == null ? "" : text);
  if (!/[A-Za-z]/.test(text)) return text;
  const k = (people ? "p" : "a") + text; let m = Object.prototype.hasOwnProperty.call(BGR_MEMO_, k) ? BGR_MEMO_[k] : null;
  if (!m) {
    if (BGR_KEPT_ > 6000) { BGR_MEMO_ = {}; BGR_KEPT_ = 0; }
    const h = []; m = BGR_MEMO_[k] = { t: bgrRead_(text, people, h), h: h }; BGR_KEPT_++;
  }
  if (heard) m.h.forEach(function (w) { heard.push(w); });
  return m.t;
}
function bgrRead_(text, people, heard) {
  const R = bgrRx_(), hide = [];
  const cut = function (a, b) { if (b > a) hide.push([a, b]); };
  const each = function (re, src, fn) { re.lastIndex = 0; let m; while ((m = re.exec(src)) !== null) { if (!m[0].length) { re.lastIndex++; continue; } fn(m, m.index + m[0].length); } };
  const paint = function (src) {
    if (!hide.length) return src;
    const out = src.split("");
    hide.forEach(function (h) { for (let i = h[0]; i < h[1]; i++) if (/\S/.test(out[i])) out[i] = "·"; else if (out[i] !== "\n") out[i] = "·"; });
    hide.length = 0;
    return out.join("");
  };
  let t = text;
  // 1. Words written on something, then sayings: gone before anything else is read
  each(R.quoted, t, function (m) { cut(m.index + 1, m.index + 1 + m[1].length); });
  t = paint(t);
  each(R.written, t, function (m, e) {
    const colon = /:\s*$/.test(m[0]), rest = t.slice(e), stop = colon ? rest.search(/[.!?\n]/) : (/^[A-Z0-9'’&,\- ]+(?![a-z])/.exec(rest) || [""])[0].length;
    cut(e, stop < 0 ? t.length : e + stop);
  });
  each(R.title, t, function (m, e) { const s = t.slice(e).search(/[.!?\n]/); cut(e, s < 0 ? t.length : e + s); });
  t = paint(t);
  if (!people) { each(/\brain(?:s|ing|ed)? (cats and dogs)\b/gi, t, function (m, e) { cut(e - m[1].length, e); }); each(R.sayings, t, function (m, e) { cut(m.index, e); }); t = paint(t); }
  // 2. Heard, not seen
  if (!people) {
    const note = function (a, b) {
      if (!heard) return;
      a = String(a || "").toLowerCase(); b = String(b || "").toLowerCase().replace(/ out$/, "");
      a = a.replace(/(pupp|pon|bab|wallab)ies$/, "$1y").replace(/([^s])s$/, "$1");
      b = b.replace(/^goe?s? off$/, "going off").replace(/ies$/, "y").replace(/([a-z]{3,})ing$/, function (x, y) { return /^(sing|ring)$/.test(x) ? x : y.replace(/([pv])\1$/, "$1"); }).replace(/([sc]h)es$/, "$1").replace(/([^s])s$/, "$1");
      const s = (a + (b && b !== "sound" ? " " + b : "")).trim();
      if (s) heard.push(s.charAt(0).toUpperCase() + s.slice(1));
    };
    each(R.farAfter, t, function (m, e) { cut(m.index, e); note(m[1], m[2]); });
    t = paint(t);
    each(R.farBefore, t, function (m, e) { cut(m.index, e); note(m[1], m[2]); });
    t = paint(t);
    each(R.distant, t, function (m, e) { cut(m.index, e); if (m[1]) note(m[1], ""); else note(m[2], m[3]); });
    t = paint(t);
    each(R.dawn, t, function (m, e) {
      if (/\b(?:no|not|never|without)\s+(?:[a-z]+\s+){0,3}$/i.test(t.slice(Math.max(0, m.index - 30), m.index))) return;   // silence: nothing to record either
      if (/\b(?:his|her|their|the|a|an|two|three)\s+(?:[a-z]+\s+)?$/i.test(t.slice(Math.max(0, m.index - 24), m.index)) && !/^(?:birds|seagulls|gulls)/i.test(m[1])) return;   // "his cockatoo squawks" is there
      cut(m.index, e); note(m[1], m[2]);
    });
    if (/\bbirdsong\b/i.test(t)) note("birdsong", "");
    each(R.hears, t, function (m, e) { cut(e, bgrThing_(t, e, { be: true })); });
    t = paint(t);
  }
  // 3. Not there
  each(R.none, t, function (m, e) {
    const w = m[0].toLowerCase(), rest = t.slice(e);
    if (w === "no" && (R.verbless.test(rest) || /^\s+[a-z]+ing\s+(?:the|this|that|his|her|their|him|them|it)\b/i.test(rest))) return;   // "no stopping the truck"
    if (/ (?:one|any)$/.test(w) && /^\s+of\s+(?:the|his|her|their|these|those|them)\b/i.test(rest)) return;                       // "not one of the soldiers"
    if (w === "without" && /^\s+(?!clothing|anything|lighting)[a-z]+ing\b/i.test(rest)) return;   // "without taking the phone": it's there
    if (/^(?:nor|neither)$/.test(w) && /^\s+(?:do|does|did|is|are|of|one|the|he|she|they)\b/i.test(rest)) return;
    let b = bgrThing_(t, e, { be: true, sign: true });
    for (let n = 0; n < 3; n++) { const o = /^\s+or\s+(?:an?\s+|any\s+)?(?=[a-z])/i.exec(t.slice(b)); if (!o) break; b = bgrThing_(t, b + o[0].length, { be: true }); }
    const l = b > e && R.lists.exec(t.slice(b)); if (l) b += l[0].length;
    cut(e, b);
  });
  each(R.gone, t, function (m) { const a = m.index + m[0].indexOf(m[1], 1); cut(a, a + m[1].length); });
  each(R.was, t, function (m) { const a = m.index + m[0].indexOf(m[1], 5); cut(a, a + m[1].length); });
  each(R.old, t, function (m, e) { const s = t.slice(e).search(/[.!?\n]/); cut(e, s < 0 ? t.length : e + s); });
  if (!people) each(R.verb, t, function (m) { if (!/^(?:The|Two|Three|Four|Five|Six|Some|Several|His|Her|Their|Its|Wild|White|Black|Brown|Baby|Dead|More|Many|A|An|All|Both|Those|These)$/.test(m[1])) cut(m.index + m[0].length - m[2].length, m.index + m[0].length); });
  t = paint(t);
  // 4. Only compared, imagined or talked about
  const clause = function (e, all) {   // hypothetical: everything up to the next pause, except things pointed at ("as if the gun might go off")
    const s = t.slice(e).search(/[.,;:!?\n—–]/), end = s < 0 ? t.length : e + s, keep = /\b(?:the|his|her|their|this|its)\s+(?:[a-z\-]+\s+)?[a-z\-]+|\b[A-Z]{2,}[A-Z'’\-]*/g, part = t.slice(e, end);
    let at = 0, k;
    while (!all && (k = keep.exec(part)) !== null) { cut(e + at, e + k.index); at = k.index + k[0].length; }
    cut(e + at, end);
  };
  each(R.asIf, t, function (m, e) { clause(e, /(?:how|why|whether|what happened)$/i.test(m[0])); });   // "explains how the boat sank": all of it is only told
  t = paint(t);
  each(R.like, t, function (m, e) {
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    if (/\b(?:what|something|that)\s+(?:looks?|appears?|seems?)\s*$/i.test(before)) return;                                   // "what looks like a gun"
    if (/\b(?:i|you|we|they|would|['’]d|to|don['’]t|doesn['’]t|didn['’]t|do|does|did|really|who|might|just|people)\s+$/i.test(before) && !/\b(?:just)\s+$/i.test(before)) return;   // liking something
    cut(e, bgrThing_(t, e));
  });
  each(R.asAs, t, function (m, e) { cut(e, bgrThing_(t, e)); });
  each(R.adjAs, t, function (m, e) {
    const b = bgrThing_(t, e), w = t.slice(e, b).trim().split(/\s+/);
    if (w.length > 3 || (w.length > 1 && /(?:s|ed|ing)$/i.test(w[w.length - 1]))) return;   // "all is quiet as a car passes"
    cut(e, b);
  });
  each(R.than, t, function (m, e) { if (!R.count.test(t.slice(e)) && !/^\s+(?:the|his|her|their|this)\b/i.test(t.slice(e))) cut(e, bgrThing_(t, e)); });
  each(R.kin, t, function (m, e) { cut(e, bgrThing_(t, e)); });
  each(R.about, t, function (m, e) {
    let b = bgrThing_(t, e); const a = /^\s+and\s+[a-z\-]+(?=\s*[.,;!?\n]|$)/i.exec(t.slice(b));
    cut(e, a ? b + a[0].length : b);
  });
  each(R.ofIt, t, function (m, e) { cut(e, bgrThing_(t, e)); });
  each(R.ofAny, t, function (m, e) { cut(e, bgrThing_(t, e)); });
  each(R.mind, t, function (m, e) {
    let b = bgrThing_(t, e);
    for (let n = 0; n < 4; n++) { const l = /^,\s*(?=an?\s+(?:[a-z\-]+\s+){0,2}[a-z\-]+\s*[,.])/i.exec(t.slice(b)); if (!l) break; b = bgrThing_(t, b + l[0].length); }
    cut(e, b);
  });
  // 5. Pictures, toys and things named after animals
  each(R.pic, t, function (m, e) {
    let b = bgrThing_(t, e); const own = /^\s+(?:his|her|their|the|my)\b/i.test(t.slice(e));
    for (let n = 0; n < 2; n++) { const x = R.picMore.exec(t.slice(b)); if (!x || (own && x[1])) break; b = Math.max(b + x[0].length, bgrThing_(t, b + x[0].length)); }
    cut(e, b);
  });
  each(R.printed, t, function (m, e) { const b = bgrThing_(t, e); if (/^\s+(?:on|across|over)\s+(?:it|them|the|its)\b/i.test(t.slice(b)) || !/ (?:with|has|have)$/i.test(m[0])) cut(e, b); });
  if (!people) {
    each(R.toy, t, function (m, e) { const w = /^\S+\s+(?:control(?:led)?\s+)?/.exec(m[0])[0].length; cut(m.index + w, e); });
    each(R.beastThing, t, function (m, e) { const w = /^[A-Za-z]+/.exec(m[0])[0]; if (/^(?:mounted|roast|roasted|fried|grilled|frozen|dead|skeletal)$/i.test(w)) cut(m.index, e); else cut(m.index, /^bird./i.test(w) && !/^birds$/i.test(w) ? e : m.index + w.length); });
  }
  return paint(t);
}

// Things in the script that usually cost money. Searched in scene headings + action (not dialogue).
// re  = words that count.  not = phrases that DON'T count, even though they contain a word from re
//       (e.g. "playing pool" is not water, "she waves goodbye" is not the ocean).
const BG_FLAGS_ = [
  { id: "night", label: "Night scenes", use: "Extra lighting" },
  { id: "vehicles", label: "Picture vehicles", use: "Picture vehicles",
    re: "\\b(car(?![ -]?(park|wash|yard|dealership|keys?))|cars|truck|trucks|van|vans|bus|taxi|cab|ute|utes|motorbike|motorcycle|scooter|limo|limousine|sedan|suv|4wd|tractor|caravan|campervan|police car|patrol car|ambulance|fire truck|fire engine|boat|yacht|ferry|tram|helicopter|hearse|(the|a|an|his|her|their|on|next|last|passing|moving|express|freight) train|train (carriage|tracks?|doors?))\\b",
    not: "\\b((bus|tram|taxi|cab) (stop(?!s)|station|shelter|ticket|timetable|rank|fare)|(to|at|from|towards?) the (bus|tram) (stop|station|shelter)|monster truck|toy (car|truck|train|boat)|(van|cab) (gogh|der|de)\\b)" },
  { id: "driving", label: "Driving scenes", use: "Tow / safety vehicle",
    re: "\\b(drives|driving|drive off|drives off|drives away|speeds off|speeds away|pulls up (outside|at|in front|beside|alongside|next to|to the)|pulls over|behind the wheel|swerves|accelerates)\\b",
    not: "\\b(drives (him|her|them|me|us|you) (crazy|mad|nuts|insane|up the wall)|drives (the|a|his|her) (point|nail|stake|wedge|message)|driving (rain|force|range|me|him|her|them|us) ?(crazy|mad|nuts)?|(heart|pulse|breathing|breath) accelerates|pulls over (his|her|their|a|the) (head|shirt|jumper|hoodie|jacket|dress|top|sweater|blanket|hood))\\b" },
  { id: "stunts", label: "Stunts & action", use: "Stunt coordinator & safety gear",
    re: "\\b(fight|fights|fighting|punch|punches|punched|kick|kicks|kicked|brawl|brawls|tackle|tackles|tackled|falls (down|over|from|off|to the|backwards)|fell (down|from|off)|thrown|throws (him|her|them)|crash|crashes|crashed|collides|collision|chase|chases|chased|chasing|jumps (off|from|out|through)|stabs|stabbed|strangles|slams (him|her|them|into)|hit by|gunfight|shootout|shoot-out|explosion|dragged|wrestles|grapples|headbutts|tumbles|smashes through)\\b",
    not: "\\b(fights? (back|off|against)? ?(tears|sleep|a smile|a laugh|the urge|a yawn|the feeling)|fight or flight|(pillow|food|water|snowball|thumb) fights?|punch ?line|punchline|fruit punch|punch(es|ed)? (in|out) (the )?(code|numbers?|clock|card)|kicks? (off )?(his|her|their) (shoes|boots|heels|thongs)|kicks? back|kick(s|ed)? off|kick(s|ed)? (in|out) (of )?(the|a) (bar|pub|club|house|party|class|team)|kicked out|crash(es|ed)? (on|at|out|into bed)|crash(es|ed)? the party|crash (course|pad|diet)|party crash(ers?)?|(the )?(market|computer|website|server|app|system) crash(es|ed)?|chases? (it )?down|chases? (the|a|his|her) (thought|dream|feeling|high|clock)|throws (him|her|them) (a|an) (look|glance|smile|wink|grin|nod|towel|bone|curveball)|thrown (off|by) (the|this|that|her|his|it|a)|thrown out|jumps out of (bed|(his|her|their) skin)|punch(es|ed)? the (air|sky|buttons?|horn|steering wheel|accelerator)|kick(s|ed)? (him|her|them)sel(f|ves)|kick(s|ed)? (at |up )?(the |a |an |his |her |their |some )?([a-z]+ ){0,2}(ball|football|footy|dirt|dust|sand|gravel|leaves|stones?|rocks?|pebbles?|cans?|tyres?|tires?|water|snow|legs|heels|sheets|covers|blankets?|ducks?|toys?|shoes?|bins?|boxes|box)|fights? (for (breath|air)|to (stay|keep)|over (the (bill|remote|dishes)|money|nothing))|(wrestles|grapples) with (the|a|an|his|her|their|its) (?!([a-z]+ )?(man|woman|guard|cop|officer|boy|girl|guy|thief|intruder|attacker|soldier|dog|figure|stranger|driver)s?\\b)|tumbles (into|onto) (the |a |an |his |her |their |some )?([a-z]+ ){0,2}(bed|bunk|couch|sofa|lounge|armchair|chair|seat|pillows?|mattress|cushions?|hay|arms)|tumbles (dry|out of bed)|falls (to|from) (pieces|grace|favou?r)|crash(es|ed)? (onto|into) (the |a |an |his |her |their |some )?([a-z]+ ){0,2}(bed|bunk|couch|sofa|lounge|armchair|chair|seat|pillows?|mattress|cushions?|hay|arms)|hit by (a )?(wave of|realisation|realization|thought|memory|the smell|the heat)|dragged (on|out)|time dragged)\\b" },
  { id: "weapons", label: "Weapons", use: "Weapons safety & prop weapons",
    re: "\\b(gun|guns|pistol|revolver|rifle|rifles|shotgun|handgun|firearm|firearms|knife|knives|blade|machete|sword|swords|axe|crossbow|taser|gunshot|gunshots|gunfire|holster|ammo|ammunition|bullet|bullets|grenade)\\b",
    not: "\\b((glue|nail|staple|water|nerf|toy|hair|finger|heat|spray|starting|radar|speed|squirt|paint|caulking|tattoo) guns?|guns? (it|the engine)|(shoulder|rotor|razor|fan|grass|propeller|oar) blades?|blades? of grass|roller ?blades?|(butter|bread|steak|palette|putty|craft|stanley|utility) knife|knife and fork|knives and forks|(knife|knives) (and|&) (fork|forks|spoons?)|(chops|slices|dices|cuts|spreads|butters|carves|peels) [a-z ]{0,25}(with a|the) knife|bullet (points?|journal|train|list)|bite the bullet|dodged? a bullet|axe body|(talks?|talking|jokes?|joking|asks?|asking|thinks?|thinking|wonders?|wondering|dreams?|dreamed|remembers?|recalls?|reads?|hears?|heard) about (a |the |his |her |their |that |this |buying |getting |owning )?(gun|guns|pistol|rifle|knife|weapon)s?|(mentions?|mentioned) (a |the |his |her |their )?(gun|guns|pistol|rifle|knife|weapon)s?|(story|rumou?rs?|joke) about (a |the )?(gun|guns|pistol|rifle))\\b" },
  { id: "animals", label: "Animals", use: "Animal wrangler & animal fees",
    re: "\\b(dog|dogs|puppy|puppies|cat|cats|kitten|kittens|horse|horses|pony|bird|birds|parrot|chicken|chickens|cow|cows|sheep|goat|goats|pig|pigs|kangaroo|kangaroos|wallaby|koala|snake|snakes|spider|rabbit|rabbits|possum|lizard|cattle|duck|ducks|budgie|cockatoo|ferret|hamster)\\b",
    not: "\\b(hot ?dogs?|corn ?dogs?|dog[- ]eared|dog[- ]tired|sea ?dogs?|top dog|(roast|fried|grilled|cooked|crumbed|butter|chilli|chili|bbq|barbecued?|leftover|cold) chicken|chicken (salad|soup|nuggets?|wings?|burgers?|sandwich(es)?|curry|parma|parmi|schnitzel|pie|kiev|breast|thighs?|drumsticks?|out|shit)|chickens? out|playing chicken|(roast|peking|confit) duck|ducks? (under|behind|out|down|into|through|low|back|inside|for|his|her|their|away|as|and|the)|(snakes?|snaking) (through|around|along|its way|his way|her way|their way|up|down|past)|snake oil|bird'?s[- ]eye|birds[- ]eye|early bird|horse (around|play)|dark horse|high horse|cat ?(walk|call|nap|flap|litter)|scaredy[- ]cat|fat cat|cash cow|holy cow|pig (out|sty)|pigs out|guinea pig|rabbit hole|lounge lizard|spider[- ]?man)\\b" },
  { id: "sfx", label: "Special effects (practical)", use: "SFX technician & materials",
    re: "\\b(rain|raining|rains|downpour|storm|thunder|lightning|snow|snowing|fog|foggy|mist|smoke|fire|fires|flames|burning|burns|blaze|explosion|explodes|sparks|flood|flooding|shatters|smashes|wind whips|gale|steam)\\b",
    not: "\\b(storms? (out|off|in|into|away|past|through|up|down|upstairs|downstairs|over|back|across|toward|towards)|brainstorm|fires? (him|her|them|you|me|us|back|off|up|questions?|a (shot|question|look|glance))|(fire|smoke) (alarm|exit|escape|door|station|extinguisher|fighters?|truck|engine|brigade|department|detector|break|drill)|opens fire|under fire|ceasefire|cease fire|smoke (break|detector)|sparks (a|an|up|his|her) (lighter|cigarette|joint|conversation|interest|debate|idea|memory|argument)|(lets|let) off steam|picks up steam|steams? ahead|burning (desire|question|eyes|cheeks|sensation|up)|(cheeks|ears|face|eyes) burns?|burns (the midnight|bridges|with)|floods? (of|back|in) (memories|light|tears|emotion|relief)?|floods? of|memories flood|(eyes|vision) mists?|brain fog|fog of (war|confusion)|lightning[- ](fast|quick|bolt tattoo)|like lightning|stolen thunder|steals? (his|her|their|my) thunder|rain ?check|snow ?globe|smashes (the|a) (ball|record|it)|shatters (the|a|her|his) (silence|mood|illusion|record))\\b" },
  { id: "blood", label: "Blood, wounds & SFX makeup", use: "SFX makeup",
    re: "\\b(blood|bloody|bleeding|bleeds|wound|wounds|wounded|gash|bruise|bruised|bruises|scar|stitches|cut lip|black eye|injury|injured|corpse|dead body|body bag|prosthetic)\\b",
    not: "\\b(bloody (hell|oath|idiot|mess|good|great|legend|thing|nora)|blood (test|type|pressure|orange|moon|relatives?|brothers?|bank)|wound (up|down|tight)|(emotional|old|deep) wounds|bruised (ego|pride|feelings)|in stitches|injury time)\\b" },
  { id: "vfx", label: "Visual effects", use: "VFX shots",
    re: "\\b(vfx|cgi|green screen|greenscreen|hologram|holographic|spaceship|alien|aliens|monster|creature|ghost|ghostly|disappears into thin air|vanishes into thin air|teleports|morphs|levitates|portal|superpower|robot|dragon|time freezes)\\b",
    not: "\\b(ghost (of a|town|writer|story|stories|train)|ghosts? (him|her|them)|monster (truck|energy|drink|mash)|(feels|seems|looks) alien|alien to|(online|web|job|staff|customer|booking) portal|robot vacuum|creature comforts?|dragon ?(fruit|boat))\\b" },
  { id: "minors", label: "Children (under 18)", use: "Child chaperone & permits",
    re: "\\b(child|children|kid|kids|baby|babies|toddler|toddlers|infant|infants|newborn|teenager|teenagers|schoolkids?|schoolboys?|schoolgirls?|(little|young|small|tiny|teenage|school) (boy|boys|girl|girls)|(boy|girl)s? (aged|of) (\\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)|\\d{1,2}[- ]year[- ]olds?)\\b",
    not: "\\b(like a (child|kid|baby)|kid (around|gloves)|kidding|baby (steps|face|faced|blue|blues|shower|oil|boomers?|monitor|photos?)|(her|his|their|my|your|our) inner child|child(ish|like|hood)|kids' table|grown[- ]up kids|(1[89]|[2-9]\\d)[- ]year[- ]olds?)\\b" },
  { id: "water", label: "Water work", use: "Water safety",
    re: "\\b(swimming pool|swims|swimming|swim|underwater|drowns|drowning|drowned|dives into (the )?(water|pool|sea|ocean|river|lake|surf|waves)|(in|into|under|across|beside|out of|by|near|at the edge of) the (pool|water|surf|waves|ocean|sea|river|lake|creek|dam|bay)|ocean|surf|surfing|surfboard|(crashing|breaking|rolling|big|the) waves|river|lake|creek|jetty|pier|rock ?pool)\\b",
    not: "\\b((play|plays|playing|shoot|shoots|shooting|game of|games of) pool|pool (table|tables|cue|cues|hall|room|shark|balls?)|(car|office|typing|talent|gene|betting|money) pool|pool (resources|money|together)|swimming (in|with) (debt|paperwork|money|emails|thoughts|tears)|in hot water|(glass|bottle|jug|cup|drink|drinks|sip|sips|mouthful|gulp|gulps) of water|water (bottle|glass|jug|cooler|tank|stain|damage|main|bill)|(sea|ocean) of (faces|people|red|blue|green|white|black|bodies|hands|heads|paper)|(fall|falls|fell|falling|feel|feels) out of the water|wave(s|d)? (goodbye|hello|him|her|them|at|off|away|to|back|a|an|his|her|their)|lake (drive|view|road|street)|river (road|street|drive|city)|surf(s|ing)? (the )?(web|net|internet|channels?))\\b" },
  { id: "intimacy", label: "Intimate scenes / nudity", use: "Intimacy coordinator",
    re: "\\b(sex scene|have sex|having sex|had sex|sex with|naked|nude|nudity|undresses|undressing|topless|makes love|making love|intimate scene|in bed together)\\b",
    not: "\\b(naked eye|naked truth|nude (colour|color|lipstick|heels|tones?|palette))\\b" },
  { id: "drone", label: "Drone / aerial shots", use: "Drone operator",
    re: "\\b(drone shot|drone footage|a drone|the drone|drones|aerial (shot|view|footage|of)|helicopter shot|bird's-eye (shot|view)|birds-eye (shot|view)|overhead shot)\\b",
    not: "\\b((the |a )?drone of (the )?(traffic|engine|bees|voices|the fridge|machinery|a plane)|drones on)\\b" },
  { id: "music", label: "Source music & performance", use: "Music licences",
    re: "\\b(sings|singing|sang|song|songs|band plays|music plays|radio plays|jukebox|dj|karaoke|concert|plays the piano|plays the guitar|plays piano|plays guitar|dances to|record player|stereo blares)\\b",
    not: "\\b(sings (his|her|their) praises|for a song|song and dance)\\b" },
  { id: "screens", label: "Screens & playback", use: "Screen graphics",
    re: "\\b(tv|television|laptop|computer screen|phone screen|monitor|monitors|screen shows|text message|texts|facetime|video call|zoom call|news report|broadcast|cctv|security footage)\\b",
    not: "\\b(monitors? (him|her|them|the situation|his|her|their))\\b" }
];

// Is this CAPS phrase plausibly a person being introduced (not a sound, a camera note or a heading)?
const BG_NOT_PEOPLE_ = /^(INT|EXT|I\/E|CUT|FADE|DISSOLVE|SMASH|MATCH|V\.?O|O\.?S|O\.?C|CONT|CONTINUED|MORE|SUPER|TITLE|CARD|INSERT|CLOSE|CLOSE ON|ANGLE|ANGLE ON|POV|BACK|BACK TO|LATER|MOMENTS LATER|MONTAGE|SERIES OF SHOTS|FLASHBACK|END|THE END|BLACK|WHITE|INTERCUT|SFX|VFX|FX|BANG|BOOM|CRASH|THUD|SLAM|CLICK|BEEP|RING|RING RING|POP|WHAM|CRACK|SNAP|BUZZ|KNOCK|KNOCK KNOCK|SCREAM|SCREAMS|GUNSHOT|GUNSHOTS|BLAM|THWACK|SPLASH|HONK|DING|TICK|TOCK|SILENCE|NOTHING|EVERYONE|EVERYBODY|NOBODY|SOMEONE|ALL|BOTH|OK|OKAY|NO|YES|STOP|NOW|THEN|AND|BUT|OR|SO|DAY|NIGHT|MORNING|EVENING|DUSK|DAWN|TV|PHONE|CCTV|MEANWHILE|OUTSIDE|INSIDE|AGAIN|HERE|THERE|LOOK|WAIT|HELP|NOTE|ALSO|STILL|BEAT|PAUSE|ONCE|PRESENT DAY|SAME|SAME TIME|CONTINUOUS|OVER BLACK|ESTABLISHING|WIDE|WIDE SHOT|TIGHT|REVERSE|TRACKING|AERIAL|SLOW MOTION|FREEZE FRAME)$/;
function bgIntroName_(nm) {
  nm = String(nm || "").trim();
  if (nm.length < 2 || nm.length > 28 || nm !== nm.toUpperCase() || !/[A-Z]{2}/.test(nm)) return false;
  if (BG_NOT_PEOPLE_.test(nm)) return false;
  if (/^[A-Z]+LY$/.test(nm)) return false;   // SUDDENLY, FINALLY, SLOWLY
  if (/^(TWO|THREE|FOUR|FIVE|SIX|SEVERAL|SOME|MANY|DOZENS|HUNDREDS|INT|EXT)\b/.test(nm)) return false;
  return true;
}
// "33", "30s", "mid-30s", "thirty-three", "forties" -> a number of years (decades round to the decade)
function bgAgeWords_(s) {
  s = String(s || "").toLowerCase();
  const n = bgAgeNum_(s); if (n != null) return n;
  const ones = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17, eighteen:18, nineteen:19 };
  const tens = { teen:13, twent:20, thirt:30, fort:40, fift:50, sixt:60, sevent:70, eight:80, ninet:90 };
  const m = s.match(/(twent|thirt|fort|fift|sixt|sevent|eight|ninet|teen)(?:y|ies|s)?(?:-([a-z]+))?/);
  if (m && (m[1] !== "eight" || /eighty|eighties/.test(s))) return tens[m[1]] + (m[2] && ones[m[2]] ? ones[m[2]] : 0);
  const w = s.match(/[a-z]+$/); return w && ones[w[0]] ? ones[w[0]] : null;
}
function bgAgeNum_(s) {
  s = String(s || "").toUpperCase();
  const m = s.match(/(\d{1,2})/);
  if (!m) return null;
  return Number(m[1]);
}

// ---- Children described in words, not just by a number ("LILY, a little girl", "little girl MIA", "TODDLER") ----
const BG_KID_TERM_ = "little girl|little boy|young girl|young boy|small girl|small boy|tiny girl|tiny boy|teenage girl|teenage boy|toddler|infant|newborn|baby|schoolgirl|schoolboy|teenager|girl|boy|child|kid";
const BG_KID_DESC_RE_ = new RegExp("^(?:(?:an?|the|their|his|her|our)\\s+)?(?:[A-Za-z-]+\\s+){0,2}?(" + BG_KID_TERM_ + ")\\b(?![’']?s\\b)", "i");
// What follows a name ("a shy little girl, runs in", "8, sits", "an 8-year-old girl"): { word, age } if it describes a child, else null
function bgKidFrom_(desc) {
  desc = String(desc || "").trim();
  const ym = desc.slice(0, 50).match(/\b(\d{1,2})[- ]years?[- ]old\b|\baged?\s+(\d{1,2})\b/i);
  if (ym) { const a = Number(ym[1] || ym[2]); return a < 18 ? { word: a + " years old", age: a } : null; }
  const cm = desc.match(/^(\d{1,2})\s*,/);
  if (cm) { const a = Number(cm[1]); return a < 18 ? { word: a + " years old", age: a } : null; }
  const m = desc.match(BG_KID_DESC_RE_);
  return m ? { word: m[1].toLowerCase(), age: null } : null;
}
// A cue that is itself a child word: "LITTLE GIRL", "THE BOY", "TODDLER", "BABY"
const BG_KID_CUE_RE_ = /^(?:THE\s+)?(?:(?:LITTLE|YOUNG|SMALL|TINY|TEENAGE)\s+)?(GIRL|BOY|CHILD|KID|TODDLER|INFANT|BABY|NEWBORN|SCHOOLGIRL|SCHOOLBOY|TEENAGER|TEEN|TWEEN)(?:\s+\d+)?$/;
function bgKidCue_(name) {
  const m = String(name || "").toUpperCase().match(BG_KID_CUE_RE_);
  return m ? m[1].toLowerCase() : null;
}

// opts (from the Production plan, optional):
//   locs:  { "KITCHEN": "HOUSE" }  rooms that are part of one real location
//   flags: { "weapons": "ignore", "drone@<sceneId>": "keep", "stunts": "watch" }  keep / watch / ignore, for a flag
//          everywhere or for one scene (a scene's own choice wins)
//   types: { "ANA": "Lead" }  a cast type someone chose (wins over the automatic one; autoType keeps what the script suggests)
// Scene numbers as the script shows them. When the writer locks scene numbers (editor menu), every scene keeps
// the number it had and new ones get letters (12A, 12B… or A1 before scene 1): the same rule as the editor, so the
// breakdown, stripboard and Sheets match the pages. Unlocked: 1, 2, 3… Returns { lineId: "12A" }.
function bgSceneLabels_(doc) {
  const lines = (doc && Array.isArray(doc.lines)) ? doc.lines : [];
  const ps = (doc && doc.pageSettings) || {}, lock = ps.sceneLock && typeof ps.sceneLock === "object" ? ps.sceneLock : null;
  const ids = lines.filter(function (l) { return l && l.type === "scene"; }).map(function (l) { return String(l.id || ""); });
  const out = {};
  if (!lock || !lock.on) { ids.forEach(function (id, i) { if (id) out[id] = String(i + 1); }); return out; }
  const map = {}; Object.keys(lock.map || {}).forEach(function (k) { if (lock.map[k] != null && String(lock.map[k]).trim()) map[k] = String(lock.map[k]).trim().toUpperCase(); });
  const used = {}; Object.keys(map).forEach(function (k) { used[map[k]] = true; });
  const L = function (k) { let s = ""; k++; while (k > 0) { const m = (k - 1) % 26; s = String.fromCharCode(65 + m) + s; k = Math.floor((k - 1) / 26); } return s; };
  const firstLocked = ids.filter(function (id) { return map[id]; })[0];
  const firstRoot = firstLocked ? map[firstLocked].replace(/[A-Z]+$/, "") : "1";
  let base = null, beforeK = 0;
  ids.forEach(function (id, i) {
    if (id && map[id]) { out[id] = map[id]; base = map[id]; return; }
    let label = "";
    if (base == null) { do { label = L(beforeK++) + firstRoot; } while (used[label]); }
    else {
      const root = base.replace(/[A-Z]+$/, ""), tail = base.slice(root.length);
      let k = 0; for (let c = 0; c < tail.length; c++) k = k * 26 + (tail.charCodeAt(c) - 64);
      do { label = root + L(k++); } while (used[label]);
    }
    used[label] = true; base = label;
    out[id || ("#" + i)] = label;
  });
  return out;
}
// Scene numbers for a list of scene positions (s.n): "3–7" when the numbers run on, else "3, 4A, 5".
function bgSceneList_(ns, nos) {
  ns = (ns || []).slice().sort(function (a, b) { return a - b; });
  const lab = function (n) { return (nos && nos[n - 1]) || String(n); };
  const plain = function (n) { return /^\d+$/.test(lab(n)) ? Number(lab(n)) : null; };
  const out = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1 && plain(ns[j]) != null && plain(ns[j + 1]) === plain(ns[j]) + 1) j++;
    out.push(j > i + 1 ? lab(ns[i]) + "–" + lab(ns[j]) : (j === i + 1 ? lab(ns[i]) + ", " + lab(ns[j]) : lab(ns[i])));
    i = j;
  }
  return out.join(", ");
}
function budgetAnalyze_(doc, opts) {
  doc = (doc && typeof doc === "object") ? doc : {};
  opts = (opts && typeof opts === "object") ? opts : {};
  const LOCMERGE = opts.locs || {}, FSTAT = opts.flags || {}, CTYPES = opts.types || {};
  const lines = Array.isArray(doc.lines) ? doc.lines : [];
  const W = BG_COLS_;
  const scenes = [];
  const chars = {};
  const intros = {};   // silent-role introductions: NAME (30s)
  const kidRaw = [];   // names written in normal case next to a child description: checked against the cast once it's known
  let cur = null, lastT = "D", speaker = null;
  const LBL = bgSceneLabels_(doc);
  let realN = 0;

  const startScene = function (heading, id, pseudo) {
    const h = pseudo ? { ie: "", set: "(BEFORE THE FIRST SCENE HEADING)", primary: "(NO SCENE HEADING)", time: "", tcls: "" } : bgParseHeading_(heading);
    let dn = h.tcls;
    if (!dn || dn === "C") dn = lastT; else lastT = dn;
    if (!pseudo) realN++;
    cur = { n: scenes.length + 1, sno: pseudo ? "–" : (LBL[String(id || "")] || LBL["#" + (realN - 1)] || String(realN)), id: String(id || ""), heading: pseudo ? "" : bgClean_(heading).toUpperCase(), ie: h.ie, set: h.set, loc: h.primary,
      time: h.time, dn: dn, rows: 0, cast: [], castSeen: {}, action: "", acts: [], eighths: 0 };
    scenes.push(cur);
    speaker = null;
  };
  const charRec = function (name) {
    if (!chars[name]) chars[name] = { name: name, scenes: {}, onCam: {}, lines: 0, words: 0, first: cur ? cur.n : 1, voLines: 0, age: null };
    return chars[name];
  };
  const seeChar = function (name, vo) {
    if (!name || !cur) return null;
    // "EVERYONE", "CROWD", "KIDS"… speak as a group: background, not a cast member
    if (BG_GROUP_CUE_.test(name)) { cur.groupCue = true; return null; }
    const c = charRec(name);
    c.scenes[cur.n] = true;
    if (!vo) { c.onCam[cur.n] = true; if (!cur.castSeen[name]) { cur.castSeen[name] = true; cur.cast.push(name); } }
    else c.voLines++;
    return c;
  };
  const scanIntros = function (text) {
    const re = /\b((?:[A-Z][A-Z0-9'’.\-]*)(?:\s+[A-Z][A-Z0-9'’.\-]*){0,3})\s*\(\s*((?:EARLY |MID |LATE |MID-|LATE-|EARLY-|early |mid |late |mid-|late-|early-)?\d{1,2}(?:[Ss]|'[Ss])?(?:\s*-\s*\d{1,2}[Ss]?)?)\s*\)/g;
    let m;
    while ((m = re.exec(String(text || ""))) !== null) {
      let nm = m[1].replace(/^(A|AN|THE|HER|HIS|THEIR|OUR)\s+/, "").trim();
      if (!nm || nm.length < 2 || nm.length > 28) continue;
      if (/^(INT|EXT|CUT|FADE|V\.O|O\.S|CONT)/.test(nm)) continue;
      if (/^(TWO|THREE|FOUR|FIVE|SIX|SEVERAL|SOME|MANY|DOZENS|HUNDREDS)\b/.test(nm)) continue;
      const age = bgAgeNum_(m[2]);
      if (!intros[nm]) intros[nm] = { name: nm, age: age, scene: cur ? cur.n : 1 };
    }
    // Other ways scripts introduce someone in CAPITALS: "DAVE, 33, ...", "SARAH, mid-30s", "MAX, forties",
    // "SARAH, a tired nurse, ...", "this is DAVE", "meet DAVE", "a man named DAVE"
    const N = "([A-Z][A-Z'’\\-]+(?:\\s+[A-Z][A-Z'’\\-]+){0,2})";
    const AGE = "((?:(?:early|mid|late|Early|Mid|Late)[\\s-]*)?(?:\\d{1,2}(?:'?s)?|(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)(?:y|ies)(?:-[a-z]+)?|teens?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|one|two|three|four|five|six|seven|eight|nine))(?:\\s*(?:-|\\s)\\s*years?(?:\\s*-?\\s*old)?)?(?![\\d:\\/]|\\.\\d)\\b";
    const add = function (raw, age, how) {
      const nm = String(raw || "").replace(/^(A|AN|THE|HER|HIS|THEIR|OUR)\s+/, "").trim();
      if (!bgIntroName_(nm)) return;
      if (!intros[nm]) intros[nm] = { name: nm, age: age, scene: cur ? cur.n : 1, how: how };
      else if (intros[nm].age == null && age != null) intros[nm].age = age;
    };
    let mm;
    const reAge = new RegExp("(?:^|[^A-Za-z])" + N + "\\s*,\\s*" + AGE, "g");
    while ((mm = reAge.exec(String(text || ""))) !== null) add(mm[1], bgAgeWords_(mm[2]), "age");
    const reDesc = new RegExp("(?:^|[^A-Za-z])" + N + "\\s*,\\s*(?:an?|the|his|her|their|our)\\s+[a-z]", "g");
    while ((mm = reDesc.exec(String(text || ""))) !== null) add(mm[1], null, "desc");
    const reMeet = new RegExp("\\b(?:this is|meet|named|called|introducing)\\s+" + N + "\\b", "gi");
    while ((mm = reMeet.exec(String(text || ""))) !== null) { if (mm[1] === mm[1].toUpperCase()) add(mm[1], null, "meet"); }
    scanKids(text);
  };
  // "LILY, a little girl, runs in." / "Lily, 8, sits." / "little girl MIA" -> remember the child, by name
  const addKid = function (rawName, kid) {
    let nm = String(rawName || "").replace(/^(A|AN|THE|HER|HIS|THEIR|OUR)\s+/i, "").trim();
    if (!nm || nm.length < 2 || nm.length > 28 || !kid) return;
    if (/^(INT|EXT|CUT|FADE|V\.O|O\.S|CONT)/i.test(nm)) return;
    if (nm === nm.toUpperCase()) {
      if (/^(TWO|THREE|FOUR|FIVE|SIX|SEVERAL|SOME|MANY|DOZENS|HUNDREDS)\b/.test(nm)) return;
      const it = intros[nm] || (intros[nm] = { name: nm, age: null, scene: cur ? cur.n : 1 });
      if (!it.kid) it.kid = kid.word;
      if (it.age == null && kid.age != null) it.age = kid.age;
    } else kidRaw.push({ name: nm, kid: kid, scene: cur ? cur.n : 1 });
  };
  const scanKids = function (text) {
    text = String(text || "");
    let m;
    const re1 = /\b([A-Z][A-Za-z0-9'’.\-]*(?:\s+[A-Z][A-Za-z0-9'’.\-]*){0,2})\s*,\s*([^.;:!?()]{0,70})/g;
    while ((m = re1.exec(text)) !== null) addKid(m[1], bgKidFrom_(m[2]));
    const re2 = /\b(?:little|young|small|tiny|teenage|school)\s+(girl|boy)\b\s*,?\s+(\S+(?:\s+\S+){0,2})/gi;
    while ((m = re2.exec(text)) !== null) {
      const toks = [];
      const parts = m[2].split(/\s+/);
      for (let i = 0; i < parts.length; i++) {
        const c = parts[i].replace(/[.,;:!?]+$/, "");
        if (!/^[A-Z][A-Za-z0-9'’\-]+$/.test(c)) break;
        toks.push(c);
        if (/[.,;:!?]$/.test(parts[i])) break;
      }
      if (toks.length) addKid(toks.join(" "), { word: m[0].split(/\s+/).slice(0, 2).join(" ").toLowerCase(), age: null });
    }
  };

  // A stamp of each scene's text: two readings of the same words give the same stamp, so the budget can tell whether the page that
  // sent a scene's corrections had read this version of it.
  const stamp = function (s, text) { let h = s.tx === undefined ? 5381 : s.tx; for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0; s.tx = h; };
  lines.forEach(function (l) {
    l = l || {};
    const t = String(l.type || "action");
    if (t === "scene") {
      startScene(runsText_(l.runs), l.id, false);
      stamp(cur, runsText_(l.runs));
      cur.rows += (scenes.length > 1 ? 2 : 1);
      return;
    }
    let rows;
    if (t === "dual") {
      const d = l.dual || {};
      const side = function (s) { s = s || {}; return 1 + wrapRows_(runsText_(s.dialogueRuns), BG_COLS_.dual); };
      rows = Math.max(side(d.left), side(d.right));
    } else {
      rows = wrapRows_(runsText_(l.runs), W[t] || BG_COLS_.action);
    }
    const text = t === "dual" ? "" : bgPlain_(l.runs);
    if (!cur) {
      if (!text && t !== "dual") return;   // blank lines before the first scene
      startScene("", "", true);
    }
    cur.rows += rows;
    stamp(cur, "\n" + t + ":" + (t === "dual" ? ["left", "right"].map(function (k) { const d = (l.dual || {})[k] || {}; return runsText_(d.characterRuns) + ":" + runsText_(d.dialogueRuns); }).join("|") : runsText_(l.runs)));
    if (t === "character") {
      const cn = bgCharName_(text);
      speaker = cn.name ? seeChar(cn.name, cn.vo) : null;
    } else if (t === "dialogue") {
      if (speaker && text) { speaker.lines++; speaker.words += bgWords_(text); }
    } else if (t === "parenthetical") {
      // belongs to the current speaker
    } else if (t === "dual") {
      const d = l.dual || {};
      ["left", "right"].forEach(function (k) {
        const s = d[k] || {};
        const cn = bgCharName_(bgPlain_(s.characterRuns));
        const c = cn.name ? seeChar(cn.name, cn.vo) : null;
        const dl = bgPlain_(s.dialogueRuns);
        if (c && dl) { c.lines++; c.words += bgWords_(dl); }
      });
      speaker = null;
    } else {
      speaker = null;
      if (text) { cur.action += " " + text; cur.acts.push(text); scanIntros(text); }
    }
  });

  // ---- Who is in each scene without speaking ----
  // A character cue only shows who talks. Anyone named in the scene's action ("JIMMY looks up",
  // "Cheryl nods") is on set too, so they count for that scene: cast days, schedule and budget.
  const mentionTests = {};
  Object.keys(chars).forEach(function (name) { mentionTests[name] = bgMentionTest_(name); });
  scenes.forEach(function (s) {
    const txt = s.acts.map(function (a) { return bgReal_(a, true); }).join(" ");   // "a photo of Jimmy", "no sign of Jimmy": not on set
    if (!txt) return;
    Object.keys(chars).forEach(function (name) {
      if (s.castSeen[name] || !mentionTests[name](txt)) return;
      const c = chars[name];
      c.scenes[s.n] = true; c.onCam[s.n] = true;
      s.castSeen[name] = true; s.cast.push(name);
    });
    if (s.groupCue && !s.cast.length) s.groupOnly = true;
  });

  // ---- Page lengths (in eighths), scaled to the script's real page count ----
  const totalRows = scenes.reduce(function (a, s) { return a + s.rows; }, 0) || 1;
  let docPages = 0;
  try { docPages = Number(doc.meta && doc.meta.pages) || 0; } catch (_e) {}
  if (!(docPages > 0)) docPages = estimatePages_(doc);
  const totalEighths = Math.max(1, Math.round(docPages * 8));
  scenes.forEach(function (s) { s.eighths = Math.max(1, Math.round(s.rows / totalRows * totalEighths)); });
  // Rounding each scene can drift from the real page count: settle the difference on the longest scenes
  if (scenes.length) {
    let diff = totalEighths - scenes.reduce(function (t, s) { return t + s.eighths; }, 0);
    const byLen = scenes.slice().sort(function (a, b) { return b.eighths - a.eighths; });
    for (let i = 0; diff !== 0 && i < byLen.length * 4; i++) {
      const s = byLen[i % byLen.length];
      if (diff > 0) { s.eighths++; diff--; } else if (s.eighths > 1) { s.eighths--; diff++; }
    }
  }

  // ---- Background extras & flags per scene ----
  // Something that is only threatened, imagined or about to happen isn't shot, so it isn't a flag.
  const NOT_YET_ = /\b(about to|almost|nearly|as if to|as though to|ready to|threatens to|threatening to|wants to|going to|tries to|trying to|moves to|would(?: have)?|could(?: have)?|hopes to|refuses to|instead of)\s+\w*\s*$/i;
  // Flags that describe what a person physically does. An object doing it ("the camcorder tumbles") needs no coordinator.
  const PHYSICAL_FLAG_ = { stunts: 1, intimacy: 1, water: 1 };
  const sentenceAround_ = function (hay, a, b) {
    let s = hay.lastIndexOf(".", a); const q = hay.lastIndexOf("!", a), e = hay.lastIndexOf("?", a);
    s = Math.max(s, q, e, hay.lastIndexOf("\n", a));
    let t = hay.slice(b).search(/[.!?\n]/);
    return hay.slice(s + 1, t < 0 ? hay.length : b + t + 1);
  };
  // Written in capitals, but a camera or editing term rather than somebody doing something
  const CAPS_TERM_ = /^(INT|EXT|I\/E|CUT|FADE|DISSOLVE|SMASH|MATCH|POV|INSERT|SUPER|TITLE|CARD|CLOSE|ECU|CU|MCU|MS|WS|ANGLE|BACK|LATER|MONTAGE|FLASHBACK|INTERCUT|SFX|VFX|FX|CONTINUOUS|CONT|MORE|OS|VO|O\.S|V\.O|END|THE|AND|BUT|NO|OK|DAY|NIGHT|CAMCORDER|CAMERA|SCREEN|TV|MOMENTS|SERIES|BLACK|WIDE|TIGHT|REVERSE|TRACKING|AERIAL|ESTABLISHING)$/;
  // Who or what can perform a stunt: people, and the vehicles and animals a stunt team works with.
  // An inert object doing something ("the camcorder tumbles") is not one.
  const BG_PERFORMER_ = /\b(he|she|they|him|her|them|his|their|hers|himself|herself|themselves|everyone|everybody|someone|somebody|nobody|man|men|woman|women|guy|guys|girl|girls|boy|boys|kid|kids|child|children|person|people|crowd|audience|driver|rider|stuntman|stunt double|dancer|dancers|fighter|fighters|soldier|soldiers|cop|cops|guard|guards|car|cars|ute|truck|van|bus|taxi|cab|jeep|tractor|motorbike|motorcycle|bike|bicycle|scooter|train|tram|boat|dinghy|plane|chopper|helicopter|horse|horses|pony|dog|bull|cattle|kangaroo)\b/i;
  const hasPerson_ = function (sen, castWords) {
    if (BG_PERFORMER_.test(sen)) return true;
    // A name in capitals is almost always someone doing something — whether or not they ever speak.
    // Camera and editing terms are written the same way, so they don't count.
    const caps = sen.match(/\b[A-Z][A-Z'’\-]{1,}\b/g) || [];
    return caps.some(function (w) { const n = w.replace(/['’]+s?$/i, ""); return castWords[n] || !CAPS_TERM_.test(n); });
  };
  const flagDefs = BG_FLAGS_.map(function (f) { return { def: f, re: f.re ? new RegExp(f.re, "gi") : null, not: f.not ? new RegExp(f.not, "gi") : null, scenes: [], words: {}, eighths: 0 }; });
  const castWords = {};
  Object.keys(chars).forEach(function (n) { n.split(/\s+/).forEach(function (w) { if (w.length > 1) castWords[w] = true; }); });
  const flagById = {}; flagDefs.forEach(function (f) { flagById[f.def.id] = f; });
  const addFlag = function (id, s, word) {
    const f = flagById[id]; if (!f) return;
    if (f.scenes.indexOf(s.n) < 0) { f.scenes.push(s.n); f.eighths += s.eighths; }
    if (word) {
      const w = String(word).toLowerCase().replace(/\s+/g, " "); f.words[w] = (f.words[w] || 0) + 1;
      const fw = s.fw = s.fw || {}; if (!fw[id]) fw[id] = []; if (fw[id].indexOf(w) < 0) fw[id].push(w);   // which words, per scene
    }
    if (s.flags.indexOf(id) < 0) s.flags.push(id);
  };
  scenes.forEach(function (s) {
    s.flags = [];
    const real = s.acts.map(function (a) { return bgReal_(a); }).join(" "), hay = (s.heading + " . " + real);   // only what is really on screen
    if (BG_CROWD_.test(real)) s.bg = "Crowd";
    else if (s.groupCue) s.bg = "Small group";
    else if (BG_SMALL_.test(real) || (BG_PUBLIC_LOC_.test(s.set) && !BG_EMPTY_.test(s.action))) s.bg = "Small group";
    else s.bg = "None";
    if (s.dn === "N") addFlag("night", s, "night");
    const vehicleLoc = BG_VEHICLE_LOC_.test(s.loc);
    if (vehicleLoc) {
      const vm = s.loc.match(BG_VEHICLE_LOC_);
      addFlag("vehicles", s, vm ? vm[1] : "vehicle");
      if (!/\b(parked|stationary|pulled over|idling)\b/i.test(s.action)) addFlag("driving", s, "scene set in a " + (vm ? vm[1].toLowerCase() : "vehicle"));
    }
    flagDefs.forEach(function (f) {
      if (!f.re) return;
      // Spans of text that look like a match but aren't (read in context)
      const skip = [];
      if (f.not) {
        f.not.lastIndex = 0;
        let n;
        while ((n = f.not.exec(hay)) !== null) { skip.push([n.index, n.index + n[0].length]); if (n[0].length === 0) f.not.lastIndex++; }
      }
      f.re.lastIndex = 0;
      let m, hits = 0;
      while ((m = f.re.exec(hay)) !== null && hits < 20) {
        if (m[0].length === 0) { f.re.lastIndex++; continue; }
        const a = m.index, b = m.index + m[0].length;
        const inSkip = skip.some(function (r) { return a < r[1] && b > r[0]; });
        // A character's name isn't a thing ("RIVER walks in", "DUCK nods")
        const isName = castWords[m[0].toUpperCase()] && /[A-Z]/.test(m[0].charAt(0));
        // Something nobody does: "about to punch the door", "as if to jump"
        const didnt = NOT_YET_.test(hay.slice(Math.max(0, a - 28), a));
        // Physical action needs a person doing it: "It tumbles a little" is the camcorder, not a stunt
        // For water, the sentence before counts too: "She dives in. Underwater, silence."
        const sen = sentenceAround_(hay, a, b), at = hay.lastIndexOf(sen, a);
        const noOne = PHYSICAL_FLAG_[f.def.id] && !hasPerson_(sen, castWords) && !(f.def.id === "water" && at > 1 && hasPerson_(sentenceAround_(hay, at - 2, at - 2), castWords));
        if (!inSkip && !isName && !didnt && !noOne) { addFlag(f.def.id, s, m[0]); hits++; }
      }
    });
  });

  // ---- Cast ----
  const introNames = Object.keys(intros);
  const TITLES = { "DR": 1, "DR.": 1, "MR": 1, "MR.": 1, "MRS": 1, "MRS.": 1, "MS": 1, "MS.": 1, "MISS": 1, "SIR": 1, "OLD": 1, "YOUNG": 1, "LITTLE": 1, "AUNT": 1, "UNCLE": 1, "OFFICER": 1, "DETECTIVE": 1, "SERGEANT": 1, "CONSTABLE": 1, "NURSE": 1, "FATHER": 1, "SISTER": 1, "THE": 1, "A": 1, "AN": 1 };
  // Generic, one-word descriptions ("THE MAN", "A WOMAN", "THE GIRL") are common for unnamed, unrelated
  // background figures — don't let a bare word like this alone match them up to a different named character.
  const GENERIC_ = { "MAN": 1, "WOMAN": 1, "GIRL": 1, "BOY": 1, "GUY": 1, "LADY": 1, "KID": 1, "PERSON": 1, "FIGURE": 1, "STRANGER": 1, "VOICE": 1, "MEN": 1, "WOMEN": 1 };
  const nameTokens = function (n) { return String(n).split(/\s+/).filter(function (t) { return t && !TITLES[t]; }); };
  const speakerFor = {};   // intro name -> speaking character name
  introNames.forEach(function (nm) {
    if (chars[nm]) { speakerFor[nm] = nm; return; }
    // "THE MAN (late 30s)" is introduced as MAN but speaks as THE MAN: same person
    const withArt = ["THE ", "A ", "AN "].map(function (a) { return a + nm; }).filter(function (k) { return chars[k]; })[0];
    if (withArt) { speakerFor[nm] = withArt; return; }
    const it = nameTokens(nm);
    Object.keys(chars).forEach(function (cn) {
      if (speakerFor[nm]) return;
      const ct = nameTokens(cn);
      if (ct.length && it.length && ct.some(function (t) { return it.indexOf(t) >= 0 && !GENERIC_[t]; })) speakerFor[nm] = cn;
    });
  });
  introNames.forEach(function (nm) {
    const cn = speakerFor[nm];
    if (cn && chars[cn] && intros[nm].age != null && chars[cn].age == null) chars[cn].age = intros[nm].age;
    if (cn && chars[cn] && intros[nm].kid && !chars[cn].kid) chars[cn].kid = intros[nm].kid;
  });
  // Normal-case names ("Lily, a little girl") only count when they match someone in the cast
  kidRaw.forEach(function (k) {
    const c = chars[k.name.toUpperCase()];
    if (!c) return;
    if (k.kid.age != null && c.age == null) c.age = k.kid.age;
    if (!c.kid) c.kid = k.kid.word;
  });
  const castList = Object.keys(chars).map(function (n) { return chars[n]; }).filter(function (c) { return c.name && Object.keys(c.scenes).length; });
  const sceneCount = Math.max(1, scenes.length);
  const allWords = castList.reduce(function (a, c) { return a + c.words; }, 0) || 1;
  castList.sort(function (a, b) { return (b.words - a.words) || (Object.keys(b.onCam).length - Object.keys(a.onCam).length) || a.name.localeCompare(b.name); });
  let leads = 0;
  const cast = castList.map(function (c) {
    const onCam = Object.keys(c.onCam).map(Number).sort(function (a, b) { return a - b; });
    const all = Object.keys(c.scenes).map(Number).sort(function (a, b) { return a - b; });
    const share = c.words / allWords, sceneShare = onCam.length / sceneCount;
    let type;
    if (!onCam.length) type = "Voice only";
    else if (leads < 4 && ((share >= 0.12 && sceneShare >= 0.15) || sceneShare >= 0.3)) { type = "Lead"; leads++; }
    else if (onCam.length >= 3 || share >= 0.04) type = "Supporting";
    else type = "Day player";
    const eighths = onCam.reduce(function (a, n) { return a + (scenes[n - 1] ? scenes[n - 1].eighths : 0); }, 0);
    const notes = [];
    const kidWord = c.kid || bgKidCue_(c.name);
    const ageMinor = c.age != null && c.age < 18, hint = !ageMinor && !(c.age != null) && !!kidWord;   // an adult age beats a word
    if (ageMinor) notes.push("Minor (age " + c.age + ")");
    else if (hint) notes.push("Possible minor (" + kidWord + "): confirm age");
    if (c.voLines && onCam.length) notes.push("Also has voice-over");
    return { name: c.name, type: type, scenes: onCam.length ? onCam : all, onCamCount: onCam.length, lines: c.lines, words: c.words, eighths: eighths,
      first: all.length ? all[0] : 0, note: notes.join("; "), minor: ageMinor || hint, minorHint: hint, age: c.age != null ? c.age : null };
  });
  // Non-speaking featured roles: introduced as NAME (30s) in action but never speak
  const speaking = {}; cast.forEach(function (c) { speaking[c.name] = true; });
  introNames.forEach(function (nm) {
    const it = intros[nm];
    if (speaking[nm] || speakerFor[nm]) return;
    const single = nm.replace(/S$/, "");
    if (speaking[single]) return;
    if (cast.length > 120) return;
    const minor = (it.age != null && it.age < 18) || (it.age == null && !!(it.kid || bgKidCue_(nm)));
    const hintOnly = minor && it.age == null;
    // every scene they're named in (in capitals); one-word generic roles ("MAN") only their intro scene
    const generic = nm.split(/\s+/).length === 1 && GENERIC_[nm];
    const seen = generic ? [it.scene] : scenes.filter(function (s) { return s.n === it.scene || bgMentionTest_(nm, true)(s.action || ""); }).map(function (s) { return s.n; });
    const sEighths = seen.reduce(function (a, n) { return a + (scenes[n - 1] ? scenes[n - 1].eighths : 0); }, 0);
    seen.forEach(function (n) { const sc = scenes[n - 1]; if (sc && !sc.castSeen[nm]) { sc.castSeen[nm] = true; sc.cast.push(nm); } });
    cast.push({ name: nm, type: "Featured (non-speaking)", scenes: seen, onCamCount: seen.length, lines: 0, words: 0, eighths: sEighths || 1, first: it.scene,
      note: minor ? (hintOnly ? "Possible minor (" + (it.kid || bgKidCue_(nm)) + "): confirm age" : "Minor (age " + it.age + ")") : "", minor: minor, minorHint: hintOnly, age: it.age != null ? it.age : null });
    speaking[nm] = true;
  });
  const typeOrder = { "Lead": 0, "Supporting": 1, "Day player": 2, "Featured (non-speaking)": 3, "Voice only": 4 };
  cast.forEach(function (c) { c.autoType = c.type; const t = CTYPES[c.name]; if (t && typeOrder[t] != null) c.type = t; });
  cast.sort(function (a, b) { return (typeOrder[a.type] - typeOrder[b.type]) || (b.words - a.words) || (a.first - b.first); });
  // Minors from the cast list count as child scenes
  // A "possible minor" (no age given) is dropped when you ignore the children flag everywhere
  if (FSTAT.minors === "ignore") cast.forEach(function (c) {
    if (!c.minorHint) return;
    c.minor = false; c.minorHint = false; c.note = String(c.note || "").split("; ").filter(function (x) { return !/^Possible minor/.test(x); }).join("; ");
  });
  cast.forEach(function (c) { if (c.minor) c.scenes.forEach(function (n) { if (scenes[n - 1]) addFlag("minors", scenes[n - 1], "character " + c.name + (c.minorHint ? " may be under 18" : " is under 18")); }); });

  // Flag decisions: "ignore" takes a flag off (one scene or everywhere), "watch" keeps it but marks it to check
  const flagState = function (id, s) { return FSTAT[id + "@" + (s.id || ("n" + s.n))] || FSTAT[id] || ""; };
  const ignoredBy = {}, watchedBy = {};
  flagDefs.forEach(function (f) {
    const id = f.def.id; ignoredBy[id] = []; watchedBy[id] = [];
    f.scenes = f.scenes.filter(function (n) {
      const s = scenes[n - 1], st = s ? flagState(id, s) : "";
      if (st === "ignore") {
        ignoredBy[id].push(n); f.eighths -= s.eighths;
        s.flags = s.flags.filter(function (x) { return x !== id; }); if (s.fw) delete s.fw[id];
        return false;
      }
      if (st === "watch") watchedBy[id].push(n);
      return true;
    });
  });

  // Locations you've said are one place ("KITCHEN" is in the "HOUSE"): the room becomes a set of it
  scenes.forEach(function (s) {
    s.oloc = s.loc;
    let to = s.loc; const seen = {};
    while (LOCMERGE[to] && LOCMERGE[to] !== to && !seen[to]) { seen[to] = true; to = LOCMERGE[to]; }   // KITCHEN → HOUSE → PROPERTY
    if (to === s.loc) return;
    const sub = s.set && s.set !== s.loc ? s.set : s.loc;
    s.loc = to; s.set = sub.indexOf(to + " - ") === 0 ? sub : to + " - " + sub;
  });

  // ---- Locations ----
  const locMap = {};
  scenes.forEach(function (s) {
    const key = s.loc;
    if (!locMap[key]) locMap[key] = { name: key, ie: {}, d: 0, n: 0, m: 0, scenes: [], eighths: 0, sets: {}, vehicle: BG_VEHICLE_LOC_.test(key), first: s.n };
    const L = locMap[key];
    if (s.ie) L.ie[s.ie] = true;
    if (s.dn === "N") L.n++; else if (s.dn === "M") L.m++; else L.d++;
    L.scenes.push(s.n); L.eighths += s.eighths;
    if (s.set && s.set !== key) L.sets[s.set.replace(key + " - ", "")] = true;
  });
  const locs = Object.keys(locMap).map(function (k) {
    const L = locMap[k];
    const ies = Object.keys(L.ie);
    const type = L.vehicle ? "Vehicle" : (ies.length === 0 ? "" : (ies.length > 1 || ies[0] === "INT/EXT") ? "INT/EXT" : ies[0]);
    return { name: L.name, type: type, d: L.d + L.m, n: L.n, scenes: L.scenes, eighths: L.eighths, sets: Object.keys(L.sets), vehicle: L.vehicle, first: L.first };
  }).sort(function (a, b) { return (b.eighths - a.eighths) || (a.first - b.first); });

  const flags = flagDefs.map(function (f) {
    const words = Object.keys(f.words).sort(function (a, b) { return f.words[b] - f.words[a]; }).slice(0, 8);
    return { id: f.def.id, label: f.def.label, use: f.def.use, scenes: f.scenes.sort(function (a, b) { return a - b; }), eighths: f.eighths, words: words,
      ignored: ignoredBy[f.def.id] || [], watch: watchedBy[f.def.id] || [] };
  });

  let title = "";
  try { title = bgClean_(doc.title && typeof doc.title === "object" ? doc.title.title : doc.title); } catch (_e) {}
  let writer = "";
  try { writer = bgClean_(doc.title && doc.title.name); } catch (_e) {}
  const pageSize = /letter/i.test(String((doc.pageSettings && doc.pageSettings.pageSize) || "")) ? "US Letter" : "A4";

  return {
    title: title, writer: writer, pageSize: pageSize,
    scenes: scenes.map(function (s) { return { n: s.n, sno: s.sno, id: s.id, heading: s.heading, ie: s.ie, set: s.set, loc: s.loc, oloc: s.oloc || s.loc, dn: s.dn, eighths: s.eighths, cast: s.cast, bg: s.bg, flags: s.flags, fw: s.fw || {}, syn: bgOneLiner_(s.action), tx: (s.tx || 0).toString(36) }; }),
    cast: cast, locs: locs, flags: flags, nos: scenes.map(function (s) { return s.sno; }),
    totals: { eighths: scenes.reduce(function (a, s) { return a + s.eighths; }, 0), scenes: scenes.length }
  };
}

const api = { analyze: budgetAnalyze_, cols: BG_COLS_, mentions: bgMentionTest_, real: bgReal_, sceneLabels: bgSceneLabels_, sceneList: bgSceneList_ };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.CampBreakdown = api;
})(typeof window !== "undefined" ? window : this);
