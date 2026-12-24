/* boardpanel.js — the hub's Board tab: casting and location options as photo cards.
   It reads the script's Production Docs Sheet (Casting Shortlist / Locations Shortlist) through Code.gs
   "boarddata" and shows each role / location with its options side by side, so the director can look
   them over. The Sheet stays the one source of truth: nothing is stored anywhere else.
   Editors can also change an option, set its status, add one or remove one right here; each change is written
   straight into the Sheet through "boardsave" (and a change made in the Sheet shows up here on the next refresh).
   Roles and locations that aren't in the script: people can add their own, and one the script has dropped or renamed stays
   with its options until they are moved to another, kept as your own, or removed (Code.gs v44; with an older Google script
   none of that is offered and the Board is as it was).
   Other parts of the hub can call CampBoard.addGroup(pid, { kind, name, brief }) and CampBoard.show(kind, name).
   The logic (links, grouping, filters) is in board.js and is tested; this file is the screen. */
(function () {
"use strict";
const L = window.CampBoard && window.CampBoard.logic;
if(!L) return;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const lsGet = (k) => { try{ return localStorage.getItem(k); }catch(_e){ return null; } };
const lsSet = (k, v) => { try{ localStorage.setItem(k, v); }catch(_e){} };
const H = () => window.__CampHub;
const KEY = "Camp_BOARD_V1";
const STALE_MS = 60000;

const S = {
  tab: lsGet(KEY) === "loc" ? "loc" : "cast",
  status: { cast: "All", loc: "All" },
  q: "",
  script: {},          // pid -> script id chosen here
  data: {},            // script id -> { state:"loading"|"ok"|"none"|"error", d, err, at }
  closed: {},          // "kind|group" -> true while collapsed
  bad: {},             // card id -> true when its photo didn't load
  open: null,          // card id shown in the detail view
  heroFor: null, heroI: 0,   // the card whose photo is showing in the detail view, and which one
  briefDraft: null,
  briefEdit: "",       // "kind|group" while its brief is being typed
  edit: null,          // the form being filled in: { kind, id, key, group, base, vals, busy, err, conflict }
  gform: null,         // the "add a role / location" or "rename" form: { kind, rename, name, brief, busy, err }
  gbusy: "",           // "kind|group" while a role / location is being kept, moved or removed
  reveal: null,        // { kind, name }: the role / location to bring into view once it is drawn
  pid: null, fileId: ""
};

const css = `
#boardPane{ flex:1; min-height:0; display:flex; flex-direction:column; }
#boardPane .bdTools{ display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; padding:10px 14px 0; }
.bdSearch{ position:relative; flex:0 1 240px; min-width:150px; }
.bdSearch svg{ position:absolute; left:10px; top:50%; width:15px; height:15px; margin-top:-7.5px; color:var(--uiMuted); pointer-events:none; }
.bdSearch input{ width:100%; height:32px; padding:0 10px 0 32px; border-radius:9px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); outline:none; }
.bdSearch input:focus{ border-color:rgba(255,255,255,.35); }
.bdChips{ display:flex; gap:6px; flex-wrap:wrap; flex:1 1 auto; }
.bdChip{ border:1px solid var(--uiBorder); background:transparent; color:var(--uiMuted); border-radius:999px; height:28px; padding:0 11px; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.bdChip:hover{ color:var(--uiText); border-color:rgba(255,255,255,.25); }
.bdChip[aria-pressed=true]{ background:#ececf0; color:#111; border-color:#ececf0; }
.bdChip i{ font-style:normal; font-size:11px; opacity:.7; }
.bdProg{ flex:1 1 100%; font-size:12px; color:var(--uiMuted); padding:0 2px; }
.bdProg b{ color:var(--uiText); font-weight:600; }
.bdBody{ flex:1; min-height:0; overflow:auto; padding:6px 14px 28px; -webkit-overflow-scrolling:touch; }
.bdGroup{ margin-top:16px; }
.bdGH{ width:100%; display:flex; align-items:center; gap:10px; padding:6px 2px; background:none; border:0; border-bottom:1px solid var(--uiBorder); color:var(--uiText); cursor:pointer; text-align:left; }
.bdGHRow{ display:flex; align-items:stretch; gap:6px; }
.bdGHRow .bdGH{ flex:1; min-width:0; }
.bdPlanHint{ margin-top:12px; font-size:12px; color:var(--uiMuted); }
.bdType{ align-self:center; height:26px; max-width:150px; border-radius:7px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); font-size:12px; padding:0 6px; }
.bdMv{ display:flex; gap:2px; align-items:center; border-bottom:1px solid var(--uiBorder); }
.bdMv button{ width:26px; height:26px; border-radius:7px; border:1px solid transparent; background:none; color:var(--uiMuted); font-size:14px; cursor:pointer; padding:0; }
.bdMv button:hover:not(:disabled){ color:var(--uiText); border-color:var(--uiBorder); }
.bdMv button:disabled{ opacity:.25; cursor:default; }
.bdGH:hover .bdGN{ text-decoration:underline; text-underline-offset:3px; }
.bdGH svg{ width:14px; height:14px; color:var(--uiMuted); flex:0 0 auto; transition:transform .12s; }
.bdGroup.shut .bdGH svg{ transform:rotate(-90deg); }
.bdGN{ font-weight:700; font-size:14px; }
.bdGT{ font-size:11.5px; color:var(--uiMuted); }
.bdGS{ margin-left:auto; font-size:12px; color:var(--uiMuted); white-space:nowrap; }
.bdGS.done{ color:var(--ok); }
.bdGrid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:12px; margin-top:12px; }
.bdGrid.loc{ grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); }
@media (min-width:760px){ .bdGrid{ grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); } .bdGrid.loc{ grid-template-columns:repeat(auto-fill,minmax(250px,1fr)); } }
.bdGroup.shut .bdGrid, .bdGroup.shut .bdNone{ display:none; }
.bdCard{ background:var(--uiPanel); border:1px solid var(--uiBorder); border-radius:12px; overflow:hidden; display:flex; flex-direction:column; cursor:pointer; min-width:0; }
.bdCard:hover{ border-color:rgba(255,255,255,.22); }
.bdCard.passed{ opacity:.5; }
.bdCard.done{ border-color:rgba(76,217,100,.55); }
.bdPh{ aspect-ratio:3/4; background:#242424; display:grid; place-items:center; font-weight:700; font-size:44px; color:#5d5d5d; overflow:hidden; position:relative; }
.bdGrid.loc .bdPh{ aspect-ratio:4/3; }
.bdPh img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
.bdInfo{ padding:10px 11px 11px; display:flex; flex-direction:column; gap:6px; flex:1; min-width:0; }
.bdName{ font-weight:700; font-size:14px; line-height:1.25; overflow-wrap:anywhere; }
.bdNotes{ font-size:12.5px; color:var(--uiMuted); display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.bdLinks{ display:flex; gap:5px; flex-wrap:wrap; margin-top:auto; padding-top:4px; }
.bdBtn{ display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:7px; border:1px solid rgba(255,255,255,.22); font-size:11.5px; font-weight:600; color:var(--uiText); text-decoration:none; }
.bdBtn:hover{ background:rgba(255,255,255,.1); }
.bdTags{ display:flex; flex-wrap:wrap; gap:4px; margin-top:5px; }
.bdTag{ height:18px; padding:0 7px; border-radius:6px; font-size:10.5px; font-weight:600; display:inline-flex; align-items:center; background:rgba(138,180,255,.12); color:#9bbcff; border:1px solid rgba(138,180,255,.28); }
.bdTagPick{ display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
.bdTagBtn{ height:28px; padding:0 11px; border-radius:999px; border:1px solid var(--uiBorder); background:transparent; color:var(--uiMuted); font:inherit; font-size:12.5px; cursor:pointer; }
.bdTagBtn.on{ background:rgba(138,180,255,.16); color:#bcd2ff; border-color:rgba(138,180,255,.55); }
.bdTagIn{ height:28px; width:120px; padding:0 10px; border-radius:999px; border:1px dashed var(--uiBorder); background:transparent; color:var(--uiText); font:inherit; font-size:12.5px; }
.bdSt{ align-self:flex-start; height:19px; padding:0 8px; border-radius:999px; font-size:10.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; display:inline-flex; align-items:center; border:1px solid var(--uiBorder); color:var(--uiMuted); }
.bdSt.st-callback, .bdSt.st-scouted{ color:#8ab4ff; border-color:rgba(138,180,255,.5); }
.bdSt.st-offered{ color:var(--gold); border-color:rgba(242,201,76,.5); }
.bdSt.st-cast, .bdSt.st-confirmed{ color:#8fe3b0; border-color:rgba(94,211,138,.55); background:rgba(76,217,100,.08); }
.bdSt.st-passed{ color:var(--err); border-color:rgba(255,139,131,.4); }
.bdNone{ margin-top:10px; padding:16px; border:1px dashed rgba(255,255,255,.17); border-radius:12px; color:var(--uiMuted); font-size:12.5px; }
.bdNone a{ color:var(--uiText); }
.bdEmpty{ margin:30px 0; }
.bdShade{ position:fixed; inset:0; z-index:99; background:rgba(0,0,0,.66); display:flex; align-items:center; justify-content:center; padding:16px; }
.bdDlg{ width:min(720px,100%); max-height:100%; overflow:auto; background:#1a1b1f; border:1px solid rgba(255,255,255,.16); border-radius:14px; box-shadow:0 24px 60px rgba(0,0,0,.6); display:grid; grid-template-columns:240px 1fr; align-items:start; }
.bdDlg.loc{ grid-template-columns:300px 1fr; }
/* the photo keeps the card's frame (a headshot crop for actors, a wide crop for places) whatever the picture's own shape */
.bdDlg .bdPh{ aspect-ratio:3/4; height:auto; min-height:0; margin:16px 0 16px 16px; border-radius:10px; font-size:64px; }
.bdDlg.loc .bdPh{ aspect-ratio:4/3; }
.bdDlg.view{ display:block; width:min(980px,100%); }
.bdDlg.view > .bdDHead{ position:sticky; top:0; z-index:6; align-items:center; padding:12px 18px; background:#1a1b1f; border-bottom:1px solid var(--uiBorder); }
.bdHero{ position:relative; display:grid; place-items:center; width:100%; height:min(62vh,640px); background:#0f1013; color:#5d5d5d; font-size:64px; font-weight:700; overflow:hidden; }
.bdHero.empty{ height:140px; }
.bdHero img{ position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
.bdDlg.view .bdDBody{ min-height:0; padding:16px 18px; }
.bdGal{ padding:14px 18px 0; }
.bdGalGrid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:8px; }
.bdGalI{ position:relative; aspect-ratio:1; padding:0; border:0; border-radius:10px; overflow:hidden; background:#242424; cursor:zoom-in; }
.bdGalI img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transition:transform .15s; }
.bdGalI:hover img{ transform:scale(1.04); }
.bdGalI.on{ outline:2px solid var(--gold); outline-offset:-2px; }
.bdHN{ position:absolute; top:50%; margin-top:-22px; width:44px; height:44px; border-radius:50%; border:0; background:rgba(0,0,0,.5); color:#fff; font-size:22px; line-height:1; cursor:pointer; z-index:2; }
.bdHN:hover{ background:rgba(0,0,0,.75); } .bdHN.l{ left:12px; } .bdHN.r{ right:12px; }
.bdHBar{ position:absolute; left:0; right:0; bottom:0; z-index:2; display:flex; gap:12px; align-items:center; justify-content:center; padding:8px 12px; font-size:12.5px; font-weight:400; color:#e6e6ea; background:linear-gradient(transparent,rgba(0,0,0,.65)); }
.bdHBar a, .bdHBar button{ color:#fff; background:none; border:0; padding:0; font:inherit; text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
.bdHero .bdHint{ position:relative; z-index:1; max-width:80%; font-size:12.5px; font-weight:400; }
.bdVids{ padding:0 18px 16px; gap:14px; }
.bdVid{ display:grid; gap:6px; }
.bdVidT{ font-size:12.5px; color:var(--uiMuted); font-weight:600; }
.bdFrame{ position:relative; aspect-ratio:16/9; border-radius:10px; overflow:hidden; background:#000; }
.bdFrame iframe{ position:absolute; inset:0; width:100%; height:100%; border:0; }
.bdDlg.view .bdDFoot{ position:sticky; bottom:0; z-index:6; margin:0; padding:12px 18px; background:#1a1b1f; }
.bdDBody{ padding:16px 18px 16px; display:flex; flex-direction:column; gap:14px; min-width:0; min-height:100%; box-sizing:border-box; }
.bdDHead{ display:flex; align-items:flex-start; gap:8px; }
.bdDHead h2{ margin:0; font-size:19px; line-height:1.25; flex:1; overflow-wrap:anywhere; }
.bdDMeta{ font-size:12px; color:var(--uiMuted); margin-top:3px; }
.bdFavT{ flex:0 0 auto; width:32px; height:32px; border-radius:50%; border:1px solid var(--uiBorder); background:transparent; color:var(--uiMuted); font-size:16px; cursor:pointer; padding:0; line-height:30px; }
.bdFavT:hover{ color:var(--uiText); border-color:rgba(255,255,255,.35); }
.bdFavT.on{ color:var(--gold); border-color:rgba(242,201,76,.5); background:rgba(242,201,76,.08); }
.bdSec{ display:grid; gap:6px; }
.bdLbl{ font-size:10.5px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--uiMuted); }
.bdSec .bdLinks{ margin:0; padding:0; }
.bdRows{ display:grid; grid-template-columns:auto 1fr; gap:6px 14px; font-size:13px; margin:0; }
.bdRows dt{ color:var(--uiMuted); } .bdRows dd{ margin:0; overflow-wrap:anywhere; } .bdRows a{ color:var(--uiText); }
.bdDNotes{ font-size:13.5px; white-space:pre-wrap; overflow-wrap:anywhere; }
.bdHint{ font-size:12px; color:#f1d39a; background:rgba(224,161,58,.1); border:1px solid rgba(224,161,58,.25); border-radius:9px; padding:7px 10px; }
.bdDFoot{ display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:auto; padding-top:12px; border-top:1px solid var(--uiBorder); }
.bdDel{ background:none; border:0; color:var(--err); font-size:12.5px; cursor:pointer; padding:0; opacity:.8; }
.bdDel:hover{ opacity:1; text-decoration:underline; text-underline-offset:3px; }
.bdDFoot .sp{ flex:1; }
.bdKeys{ font-size:11px; color:var(--uiMuted); }
.bdAdd{ min-height:64px; border:1px dashed rgba(255,255,255,.22); background:transparent; color:var(--uiMuted); border-radius:12px; font-size:13px; font-weight:600; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; }
.bdAdd:hover{ color:var(--uiText); border-color:rgba(255,255,255,.45); background:rgba(255,255,255,.04); }
.bdNone .bdAdd{ display:inline-flex; min-height:30px; padding:0 12px; margin-left:6px; border-radius:8px; }
.bdDlg.add{ grid-template-columns:1fr; width:min(520px,100%); }
.bdForm{ display:grid; gap:10px; }
.bdForm label{ display:grid; gap:4px; font-size:12px; color:var(--uiMuted); font-weight:600; }
.bdForm input, .bdForm select, .bdForm textarea{ width:100%; padding:7px 10px; border-radius:9px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); font:inherit; font-size:13.5px; font-weight:400; outline:none; box-sizing:border-box; }
.bdForm input, .bdForm select{ height:34px; padding-top:0; padding-bottom:0; }
.bdForm textarea{ min-height:84px; resize:vertical; }
.bdForm input:focus, .bdForm select:focus, .bdForm textarea:focus{ border-color:rgba(255,255,255,.4); }
.bdForm .two{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.bdErr{ font-size:12.5px; color:var(--err); background:rgba(255,139,131,.08); border:1px solid rgba(255,139,131,.3); border-radius:9px; padding:7px 10px; }
.bdConf{ font-size:12.5px; color:#f1d39a; background:rgba(224,161,58,.1); border:1px solid rgba(224,161,58,.3); border-radius:9px; padding:8px 10px; display:grid; gap:8px; }
.bdConf div{ display:flex; gap:8px; flex-wrap:wrap; }
.bdQuick{ height:32px; border-radius:9px; max-width:200px; padding:0 8px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); }
.bdStar{ position:absolute; top:6px; right:6px; z-index:2; width:28px; height:28px; border-radius:50%; border:0; background:rgba(0,0,0,.5); color:#fff; font-size:15px; line-height:28px; text-align:center; padding:0; cursor:pointer; opacity:.75; }
.bdStar:hover{ opacity:1; background:rgba(0,0,0,.7); }
.bdStar.on{ color:var(--gold); opacity:1; }
span.bdStar{ cursor:default; }
.bdGrp{ font-size:11px; color:var(--uiMuted); letter-spacing:.03em; text-transform:uppercase; }
.bdCard.dragging{ opacity:.35; }
.bdCard.over{ outline:2px dashed var(--gold); outline-offset:-2px; }
.bdFav .bdGN{ color:var(--gold); }
.bdBrief{ margin:8px 2px 0; font-size:12.5px; color:var(--uiMuted); font-style:italic; white-space:pre-wrap; overflow-wrap:anywhere; max-width:80ch; }
.bdBrief button, .bdBriefAdd{ background:none; border:0; color:var(--uiMuted); font-size:11.5px; cursor:pointer; padding:0 4px; text-decoration:underline; text-underline-offset:3px; font-style:normal; opacity:.7; }
.bdBriefAdd{ margin:6px 2px 0; padding:0; }
.bdBrief button:hover, .bdBriefAdd:hover{ color:var(--uiText); opacity:1; }
.bdBriefForm{ margin:8px 2px 0; display:grid; gap:6px; max-width:620px; }
.bdBriefForm textarea{ width:100%; min-height:64px; padding:7px 10px; border-radius:9px; border:1px solid var(--uiBorder); background:rgba(255,255,255,.04); color:var(--uiText); font:inherit; font-size:13px; box-sizing:border-box; resize:vertical; outline:none; }
.bdBriefForm div{ display:flex; gap:8px; }
.bdGroup.shut .bdBrief, .bdGroup.shut .bdBriefAdd, .bdGroup.shut .bdBriefForm{ display:none; }
.bdBadge{ flex:0 0 auto; height:19px; padding:0 8px; border-radius:999px; font-size:10.5px; font-weight:700; letter-spacing:.03em; display:inline-flex; align-items:center; border:1px solid var(--uiBorder); color:var(--uiMuted); white-space:nowrap; }
.bdBadge.you{ color:#9bbcff; border-color:rgba(138,180,255,.4); }
.bdBadge.gone{ color:#f1d39a; border-color:rgba(224,161,58,.45); }
.bdGone{ margin:10px 2px 0; padding:10px 12px; border-radius:10px; font-size:12.5px; color:#f1d39a; background:rgba(224,161,58,.1); border:1px solid rgba(224,161,58,.25); display:grid; gap:9px; max-width:760px; }
.bdGone b{ color:var(--uiText); font-weight:600; }
.bdGone div{ display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
.bdGone .bdQuick{ max-width:240px; }
.bdGroup.shut .bdGone{ display:none; }
.bdBriefAdd.own{ margin-left:12px; } .bdBrief + .bdBriefAdd.own, .bdBriefForm + .bdBriefAdd.own{ margin-left:2px; }
.bdNewG{ width:100%; margin-top:22px; min-height:48px; }
.bdNewHint{ margin:8px 2px 0; font-size:12px; color:var(--uiMuted); text-align:center; }
.bdForm input.bdCaps{ text-transform:uppercase; } .bdForm input.bdCaps::placeholder{ text-transform:none; }
.bdCount{ position:absolute; left:6px; bottom:6px; z-index:2; height:20px; padding:0 7px; border-radius:999px; background:rgba(0,0,0,.55); color:#fff; font-size:11px; font-weight:700; display:inline-flex; align-items:center; gap:4px; }
.bdPh[data-bd=view]{ cursor:zoom-in; }
.bdPhotos{ display:grid; gap:8px; }
.bdPhLabel{ font-size:12px; color:var(--uiMuted); font-weight:600; } .bdPhLabel span{ font-weight:400; opacity:.8; }
.bdThumbs{ display:flex; gap:8px; flex-wrap:wrap; }
.bdThumb{ position:relative; width:72px; height:72px; border-radius:9px; overflow:hidden; background:#242424; border:2px solid transparent; display:grid; place-items:center; font-size:10px; color:var(--uiMuted); text-align:center; }
.bdThumb.main{ border-color:var(--gold); }
.bdThumb img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.bdThumb button{ position:absolute; z-index:2; width:22px; height:22px; border:0; border-radius:50%; background:rgba(0,0,0,.7); color:#fff; font-size:12px; line-height:22px; padding:0; cursor:pointer; }
.bdThumb .rm{ top:3px; right:3px; }
.bdThumb .mk:hover{ color:var(--gold); }
.bdThumb.up .spin{ width:18px; height:18px; }
.bdDrop{ border:1.5px dashed rgba(255,255,255,.25); border-radius:10px; padding:12px; text-align:center; font-size:12.5px; color:var(--uiMuted); }
.bdDrop.over{ border-color:var(--gold); background:rgba(242,201,76,.07); color:var(--uiText); }
.bdDrop button, .bdLinkAdd button{ background:none; border:0; color:var(--uiText); text-decoration:underline; text-underline-offset:3px; cursor:pointer; font:inherit; padding:0; }
.bdLinkAdd{ display:flex; gap:8px; align-items:center; } .bdLinkAdd input{ flex:1; }
.bdMulti{ display:grid; gap:6px; }
.bdLinkAdd button[data-be=mlrm]{ width:34px; padding:0; }
.bdMore{ justify-self:start; background:none; border:0; color:var(--uiMuted); font-size:12.5px; cursor:pointer; padding:2px 0; }
.bdMore:hover{ color:var(--uiText); }
.bdThumb .cv{ position:absolute; left:0; right:0; bottom:0; z-index:2; background:rgba(242,201,76,.92); color:#111; font-size:9.5px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; padding:2px 0; text-align:center; }
.bdThumb .mk{ left:0; right:0; bottom:0; width:auto; height:auto; border-radius:0; font-size:10px; font-weight:700; line-height:1.6; padding:1px 0; background:rgba(0,0,0,.72); opacity:0; transition:opacity .12s; }
.bdThumb:hover .mk, .bdThumb .mk:focus{ opacity:1; }
@media (hover:none){ .bdThumb .mk{ opacity:1; } }
.bdLinkAdd button{ height:34px; padding:0 12px; border:1px solid var(--uiBorder); border-radius:9px; text-decoration:none; }
@media (max-width:640px){ .bdForm .two{ grid-template-columns:1fr; } }
@media (max-width:640px){
  .bdShade{ align-items:flex-end; padding:0; }
  .bdDlg, .bdDlg.loc{ grid-template-columns:1fr; border-radius:14px 14px 0 0; max-height:92%; }
  .bdDlg .bdPh{ width:min(62%, 240px); margin:16px auto 0; }
  .bdDlg.loc .bdPh{ width:auto; margin:16px 16px 0; }
  .bdHero{ height:min(48vh,420px); } .bdGalGrid{ grid-template-columns:repeat(auto-fill,minmax(104px,1fr)); }
  #boardPane .bdTools{ padding:8px 10px 0; } .bdBody{ padding:4px 10px 24px; }
  .bdSearch{ flex:1 1 100%; }
  .bdGone .bdQuick{ max-width:none; flex:1 1 100%; height:40px; } .bdGone .btn{ height:40px; flex:1 1 auto; }
}
`;
const styleEl = document.createElement("style"); styleEl.textContent = css; document.head.appendChild(styleEl);

const ICON = {
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg>`,
  ext: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>`
};

/* ---------- loading ---------- */
async function load(fileId, force){
  const cur = S.data[fileId];
  if(cur && cur.state === "loading") return;
  if(cur && !force && cur.state !== "error" && Date.now() - cur.at < STALE_MS) return;
  S.data[fileId] = { state: "loading", d: cur && cur.d, at: cur ? cur.at : 0 };
  try{
    const res = await H().ripGet({ action: "boarddata", fileId });
    if(res && res.ok === false && (res.reason === "none" || res.reason === "missing" || res.reason === "trashed")) S.data[fileId] = { state: "none", reason: res.reason, at: Date.now() };
    else if(!res || res.ok === false) throw new Error((res && res.error) || "Couldn't read the casting and locations sheet.");
    else S.data[fileId] = { state: "ok", d: res, at: Date.now() };
  }catch(err){
    S.data[fileId] = { state: "error", err: (err && err.message) || String(err), d: cur && cur.d, at: Date.now() };
    if(cur && cur.d) H().toast("Couldn't refresh the board: " + S.data[fileId].err);   // the last copy stays on screen
  }
  if(S.pid) render(S.pid);
  if(S.open && S.fileId === fileId && !S.edit) showDetail(S.open, true);   // the open card may have changed in the Sheet
}

/* ---------- drawing ---------- */
// The letter on a card with no photo: an actor's initial; a place's location name (a street number says little)
function initial(c){ return ((c.kind === "loc" ? c.group : c.title) || "?").replace(/^[^A-Za-z0-9]+/, "").charAt(0).toUpperCase() || "?"; }
function slug(s){ return "st-" + String(s || "").toLowerCase().replace(/[^a-z]+/g, "-"); }
function current(){
  const rec = S.data[S.fileId], d = rec && rec.d;
  const groups = d ? L.groupsOf(d, S.tab, S.fileId) : [];
  return { rec, d, groups, statuses: L.statusList(d, S.tab) };
}
function ensureSkeleton(box){
  if(box.querySelector("#bdBody")) return;
  box.innerHTML = `<div class="bar" id="bdBar"></div>
    <div class="bdTools"><div class="bdSearch">${ICON.search}<input id="bdQ" type="search" placeholder="Search names, notes, status" autocomplete="off" spellcheck="false" aria-label="Search the board"></div><div class="bdChips" id="bdChips"></div><div class="bdProg" id="bdProg"></div></div>
    <div class="bdBody" id="bdBody"></div>`;
  box.querySelector("#bdQ").value = S.q;
}
// The script whose casting and locations a project's Board shows: the one chosen here, else the plan's, else the first
function fileFor(pid, p){
  const ids = H().scriptIds(p), want = S.script[pid], PP = window.CampProdPanel, planId = PP && PP.scriptFor ? PP.scriptFor(pid) : p.production && p.production.scriptId;
  return ids.indexOf(want) >= 0 ? want : (ids.indexOf(planId) >= 0 ? planId : (ids[0] || ""));
}
// Can roles and locations be added, kept, moved and removed here? (an editor, and a Google script that knows how)
function groupOps(p, d){ return !!(d && d.groupOps && canWrite(p)); }
function render(pid){
  S.pid = pid;
  const hub = H(), box = document.getElementById("boardPane"); if(!hub || !box) return;
  const p = hub.project(pid); S.hubP = p;
  if(!p){ box.innerHTML = ""; return; }
  const ids = hub.scriptIds(p);
  if(!ids.length){
    box.innerHTML = `<div class="bdBody"><div class="emptyBox bdEmpty"><b>No script in this project yet</b><p>Add a script to this project first.</p></div></div>`;
    S.fileId = ""; return;
  }
  const fileId = fileFor(pid, p);
  if(fileId !== S.fileId){ S.fileId = fileId; S.open = null; closeDetail(true); }
  // Load now; refresh quietly when it's stale; and once the sheets exist, look again if we found none
  const rec = S.data[fileId];
  if(!rec) load(fileId);
  else if(rec.state === "none" && hub.hasSheets(pid) === true && Date.now() - rec.at > 4000) load(fileId, true);
  else if(rec.state === "ok" && Date.now() - rec.at > STALE_MS) load(fileId);
  ensureSkeleton(box);
  drawBar(pid, p, ids); drawTools(); drawBody(p);
  wire(box, pid, p);
}
function drawBar(pid, p, ids){
  const { rec, d, groups } = current();
  const tab = (k, label) => `<button class="tab${S.tab === k ? " on" : ""}" type="button" role="tab" aria-selected="${S.tab === k}" data-bt="${k}">${label}</button>`;
  const sel = ids.length > 1 ? `<select id="bdScript" aria-label="Script" title="Which script's casting and locations to show" style="height:30px;border-radius:9px;max-width:220px">${ids.map((id) => `<option value="${esc(id)}"${id === S.fileId ? " selected" : ""}>${esc(H().scriptTitle(id))}</option>`).join("")}</select>` : "";
  const gid = d && (S.tab === "cast" ? d.castGid : d.locGid);
  const sheet = d && d.url ? `<a class="btn sm" href="${esc(d.url + (gid ? "#gid=" + gid : ""))}" target="_blank" rel="noopener" title="Open this list in Google Sheets">${ICON.ext}<span class="lbl">Open Sheet</span></a>` : "";
  const busy = rec && rec.state === "loading";
  const noun = L.KINDS[S.tab].noun;
  const add = groupOps(p, d) ? `<button class="btn sm" type="button" data-ba="newgroup" title="Add a ${noun} that isn't in the script" aria-label="Add a ${noun} of your own">${ICON.plus}<span class="lbl">Add ${noun}</span></button>` : "";
  document.getElementById("bdBar").innerHTML = `<div class="tabs" role="tablist" aria-label="Board">${tab("cast", "Cast")}${tab("loc", "Locations")}</div><span style="flex:1"></span>${sel}${add}
    <button class="btn sm" type="button" data-ba="refresh" title="Read the latest from the Sheet"${busy ? " disabled" : ""}>${busy ? `<span class="spin"></span>` : ICON.refresh}<span class="lbl">Refresh</span></button>${sheet}`;
}
function drawTools(){
  const { d, groups, statuses } = current();
  const chips = document.getElementById("bdChips"), prog = document.getElementById("bdProg"), tools = chips.parentNode;
  if(!d){ chips.innerHTML = ""; prog.textContent = ""; tools.style.display = "none"; return; }
  tools.style.display = "";
  const c = L.counts(groups, statuses), cur = S.status[S.tab];
  const chip = (v, label, n) => `<button class="bdChip" type="button" data-bs="${esc(v)}" aria-pressed="${cur === v}">${esc(label)}<i>${n}</i></button>`;
  const extra = Object.keys(c.by).filter((k) => k !== "none" && statuses.indexOf(k) < 0);
  chips.innerHTML = chip("All", "All", c.all) + statuses.concat(extra).filter((s) => c.by[s] || cur === s).map((s) => chip(s, s, c.by[s] || 0)).join("") + (c.unfilled ? chip("Unfilled", "No options yet", c.unfilled) : "");
  const pt = L.progressText(S.tab, c);
  prog.innerHTML = pt ? pt.replace(/^(\d+ of \d+)/, "<b>$1</b>") : "";
}
function cardHtml(c, kind, o){
  o = o || {};
  const hasImg = c.photo && !S.bad[c.id];
  const star = o.can ? `<button class="bdStar${c.fav ? " on" : ""}" type="button" data-fav="${esc(c.id)}" aria-pressed="${c.fav}" aria-label="${c.fav ? "Remove from favorites" : "Add to favorites"}" title="${c.fav ? "Remove from favorites" : "Favorite"}">★</button>` : (c.fav ? `<span class="bdStar on" title="Favorite" aria-label="Favorite">★</span>` : "");
  const ph = `<div class="bdPh">${esc(initial(c))}${hasImg ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(c.photo)}" alt="${esc(c.title)}" data-card="${esc(c.id)}">` : ""}${c.photos.length > 1 ? `<span class="bdCount" title="${c.photos.length} photos">▣ ${c.photos.length}</span>` : ""}${star}</div>`;
  const links = c.links.map((l) => `<a class="bdBtn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join("");
  const drag = o.can && !o.showGroup ? ` draggable="true"` : "";
  return `<article class="bdCard${c.passed ? " passed" : ""}${c.done ? " done" : ""}" tabindex="0" data-id="${esc(c.id)}" data-key="${esc(c.key)}" data-group="${esc(c.group)}"${drag} aria-label="${esc(c.title + ", " + c.group + (c.status ? ", " + c.status : ""))}">${ph}
    <div class="bdInfo">${o.showGroup ? `<div class="bdGrp">${esc(c.group)}</div>` : ""}<div class="bdName">${esc(c.title)}</div>${c.status ? `<span class="bdSt ${slug(c.status)}">${esc(c.status)}</span>` : ""}${c.tags.length ? `<div class="bdTags">${c.tags.map((t) => `<span class="bdTag">${esc(t)}</span>`).join("")}</div>` : ""}${c.notes ? `<div class="bdNotes">${esc(c.notes)}</div>` : ""}${links ? `<div class="bdLinks">${links}</div>` : ""}</div></article>`;
}
function drawBody(p){
  const box = document.getElementById("bdBody"); if(!box) return;
  const top = box.scrollTop;
  const ta0 = document.getElementById("bdBriefTa"); if(ta0) S.briefDraft = ta0.value;   // typing survives a redraw
  const { rec, d, groups } = current();
  const hub = H();
  if(!d){
    if(!rec || rec.state === "loading"){ box.innerHTML = `<div class="emptyBox bdEmpty" style="display:flex;flex-direction:column;align-items:center;gap:10px"><span class="spin" style="width:28px;height:28px"></span><b>Loading the board…</b><p>Reading the casting and locations sheet</p></div>`; return; }
    if(rec.state === "error"){ box.innerHTML = `<div class="emptyBox bdEmpty"><b>Couldn't load the board</b><p>${esc(rec.err)}</p><button class="btn" type="button" data-ba="refresh">Try again</button></div>`; return; }
    const can = hub.canEdit(p);
    box.innerHTML = `<div class="emptyBox bdEmpty"><b>No casting or locations sheet yet</b><p>${can ? "Create the production docs for this script and the Board fills from their Casting Shortlist and Locations Shortlist tabs." : "Nobody has created the production docs yet."}</p>${can ? `<button class="btn primary" type="button" data-ba="create">Create production docs…</button>` : ""}</div>`;
    return;
  }
  const tabMissing = S.tab === "cast" ? d.hasCast === false : d.hasLocations === false;
  if(tabMissing){ box.innerHTML = `<div class="emptyBox bdEmpty"><b>This sheet has no ${S.tab === "cast" ? "Casting" : "Locations"} Shortlist tab</b><p>Update the production docs (Create ▸ Crew, casting and locations) to add it.</p></div>`; return; }
  const status = S.status[S.tab], vis = L.filterGroups(groups, status, S.q);
  const gops = groupOps(p, d), gnoun = L.KINDS[S.tab].noun;
  if(!groups.length){ box.innerHTML = `<div class="emptyBox bdEmpty"><b>${S.tab === "cast" ? "No speaking characters found in the script" : "No locations found in the script"}</b><p>They show up once the production docs are updated.${gops ? " You can also add your own." : ""}</p>${gops ? `<button class="btn" type="button" data-ba="newgroup">Add a ${gnoun}</button>` : ""}</div>`; return; }
  if(!vis.length){ box.innerHTML = `<div class="emptyBox bdEmpty"><b>Nothing matches</b><p>${S.q ? "No names or notes match “" + esc(S.q) + "”." : "No options have that status."}</p><button class="btn" type="button" data-ba="clear">Clear filters</button></div>`; return; }
  const noun = S.tab === "cast" ? "actor" : "place";
  const can = canWrite(p), max = d.maxOptions || 12;
  const addBtn = (g, big) => can && g.cards.length < max ? `<button class="bdAdd" type="button" data-badd="${esc(g.name)}" aria-label="Add an option to ${esc(g.name)}">+ ${big ? "Add " + noun : "Add"}</button>` : "";
  const sheetLink = d.url ? esc(d.url + ((S.tab === "cast" ? d.castGid : d.locGid) ? "#gid=" + (S.tab === "cast" ? d.castGid : d.locGid) : "")) : "";
  const favs = L.favoritesOf(vis);
  const favHtml = favs.length ? (() => {
    const key = S.tab + "|__fav", shut = !!S.closed[key];
    return `<section class="bdGroup bdFav${shut ? " shut" : ""}"><button class="bdGH" type="button" data-bg="${esc(key)}" aria-expanded="${!shut}">${ICON.chev}<span class="bdGN">★ Favorites</span><span class="bdGS">${favs.length}</span></button>
      <div class="bdGrid ${S.tab}">${favs.map((c) => cardHtml(c, S.tab, { can, showGroup: true })).join("")}</div></section>`;
  })() : "";
  const briefHtml = (g) => {
    const key = S.tab + "|" + g.name;
    if(S.briefEdit === key) return `<div class="bdBriefForm"><textarea id="bdBriefTa" aria-label="Brief for ${esc(g.name)}" placeholder="${S.tab === "cast" ? "Who is this character? Age, look, what they need from the actor." : "What the place needs: look, feel, access, constraints."}">${esc(S.briefDraft != null ? S.briefDraft : g.brief)}</textarea><div><button class="btn sm primary" type="button" data-brsave="${esc(g.name)}">Save</button><button class="btn sm" type="button" data-brcancel="1">Cancel</button></div></div>`;
    if(g.brief) return `<div class="bdBrief">${esc(g.brief)}${can ? ` <button type="button" data-brief="${esc(g.name)}">edit</button>` : ""}</div>`;
    return can ? `<button class="bdBriefAdd" type="button" data-brief="${esc(g.name)}">+ brief</button>` : "";
  };
  // cast types live in the production plan: shown (and changed) here straight away; the Sheet catches up on the next Sync
  const PP = window.CampProdPanel, ctypes = S.tab === "cast" && PP && PP.castTypes ? PP.castTypes(S.pid, S.fileId) : null;
  const typeHtml = (g) => {
    // one that isn't in the script has no cast type or scene count: it says where it came from instead
    if(g.own) return `<span class="bdBadge you">Added on the Board</span>`;
    if(g.gone) return `<span class="bdBadge gone">Not in the script</span>`;
    const shown = (ctypes && ctypes[g.name]) || g.type;
    if(!ctypes || !can) return shown ? `<span class="bdGT">${esc(shown)}</span>` : "";
    const list = PP.CAST_TYPES.indexOf(shown) >= 0 || !shown ? PP.CAST_TYPES : [shown].concat(PP.CAST_TYPES);
    return `<select class="bdType" data-ctype="${esc(g.name)}" aria-label="Type for ${esc(g.name)}" title="Cast type (follows through the plan, budget and Sheets)">${shown ? "" : `<option value="" selected>Type…</option>`}${list.map((t) => `<option value="${esc(t)}"${t === shown ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  };
  const planHint = S.tab === "cast" && can && !ctypes && PP ? `<div class="bdPlanHint">Start the shoot plan on the Schedule tab to set cast types here.</div>` : "";
  // a role / location the script no longer has: say so, and offer where its options can go
  const goneHtml = (g) => {
    if(!g.gone) return "";
    const t = L.goneText(S.tab, g), busy = S.gbusy === S.tab + "|" + g.name, dis = busy ? " disabled" : "";
    if(!gops) return `<div class="bdGone" role="note"><span><b>${esc(t.title)}</b> ${g.cards.length ? "Nothing was deleted." : ""}</span></div>`;
    const targets = L.moveTargets(groups, g.name, max).filter((x) => !x.gone);
    const move = g.cards.length && targets.length ? `<select class="bdQuick" data-gmoveall="${esc(g.name)}" aria-label="Move everything under ${esc(g.name)} to another ${t.noun}"${dis}><option value="">Move ${g.cards.length === 1 ? "it" : "them"} to…</option>${targets.map((x) => `<option value="${esc(x.name)}"${x.fits ? "" : " disabled"}>${esc(x.name)}${x.fits ? "" : " (not enough room)"}</option>`).join("")}</select>` : "";
    return `<div class="bdGone" role="note"><span><b>${esc(t.title)}</b> ${esc(t.text)}</span><div>${move}<button class="btn sm" type="button" data-gkeep="${esc(g.name)}"${dis} title="It stays on the Board as a ${t.noun} of your own, whatever the script says">Keep this ${t.noun}</button><button class="btn sm danger" type="button" data-gremove="${esc(g.name)}"${dis}>Remove…</button>${busy ? `<span class="spin"></span>` : ""}</div></div>`;
  };
  const ownHtml = (g) => g.own && gops ? `<button class="bdBriefAdd own" type="button" data-grename="${esc(g.name)}">rename</button><button class="bdBriefAdd own" type="button" data-gremove="${esc(g.name)}">remove</button>` : "";
  const newHtml = gops && !S.q && (S.status[S.tab] === "All" || !S.status[S.tab]) ? `<button class="bdAdd bdNewG" type="button" data-ba="newgroup">+ Add a ${gnoun} of your own</button><div class="bdNewHint">For a ${S.tab === "cast" ? "part" : "place"} that isn’t in the script. Updating the Sheets won’t remove it.</div>` : "";
  box.innerHTML = planHint + favHtml + vis.map((g) => {
    const key = S.tab + "|" + g.name, shut = !!S.closed[key];
    const done = g.cards.find((c) => c.done);
    const sum = done ? `<span class="bdGS done">✓ ${esc(done.title)}</span>` : `<span class="bdGS">${g.cards.length ? g.cards.length + " option" + (g.cards.length === 1 ? "" : "s") : "no options yet"}</span>`;
    const real = groups.filter((x) => !x.gone), gi = real.findIndex((x) => x.name === g.name);   // one that is no longer in the script stays at the top
    const mv = can && !g.gone ? `<span class="bdMv"><button type="button" data-gmv="${esc(g.name)}" data-dir="-1" aria-label="Move ${esc(g.name)} up" title="Move up"${gi <= 0 ? " disabled" : ""}>↑</button><button type="button" data-gmv="${esc(g.name)}" data-dir="1" aria-label="Move ${esc(g.name)} down" title="Move down"${gi >= real.length - 1 ? " disabled" : ""}>↓</button></span>` : "";
    const inBtn = !(ctypes && can) || g.own || g.gone;   // the cast type is a dropdown (beside the button); everything else is a label inside it
    return `<section class="bdGroup${shut ? " shut" : ""}" data-gname="${esc(g.name)}"><div class="bdGHRow"><button class="bdGH" type="button" data-bg="${esc(key)}" aria-expanded="${!shut}">${ICON.chev}<span class="bdGN">${esc(g.name)}</span>${inBtn ? typeHtml(g) : ""}${sum}</button>${inBtn ? "" : typeHtml(g)}${mv}</div>
      ${goneHtml(g)}${briefHtml(g)}${ownHtml(g)}
      ${g.cards.length ? `<div class="bdGrid ${S.tab}">${g.cards.map((c) => cardHtml(c, S.tab, { can })).join("")}${addBtn(g, false)}</div>` : `<div class="bdNone">${can ? addBtn(g, true) : ""}${sheetLink ? ` ${can ? "Or add" : "Add"} one in <a href="${sheetLink}" target="_blank" rel="noopener">the Sheet</a>.` : ""}</div>`}</section>`;
  }).join("") + newHtml;
  box.scrollTop = top;
  // a role / location someone asked to see (just added, renamed, or opened from another tab)
  if(S.reveal && S.reveal.kind === S.tab){
    const el = box.querySelector(`[data-gname="${CSS.escape(S.reveal.name)}"]`);
    if(el){ S.reveal = null; try{ el.scrollIntoView({ block: "start", behavior: "smooth" }); }catch(_e){ el.scrollIntoView(); } }
  }
}

/* ---------- the detail view ---------- */
let lastFocus = null;
function findCard(id){
  const { groups } = current();
  for(const g of groups) for(const c of g.cards) if(c.id === id) return c;
  return null;
}
function closeDetail(quiet){
  const el = document.getElementById("bdShade"); if(el) el.remove();
  document.removeEventListener("keydown", detailKeys, true);
  if(!quiet && lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  S.open = null; S.edit = null; S.gform = null;
}
function detailKeys(e){
  if(S.edit){
    if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); cancelEdit(); }
    else if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); saveEdit(false); }
    return;
  }
  if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); closeDetail(); return; }
  if((e.key === "ArrowRight" || e.key === "ArrowLeft") && !/^(input|select|textarea)$/i.test(e.target.tagName || "")){
    const { groups } = current(), vis = L.filterGroups(groups, S.status[S.tab], S.q);
    const nx = L.neighbour(vis, S.open, e.key === "ArrowRight" ? 1 : -1);
    if(nx){ e.preventDefault(); showDetail(nx); }
  }
}
function showDetail(id, keep){
  const c = findCard(id);
  if(!c){ closeDetail(true); return; }
  const rec = S.data[S.fileId], d = rec && rec.d, gid = d && (c.kind === "cast" ? d.castGid : d.locGid);
  if(!keep && !document.getElementById("bdShade")) lastFocus = document.activeElement;
  S.open = id;
  if(S.heroFor !== id){ S.heroFor = id; S.heroI = 0; }
  if(S.heroI >= c.photos.length) S.heroI = 0;
  const bad = S.bad[id];
  const rows = [];
  if(c.kind === "loc" && c.main) rows.push(["Address", esc(c.main)]);
  c.phones.forEach((v, i) => rows.push([c.phones.length > 1 ? "Phone " + (i + 1) : "Phone", L.telUrl(v) ? `<a href="${esc(L.telUrl(v))}">${esc(v)}</a>` : esc(v)]));
  c.emails.forEach((v, i) => rows.push([c.emails.length > 1 ? "Email " + (i + 1) : "Email", L.mailUrl(v) ? `<a href="${esc(L.mailUrl(v))}">${esc(v)}</a>` : esc(v)]));
  const hint = c.photoLink && !c.photo ? `This photo link can't be shown here. Use the Photo button to open it.` : (c.photo && bad ? `The photo didn't load. If it's a Drive file, set sharing to “Anyone with the link”.` : "");
  const can = canWrite(S.hubP);
  const btn = (l) => `<a class="bdBtn" href="${esc(l.url)}"${l.kind === "tel" || l.kind === "mail" ? "" : ` target="_blank" rel="noopener noreferrer"`}>${esc(l.label)}</a>`;
  const favT = can ? `<button class="bdFavT${c.fav ? " on" : ""}" type="button" data-bd="fav" aria-pressed="${c.fav}" aria-label="${c.fav ? "Remove from favorites" : "Add to favorites"}" title="${c.fav ? "Favorite" : "Add to favorites"}">${c.fav ? "★" : "☆"}</button>` : (c.fav ? `<span class="bdFavT on" title="Favorite">★</span>` : "");
  const status = can ? `<select class="bdQuick" data-bd="status" aria-label="Status" title="Saved to the Sheet"><option value="">No status</option>${statusOptions(L.statusList(d, c.kind), c.raw.status)}</select>`
    : (c.status ? `<span class="bdSt ${slug(c.status)}">${esc(c.status)}</span>` : `<span class="bdDMeta">No status</span>`);
  const sec = (label, body) => body ? `<div class="bdSec"><div class="bdLbl">${label}</div>${body}</div>` : "";
  const rowLink = d && d.url ? esc(d.url + (gid ? "#gid=" + gid + "&range=A" + c.row : "")) : "";
  const hero = `<div class="bdHero${c.photos.length ? "" : " empty"}" id="bdHero">${heroBody(c, S.heroI)}</div>`;
  const gal = c.photos.map((u, i) => [L.viewSrc(u), i]).filter((p) => p[0]);
  const galHtml = c.photos.length > 1 && gal.length ? `<div class="bdSec bdGal"><div class="bdLbl">Photos</div><div class="bdGalGrid">${gal.map((p) => `<button class="bdGalI${p[1] === S.heroI ? " on" : ""}" type="button" data-bd="hthumb" data-i="${p[1]}" aria-label="Show photo ${p[1] + 1}"><img class="gal" loading="lazy" referrerpolicy="no-referrer" src="${esc(p[0])}" alt=""></button>`).join("")}</div></div>` : "";
  const seenE = {}, vids = [];
  c.links.forEach((l) => { const e = L.playerUrl(l.url, { drive: /^(Showreel|Audition)\b/.test(l.label) }); if(e && !seenE[e]){ seenE[e] = 1; vids.push({ label: l.label, e }); } });
  const vidHtml = vids.length ? `<div class="bdSec bdVids"><div class="bdLbl">Videos</div>${vids.map((v) => `<div class="bdVid"><div class="bdVidT">${esc(v.label)}</div><div class="bdFrame"><iframe src="${esc(v.e)}" title="${esc(c.title + " – " + v.label)}" loading="lazy" allow="encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>`).join("")}</div>` : "";
  const same = (g) => g.cards.some((x) => x.id !== c.id && x.title.toLowerCase() === c.title.toLowerCase());
  const others = can ? current().groups.filter((g) => g.name !== c.group) : [];
  const mvTo = others.length && groupOps(S.hubP, d) ? `<select class="bdQuick" data-bd="moveto" aria-label="Move to another ${c.kind === "cast" ? "role" : "location"}" title="Moves this option, with everything in it, to another ${c.kind === "cast" ? "role" : "location"}"><option value="">Move to another ${c.kind === "cast" ? "role" : "location"}…</option>${others.filter((g) => !g.gone).map((g) => `<option value="${esc(g.name)}"${g.cards.length >= (d.maxOptions || 12) ? " disabled" : ""}>${esc(g.name)}${g.cards.length >= (d.maxOptions || 12) ? " (full)" : ""}</option>`).join("")}</select>` : "";
  const also = others.length ? `<select class="bdQuick" data-bd="alsoadd" aria-label="Also add to another ${c.kind === "cast" ? "role" : "location"}" title="Copies this option into another ${c.kind === "cast" ? "role" : "location"}"><option value="">Also add to another ${c.kind === "cast" ? "role" : "location"}…</option>${others.map((g) => `<option value="${esc(g.name)}"${same(g) ? " disabled" : ""}>${esc(g.name)}${same(g) ? " (already there)" : ""}</option>`).join("")}</select>` : "";
  const html = `<div class="bdShade" id="bdShade"><div class="bdDlg view ${c.kind}" role="dialog" aria-modal="true" aria-label="${esc(c.title)}">
    <div class="bdDHead"><div style="flex:1;min-width:0"><h2>${esc(c.title)}</h2><div class="bdDMeta">${esc(c.group)}${c.groupType ? " · " + esc(c.groupType) : ""}</div></div>${favT}<button class="iconBtn" type="button" data-bd="close" aria-label="Close" title="Close (Esc)">${ICON.close}</button></div>
    ${hero}${galHtml}
    <div class="bdDBody">
      ${sec("Status", status)}
      ${sec(c.kind === "loc" ? "Address &amp; contact" : "Contact", rows.length ? `<dl class="bdRows">${rows.map((r) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join("")}</dl>` : "")}
      ${sec("Links", c.links.length ? `<div class="bdLinks">${c.links.map(btn).join("")}</div>` : "")}
      ${sec("Tags", c.tags.length ? `<div class="bdTags">${c.tags.map((t) => `<span class="bdTag">${esc(t)}</span>`).join("")}</div>` : "")}
      ${sec("Notes", c.notes ? `<div class="bdDNotes">${esc(c.notes)}</div>` : "")}
      ${hint ? `<div class="bdHint">${esc(hint)}</div>` : ""}
    </div>
    ${vidHtml}
    <div class="bdDFoot">${can ? `<button class="bdDel" type="button" data-bd="delete">Delete option</button>` : ""}<span class="sp"></span>${mvTo}${also}${rowLink ? `<a class="btn sm" href="${rowLink}" target="_blank" rel="noopener" title="Open this row in Google Sheets">${ICON.ext}<span class="lbl">Sheet</span></a>` : ""}${can ? `<button class="btn sm primary" type="button" data-bd="edit">Edit</button>` : ""}</div>
  </div></div>`;
  const old = document.getElementById("bdShade"), oldDlg = old && old.querySelector(".bdDlg"), top = keep && oldDlg ? oldDlg.scrollTop : 0;
  if(old) old.remove();
  document.body.insertAdjacentHTML("beforeend", html);
  const shade = document.getElementById("bdShade");
  if(top){ const dlg = shade.querySelector(".bdDlg"); if(dlg) dlg.scrollTop = top; }
  shade.addEventListener("click", (e) => {
    if(e.target === shade){ closeDetail(); return; }
    const b = e.target.closest("[data-bd]"); if(!b) return;
    if(b.dataset.bd === "close") closeDetail();
    else if(b.dataset.bd === "edit") openEditor(c);
    else if(b.dataset.bd === "hprev") setHero(c, S.heroI - 1);
    else if(b.dataset.bd === "hnext") setHero(c, S.heroI + 1);
    else if(b.dataset.bd === "hthumb"){ setHero(c, +b.dataset.i || 0); const dl = shade.querySelector(".bdDlg"); if(dl) dl.scrollTo({ top: 0, behavior: "smooth" }); }
    else if(b.dataset.bd === "hcover") makeDisplayPhoto(c, c.photos[S.heroI]);
    else if(b.dataset.bd === "fav") toggleFav(c);
    else if(b.dataset.bd === "delete") deleteCard(c);
  });
  shade.addEventListener("change", (e) => {
    if(e.target.dataset && e.target.dataset.bd === "status") quickStatus(c, e.target.value);
    else if(e.target.dataset && e.target.dataset.bd === "alsoadd") alsoAdd(c, e.target.value, e.target);
    else if(e.target.dataset && e.target.dataset.bd === "moveto") moveOption(c, e.target.value, e.target);
  });
  shade.addEventListener("error", onImgError, true);
  const hd = document.getElementById("bdHero"); let x0 = null;
  if(hd){
    hd.addEventListener("touchstart", (ev) => { x0 = ev.touches[0].clientX; }, { passive: true });
    hd.addEventListener("touchend", (ev) => { if(x0 == null) return; const dx = ev.changedTouches[0].clientX - x0; x0 = null; if(Math.abs(dx) > 50) setHero(c, S.heroI + (dx < 0 ? 1 : -1)); }, { passive: true });
  }
  document.removeEventListener("keydown", detailKeys, true);
  document.addEventListener("keydown", detailKeys, true);
  const qs = shade.querySelector("[data-bd=status]"); if(qs) qs.value = c.raw.status;
  if(!keep){ const x = shade.querySelector("[data-bd=close]"); if(x) x.focus(); }
}

/* ---------- editing: writes to the Sheet ---------- */
function canWrite(p){ const h = H(); return !!(p && h && h.canEdit && h.canEdit(p) && h.ripPost); }
function statusOptions(list, cur){
  const all = cur && list.indexOf(cur) < 0 ? list.concat([cur]) : list;
  return all.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
function setData(fn){
  const rec = S.data[S.fileId]; if(!rec || !rec.d) return;
  S.data[S.fileId] = Object.assign({}, rec, { state: "ok", d: fn(rec.d), at: Date.now() });
}
async function post(body, fileId){
  const res = await H().ripPost(Object.assign({ action: "boardsave", fileId: fileId || S.fileId }, body));
  if(res && res.ok === false){
    const old = res.error === "Unknown change." && /^(g|move$)/.test(String(body.op || ""));   // a Google script from before v44
    const e = new Error(old ? "Camp's Google script needs updating before the Board can do that." : (res.error || "The Sheet didn't accept that change.")); e.gone = !!res.gone; throw e;
  }
  return res;
}
// An answer that carries the whole Board (rows moved in the Sheet): show that; otherwise read the Sheet again
function useBoard(res, fileId){
  fileId = fileId || S.fileId;
  if(res && res.board && res.board.ok) S.data[fileId] = { state: "ok", d: res.board, at: Date.now() };
  else load(fileId, true);
}
function afterSheetMoved(){ load(S.fileId, true); }   // rows moved (added / removed): read the true row numbers again
// Copy an option into another role / location: a new option there with the same name, photos, contact, notes, showreels and
// audition tapes. The status starts empty (it's decided per role) and the copies are separate from then on. Writes to the Sheet
// with the same "add" the + Add button uses, so this touches ripple/sync: the Sheet gains a row (the Board re-reads row numbers).
async function alsoAdd(c, group, sel){
  if(!group || S.alsoBusy) return;
  const done = () => { S.alsoBusy = false; if(sel){ sel.disabled = false; sel.value = ""; } };
  const target = current().groups.find((g) => g.name === group);
  if(target && target.cards.some((x) => x.title.toLowerCase() === c.title.toLowerCase())){ H().toast(c.title + " is already in " + group + ".", "err"); done(); return; }
  const fields = {};
  L.fieldsOf(c.kind).forEach((k) => { if(k !== "status" && k !== "photo" && c.raw[k]) fields[k] = c.raw[k]; });
  const pf = L.photoFields(c.photos);
  if(pf.photo) fields.photo = pf.photo;
  if(pf.photos.length) fields.photos = pf.photos;
  S.alsoBusy = true; if(sel) sel.disabled = true;
  try{
    const res = await post({ kind: c.kind, op: "add", group, fields });
    setData((dd) => L.withCandidate(dd, c.kind, res.candidate));
    if(res.inserted) afterSheetMoved();
    H().toast("Added to " + group + ".", "ok");
    if(S.pid) render(S.pid);
  }catch(err){
    H().toast("Couldn't add: " + ((err && err.message) || err), "err");
    if(err && err.gone) afterSheetMoved();
  }
  done();
  if(S.open && findCard(S.open) && !S.edit) showDetail(S.open, true);
}
// The status dropdown in the detail view: one field, saved at once
async function quickStatus(c, status){
  status = String(status || "");
  if(status === c.raw.status) return;
  try{
    const res = await post({ kind: c.kind, op: "set", rowKey: c.key, fields: { status }, base: { status: c.raw.status } });
    if(res.conflict){ H().toast("Changed in the Sheet meanwhile: showing that version.", "err"); setData((d) => L.withCandidate(d, c.kind, res.candidate)); }
    else setData((d) => L.withCandidate(d, c.kind, res.candidate));
  }catch(err){ H().toast("Couldn't save: " + ((err && err.message) || err), "err"); if(err && err.gone) afterSheetMoved(); }
  if(S.pid) render(S.pid);
  if(S.open) showDetail(S.open, true);
}
// Favorite shows at once; the Sheet catches up behind it (and it flips back if the save fails)
const favSeq = {};
async function toggleFav(c){
  const want = !c.fav, seq = (favSeq[c.key] = (favSeq[c.key] || 0) + 1);
  setData((d) => L.withCandidate(d, c.kind, { key: c.key, fav: want }));
  redrawAfterChange();
  try{
    const res = await post({ kind: c.kind, op: "set", rowKey: c.key, fields: { favorite: want ? "1" : "" } });
    if(favSeq[c.key] !== seq) return;                     // a newer click is on its way
    setData((d) => L.withCandidate(d, c.kind, res.candidate));
  }catch(err){
    if(favSeq[c.key] !== seq) return;
    setData((d) => L.withCandidate(d, c.kind, { key: c.key, fav: !want }));
    H().toast("Couldn't save the favorite: " + ((err && err.message) || err), "err");
    if(err && err.gone) afterSheetMoved();
  }
  redrawAfterChange();
}
function redrawAfterChange(){
  if(S.pid) render(S.pid);
  if(S.open && !S.edit && findCard(S.open)) showDetail(S.open, true);
}
// Drag a card onto another and they swap places; the order is written to the Sheet
async function moveCard(c, to, silent){
  const g = current().groups.find((x) => x.name === c.group); if(!g) return;
  const keys = to && to.swap ? L.swap(g.cards.map((x) => x.key), c.key, to.swap) : L.reorder(g.cards.map((x) => x.key), c.key, to);
  if(keys.join("|") === g.cards.map((x) => x.key).join("|")) return;
  const before = S.data[S.fileId] && S.data[S.fileId].d;
  setData((d) => L.withOrder(d, c.kind, keys));
  if(S.pid) render(S.pid);
  if(S.open && !silent && findCard(S.open)) showDetail(S.open, true);
  try{ await post({ kind: c.kind, op: "order", keys }); }
  catch(err){
    H().toast("Couldn't save the order: " + ((err && err.message) || err), "err");
    if(before) setData(() => before);
    if(S.pid) render(S.pid);
  }
}
// Move a whole role / location up or down the page; the order is kept in the Sheet (Board Details) so the team sees it too
async function moveGroupTo(name, dir){
  const kind = S.tab, names = current().groups.filter((g) => !g.gone).map((g) => g.name), next = L.moveGroup(names, name, dir);
  if(next.join("|") === names.join("|")) return;
  const before = S.data[S.fileId] && S.data[S.fileId].d;
  setData((d) => L.withGroupOrder(d, kind, next));
  if(S.pid) render(S.pid);
  const b = document.querySelector(`[data-gmv="${CSS.escape(name)}"][data-dir="${dir}"]`); if(b && !b.disabled) b.focus();
  try{ await post({ kind, op: "gorder", groups: next }); }
  catch(err){
    H().toast("Couldn't save the order: " + ((err && err.message) || err), "err");
    if(before) setData(() => before);
    if(S.pid) render(S.pid);
  }
}
async function deleteCard(c){
  if(!(await H().confirm("Delete " + c.title + "?", "It's removed from the Sheet too. This can't be undone from here.", "Delete", true))) return;
  try{
    const res = await post({ kind: c.kind, op: "clear", rowKey: c.key });
    setData((dd) => L.withoutCandidate(dd, c.kind, c.key, !!res.removedRow));
    if(res.removedRow) afterSheetMoved();
    H().toast("Deleted.", "ok");
    closeDetail(true);
  }catch(err){ H().toast("Couldn't delete: " + ((err && err.message) || err), "err"); if(err && err.gone) afterSheetMoved(); }
  if(S.pid) render(S.pid);
}
/* ---------- roles and locations that aren't in the script: add your own, rename, keep, move, remove ---------- */
// Bring a role / location into view (after it is added or renamed, or when another tab points at it)
function show(kind, name){
  S.tab = kind === "loc" ? "loc" : "cast"; lsSet(KEY, S.tab);
  S.q = ""; S.status[S.tab] = "All"; S.closed[S.tab + "|" + name] = false;
  S.reveal = { kind: S.tab, name: String(name || "") };
  const q = document.getElementById("bdQ"); if(q) q.value = "";
  if(S.pid) render(S.pid);
}
function openGroupForm(rename){
  S.gform = { kind: S.tab, rename: rename || "", name: rename || "", brief: "", busy: false, err: "" };
  if(!document.getElementById("bdShade")) lastFocus = document.activeElement;
  showGroupForm();
}
function closeGroupForm(){
  const f = S.gform; if(!f || f.busy) return;
  S.gform = null;
  const el = document.getElementById("bdShade"); if(el) el.remove();
  if(lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
}
function showGroupForm(){
  const f = S.gform; if(!f) return;
  const noun = L.KINDS[f.kind].noun, cast = f.kind === "cast", dis = f.busy ? " disabled" : "";
  const html = `<div class="bdShade" id="bdShade"><div class="bdDlg add ${f.kind}" role="dialog" aria-modal="true" aria-label="${f.rename ? "Rename " + esc(f.rename) : "Add a " + noun}">
    <div class="bdDBody"><div class="bdDHead"><h2>${f.rename ? "Rename " + esc(f.rename) : "Add a " + noun}</h2><button class="iconBtn" type="button" data-gf="cancel" aria-label="Close" title="Close (Esc)">${ICON.close}</button></div>
    <form class="bdForm" id="bdGForm" novalidate>
      <label>Name<input class="bdCaps" data-gf="name" value="${esc(f.name)}" maxlength="${L.MAX_NAME}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${cast ? "Radio host" : "The old shed"}"${dis}></label>
      ${f.rename ? "" : `<label>Brief (optional)<textarea data-gf="brief" placeholder="${cast ? "Who is this character? Age, look, what they need from the actor." : "What the place needs: look, feel, access, constraints."}"${dis}>${esc(f.brief)}</textarea></label>`}
      ${f.err ? `<div class="bdErr" role="alert">${esc(f.err)}</div>` : ""}
      <div class="bdDFoot"><span class="sp"></span><button class="btn sm" type="button" data-gf="cancel"${dis}>Cancel</button><button class="btn sm primary" type="submit"${dis}>${f.busy ? `<span class="spin"></span>` : ""}${f.rename ? "Rename" : "Add"}</button></div>
      <div class="bdKeys">${f.rename ? "Its options, brief and place on the page come with it." : "For a " + (cast ? "part" : "place") + " that isn’t in the script. It’s saved in the Sheet, and updating the Sheets won’t remove it."} Names are kept in capitals, like the script’s.</div>
    </form></div></div></div>`;
  const old = document.getElementById("bdShade"); if(old) old.remove();
  document.body.insertAdjacentHTML("beforeend", html);
  const shade = document.getElementById("bdShade"), form = shade.querySelector("#bdGForm");
  form.addEventListener("input", (ev) => { const n = ev.target.dataset && ev.target.dataset.gf; if(n === "name" || n === "brief") f[n] = ev.target.value; });
  form.addEventListener("submit", (ev) => { ev.preventDefault(); saveGroupForm(); });
  shade.addEventListener("click", (ev) => { if(ev.target === shade || ev.target.closest("[data-gf=cancel]")) closeGroupForm(); });
  shade.addEventListener("keydown", (ev) => {
    if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); closeGroupForm(); }
    else if(ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)){ ev.preventDefault(); saveGroupForm(); }
  });
  const first = form.querySelector("[data-gf=name]"); if(first && !f.busy){ first.focus(); if(f.rename && !f.err) first.select(); }
}
async function saveGroupForm(){
  const f = S.gform; if(!f || f.busy) return;
  const bad = L.checkGroupName((S.data[S.fileId] || {}).d, f.kind, f.name, f.rename);
  if(bad){ f.err = bad; showGroupForm(); return; }
  f.busy = true; f.err = ""; showGroupForm();
  try{
    const res = await post(f.rename ? { kind: f.kind, op: "gmove", group: f.rename, to: f.name, create: true } : { kind: f.kind, op: "gadd", name: f.name, brief: f.brief.trim() });
    if(S.gform !== f) return;
    useBoard(res);
    const name = f.rename ? res.to : res.group;
    S.gform = null; const el = document.getElementById("bdShade"); if(el) el.remove();
    H().toast(f.rename ? "Renamed to " + name + "." : name + " added. Updating the Sheets won’t remove it.", "ok");
    show(f.kind, name);
  }catch(err){
    if(S.gform !== f) return;
    f.busy = false; f.err = (err && err.message) || String(err);
    if(err && err.gone) afterSheetMoved();
    showGroupForm();
  }
}
// Keep, move or remove a whole role / location: one request, answered with the Board as it now is
async function groupAct(kind, name, body, done){
  if(S.gbusy) return;
  S.gbusy = kind + "|" + name;
  if(S.pid) render(S.pid);
  try{
    const res = await post(Object.assign({ kind }, body));
    useBoard(res);
    H().toast(done(res), "ok");
  }catch(err){
    H().toast(((err && err.message) || String(err)), "err", 9000);
    if(err && err.gone) afterSheetMoved();
  }
  S.gbusy = "";
  if(S.pid) render(S.pid);
}
function findGroup(name){ return current().groups.find((g) => g.name === name) || null; }
function keepGroup(name){
  const kind = S.tab, g = findGroup(name); if(!g) return;
  groupAct(kind, name, { op: "gkeep", group: name }, () => name + " stays on the Board.");
}
async function removeGroup(name){
  const kind = S.tab, g = findGroup(name); if(!g || S.gbusy) return;
  const n = g.cards.length, what = kind === "cast" ? "actor" : "place";
  const text = n ? (n === 1 ? "The " + what + " under it is" : "The " + n + " " + what + "s under it are") + " removed from the Sheet too. This can’t be undone from here." : "Nothing is saved under it. It’s removed from the Sheet too.";
  if(!(await H().confirm("Remove " + name + "?", text, "Remove", true))) return;
  groupAct(kind, name, { op: "gremove", group: name, expect: n }, () => name + " removed.");
}
async function moveGroupAll(name, to, sel){
  const kind = S.tab, g = findGroup(name);
  if(sel) sel.value = "";
  if(!g || !to || S.gbusy) return;
  const n = g.cards.length, what = kind === "cast" ? "actor" : "place";
  if(!(await H().confirm("Move " + (n === 1 ? "this " + what : "these " + n + " " + what + "s") + " to " + to + "?", "Everything saved with " + (n === 1 ? "it" : "them") + " comes along. " + name + " then leaves the Board.", "Move", false))) return;
  S.reveal = { kind, name: to };
  groupAct(kind, name, { op: "gmove", group: name, to }, (res) => "Moved " + (res.moved === 1 ? "1 " + what : res.moved + " " + what + "s") + " to " + to + ".");
}
// The detail view's "Move to another role…": this one option, with everything in it
async function moveOption(c, to, sel){
  if(!to || S.moveBusy) return;
  S.moveBusy = true; if(sel) sel.disabled = true;
  try{
    const res = await post({ kind: c.kind, op: "move", rowKey: c.key, to });
    useBoard(res);
    H().toast("Moved to " + to + ".", "ok");
    S.moveBusy = false;
    if(S.pid) render(S.pid);
    const id = S.fileId + "|" + res.key;
    if(findCard(id)) showDetail(id, true); else closeDetail();
    return;
  }catch(err){
    H().toast("Couldn’t move: " + ((err && err.message) || err), "err", 9000);
    if(err && err.gone) afterSheetMoved();
  }
  S.moveBusy = false;
  if(sel){ sel.disabled = false; sel.value = ""; }
}
// For other parts of the hub (the Ideas tab turns a note into a role or a location). Resolves with { name } as stored;
// rejects with an Error whose message can be shown to a person as it is.
async function addGroup(pid, o){
  const hub = H(), p = hub && hub.project(pid);
  if(!p) throw new Error("That project isn’t open.");
  if(!canWrite(p)) throw new Error("You can look at this project, but not change it.");
  const fileId = fileFor(pid, p), kind = o && o.kind === "loc" ? "loc" : "cast";
  if(!fileId) throw new Error("Add a script to this project first.");
  const cur = await hub.ripGet({ action: "boarddata", fileId });
  if(cur && cur.ok === false && (cur.reason === "none" || cur.reason === "missing" || cur.reason === "trashed")) throw new Error("Create the production docs for this script first: the Board keeps its roles and locations in that Sheet.");
  if(!cur || cur.ok === false) throw new Error((cur && cur.error) || "Couldn’t read the casting and locations sheet.");
  if(!cur.groupOps) throw new Error("Camp’s Google script needs updating before roles and locations can be added to the Board.");
  if(kind === "cast" ? cur.hasCast === false : cur.hasLocations === false) throw new Error("Update the production docs first: the Sheet has no " + (kind === "cast" ? "Casting" : "Locations") + " Shortlist tab.");
  const bad = L.checkGroupName(cur, kind, o && o.name);
  if(bad) throw new Error(bad);
  const res = await post({ kind, op: "gadd", name: o.name, brief: String((o && o.brief) || "").trim() }, fileId);
  useBoard(res, fileId);
  const pane = document.getElementById("boardPane");
  if(S.pid === pid && pane && !pane.classList.contains("hidden")) render(pid);
  return { name: res.group };
}

