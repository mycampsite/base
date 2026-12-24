/* bdcats.js — Breakdown › Categories: the box where a project's breakdown categories are renamed, recoloured, reordered, hidden,
   and where you add your own. Opened by bdpanel.js, which hands over how to read and save them.
   What is stored and what each field means is at the top of elements.js (setCats). Every change is saved on its own straight away,
   shared with the team, and can be put back from this same box. Nothing here ever touches a tag. */
(function(){
"use strict";
const E = window.CampElements;
if(!E) return;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
const css = `
.box.bcBox{ width:min(660px,100%); max-height:calc(100dvh - 32px); display:flex; flex-direction:column; padding:18px 0 0; }
.bcBox > h2, .bcBox > p, .bcBox > .bcAdd, .bcBox > .err{ margin-left:20px !important; margin-right:20px !important; }
.bcAdd{ display:flex; gap:8px; margin-bottom:4px; }
.bcAdd input{ flex:1; min-width:0; }
.bcBox input[type=text], .bcBox input[type=number], .bcBox select{ box-sizing:border-box; height:34px; width:auto; padding:0 9px; border-radius:8px; border:1px solid rgba(255,255,255,.16); background:#111; color:inherit; font:inherit; font-size:13px; margin:0; }
.bcBox .err{ min-height:16px; margin-top:2px !important; margin-bottom:4px; font-size:12.5px; }
.bcList{ flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:0 14px 8px; border-top:1px solid rgba(255,255,255,.1); }
.bcRow{ border-bottom:1px solid rgba(255,255,255,.07); border-left:3px solid var(--cc); margin:4px 0; border-radius:4px; }
.bcRow.off .bcMain > :not(.bcActs){ opacity:.5; }
.bcRow.drop{ box-shadow:0 -2px 0 #7fb6ff; } .bcRow.dragging{ opacity:.4; }
.bcMain{ display:flex; align-items:center; gap:8px; padding:5px 6px; }
.bcGrip{ cursor:grab; color:rgba(255,255,255,.35); font-size:14px; line-height:1; padding:6px 2px; user-select:none; }
.bcSw{ width:30px !important; height:30px !important; padding:2px !important; border-radius:8px; border:1px solid rgba(255,255,255,.16); background:#111; cursor:pointer; flex:none; }
.bcMain .bcName{ flex:1 1 120px; min-width:0; background:transparent !important; border-color:transparent !important; font-weight:600 !important; }
.bcMain .bcName:hover{ border-color:rgba(255,255,255,.16) !important; } .bcMain .bcName:focus{ background:#111 !important; border-color:#7fb6ff !important; }
.bcN{ font-size:11.5px; color:rgba(255,255,255,.5); white-space:nowrap; font-variant-numeric:tabular-nums; }
.bcActs{ display:flex; gap:4px; align-items:center; }
.bcActs button, .bcGone button{ height:30px; padding:0 9px; border-radius:7px; border:1px solid rgba(255,255,255,.14); background:rgba(255,255,255,.05); color:inherit; font:inherit; font-size:12px; cursor:pointer; white-space:nowrap; }
.bcActs button:hover:not(:disabled), .bcGone button:hover{ background:rgba(255,255,255,.12); }
.bcActs button:disabled{ opacity:.3; cursor:default; }
.bcActs .mv{ width:28px; padding:0; }
.bcMore{ padding:6px 12px 12px 44px; display:flex; flex-direction:column; gap:9px; font-size:13px; }
.bcMore label{ display:flex; align-items:center; gap:8px; margin:0; font-size:13px; color:inherit; }
.bcMore input[type=checkbox]{ width:16px; height:16px; margin:0; accent-color:#ececf0; flex:none; }
.bcCost{ display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.bcCost input{ width:92px !important; }
.bcMore small, .bcGone small{ color:rgba(255,255,255,.55); font-size:12px; line-height:1.45; }
.bcMore .rm{ align-self:flex-start; border:0; background:none; color:#ff8b83; font:inherit; font-size:12.5px; padding:4px 0; cursor:pointer; }
.bcGone{ padding:12px 6px 4px; font-size:13px; } .bcGone b{ display:block; margin-bottom:2px; }
.bcGone div{ display:flex; align-items:center; gap:8px; padding:4px 0; } .bcGone i{ width:9px; height:9px; border-radius:50%; background:var(--cc); }
.bcGone div span{ flex:1; }
.bcFoot{ display:flex; align-items:center; gap:8px; padding:12px 20px 16px; border-top:1px solid rgba(255,255,255,.1); }
@media (max-width:640px){
  .bcGrip{ display:none; } .bcMain{ flex-wrap:wrap; } .bcMain .bcName{ flex-basis:calc(100% - 110px); }
  .bcActs{ flex:1 1 100%; } .bcActs button{ height:36px; flex:1; } .bcActs .mv{ flex:0 0 44px; }
  .bcBox input[type=text], .bcBox input[type=number], .bcBox select{ font-size:16px; } .bcMore{ padding-left:12px; }
}`;
const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

function open(X){
  const was = document.getElementById("bdCats"); if(was) was.remove();
  const prev = document.activeElement, shade = document.createElement("div"); shade.className = "shade"; shade.id = "bdCats";
  let openId = "", drag = "", err = "", shown = "";
  const list = () => E.catList(X.raw());
  const top = () => { const all = document.querySelectorAll(".shade"); return all[all.length - 1] === shade; };   // no question is open over this box
  const close = () => { clearInterval(tick); shade.remove(); document.removeEventListener("keydown", onKey, true); try{ if(prev && document.contains(prev)) prev.focus(); }catch(_e){} };
  const onKey = (e) => { if(e.key === "Escape" && top()){ e.preventDefault(); e.stopPropagation(); close(); } };
  const plural = (n) => n ? n + (n === 1 ? " element" : " elements") : "";
  const more = (c) => {
    const b = c.budget, sel = (f, l, v) => `<select data-f="${f}" aria-label="${f === "bs" ? "Budget area" : "How it's counted"}">${l.map((x) => `<option value="${x[0]}"${x[0] === v ? " selected" : ""}>${esc(x[1])}</option>`).join("")}</select>`;
    return `<div class="bcMore"><label><input type="checkbox" data-f="nb"${b ? " checked" : ""}> Give it a line in the budget</label>
      ${b ? `<div class="bcCost">$<input type="number" data-f="br" min="0" step="1" value="${b.rate || ""}" placeholder="0" aria-label="Rate">${sel("bp", E.BUDGET_PER, b.per)}under${sel("bs", E.BUDGET_AREAS, b.sec)}</div>
      <small>${b.rate ? "Counts from the next Sync." : "At $0 the line shows on the budget but adds nothing."} If you type over the rate or quantity in the budget Sheet, yours is kept.</small>` : ""}
      <label><input type="checkbox" data-f="nd"${c.needs ? " checked" : ""}> Show in the day needs on schedules and call sheets</label>
      <button type="button" class="rm" data-b="remove">Remove this category…</button></div>`;
  };
  const draw = () => {
    const raw = X.raw(), all = E.catList(raw), live = all.filter((c) => !c.removed), gone = all.filter((c) => c.removed), n = X.counts(), old = shade.querySelector(".bcList"), y = old ? old.scrollTop : 0;
    const f = shade.contains(document.activeElement) ? document.activeElement : null, fr = f && f.closest("[data-id]"), fk = f && (f.dataset.f || f.dataset.b), add = (shade.querySelector("#bcNew") || {}).value || "";
    shown = JSON.stringify(raw);
    shade.innerHTML = `<div class="box bcBox" role="dialog" aria-modal="true" aria-label="Breakdown categories"><h2>Breakdown categories</h2>
      <p>For this project, shared with everyone on it. Changes save as you make them. Hiding or removing a category keeps its tags.</p>
      <form class="bcAdd"><input type="text" id="bcNew" maxlength="32" placeholder="New category, like Drones or Permits" autocomplete="off" value="${esc(add)}" aria-label="New category"><button class="btn primary" type="submit">Add</button></form>
      <div class="err" role="alert">${esc(err)}</div>
      <div class="bcList">${live.map((c, i) => `<div class="bcRow${c.hidden ? " off" : ""}" data-id="${c.id}" style="--cc:${c.color}"><div class="bcMain">
          <span class="bcGrip" draggable="true" title="Drag to reorder" aria-hidden="true">⠿</span>
          <input type="color" class="bcSw" data-f="c" value="${c.color}" aria-label="Colour of ${esc(c.label)}" title="Colour">
          <input type="text" class="bcName" data-f="l" maxlength="32" value="${esc(c.label)}" aria-label="Name of ${esc(c.label)}">
          <span class="bcN">${c.hidden ? "Hidden" + (n[c.id] ? " · " + n[c.id] : "") : plural(n[c.id])}</span>
          <span class="bcActs">${c.own ? `<button type="button" data-b="more" aria-expanded="${openId === c.id}">Settings</button>` : c.changed ? `<button type="button" data-b="reset" title="Back to Camp's own name and colour">Reset</button>` : ""}
            ${c.id === "cast" ? "" : `<button type="button" data-b="hide" aria-label="${c.hidden ? "Show" : "Hide"} ${esc(c.label)}">${c.hidden ? "Show" : "Hide"}</button>`}
            <button type="button" class="mv" data-b="up" aria-label="Move ${esc(c.label)} up"${i ? "" : " disabled"}>↑</button><button type="button" class="mv" data-b="down" aria-label="Move ${esc(c.label)} down"${i < live.length - 1 ? "" : " disabled"}>↓</button></span></div>
          ${c.own && openId === c.id ? more(c) : ""}</div>`).join("")}
        ${gone.length ? `<div class="bcGone"><b>Removed</b><small>Their tags are kept. Put one back and they return with it.</small>${gone.map((c) => `<div data-id="${c.id}" style="--cc:${c.color}"><i></i><span>${esc(c.label)}</span><button type="button" data-b="back">Put back</button></div>`).join("")}</div>` : ""}
      </div>
      <div class="bcFoot">${live.some((c) => c.moved) ? `<button type="button" class="btn sm" data-b="order">Camp's own order</button>` : ""}<span style="flex:1"></span><button type="button" class="btn primary" data-b="close">Done</button></div></div>`;
    const l = shade.querySelector(".bcList"); l.scrollTop = y;
    if(f){ const r = fr && l.querySelector(`[data-id="${fr.dataset.id}"]`), to = f.id === "bcNew" ? shade.querySelector("#bcNew") : r && fk ? r.querySelector(`[data-f="${fk}"], [data-b="${fk}"]`) : null; if(to && !to.disabled) to.focus(); else if(r){ const b = r.querySelector(".bcActs button:not(:disabled)"); if(b) b.focus(); } }
  };
  const save = (paths) => { err = ""; const p = X.write(paths); draw(); return p.then((ok) => { if(document.contains(shade)) draw(); return ok; }); };
  const set = (id, f, v) => save({ ["names/" + id + "/" + f]: v });
  const orders = (o) => { const out = {}; Object.keys(o).forEach((k) => { out["names/" + k + "/o"] = o[k]; }); if(Object.keys(out).length) return save(out); };

  shade.addEventListener("submit", (e) => {
    e.preventDefault(); const i = shade.querySelector("#bcNew"), r = E.newCat(X.raw(), i.value);
    if(r.err){ err = r.err; draw(); if(r.same){ const row = shade.querySelector(`[data-id="${r.same.id}"]`); if(row) row.scrollIntoView({ block: "center" }); } return; }
    i.value = ""; openId = r.id;
    save({ ["names/" + r.id]: r.v }).then((ok) => { if(!ok) return; X.added(r.id); const row = shade.querySelector(`[data-id="${r.id}"]`); if(row) row.scrollIntoView({ block: "nearest" }); });
  });
  shade.addEventListener("change", (e) => {
    const f = e.target.dataset.f, row = e.target.closest("[data-id]"); if(!f || !row) return;
    const id = row.dataset.id, c = list().find((x) => x.id === id), v = e.target.value; if(!c) return;
    if(f === "l"){
      const l = v.replace(/\s+/g, " ").trim(), same = l && list().find((x) => x.id !== id && x.label.toLowerCase() === l.toLowerCase());
      if(same || (!l && c.own)){ err = same ? "There's already a category called " + same.label + (same.removed ? " under Removed." : same.hidden ? ", hidden." : ".") : "A category needs a name."; e.target.value = c.label; draw(); return; }
      set(id, "l", l || null); return;   // one of Camp's own with nothing typed goes back to Camp's name
    }
    if(f === "nb" || f === "nd") set(id, f, e.target.checked ? null : 1);
    else if(f === "br") set(id, f, Number(v) > 0 ? Math.min(1e6, Number(v)) : null);
    else set(id, f, v);
  });
  shade.addEventListener("click", (e) => {
    if(e.target === shade){ close(); return; }
    const b = e.target.closest("[data-b]"); if(!b) return;
    const k = b.dataset.b, row = b.closest("[data-id]"), id = row && row.dataset.id, live = list().filter((c) => !c.removed), at = live.findIndex((c) => c.id === id), c = list().find((x) => x.id === id);
    if(k === "close") close();
    else if(k === "more"){ openId = openId === id ? "" : id; draw(); }
    else if(k === "reset") save({ ["names/" + id + "/l"]: null, ["names/" + id + "/c"]: null });
    else if(k === "hide") set(id, "h", c.hidden ? null : 1);
    else if(k === "up" && at > 0) orders(E.moveCat(X.raw(), id, live[at - 1].id));
    else if(k === "down" && at >= 0 && at < live.length - 1) orders(E.moveCat(X.raw(), id, at + 2 < live.length ? live[at + 2].id : ""));
    else if(k === "back") set(id, "x", null);
    else if(k === "order"){ const o = {}; let last = 230; live.forEach((x) => { o[x.id] = x.own ? (last += 10) : null; }); orders(o); }
    else if(k === "remove") X.confirm("Remove “" + c.label + "”?", "It goes from the breakdown, the script, schedules and call sheets for everyone. " + (c.budget ? "Its budget line goes at the next Sync, with anything typed on that line. " : "") + "Its tags are kept, and Put back brings them all back.", "Remove", true).then((ok) => { if(ok) set(id, "x", 1); });
  });
  // Dragging a row by its handle (the arrows do the same on a phone or keyboard)
  const clear = () => shade.querySelectorAll(".drop, .dragging").forEach((x) => x.classList.remove("drop", "dragging"));
  shade.addEventListener("dragstart", (e) => { const g = e.target.closest && e.target.closest(".bcGrip"); if(!g) return; const r = g.closest(".bcRow"); drag = r.dataset.id; e.dataTransfer.effectAllowed = "move"; try{ e.dataTransfer.setData("text/plain", drag); e.dataTransfer.setDragImage(r, 10, 10); }catch(_e){} setTimeout(() => r.classList.add("dragging"), 0); });
  shade.addEventListener("dragover", (e) => { if(!drag) return; const r = e.target.closest && e.target.closest(".bcRow"); if(!r) return; e.preventDefault(); if(!r.classList.contains("drop")){ shade.querySelectorAll(".drop").forEach((x) => x.classList.remove("drop")); r.classList.add("drop"); } });
  shade.addEventListener("drop", (e) => { const r = e.target.closest && e.target.closest(".bcRow"), id = drag; drag = ""; clear(); if(!r || !id) return; e.preventDefault(); if(r.dataset.id !== id) orders(E.moveCat(X.raw(), id, r.dataset.id)); });
  shade.addEventListener("dragend", () => { drag = ""; clear(); });
  // A teammate's change shows here too, unless you're in the middle of typing or dragging
  const tick = setInterval(() => { if(!document.contains(shade)){ clearInterval(tick); return; } const a = document.activeElement; if(drag || (a && shade.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName))) return; if(JSON.stringify(X.raw()) !== shown) draw(); }, 1000);
  document.addEventListener("keydown", onKey, true);
  draw(); document.body.appendChild(shade);
  const first = shade.querySelector(X.fresh ? "#bcNew" : "[data-b=close]"); if(first) setTimeout(() => { if(!shade.contains(document.activeElement)) first.focus(); }, 30);
}
window.CampBdCats = { open };
})();
