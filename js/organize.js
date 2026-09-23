/* Delete, insert, reorder and rotate pages, and save any selection or range as
   its own file. The page list is a plan: nothing is built until you save, so
   every edit is instant and the original file is never touched.              */
(() => {
"use strict";

const THUMB_W = 104;
const sources = [];    // { name, bytes, pdf (pdf.js), lib (pdf-lib, loaded on demand) }
let pages = [];        // { id, src (-1 = inserted blank), index, rot, w, h, sel, canvas, canvasRot }
let nextId = 1, anchorIdx = null;

const grid = $("orgGrid");

/* ---------------------------- loading ---------------------------- */

async function addSource(file){
  const bytes = await readFile(file);
  const pdf = await openPdf(bytes, file.name);
  sources.push({ name: file.name, bytes, pdf, lib: null });
  const src = sources.length - 1, added = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });   // as displayed, /Rotate applied
    added.push({ id: nextId++, src, index: i, rot: 0, w: v.width, h: v.height, sel: false });
  }
  return added;
}

$("orgFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  if (!acceptFile(f)) return;
  const st = $("orgStatus"); st.classList.remove("err");
  try {
    sources.length = 0; pages = []; anchorIdx = null;
    pages = await addSource(f);
    st.textContent = "";
    refresh();
  } catch (err) { st.textContent = friendly(err, f.name); st.classList.add("err"); refresh(); }
});

$("orgInsertFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  if (!acceptFile(f)) return;
  const st = $("orgStatus"); st.classList.remove("err");
  try {
    const added = await addSource(f);
    const at = insertionPoint();
    pages.forEach(p => { p.sel = false; });
    added.forEach(p => { p.sel = true; });          // show the user what just arrived
    pages.splice(at, 0, ...added);
    st.textContent = "✓ Added " + added.length + " page" + (added.length === 1 ? "" : "s") +
      " from “" + f.name + "”. They're selected, so you can move them.";
    st.className = "note ok";
    refresh();
  } catch (err) { st.textContent = friendly(err, f.name); st.classList.add("err"); }
});

/* ---------------------------- the grid ---------------------------- */

const shown = p => (p.rot % 180 ? { w: p.h, h: p.w } : { w: p.w, h: p.h });

function placeholder(p, text){
  const d = shown(p), div = document.createElement("div");
  div.className = "blank";
  div.style.width = THUMB_W + "px";
  div.style.height = Math.round(THUMB_W * d.h / d.w) + "px";
  div.textContent = text || "";
  return div;
}

function refresh(){
  const has = pages.length > 0, nSel = pages.filter(p => p.sel).length;
  $("orgEmpty").hidden = has;
  $("orgTools").hidden = !has;
  $("orgCount").textContent = has
    ? pages.length + " page" + (pages.length === 1 ? "" : "s") + (nSel ? " · " + nSel + " selected" : "")
    : "";
  ["orgDelete", "orgRotate", "orgLeft", "orgRight", "orgSaveSel"].forEach(id => { $(id).disabled = !nSel; });

  grid.innerHTML = "";
  pages.forEach((p, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "thumb" + (p.sel ? " sel" : "");
    b.dataset.id = p.id;
    b.setAttribute("aria-pressed", p.sel ? "true" : "false");
    b.setAttribute("aria-label", "Page " + (i + 1) + (p.sel ? ", selected" : ""));
    const holder = document.createElement("div"); holder.className = "img";
    if (p.src < 0) holder.appendChild(placeholder(p, "blank page"));
    else if (p.canvas && p.canvasRot === p.rot) holder.appendChild(p.canvas);
    else holder.appendChild(placeholder(p, "…"));
    const pn = document.createElement("div"); pn.className = "pn"; pn.textContent = i + 1;
    const tag = document.createElement("div"); tag.className = "tag";
    tag.textContent = p.src < 0 ? "inserted" : (sources.length > 1 ? sources[p.src].name : "");
    b.append(holder, pn, tag);
    b.addEventListener("click", ev => select(i, ev.shiftKey));
    grid.appendChild(b);
  });
  pump();
}

// Thumbnails are drawn one at a time in the background, so a 300-page file is
// usable immediately rather than after every page has rendered.
let pumping = false;
async function pump(){
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const p = pages.find(q => q.src >= 0 && (!q.canvas || q.canvasRot !== q.rot));
      if (!p) break;
      const rot = p.rot;
      try {
        const page = await sources[p.src].pdf.getPage(p.index + 1);
        const r = (page.rotate + rot) % 360;
        const v = page.getViewport({ scale: 1, rotation: r });
        const out = await rasterize(page, THUMB_W * (window.devicePixelRatio || 1) / v.width, { rotation: r });
        out.canvas.style.width = THUMB_W + "px";
        p.canvas = out.canvas;
      } catch (_) { p.canvas = placeholder(p, "can't preview"); }
      p.canvasRot = rot;
      const el = grid.querySelector('[data-id="' + p.id + '"] .img');
      if (el && p.canvasRot === p.rot) el.replaceChildren(p.canvas);
    }
  } finally { pumping = false; }
}

function select(i, range){
  if (range && anchorIdx !== null) {
    const [a, b] = anchorIdx < i ? [anchorIdx, i] : [i, anchorIdx];
    for (let k = a; k <= b; k++) pages[k].sel = true;
  } else {
    pages[i].sel = !pages[i].sel;
    anchorIdx = i;
  }
  refresh();
}

// after the last selected page, or at the end
function insertionPoint(){
  let at = pages.length;
  pages.forEach((p, i) => { if (p.sel) at = i + 1; });
  return at;
}

/* ---------------------------- edits ---------------------------- */