/* ---------- the photo area of the detail view: the cover, and every other photo cycled in the same place ---------- */
function heroBody(c, i){
  const n = c.photos.length, u = c.photos[i], src = u ? L.viewSrc(u, true) : "", can = canWrite(S.hubP);
  if(!n) return esc(initial(c));
  const img = src ? `<img class="hero" referrerpolicy="no-referrer" src="${esc(src)}" alt="${esc(c.title)}">` : `<div class="bdHint">This link can't be shown here. <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Open it</a></div>`;
  const nav = n > 1 ? `<button class="bdHN l" type="button" data-bd="hprev" aria-label="Previous photo">‹</button><button class="bdHN r" type="button" data-bd="hnext" aria-label="Next photo">›</button>` : "";
  const bar = `<div class="bdHBar">${n > 1 ? `<span>${i + 1} / ${n}</span>` : ""}${i === 0 ? (n > 1 ? `<span>Cover photo</span>` : "") : (can ? `<button type="button" data-bd="hcover">Set as cover</button>` : "")}${src ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}</div>`;
  return esc(initial(c)) + img + nav + bar;
}
function setHero(c, i){
  const n = c.photos.length; if(!n) return;
  S.heroI = ((i % n) + n) % n;
  const h = document.getElementById("bdHero"); if(h) h.innerHTML = heroBody(c, S.heroI);
  document.querySelectorAll("#bdShade .bdGalI").forEach((b) => b.classList.toggle("on", +b.dataset.i === S.heroI));
}
// Choose which photo is the card's display photo
async function makeDisplayPhoto(c, url){
  const list = L.makeDisplay(c.photos, url), pf = L.photoFields(list);
  try{
    const res = await post({ kind: c.kind, op: "set", rowKey: c.key, fields: { photo: pf.photo, photos: pf.photos }, base: { photo: c.raw.photo, photos: L.photoFields(c.photos).photos.join("\n") } });
    if(res.conflict) H().toast("Changed in the Sheet meanwhile: showing that version.", "err");
    setData((d) => L.withCandidate(d, c.kind, res.candidate));
  }catch(err){ H().toast("Couldn't save: " + ((err && err.message) || err), "err"); }
  if(S.pid) render(S.pid);
  S.heroI = 0;
  if(S.open && findCard(S.open)) showDetail(S.open, true);
}
async function saveBrief(group){
  const ta = document.getElementById("bdBriefTa"); if(!ta) return;
  const text = ta.value.trim(), kind = S.tab;
  S.briefEdit = ""; S.briefDraft = null;
  setData((d) => L.withBrief(d, kind, group, text));
  if(S.pid) render(S.pid);
  try{ await post({ kind, op: "brief", group, text }); }
  catch(err){ H().toast("Couldn't save the brief: " + ((err && err.message) || err), "err"); afterSheetMoved(); }
}
function openEditor(c, groupName){
  const kind = S.tab;
  const base = c ? Object.assign({}, c.raw) : {};
  L.fieldsOf(kind).forEach((f) => { if(!(f in base)) base[f] = ""; });
  // A new option starts as "Considering" (it can be changed before saving)
  const startVals = c ? {} : { status: L.startStatus(L.statusList((S.data[S.fileId] || {}).d, kind)) };
  // tags and websites are kept inside the notes: the editor shows them separately and joins them back when saving
  const pn = L.parseNotes(base.notes); startVals.notes = pn.rest;
  S.edit = { kind, id: c ? c.id : "", key: c ? c.key : "", group: c ? c.group : groupName, base, vals: Object.assign({}, base, startVals), busy: false, err: "", conflict: null,
    photos: c ? c.photos.slice() : [], basePhotos: c ? c.photos.slice() : [], uploading: 0, linkDraft: "",
    tags: pn.tags.slice(), tagDraft: "",
    lists: ["showreel", "audition", "phone", "email"].reduce((o, f) => { const l = L.linesOf(base[f]); o[f] = l.length ? l : [""]; return o; }, { website: pn.sites.length ? pn.sites.slice() : [""] }) };
  if(!document.getElementById("bdShade")) lastFocus = document.activeElement;
  showEditor();
}
function dirty(){ const e = S.edit; return !!e && (!L.samePhotos(e.photos, e.basePhotos) || L.fieldsOf(e.kind).some((f) => f !== "photo" && String(e.vals[f] || "").trim() !== String(e.base[f] || "").trim())); }
async function cancelEdit(){
  const e = S.edit; if(!e || e.busy) return;
  if(dirty() && !(await H().confirm("Discard your changes?", "What you typed here hasn't been saved to the Sheet.", "Discard", true))) return;
  const id = e.id; S.edit = null;
  if(id && findCard(id)) showDetail(id, true); else closeDetail();
}
function showEditor(){
  const e = S.edit; if(!e) return;
  const kind = e.kind, isAdd = !e.key, f1 = L.fieldsOf(kind)[0], d = (S.data[S.fileId] || {}).d;
  const statuses = L.statusList(d, kind), v = e.vals;
  const inp = (name, label, extra) => `<label>${label}<input data-f="${name}" value="${esc(v[name] || "")}" autocomplete="off" ${extra || ""}></label>`;
  const conf = e.conflict ? `<div class="bdConf"><b>Changed in the Sheet since you opened this</b>${e.conflict.fields.map((f) => `${esc(f)}: now “${esc(e.conflict.candidate[f])}”`).join(" · ")}<div><button class="btn sm" type="button" data-be="mine">Keep my version</button><button class="btn sm" type="button" data-be="theirs">Use the Sheet's version</button></div></div>` : "";
  const html = `<div class="bdShade" id="bdShade"><div class="bdDlg add ${kind}" role="dialog" aria-modal="true" aria-label="${isAdd ? "Add an option" : "Edit option"}">
    <div class="bdDBody"><div class="bdDHead"><h2>${isAdd ? "Add " + (kind === "cast" ? "an actor" : "a place") + " to " + esc(e.group) : "Edit " + esc(e.base[f1] || e.group)}</h2><button class="iconBtn" type="button" data-be="cancel" aria-label="Close" title="Close (Esc)">${ICON.close}</button></div>
    <form class="bdForm" id="bdForm" novalidate>
      ${inp(f1, kind === "cast" ? "Actor name" : "Address", `placeholder="${kind === "cast" ? "Who is it?" : "Street, suburb"}"`)}
      <label>Status<select data-f="status"><option value="">No status</option>${statusOptions(statuses, e.base.status)}</select></label>
      ${multiBlock(e, "phone", "Phone numbers", "Add a number", "tel")}${multiBlock(e, "email", "Emails", "Add an email", "email")}
      ${kind === "cast" ? multiBlock(e, "showreel", "Showreels", "YouTube, Vimeo, Loom, Drive…") + multiBlock(e, "audition", "Audition tapes", "Self-tape or audition link") : ""}
      ${multiBlock(e, "website", "Websites", "https://…")}
      ${photosBlock(e)}
      ${tagsBlock(e)}
      <label>Notes<textarea data-f="notes" placeholder="Links to a reel, IMDb or listing become buttons">${esc(v.notes || "")}</textarea></label>
      ${conf}${e.err ? `<div class="bdErr" role="alert">${esc(e.err)}</div>` : ""}
      <div class="bdDFoot">${isAdd ? "" : `<button class="btn sm danger" type="button" data-be="remove"${e.busy ? " disabled" : ""}>Remove</button>`}<span class="sp"></span><button class="btn sm" type="button" data-be="cancel"${e.busy ? " disabled" : ""}>Cancel</button><button class="btn sm primary" type="submit"${e.busy || e.uploading ? " disabled" : ""}>${e.busy ? `<span class="spin"></span>` : ""}${isAdd ? "Add" : "Save"}</button></div>
      <div class="bdKeys">Saved straight to the Sheet · Ctrl+Enter to save</div>
    </form></div></div></div>`;
  const old = document.getElementById("bdShade"); if(old) old.remove();
  document.body.insertAdjacentHTML("beforeend", html);
  const shade = document.getElementById("bdShade"), form = shade.querySelector("#bdForm");
  form.querySelector("[data-f=status]").value = v.status || "";
  form.addEventListener("input", (ev) => { const n = ev.target.dataset && ev.target.dataset.f; if(n) e.vals[n] = ev.target.value; if(ev.target.dataset && "pl" in ev.target.dataset) e.linkDraft = ev.target.value;
    if(ev.target.dataset && "tagin" in ev.target.dataset) e.tagDraft = ev.target.value;
    const ml = ev.target.dataset && ev.target.dataset.ml;
    if(ml){ const i = +ev.target.dataset.i, had = !!e.lists[ml][i]; e.lists[ml][i] = ev.target.value; syncList(e, ml); if(had !== !!ev.target.value && i === e.lists[ml].length - 1) refreshMulti(ev.target); } });
  form.addEventListener("keydown", (ev) => {
    if(ev.key !== "Enter" || ev.ctrlKey || ev.metaKey || !ev.target.dataset) return;
    if("tagin" in ev.target.dataset){ ev.preventDefault(); ev.stopPropagation(); const t = ev.target.value; e.tagDraft = ""; if(L.tagSlug(t)){ if(!e.tags.some((x) => L.tagSlug(x) === L.tagSlug(t))) toggleTag(e, t); showEditor(); const n = document.querySelector("#bdForm [data-tagin]"); if(n) n.focus(); } return; }
    if("pl" in ev.target.dataset){ ev.preventDefault(); ev.stopPropagation(); addLinkFromInput(); }
    else if(ev.target.dataset.ml){ ev.preventDefault(); ev.stopPropagation(); addListRow(ev.target.dataset.ml); }
  });
  const drop = shade.querySelector("#bdDrop"), file = shade.querySelector("#bdFile");
  const hasFiles = (ev) => ev.dataTransfer && Array.from(ev.dataTransfer.types || []).indexOf("Files") >= 0;
  shade.addEventListener("dragover", (ev) => { if(hasFiles(ev)){ ev.preventDefault(); if(drop) drop.classList.toggle("over", !!ev.target.closest("#bdDrop")); } });
  shade.addEventListener("dragleave", (ev) => { if(drop && !shade.contains(ev.relatedTarget)) drop.classList.remove("over"); });
  shade.addEventListener("drop", (ev) => { if(!hasFiles(ev)) return; ev.preventDefault(); if(drop) drop.classList.remove("over"); addFiles(ev.dataTransfer.files); });
  if(file) file.addEventListener("change", () => { const fl = Array.from(file.files || []); file.value = ""; addFiles(fl); });
  form.addEventListener("change", (ev) => { const n = ev.target.dataset && ev.target.dataset.f; if(n) e.vals[n] = ev.target.value; });
  form.addEventListener("submit", (ev) => { ev.preventDefault(); saveEdit(false); });
  shade.addEventListener("click", (ev) => {
    if(ev.target === shade){ cancelEdit(); return; }
    const b = ev.target.closest("[data-be]"); if(!b) return;
    const k = b.dataset.be;
    if(k === "cancel") cancelEdit();
    else if(k === "remove") removeOption();
    else if(k === "mine") saveEdit(true);
    else if(k === "theirs") useSheetVersion();
    else if(k === "pick"){ const f = shade.querySelector("#bdFile"); if(f) f.click(); }
    else if(k === "addlink") addLinkFromInput();
    else if(k === "rmphoto"){ e.photos = L.removePhoto(e.photos, b.dataset.u); syncPhotoVal(e); showEditor(); }
    else if(k === "tag"){ toggleTag(e, b.dataset.t); showEditor(); }
    else if(k === "mladd") addListRow(b.dataset.f);
    else if(k === "mlrm"){ const f = b.dataset.f; e.lists[f].splice(+b.dataset.i, 1); if(!e.lists[f].length) e.lists[f] = [""]; syncList(e, f); showEditor(); }
    else if(k === "mkmain"){ e.photos = L.makeDisplay(e.photos, b.dataset.u); syncPhotoVal(e); showEditor(); }
  });
  document.removeEventListener("keydown", detailKeys, true);
  document.addEventListener("keydown", detailKeys, true);
  const first = form.querySelector(e.err ? "[data-f]" : "[data-f=" + f1 + "]"); if(first && !e.conflict) first.focus();
}
/* ---------- several links in one field (showreels, audition tapes) ---------- */
function multiBlock(e, f, label, ph, mode){
  const rows = e.lists[f];
  return `<div class="bdMulti"><div class="bdPhLabel">${label}</div>${rows.map((v, i) => `<div class="bdLinkAdd"><input data-ml="${f}" data-i="${i}" value="${esc(v)}" inputmode="${mode || "url"}" autocomplete="off" placeholder="${esc(ph)}" aria-label="${esc(label)} ${i + 1}">${rows.length > 1 || v ? `<button type="button" data-be="mlrm" data-f="${f}" data-i="${i}" aria-label="Remove this one" title="Remove">✕</button>` : ""}</div>`).join("")}${rows.length < 10 && rows[rows.length - 1] ? `<button class="bdMore" type="button" data-be="mladd" data-f="${f}">+ Add another</button>` : ""}</div>`;
}
/* ---------- tags (Agent, Freelance…): chips to switch on, plus your own ---------- */
function tagsBlock(e){
  const preset = (L.TAG_PRESETS[e.kind] || []).slice(), custom = e.tags.filter((t) => !preset.some((p) => L.tagSlug(p) === L.tagSlug(t)));
  const chip = (t) => `<button type="button" class="bdTagBtn${e.tags.some((x) => L.tagSlug(x) === L.tagSlug(t)) ? " on" : ""}" data-be="tag" data-t="${esc(t)}" aria-pressed="${e.tags.some((x) => L.tagSlug(x) === L.tagSlug(t))}">${esc(t)}</button>`;
  return `<div class="bdMulti"><div class="bdPhLabel">Tags</div><div class="bdTagPick">${preset.concat(custom).map(chip).join("")}<input class="bdTagIn" data-tagin value="${esc(e.tagDraft || "")}" maxlength="25" placeholder="+ your own" autocomplete="off" aria-label="Add your own tag"></div></div>`;
}
function toggleTag(e, t){
  const slug = L.tagSlug(t); if(!slug) return;
  const i = e.tags.findIndex((x) => L.tagSlug(x) === slug);
  if(i >= 0) e.tags.splice(i, 1); else if(e.tags.length < L.MAX_TAGS) e.tags.push(L.tagLabel(slug)); else e.err = "That's the most tags one option can have.";
}
function addListRow(f){
  const e = S.edit; if(!e) return;
  const l = e.lists[f]; if(l.length >= 10) return;
  if(l[l.length - 1].trim()) l.push("");
  showEditor();
  const inp = document.querySelector(`#bdForm [data-ml="${f}"][data-i="${l.length - 1}"]`); if(inp) inp.focus();
}
// show / hide the "+ Add another" and ✕ buttons as the last box is filled or emptied, without redrawing (the cursor stays put)
function refreshMulti(input){
  const e = S.edit; if(!e) return;
  const f = input.dataset.ml, pos = input.selectionStart;
  showEditor();
  const again = document.querySelector(`#bdForm [data-ml="${f}"][data-i="${input.dataset.i}"]`);
  if(again){ again.focus(); try{ again.setSelectionRange(pos, pos); }catch(_e){} }
}
function syncList(e, f){ e.vals[f] = e.lists[f].map((x) => x.trim()).filter(Boolean).join("\n"); }

