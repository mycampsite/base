/* budgetadd.js — "Add to budget": crew, cost lines and new areas for the open budget Sheet.
   The budget itself is made by the main script (Code.gs v43 or later): this form only collects what to add and sends it with a
   normal budget update (budgetAdd), so everything typed in the Sheet is kept the same way as in a Sync.
   - "budgetinfo" lists the areas in the Sheet and the roles to pick from. An older script doesn't know it: the form then says so and sends nothing.
   - Every item has its own id, so trying again after a timeout never adds it twice.
   - What's on the list is remembered until it's saved, also when the form is closed. */
(function (root) {
"use strict";
const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const KINDS = { crew: "Crew", line: "Cost", area: "New area" };

// "" is allowed (the budget fills it in, or leaves it empty); "$1,200" and "1200" are the same amount. null = not a number
function amount(v) {
  const t = clean(v).replace(/^\$\s*/, "").replace(/,(?=\d{3}\b)/g, "");
  if (!t) return "";
  return /^\d+(\.\d+)?$/.test(t) && Number(t) <= 1e8 ? Number(t) : null;
}
// One filled-in form as an item for the list: { item } or { error, field }
function itemOf(kind, v, id, queued) {
  const bad = (field, error) => ({ field, error });
  if (kind === "crew") {
    const role = clean(v.role), days = amount(v.days), rate = amount(v.rate);
    if (!role) return bad("role", "What's their role?");
    if (days === null) return bad("days", "Days needs to be a number.");
    if (rate === null) return bad("rate", "The day rate needs to be a number.");
    return { item: { kind, id, role: role.slice(0, 80), dept: clean(v.dept), days, rate } };
  }
  if (kind === "area") {
    const name = clean(v.name);
    if (!name) return bad("name", "Give the area a name.");
    if ((queued || []).some((x) => x.kind === "area" && x.name.toLowerCase() === name.toLowerCase())) return bad("name", "That area is already on the list.");
    return { item: { kind, id, name: name.slice(0, 80), group: v.group || "Production" } };
  }
  const desc = clean(v.desc), qty = amount(v.qty), rate = amount(v.rate), where = String(v.where || "");
  if (!desc) return bad("desc", "What is it for?");
  if (!where) return bad("where", "Pick an area.");
  if (qty === null) return bad("qty", "The quantity needs to be a number.");
  if (rate === null) return bad("rate", "The price needs to be a number.");
  const item = { kind: "line", id, desc: desc.slice(0, 200), qty: qty === "" && rate !== "" ? 1 : qty, unit: clean(v.unit).slice(0, 40), rate, notes: clean(v.notes).slice(0, 400) };
  if (/^new:/.test(where)) item.area = where.slice(4); else item.sec = where;
  return { item };
}
// The list as the script wants it
function payload(list) {
  const out = { areas: [], lines: [], crew: [] };
  list.forEach((x) => { const o = Object.assign({}, x); delete o.kind; (x.kind === "crew" ? out.crew : x.kind === "area" ? out.areas : out.lines).push(o); });
  return out;
}
// Taking an area off the list takes the lines meant for it too
function without(list, id) { return list.filter((x) => x.id !== id && x.area !== id); }
const money = (n) => "$" + Number(n).toLocaleString("en-AU", { maximumFractionDigits: 2 });
function describe(x, areas, list) {
  if (x.kind === "crew") return [x.role, [x.dept, x.days === "" ? "days from the schedule" : x.days + (x.days === 1 ? " day" : " days"), x.rate === "" ? "standard rate" : money(x.rate) + " a day"].filter(Boolean).join(" · ")];
  if (x.kind === "area") return [x.name, "New area in " + x.group];
  const a = x.area ? (list.find((y) => y.id === x.area) || {}).name : (areas.find((y) => y.code === x.sec) || {}).name;
  return [x.desc, [a, x.rate === "" ? "no price yet" : x.qty + (x.unit ? " " + x.unit : "") + " × " + money(x.rate)].filter(Boolean).join(" · ")];
}

const api = { amount, itemOf, payload, without, describe };
if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

/* ---------------- browser ---------------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const drafts = {};   // budget Sheet id -> items not saved yet
const newId = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
const css = `
.baBox{ width:min(540px,100%); max-height:100%; overflow:auto; }
.baTabs{ display:flex; gap:4px; padding:3px; margin-top:12px; border-radius:10px; background:rgba(255,255,255,.06); }
.baTabs button{ flex:1; height:34px; border:0; border-radius:7px; background:none; color:rgba(255,255,255,.7); font:600 13px Inter, system-ui, sans-serif; cursor:pointer; }
.baTabs button[aria-selected=true]{ background:#ececf0; color:#111; }
.baRow{ display:grid; grid-template-columns:1fr 1fr; gap:0 12px; } .baRow.three{ grid-template-columns:1fr 1fr 1fr; }
.baBox .fld input{ width:100%; box-sizing:border-box; height:38px; padding:0 10px; border-radius:9px; border:1px solid var(--uiBorder, #333); background:rgba(255,255,255,.04); color:var(--uiText, #eee); font:13px Inter, system-ui, sans-serif; }
.baHelp{ margin:10px 0 0; font-size:12px; line-height:1.45; color:rgba(255,255,255,.62); }
.baList{ list-style:none; margin:14px 0 0; padding:0; border:1px solid var(--uiBorder, #333); border-radius:10px; }
.baList li{ display:flex; gap:10px; align-items:center; padding:8px 6px 8px 12px; border-top:1px solid var(--uiBorder, #333); } .baList li:first-child{ border-top:0; }
.baList div{ flex:1; min-width:0; } .baList b{ display:block; font-size:13.5px; overflow-wrap:anywhere; } .baList small{ color:rgba(255,255,255,.62); font-size:12px; }
.baList button{ flex:0 0 auto; width:36px; height:36px; border:0; border-radius:8px; background:none; color:rgba(255,255,255,.7); font-size:15px; cursor:pointer; } .baList button:hover{ background:rgba(255,255,255,.08); }
.baBusy{ display:flex; gap:8px; align-items:center; margin-top:12px; font-size:13px; }
@media (max-width:760px){ .baBox .fld input, .baBox select{ font-size:16px; } .baTabs button{ height:40px; } .baList button{ width:44px; height:44px; } }`;
let styled = false;

// o: { sheetId, scriptIds, get(params), save(fileId, budgetAdd), done(result) }
async function open(o) {
  if (document.querySelector(".baBox")) return;
  if (!styled) { styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }
  const prev = document.activeElement, shade = document.createElement("div");
  shade.className = "shade";
  shade.innerHTML = `<div class="box baBox" role="dialog" aria-modal="true" aria-label="Add to budget" tabindex="-1"><h2>Add to budget</h2><div data-body><div class="baBusy"><span class="spin"></span>Reading the budget…</div></div></div>`;
  document.body.appendChild(shade);
  const box = shade.querySelector(".baBox"), body = shade.querySelector("[data-body]");
  let busy = false, kind = "crew", vals = {}, info = null, fileId = "";
  const list = () => drafts[o.sheetId] || [];
  const close = () => { if (busy) return; shade.remove(); try { prev && prev.focus && prev.focus({ preventScroll: true }); } catch (_e) {} };
  shade.addEventListener("mousedown", (e) => { if (e.target === shade) close(); });
  shade.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  box.focus();
  const stop = (title, text) => {
    body.innerHTML = `<p class="baHelp" role="alert"><b>${esc(title)}</b><br>${esc(text)}</p><div class="acts2"><button type="button" class="btn primary" data-no>Close</button></div>`;
    body.querySelector("[data-no]").onclick = close; body.querySelector("[data-no]").focus();
  };
  try {
    for (const id of o.scriptIds) {
      const r = await o.get({ action: "budgetinfo", fileId: id });
      if (!r || r.ok === false) {
        if (/unknown action/i.test(String(r && r.error))) return stop("This needs the new budget script", "Paste the new Code.gs (version 43) into Apps Script and deploy a new version. Nothing in your budget was changed.");
        throw new Error((r && r.error) || "Couldn't read the budget.");
      }
      if (r.exists && r.spreadsheetId === o.sheetId) { info = r; fileId = id; break; }
    }
  } catch (err) { return stop("Couldn't read the budget", (err && err.message) || String(err)); }
  if (!info) return stop("Camp can't add to this Sheet", "It isn't the budget Camp made for a script in this project. You can still edit it in Google Sheets.");

  const val = (n) => esc(vals[n] || "");
  const field = (n, label, extra) => `<label class="fld"><span>${label}</span><input name="${n}" value="${val(n)}" autocomplete="off" ${extra || ""}></label>`;
  const opts = (items, cur) => items.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`).join("");
  const areaOpts = () => {
    const mine = list().filter((x) => x.kind === "area");
    return `<option value="">Choose…</option>` + info.groups.map((g) => {
      const rows = info.areas.filter((a) => a.group === g).map((a) => [a.code, a.name]).concat(mine.filter((a) => a.group === g).map((a) => ["new:" + a.id, a.name + " (new)"]));
      return rows.length ? `<optgroup label="${esc(g)}">${opts(rows, vals.where)}</optgroup>` : "";
    }).join("");
  };
  const formHtml = () => kind === "crew"
    ? field("role", "Role", `list="baRoles" placeholder="Boom operator, or type your own"`) + `<datalist id="baRoles">${info.roles.map((r) => `<option value="${esc(r.role)}">`).join("")}</datalist>
      <label class="fld"><span>Department</span><select name="dept">${opts([["", "Choose for me"]].concat(info.depts.map((d) => [d, d])), vals.dept || "")}</select></label>
      <div class="baRow">${field("days", "Days", `inputmode="decimal" placeholder="From the schedule"`)}${field("rate", "Day rate ($)", `inputmode="decimal" placeholder="Standard rate"`)}</div>
      <p class="baHelp">Leave days or rate empty and Camp fills them in. A role with no standard rate stays at $0 until you type one.</p>`
    : kind === "line"
    ? field("desc", "What is it?", `placeholder="Drone hire"`) + `<label class="fld"><span>Area</span><select name="where">${areaOpts()}</select></label>
      <div class="baRow three">${field("qty", "How many", `inputmode="decimal" placeholder="1"`)}${field("unit", "Unit", `placeholder="days"`)}${field("rate", "Price each ($)", `inputmode="decimal"`)}</div>${field("notes", "Notes (optional)", "")}`
    : field("name", "Area name", `placeholder="Drones"`) + `<label class="fld"><span>Part of the budget</span><select name="group">${opts(info.groups.map((g) => [g, g]), vals.group || "Production")}</select></label>
      <p class="baHelp">The area gets its own total on the Budget and the Top Sheet. Add it to the list, then use Cost to put lines in it.</p>`;
  const read = () => { body.querySelectorAll("[name]").forEach((el) => { vals[el.name] = el.value; }); };
  const filled = () => ["role", "days", "desc", "qty", "unit", "rate", "notes", "name"].some((n) => clean(vals[n]));
  const fail = (text, name) => { const e = body.querySelector("[data-err]"); if (e) e.textContent = text; const el = name && body.querySelector(`[name="${name}"]`); if (el) el.focus(); };
  const draw = (focus) => {
    const L = list();
    body.innerHTML = `<div class="baTabs" role="tablist" aria-label="What to add">${Object.keys(KINDS).map((k) => `<button type="button" role="tab" data-k="${k}" aria-selected="${k === kind}">${KINDS[k]}</button>`).join("")}</div>
      <form novalidate>${formHtml()}<div class="err" data-err role="alert"></div>
      <button type="submit" class="btn">Add to list</button></form>
      ${L.length ? `<ul class="baList" aria-label="Ready to save">${L.map((x) => { const d = describe(x, info.areas, L); return `<li><div><b>${esc(d[0])}</b><small>${esc(d[1])}</small></div><button type="button" data-x="${esc(x.id)}" aria-label="Take ${esc(d[0])} off the list" title="Take off the list">✕</button></li>`; }).join("")}</ul>` : ""}
      <div class="acts2"><button type="button" class="btn" data-no>Close</button><button type="button" class="btn primary" data-save>Save to budget</button></div>`;
    if (focus) { const f = body.querySelector("form input"); if (f) f.focus({ preventScroll: true }); }
    else box.focus({ preventScroll: true });                             // keep the keyboard inside the form (Escape, Tab)
  };
  const push = () => {
    read();
    const r = itemOf(kind, vals, newId(), list());
    if (r.error) { fail(r.error, r.field); return false; }
    drafts[o.sheetId] = list().concat([r.item]);
    const keep = kind === "area" ? { where: "new:" + r.item.id } : { where: vals.where, dept: "" };
    vals = keep; return true;
  };
  body.addEventListener("submit", (e) => { e.preventDefault(); if (busy || !push()) return; if (kind === "area") kind = "line"; draw(true); });
  body.addEventListener("change", (e) => {
    if (e.target.name !== "role") return;
    const r = info.roles.find((x) => x.role.toLowerCase() === clean(e.target.value).toLowerCase()), d = body.querySelector("[name=dept]");
    if (r && d && !d.value && info.depts.indexOf(r.dept) >= 0) d.value = r.dept;
  });
  body.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b || busy) return;
    if (b.dataset.k) { read(); kind = b.dataset.k; draw(true); }
    else if (b.dataset.x) { read(); drafts[o.sheetId] = without(list(), b.dataset.x); draw(); }
    else if ("no" in b.dataset) close();
    else if ("save" in b.dataset) {
      read();
      if (filled() && !push()) return;                                   // what's still in the form goes too
      if (!list().length) return fail("Add something first.");
      const items = list(); busy = true;
      body.innerHTML = `<div class="baBusy" role="status"><span class="spin"></span>Updating the budget. This can take a minute.</div>`;
      try {
        const res = await o.save(fileId, payload(items));
        if (!res || !res.added) throw new Error("The budget script is an older version, so nothing was added.");
        delete drafts[o.sheetId]; busy = false; close(); o.done(res);
      } catch (err) {
        busy = false; draw(); fail(((err && err.message) || String(err)) + " Your list is still here, so you can try again.");
      }
    }
  });
  draw(true);
}
root.CampBudgetAdd = Object.assign({ open }, api);
})(typeof window !== "undefined" ? window : this);