$("orgAll").addEventListener("click", () => { const all = pages.every(p => p.sel); pages.forEach(p => { p.sel = !all; }); refresh(); });

$("orgDelete").addEventListener("click", () => {
  const keep = pages.filter(p => !p.sel);
  if (!keep.length) { orgSay("A PDF needs at least one page — leave one unselected.", "warn"); return; }
  const n = pages.length - keep.length;
  pages = keep; anchorIdx = null;
  orgSay("Removed " + n + " page" + (n === 1 ? "" : "s") + ". Nothing is saved until you download.", "ok");
  refresh();
});

$("orgRotate").addEventListener("click", () => { pages.forEach(p => { if (p.sel) p.rot = (p.rot + 90) % 360; }); refresh(); });

$("orgLeft").addEventListener("click", () => {
  for (let i = 1; i < pages.length; i++)
    if (pages[i].sel && !pages[i - 1].sel) [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]];
  anchorIdx = null; refresh();
});
$("orgRight").addEventListener("click", () => {
  for (let i = pages.length - 2; i >= 0; i--)
    if (pages[i].sel && !pages[i + 1].sel) [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]];
  anchorIdx = null; refresh();
});

$("orgBlank").addEventListener("click", () => {
  const at = insertionPoint();
  const ref = pages[at - 1] || pages[at];
  const d = ref ? shown(ref) : { w: 595.28, h: 841.89 };   // same size as its neighbour
  pages.splice(at, 0, { id: nextId++, src: -1, index: -1, rot: 0, w: d.w, h: d.h, sel: false });
  orgSay("Blank page added as page " + (at + 1) + ".", "ok");
  refresh();
});

$("orgInsertBtn").addEventListener("click", () => $("orgInsertFile").click());

/* ---------------------------- building files ---------------------------- */

async function libDoc(s){
  if (!sources[s].lib) sources[s].lib = await loadPdf(sources[s].bytes, sources[s].name);
  return sources[s].lib;
}

async function build(list){
  const out = await PDFDocument.create();
  // one copyPages call per source file, so fonts and images its pages share are copied once
  const bySrc = new Map();
  list.forEach(p => { if (p.src >= 0) { if (!bySrc.has(p.src)) bySrc.set(p.src, []); bySrc.get(p.src).push(p.index); } });
  const copied = new Map();
  for (const [s, idxs] of bySrc) {
    const uniq = Array.from(new Set(idxs));
    const got = await out.copyPages(await libDoc(s), uniq);
    uniq.forEach((ix, k) => copied.set(s + ":" + ix, got[k]));
  }
  for (const p of list) {
    if (p.src < 0) { out.addPage([p.w, p.h]); continue; }
    const pg = copied.get(p.src + ":" + p.index);
    if (p.rot) pg.setRotation(degrees((pg.getRotation().angle + p.rot) % 360));
    out.addPage(pg);
  }
  return out.save({ useObjectStreams: true });
}

const docName = () => (sources[0] ? baseName(sources[0].name) : "document");

function describe(idx){        // [0,1,2,6] -> "1-3, 7"
  const out = [];
  for (let i = 0; i < idx.length; i++) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    out.push(i === j ? String(idx[i] + 1) : (idx[i] + 1) + "-" + (idx[j] + 1));
    i = j;
  }
  return out.join(", ");
}

$("orgSaveRange").addEventListener("click", () => runJob($("orgSaveRange"), $("orgStatus"), async say => {
  if (!pages.length) throw new UserError("Open a PDF first.");
  const idx = parseRanges($("orgRange").value, pages.length);
  say("Building…");
  const bytes = await build(idx.map(i => pages[i]));
  download(bytes, docName() + " - pages " + describe(idx).replace(/, /g, ",") + ".pdf");
  say("Saved " + idx.length + " page" + (idx.length === 1 ? "" : "s") + " (" + describe(idx) + ") as a new PDF.", "ok");
}));

$("orgSaveSel").addEventListener("click", () => runJob($("orgSaveSel"), $("orgStatus"), async say => {
  const idx = pages.map((p, i) => (p.sel ? i : -1)).filter(i => i >= 0);
  say("Building…");
  download(await build(idx.map(i => pages[i])), docName() + " - selected pages.pdf");
  say("Saved the " + idx.length + " selected page" + (idx.length === 1 ? "" : "s") + " (" + describe(idx) + ") as a new PDF.", "ok");
}));

$("orgSplit").addEventListener("click", () => runJob($("orgSplit"), $("orgStatus"), async say => {
  if (!pages.length) throw new UserError("Open a PDF first.");
  const files = [], w = String(pages.length).length;
  for (let i = 0; i < pages.length; i++) {
    say("Page " + (i + 1) + " of " + pages.length + "…");
    files.push({ name: docName() + " - page " + String(i + 1).padStart(w, "0") + ".pdf",
                 bytes: await build([pages[i]]), type: "application/pdf" });
  }
  downloadFiles(files, docName() + " - every page.zip");
  say(pages.length === 1 ? "Saved the page as its own PDF."
                         : "Saved " + pages.length + " separate PDFs, one per page, in a ZIP file.", "ok");
}));

$("orgSaveAll").addEventListener("click", () => runJob($("orgSaveAll"), $("orgStatus"), async say => {
  if (!pages.length) throw new UserError("Open a PDF first.");
  say("Building…");
  const bytes = await build(pages);
  download(bytes, docName() + " - edited.pdf");
  say("Saved all " + pages.length + " pages, " + fmtBytes(bytes.length) + ".", "ok");
}));

function orgSay(t, kind){ const el = $("orgStatus"); el.textContent = t; el.className = "note" + (kind ? " " + kind : ""); }

refresh();
Reprint.organize = { get pages(){ return pages; }, sources, build, refresh, select };
})();