/* ---------- photos in the editor: upload, drag in, paste a link, choose the display photo ---------- */
function photosBlock(e){
  const tiles = e.photos.map((u, i) => {
    const src = L.viewSrc(u, false);
    return `<div class="bdThumb${i === 0 ? " main" : ""}" title="${i === 0 ? "Cover photo (shown on the card)" : ""}">${src ? `<img referrerpolicy="no-referrer" src="${esc(src)}" alt="">` : esc(L.hostOf(u) || "link")}${i === 0 ? `<span class="cv">Cover</span>` : `<button class="mk" type="button" data-be="mkmain" data-u="${esc(u)}" title="Use this as the cover photo" aria-label="Use this as the cover photo">Set cover</button>`}<button class="rm" type="button" data-be="rmphoto" data-u="${esc(u)}" title="Remove this photo" aria-label="Remove this photo">✕</button></div>`;
  }).join("") + Array.from({ length: e.uploading || 0 }, () => `<div class="bdThumb up"><span class="spin"></span></div>`).join("");
  const full = e.photos.length + (e.uploading || 0) >= L.MAX_PHOTOS;
  return `<div class="bdPhotos"><div class="bdPhLabel">Photos <span>· the cover is the one shown on the card</span></div>
    ${tiles ? `<div class="bdThumbs">${tiles}</div>` : ""}
    ${full ? "" : `<div class="bdDrop" id="bdDrop">Drop photos here or <button type="button" data-be="pick">choose from your device</button><input type="file" id="bdFile" accept="image/*" multiple hidden></div>
    <div class="bdLinkAdd"><input data-pl value="${esc(e.linkDraft || "")}" inputmode="url" placeholder="…or paste a photo link" autocomplete="off" aria-label="Photo link"><button type="button" data-be="addlink">Add</button></div>`}</div>`;
}
function syncPhotoVal(e){ const f = L.photoFields(e.photos); e.vals.photo = f.photo; }
function addLinkFromInput(){
  const e = S.edit, inp = e && document.querySelector("#bdForm [data-pl]"); if(!e || !inp) return;
  const raw = inp.value.trim(); if(!raw) return;
  if(!L.safeUrl(raw)){ e.err = "That doesn't look like a web link."; e.linkDraft = raw; showEditor(); return; }
  e.photos = L.addPhotos(e.photos, [raw]); e.linkDraft = ""; e.err = ""; syncPhotoVal(e); showEditor();
}
// Shrink a photo before it goes up (a phone photo can be 10MB); returns a JPEG data address
function shrink(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      try{
        const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL("image/jpeg", 0.85));
      }catch(err){ reject(err); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
    img.src = url;
  });
}
function readRaw(file){ return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error("unreadable")); r.readAsDataURL(file); }); }
async function addFiles(files){
  const e = S.edit; if(!e) return;
  const list = Array.from(files || []);
  for(const f of list){
    if(!L.imageOk(f.type, f.size)){ H().toast("“" + f.name + "” isn't a photo I can use.", "err"); continue; }
    if(e.photos.length + (e.uploading || 0) >= L.MAX_PHOTOS){ H().toast("That's the most photos one option can hold (" + L.MAX_PHOTOS + ").", "err"); break; }
    e.uploading = (e.uploading || 0) + 1; showEditor();
    try{
      let dataUrl;
      try{ dataUrl = await shrink(f); }
      catch(_e){ if(f.size < 6 * 1024 * 1024 && /^image\/(jpeg|png|webp|gif)$/i.test(f.type)) dataUrl = await readRaw(f); else throw new Error("couldn't read that picture (HEIC? try JPEG)"); }
      const res = await H().ripPost({ action: "boardphoto", fileId: S.fileId, dataUrl, name: f.name });
      if(!res || res.ok === false) throw new Error((res && res.error) || "upload failed");
      if(S.edit !== e) return;                 // the form was closed meanwhile; the file stays in Drive
      e.photos = L.addPhotos(e.photos, [res.url]);
      if(res.shared === false) H().toast("The photo is in Drive, but Drive wouldn't let anyone view it by link. Share it as “Anyone with the link” to see it here.", "err", 9000);
    }catch(err){ H().toast("“" + f.name + "”: " + ((err && err.message) || err), "err"); }
    if(S.edit !== e) return;
    e.uploading = Math.max(0, (e.uploading || 0) - 1); syncPhotoVal(e); showEditor();
  }
}
function useSheetVersion(){
  const e = S.edit; if(!e || !e.conflict) return;
  const cand = e.conflict.candidate;
  setData((d) => L.withCandidate(d, e.kind, cand));
  const id = e.id; S.edit = null;
  if(S.pid) render(S.pid);
  if(id && findCard(id)) showDetail(id, true); else closeDetail();
}
async function saveEdit(force){
  const e = S.edit; if(!e || e.busy) return;
  const d = (S.data[S.fileId] || {}).d, isAdd = !e.key;
  if(e.uploading) return;
  const photosChanged = !L.samePhotos(e.photos, e.basePhotos), pf = L.photoFields(e.photos);
  if(photosChanged) e.vals.photo = pf.photo; else e.vals.photo = e.base.photo;   // an unchanged photo is never rewritten
  // a tag typed but not yet added still counts
  if(L.tagSlug(e.tagDraft) && !e.tags.some((x) => L.tagSlug(x) === L.tagSlug(e.tagDraft))) toggleTag(e, e.tagDraft);
  e.tagDraft = "";
  const sites = (e.lists.website || []).map((x) => x.trim()).filter(Boolean);
  if(sites.some((x) => !L.safeUrl(x))){ e.err = "Each website needs to be a web link."; showEditor(); return; }
  const typedNotes = e.vals.notes;
  e.vals.notes = L.joinNotes(typedNotes, e.tags, sites.map(L.safeUrl));
  const bad = L.checkEdit(e.kind, e.vals, L.statusList(d, e.kind), isAdd);
  if(bad){ e.vals.notes = typedNotes; e.err = bad; showEditor(); return; }
  let body;
  if(isAdd){
    const fields = L.tidyValues(e.kind, e.vals); Object.keys(fields).forEach((k) => { if(!fields[k]) delete fields[k]; });
    if(pf.photos.length) fields.photos = pf.photos;
    body = { kind: e.kind, op: "add", group: e.group, fields };
  }else{
    const fields = L.changes(e.kind, e.base, e.vals);
    const base = {};
    if(photosChanged){ fields.photo = pf.photo; fields.photos = pf.photos; base.photo = e.base.photo; base.photos = L.photoFields(e.basePhotos).photos.join("\n"); }
    else delete fields.photo;
    if(!Object.keys(fields).length){ const id = e.id; S.edit = null; showDetail(id, true); return; }
    Object.keys(fields).forEach((k) => { if(!(k in base)) base[k] = e.base[k]; });
    body = { kind: e.kind, op: "set", rowKey: e.key, fields, base, force: !!force };
  }
  e.vals.notes = typedNotes;   // the box keeps showing just the typed notes; tags and websites have their own controls
  e.busy = true; e.err = ""; showEditor();
  try{
    const res = await post(body);
    if(res.conflict){ e.busy = false; e.conflict = res; showEditor(); return; }
    setData((dd) => L.withCandidate(dd, e.kind, res.candidate));
    const id = S.fileId + "|" + res.candidate.key;
    S.edit = null;
    if(res.inserted) afterSheetMoved();
    H().toast(isAdd ? "Added to the Sheet." : "Saved to the Sheet.", "ok");
    if(S.pid) render(S.pid);
    if(findCard(id)) showDetail(id, true); else closeDetail();
  }catch(err){
    e.busy = false; e.err = (err && err.message) || String(err);
    if(err && err.gone) afterSheetMoved();
    showEditor();
  }
}
async function removeOption(){
  const e = S.edit; if(!e || e.busy || !e.key) return;
  if(!(await H().confirm("Remove this option?", "It's emptied in the Sheet too. This can't be undone from here.", "Remove", true))) return;
  e.busy = true; showEditor();
  try{
    const res = await post({ kind: e.kind, op: "clear", rowKey: e.key });
    setData((dd) => L.withoutCandidate(dd, e.kind, e.key, !!res.removedRow));
    S.edit = null;
    if(res.removedRow) afterSheetMoved();
    H().toast("Removed from the Sheet.", "ok");
    closeDetail(true);
    if(S.pid) render(S.pid);
  }catch(err){
    e.busy = false; e.err = (err && err.message) || String(err);
    if(err && err.gone) afterSheetMoved();
    showEditor();
  }
}

/* ---------- interaction ---------- */
function onImgError(e){
  const img = e.target; if(!img || img.tagName !== "IMG") return;
  if(img.classList.contains("gal")){ const b = img.closest("button"); if(b) b.remove(); return; }
  if(img.classList.contains("hero")){ const d = document.createElement("div"); d.className = "bdHint"; d.textContent = "The photo didn't load. If it's on Drive, set sharing to “Anyone with the link”."; img.replaceWith(d); return; }
  if(!img.dataset.card) return;
  S.bad[img.dataset.card] = true; img.remove();
  if(S.open === img.dataset.card) showDetail(S.open, true);
}
function wire(box, pid, p){
  box.onclick = (e) => {
    const t = e.target;
    const bt = t.closest("[data-bt]");
    if(bt){ S.tab = bt.dataset.bt === "loc" ? "loc" : "cast"; lsSet(KEY, S.tab); render(pid); return; }
    const bs = t.closest("[data-bs]");
    if(bs){ S.status[S.tab] = bs.dataset.bs; drawTools(); drawBody(p); return; }
    const ba = t.closest("[data-ba]");
    if(ba){
      const k = ba.dataset.ba;
      if(k === "refresh") load(S.fileId, true);
      else if(k === "clear"){ S.q = ""; S.status[S.tab] = "All"; const q = box.querySelector("#bdQ"); if(q) q.value = ""; drawTools(); drawBody(p); }
      else if(k === "create") H().createDocs(ba);
      else if(k === "newgroup") openGroupForm("");
      return;
    }
    const gk = t.closest("[data-gkeep]");
    if(gk){ if(!gk.disabled) keepGroup(gk.dataset.gkeep); return; }
    const gr = t.closest("[data-gremove]");
    if(gr){ if(!gr.disabled) removeGroup(gr.dataset.gremove); return; }
    const gn = t.closest("[data-grename]");
    if(gn){ openGroupForm(gn.dataset.grename); return; }
    const gm = t.closest("[data-gmv]");
    if(gm){ if(!gm.disabled) moveGroupTo(gm.dataset.gmv, Number(gm.dataset.dir)); return; }
    const bg = t.closest("[data-bg]");
    if(bg){ const k = bg.dataset.bg; S.closed[k] = !S.closed[k]; drawBody(p); return; }
    const fv = t.closest("[data-fav]");
    if(fv){ const c = findCard(fv.dataset.fav); if(c) toggleFav(c); return; }
    const br = t.closest("[data-brief]");
    if(br){ S.briefEdit = S.tab + "|" + br.dataset.brief; S.briefDraft = null; drawBody(p); const ta = document.getElementById("bdBriefTa"); if(ta){ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } return; }
    const bs2 = t.closest("[data-brsave]");
    if(bs2){ saveBrief(bs2.dataset.brsave); return; }
    if(t.closest("[data-brcancel]")){ S.briefEdit = ""; S.briefDraft = null; drawBody(p); return; }
    const ad = t.closest("[data-badd]");
    if(ad){ openEditor(null, ad.dataset.badd); return; }
    const card = t.closest(".bdCard");
    if(card && !t.closest("a,button")) showDetail(card.dataset.id);
  };
  box.onkeydown = (e) => {
    const card = e.target.closest && e.target.closest(".bdCard");
    if(card && e.target === card && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); showDetail(card.dataset.id); }
  };
  // drag a card onto another in the same list to reorder
  box.ondragstart = (e) => {
    const card = e.target.closest && e.target.closest(".bdCard[draggable=true]"); if(!card) return;
    S.drag = { key: card.dataset.key, group: card.dataset.group };
    card.classList.add("dragging");
    try{ e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", card.dataset.key); }catch(_e){}
  };
  box.ondragover = (e) => {
    const card = e.target.closest && e.target.closest(".bdCard"); if(!card || !S.drag) return;
    if(card.dataset.group !== S.drag.group || card.dataset.key === S.drag.key || card.closest(".bdFav")) return;
    e.preventDefault(); box.querySelectorAll(".bdCard.over").forEach((x) => { if(x !== card) x.classList.remove("over"); }); card.classList.add("over");
  };
  box.ondragend = () => { S.drag = null; box.querySelectorAll(".dragging,.over").forEach((x) => x.classList.remove("dragging", "over")); };
  box.ondrop = (e) => {
    const card = e.target.closest && e.target.closest(".bdCard"), d = S.drag; S.drag = null;
    box.querySelectorAll(".dragging,.over").forEach((x) => x.classList.remove("dragging", "over"));
    if(!card || !d || card.dataset.group !== d.group || card.closest(".bdFav")) return;
    e.preventDefault();
    const moving = current().groups.reduce((a, g) => a || g.cards.find((c) => c.key === d.key), null);
    if(moving && card.dataset.key !== d.key) moveCard(moving, { swap: card.dataset.key }, true);
  };
  box.onchange = (e) => {
    if(e.target.id === "bdScript"){ S.script[pid] = e.target.value; render(pid); return; }
    if(e.target.dataset && e.target.dataset.gmoveall != null){ moveGroupAll(e.target.dataset.gmoveall, e.target.value, e.target); return; }
    const ct = e.target.dataset && e.target.dataset.ctype;
    if(ct != null && e.target.value && window.CampProdPanel){
      window.CampProdPanel.setCastType(pid, ct, e.target.value, undefined, S.fileId);
      H().toast(ct + ": " + e.target.value, "ok", 1600);
      drawBody(p);
    }
  };
  const q = box.querySelector("#bdQ");
  if(q) q.oninput = () => { S.q = q.value; drawBody(p); };
  box.addEventListener("error", onImgError, true);
}
// Coming back to the hub after editing the Sheet: pick up the changes
document.addEventListener("visibilitychange", () => {
  if(document.visibilityState !== "visible" || !S.pid || !S.fileId) return;
  const box = document.getElementById("boardPane"); if(!box || box.classList.contains("hidden")) return;
  const rec = S.data[S.fileId]; if(rec && rec.state === "ok" && Date.now() - rec.at > 20000) load(S.fileId, true);
});
// Keep the Board close to the Sheet while it's on screen and nobody is typing
setInterval(() => {
  if(document.visibilityState !== "visible" || !S.pid || !S.fileId || S.edit || S.gform || S.gbusy) return;
  const box = document.getElementById("boardPane"); if(!box || box.classList.contains("hidden")) return;
  const rec = S.data[S.fileId]; if(rec && rec.state === "ok" && Date.now() - rec.at > 45000) load(S.fileId, true);
}, 15000);
window.CampBoard = Object.assign(window.CampBoard || {}, { render, reload: () => S.fileId && load(S.fileId, true), addGroup, canAddGroup: true, show });
})();
