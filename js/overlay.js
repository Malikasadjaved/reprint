/* Add content to an already-printed page.

   Coordinates here are PDF points measured from the bottom-left of the page's
   *visible* area (its CropBox). A PDF's visible area need not start at 0,0 —
   any cropped page, including one cropped by Reprint's own Crop tool, is offset —
   so the origin is added back only at export, where pdf-lib works in absolute
   page space.                                                                  */
(() => {
"use strict";

const state = {
  baseBytes: null, baseDoc: null, basePages: 0, pageSizes: [], pageRot: [], origins: [],
  ovBytes: null, ovDoc: null, ovPages: 0, ovKind: null, ovSizes: [], ovRender: [],
  cur: 0, placements: [], scale: 1, candidates: null, baseName: "", rendering: null
};
let renderTask = null;

/* ---------------------------- loading ---------------------------- */

$("baseFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  try {
    const bytes = await readFile(f);
    const doc = await openPdf(bytes, f.name);
    state.baseBytes = bytes; state.baseDoc = doc; state.baseName = baseName(f.name);
    state.basePages = doc.numPages;
    state.pageSizes = []; state.pageRot = []; state.origins = [];
    for (let i = 1; i <= state.basePages; i++) {
      const p = await doc.getPage(i);
      const v = p.getViewport({ scale: 1, rotation: 0 });
      state.pageSizes.push({ w: v.width, h: v.height });
      state.origins.push({ x: p.view[0], y: p.view[1] });
      state.pageRot.push(((p.rotate % 360) + 360) % 360);
    }
    state.placements = state.pageSizes.map(() => null);
    state.cur = 0; state.candidates = null;
    status("");
    $("ovStage").classList.remove("empty");
    await renderPage();
    ready();
  } catch (err) { status(friendly(err, f.name), true); }
});

$("ovFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  try {
    state.ovRender = []; state.ovSizes = []; state.ovDoc = null;
    if (isPdfFile(f)) {
      const bytes = await readFile(f);
      const doc = await openPdf(bytes, f.name);
      state.ovBytes = bytes; state.ovKind = "pdf"; state.ovDoc = doc;
      state.ovPages = doc.numPages;
      for (let i = 1; i <= state.ovPages; i++) {
        const v = (await doc.getPage(i)).getViewport({ scale: 1, rotation: 0 });
        state.ovSizes.push({ w: v.width, h: v.height });
      }
    } else {
      // any image the browser can open; phone photos come out upright
      const im = await uprightImage(f);
      state.ovBytes = im.bytes; state.ovKind = im.kind; state.ovPages = 1;
      state.ovSizes.push({ w: im.width * 0.75, h: im.height * 0.75 });   // 96 dpi -> points
      state.ovRender[0] = im.orientation === 1 ? im.url : URL.createObjectURL(new Blob([im.bytes]));
    }
    const sel = $("ovPage"); sel.innerHTML = "";
    for (let i = 0; i < state.ovPages; i++) {
      const o = document.createElement("option");
      o.value = i; o.textContent = "Page " + (i + 1); sel.appendChild(o);
    }
    status("");
    ensurePlacement();
    ready();
    paintOverlay();
  } catch (err) { status(friendly(err, f.name), true); }
});

function ready(){
  const ok = state.baseBytes && state.ovBytes;
  $("export").disabled = !ok;
  $("export").textContent = ok ? "Download merged PDF"
    : !state.baseBytes ? "Choose both files first" : "Choose what to add, above";
  $("ruler").disabled = !state.baseBytes;
  $("ruler").textContent = state.baseBytes ? "Download alignment test sheet" : "Choose the base page first";
  // dimmed (CSS reacts to the [inert] attribute) and non-interactive until both
  // files are in — a section full of controls that don't do anything yet reads
  // as broken, not as "not ready". inert blocks keyboard activation too, which
  // pointer-events:none alone would not.
  $("placementCard").inert = !ok;
  $("tuningCard").inert = !ok;
  if (ok) { ensurePlacement(); drawBox(); }
}

/* ---------------------------- page preview ---------------------------- */

async function renderPage(){
  if (!state.baseDoc) return;
  const page = await state.baseDoc.getPage(state.cur + 1);
  const size = state.pageSizes[state.cur];
  const stageW = Math.max(240, Math.min(720, document.querySelector("#tool-overlay .stage").clientWidth - 30));
  state.scale = stageW / size.w;
  const dpr = window.devicePixelRatio || 1;
  const vp = page.getViewport({ scale: state.scale * dpr, rotation: 0 });
  const c = $("baseCanvas"), ctx = c.getContext("2d", { willReadFrequently: true });
  if (renderTask) renderTask.cancel();                 // a canvas takes one render at a time
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  c.style.width = (size.w * state.scale) + "px";
  c.style.height = (size.h * state.scale) + "px";
  // Layout and controls never wait on the raster; blank-area detection does.
  renderTask = page.render({ canvasContext: ctx, viewport: vp, intent: "print" });
  state.rendering = renderTask.promise.catch(() => {});

  const sheet = $("sheet");
  sheet.style.width = (size.w * state.scale) + "px";
  sheet.style.height = (size.h * state.scale) + "px";

  $("pageLabel").textContent =
    "Page " + (state.cur + 1) + " of " + state.basePages + " · " +
    pt2mm(size.w).toFixed(0) + " × " + pt2mm(size.h).toFixed(0) + " mm";

  const rot = state.pageRot[state.cur];
  $("rotWarn").classList.toggle("hidden", rot === 0);
  if (rot !== 0) $("rotWarn").textContent =
    "This page carries a /Rotate " + rot + "° flag. The preview shows the PDF's own coordinate " +
    "space (unrotated), which is where the content is actually placed — trust the numbers, not the orientation.";

  drawGrid(); ensurePlacement(); drawBox(); paintOverlay();
}

function drawGrid(){
  const g = $("grid"), size = state.pageSizes[state.cur];
  if (!size) return;
  const w = size.w * state.scale, h = size.h * state.scale;
  g.width = w; g.height = h; g.style.width = w + "px"; g.style.height = h + "px";
  const ctx = g.getContext("2d"); ctx.clearRect(0, 0, w, h);

  // detected empty areas, so you can see what Reprint found and what it skipped
  const cand = state.candidates;
  if (cand && cand.page === state.cur && cand.list.length) {
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
    cand.list.forEach((a, i) => {
      ctx.strokeStyle = i === cand.i ? "rgba(220,120,40,.95)" : "rgba(220,120,40,.35)";
      ctx.strokeRect(a.x * state.scale, (size.h - a.y - a.h) * state.scale, a.w * state.scale, a.h * state.scale);
    });
    ctx.setLineDash([]);
  }

  if (!$("showGrid").checked) return;
  ctx.strokeStyle = "rgba(90,140,200,.45)"; ctx.lineWidth = .5;
  for (let x = 0; x <= pt2mm(size.w); x += 10) {
    const px = mm2pt(x) * state.scale;
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
  }
  for (let y = 0; y <= pt2mm(size.h); y += 10) {
    const py = h - mm2pt(y) * state.scale;
    ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke();
  }
}

/* ---------------------------- blank-area detection ----------------------------

   The rendered page is reduced to a coarse grid of "has ink / is empty" cells,
   then the largest all-empty rectangle is found with the standard
   largest-rectangle-in-a-histogram sweep (O(cells), one pass per candidate).
   Background colour is whatever colour the page uses most, so this works on
   cream forms, coloured letterhead and scans, not just white paper.          */

const INSET_MM = 2;        // keep content off the existing ink
const MIN_SIDE_MM = 12;    // ignore slivers between lines of text
const MAX_CANDIDATES = 6;

function inkGrid(){
  const c = $("baseCanvas");
  const W = c.width, H = c.height;
  if (!W || !H) return null;
  let img;
  try { img = c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data; }
  catch (_) { return null; }

  // modal colour = the page's background, quantised to 4 bits per channel
  const hist = new Map();
  for (let i = 0; i < img.length; i += 28) {          // sample every 7th pixel
    const k = ((img[i] >> 4) << 8) | ((img[i + 1] >> 4) << 4) | (img[i + 2] >> 4);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  let bk = 0, bv = -1;
  hist.forEach((v, k) => { if (v > bv) { bv = v; bk = k; } });
  const bg = [((bk >> 8) & 15) * 17, ((bk >> 4) & 15) * 17, (bk & 15) * 17];

  const cell = Math.max(2, Math.round(W / 320));
  const cols = Math.floor(W / cell), rows = Math.floor(H / cell);
  const ink = new Uint8Array(cols * rows);
  let inked = 0;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      let n = 0;
      for (let y = gy * cell, ye = y + cell; y < ye && n < 2; y++) {
        for (let x = gx * cell, xe = x + cell; x < xe; x++) {
          const i = (y * W + x) * 4;
          if (img[i + 3] < 200) continue;             // transparent counts as empty
          if (Math.abs(img[i] - bg[0]) + Math.abs(img[i + 1] - bg[1]) +
              Math.abs(img[i + 2] - bg[2]) > 90) { if (++n >= 2) break; }
        }
      }
      if (n >= 2) { ink[gy * cols + gx] = 1; inked++; }  // 1 stray pixel = speckle, ignore
    }
  }
  return { ink, cols, rows, cell, inked };
}

function largestRect(ink, cols, rows){
  const h = new Int32Array(cols);
  const at = i => (i < cols ? h[i] : 0);
  let best = null;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) h[x] = ink[y * cols + x] ? 0 : h[x] + 1;
    const st = [];
    for (let x = 0; x <= cols; x++) {
      const cur = at(x);
      while (st.length && at(st[st.length - 1]) >= cur) {
        const ht = h[st.pop()];
        const left = st.length ? st[st.length - 1] + 1 : 0;
        const area = (x - left) * ht;
        if (ht > 0 && (!best || area > best.area))
          best = { area, x0: left, x1: x - 1, y0: y - ht + 1, y1: y };
      }
      st.push(x);
    }
  }
  return best;
}

function findBlankAreas(){
  const g = inkGrid();
  if (!g) return { list: [], inked: 0 };
  const size = state.pageSizes[state.cur];
  const k = $("baseCanvas").width / size.w;          // canvas pixels per PDF point
  const minSide = mm2pt(MIN_SIDE_MM), ins = mm2pt(INSET_MM);
  const out = [], work = g.ink.slice();
  for (let n = 0; n < MAX_CANDIDATES * 3 && out.length < MAX_CANDIDATES; n++) {
    const r = largestRect(work, g.cols, g.rows);
    if (!r) break;
    for (let y = r.y0; y <= r.y1; y++)              // claim it either way, then look again
      for (let x = r.x0; x <= r.x1; x++) work[y * g.cols + x] = 1;

    // grid -> canvas pixels -> PDF points, origin bottom-left
    const px0 = r.x0 * g.cell, px1 = (r.x1 + 1) * g.cell;
    const py0 = r.y0 * g.cell, py1 = (r.y1 + 1) * g.cell;
    const box = {
      x: px0 / k + ins, y: size.h - py1 / k + ins,
      w: (px1 - px0) / k - 2 * ins, h: (py1 - py0) / k - 2 * ins
    };
    // judge the area you actually get, after the safety inset — not the raw rectangle
    if (box.w >= minSide && box.h >= minSide) out.push(box);
  }
  return { list: out, inked: g.inked };
}

$("findBlank").addEventListener("click", async () => {
  const p = P(), size = state.pageSizes[state.cur];
  if (!p || !size) { $("blankNote").textContent = "Load both files first."; return; }
  if (!state.candidates || state.candidates.page !== state.cur) {
    // wait for the page to finish drawing, but never hang on it
    await Promise.race([state.rendering, new Promise(r => setTimeout(r, 4000))]);
    const r = findBlankAreas();
    if (!r.inked) {
      $("blankNote").textContent = "This page has nothing on it, so the whole page is free. " +
        "If it is still drawing, give it a moment and click again.";
      return;
    }
    state.candidates = { page: state.cur, list: r.list, i: -1 };
  }
  const list = state.candidates.list;
  if (!list.length) {
    $("blankNote").textContent = "No clear empty area found on this page — place the box by hand.";
    drawGrid(); return;
  }
  state.candidates.i = (state.candidates.i + 1) % list.length;
  const a = list[state.candidates.i];

  // Fit the content inside the empty area, centred — but never blow it up past its
  // own size: a small stamp dropped into a half-empty page should arrive stamp-sized,
  // not stretched across the sheet. Drag a corner to enlarge it deliberately.
  const ov = state.ovSizes[p.ovPage] || { w: a.w, h: a.h };
  const s = Math.min(a.w / ov.w, a.h / ov.h, 1);
  p.w = ov.w * s; p.h = ov.h * s;
  p.x = a.x + (a.w - p.w) / 2;
  p.y = a.y + (a.h - p.h) / 2;
  p.on = true; p.rot = 0;

  $("blankNote").textContent =
    "Empty area " + (state.candidates.i + 1) + " of " + list.length + " — " +
    pt2mm(a.w).toFixed(0) + " × " + pt2mm(a.h).toFixed(0) + " mm. " +
    (list.length > 1 ? "Click again for the next one." : "");
  syncFields(); drawGrid(); drawBox();
});

/* ---------------------------- placement model ---------------------------- */

function ensurePlacement(){
  if (!state.pageSizes.length || !state.ovPages) return;
  if (!state.placements[state.cur]) {
    const s = state.pageSizes[state.cur];
    const ov = state.ovSizes[0] || { w: s.w, h: s.h };
    const bw = s.w * 0.5;
    const bh = Math.min(bw * (ov.h / ov.w), s.h * 0.9);
    state.placements[state.cur] = { on: true, ovPage: 0, x: (s.w - bw) / 2, y: (s.h - bh) / 2, w: bw, h: bh, rot: 0 };
  }
  syncFields();
}
const P = () => state.placements[state.cur];

function syncFields(){
  const p = P(); if (!p) return;
  $("enabled").checked = p.on;
  $("ovPage").value = p.ovPage;
  $("fx").value = pt2mm(p.x).toFixed(1);
  $("fy").value = pt2mm(p.y).toFixed(1);
  $("fw").value = pt2mm(p.w).toFixed(1);
  $("fh").value = pt2mm(p.h).toFixed(1);
  $("frot").value = p.rot;
}

function drawBox(){
  const p = P(), box = $("box"), s = state.pageSizes[state.cur];
  if (!p || !s || !state.ovBytes) { box.classList.add("hidden"); return; }
  box.classList.toggle("hidden", !p.on);
  const k = state.scale;
  box.style.left   = (p.x * k) + "px";
  box.style.top    = ((s.h - p.y - p.h) * k) + "px";
  box.style.width  = (p.w * k) + "px";
  box.style.height = (p.h * k) + "px";
  const img = $("ovImg");
  img.style.opacity = (+$("fopacity").value || 100) / 100;
  // the box is the on-page footprint; the artwork inside it is drawn rotated
  if (p.rot === 90 || p.rot === 270) {
    img.style.width = (p.h * k) + "px";
    img.style.height = (p.w * k) + "px";
    img.style.marginLeft = ((p.w - p.h) * k / 2) + "px";
    img.style.marginTop = ((p.h - p.w) * k / 2) + "px";
  } else {
    img.style.width = "100%"; img.style.height = "100%";
    img.style.marginLeft = "0"; img.style.marginTop = "0";
  }
  img.style.transform = "rotate(" + (-p.rot) + "deg)";
  img.style.transformOrigin = "center";
}

async function paintOverlay(){
  const p = P(); if (!p || !state.ovBytes) return;
  const i = p.ovPage;
  drawBox();
  if (!state.ovRender[i] && state.ovKind === "pdf") {
    try {
      const pg = await state.ovDoc.getPage(i + 1);
      const r = await rasterize(pg, 2, { rotation: 0, transparent: true });
      state.ovRender[i] = r.canvas.toDataURL("image/png");
    } catch (_) { /* thumbnail only — the box and the export still work without it */ }
  }
  if (state.ovRender[i]) $("ovImg").src = state.ovRender[i];
  drawBox();
}

/* ---------------------------- interaction ---------------------------- */

let drag = null;

$("box").addEventListener("pointerdown", e => {
  const p = P(); if (!p) return;
  drag = { handle: e.target.dataset.h || null, sx: e.clientX, sy: e.clientY, o: Object.assign({}, p) };
  e.target.setPointerCapture(e.pointerId);
  e.preventDefault();
});
window.addEventListener("pointermove", e => {
  if (!drag) return;
  const p = P(), s = state.pageSizes[state.cur], k = state.scale;
  const dx = (e.clientX - drag.sx) / k, dy = -(e.clientY - drag.sy) / k;
  const o = drag.o;
  if (!drag.handle) {
    p.x = clamp(o.x + dx, -o.w, s.w);
    p.y = clamp(o.y + dy, -o.h, s.h);
  } else {
    let x = o.x, y = o.y, w = o.w, h = o.h;
    if (drag.handle.indexOf("e") > -1) w = o.w + dx;
    if (drag.handle.indexOf("w") > -1) { w = o.w - dx; x = o.x + dx; }
    if (drag.handle.indexOf("n") > -1) h = o.h + dy;
    if (drag.handle.indexOf("s") > -1) { h = o.h - dy; y = o.y + dy; }
    if (e.shiftKey) {
      const r = o.h / o.w; h = w * r;
      if (drag.handle.indexOf("s") > -1) y = o.y + o.h - h;
    }
    if (w > 8 && h > 8) { p.x = x; p.y = y; p.w = w; p.h = h; }
  }
  syncFields(); drawBox();
});
window.addEventListener("pointerup", () => { drag = null; });

["fx", "fy", "fw", "fh"].forEach(id => $(id).addEventListener("input", () => {
  const p = P(); if (!p) return;
  p.x = mm2pt(+$("fx").value || 0); p.y = mm2pt(+$("fy").value || 0);
  p.w = Math.max(1, mm2pt(+$("fw").value || 1)); p.h = Math.max(1, mm2pt(+$("fh").value || 1));
  drawBox();
}));
$("frot").addEventListener("change", () => { const p = P(); if (p) { p.rot = +$("frot").value; drawBox(); } });
$("fopacity").addEventListener("input", drawBox);
$("enabled").addEventListener("change", () => { const p = P(); if (p) { p.on = $("enabled").checked; drawBox(); } });
$("ovPage").addEventListener("change", () => { const p = P(); if (p) { p.ovPage = +$("ovPage").value; paintOverlay(); } });
$("showGrid").addEventListener("change", drawGrid);

$("prev").addEventListener("click", () => { if (state.cur > 0) { state.cur--; renderPage(); } });
$("next").addEventListener("click", () => { if (state.cur < state.basePages - 1) { state.cur++; renderPage(); } });

document.querySelectorAll("#tool-overlay .presets button").forEach(b => b.addEventListener("click", () => {
  const p = P(), s = state.pageSizes[state.cur]; if (!p) return;
  const m = mm2pt(10), hw = (s.w - 3 * m) / 2, hh = (s.h - 3 * m) / 2;
  const set = (x, y, w, h) => { p.x = x; p.y = y; p.w = w; p.h = h; };
  switch (b.dataset.p) {
    case "top":    set(m, s.h / 2 + m / 2, s.w - 2 * m, s.h / 2 - 1.5 * m); break;
    case "bottom": set(m, m, s.w - 2 * m, s.h / 2 - 1.5 * m); break;
    case "full":   set(0, 0, s.w, s.h); break;
    case "tl":     set(m, s.h - m - hh, hw, hh); break;
    case "tr":     set(s.w - m - hw, s.h - m - hh, hw, hh); break;
    case "bl":     set(m, m, hw, hh); break;
    case "br":     set(s.w - m - hw, m, hw, hh); break;
    case "center": set(s.w / 4, s.h / 4, s.w / 2, s.h / 2); break;
    case "fit": {
      const ov = state.ovSizes[p.ovPage] || { w: 1, h: 1 };
      p.h = p.w * (ov.h / ov.w); break;
    }
  }
  syncFields(); drawBox();
}));

$("applyAll").addEventListener("click", () => {
  const p = P(); if (!p) return;
  state.placements = state.placements.map(() => Object.assign({}, p));
  status("Placement copied to all " + state.basePages + " page(s).");
});
$("seq").addEventListener("click", () => {
  const p = P(); if (!p) return;
  state.placements = state.placements.map((_, i) =>
    i < state.ovPages ? Object.assign({}, p, { ovPage: i }) : Object.assign({}, p, { on: false }));
  status("Content page n placed on base page n, for the first " +
         Math.min(state.ovPages, state.basePages) + " page(s).");
});
function status(t, isErr){ const el = $("status"); el.textContent = t; el.classList.toggle("err", !!isErr); }

/* ---------------------------- saved positions ----------------------------

   The same form comes round every month. A preset is a small JSON file rather
   than browser storage, so it survives a cleared cache, moves between machines
   and can be emailed to whoever else prints the form.                        */

const PRESET_SIG = "reprint-placement";

$("savePreset").addEventListener("click", () => {
  const p = P(), s = state.pageSizes[state.cur];
  if (!p || !s) { presetNote("Load a page and place the box first."); return; }
  const preset = {
    app: PRESET_SIG,
    version: 1,
    name: state.baseName || "placement",
    savedOn: new Date().toISOString().slice(0, 10),
    // the page this was measured against, so a mismatch can be reported rather than ignored
    pageSize: { width: s.w, height: s.h },
    placement: { x: p.x, y: p.y, width: p.w, height: p.h, rotation: p.rot },
    printerOffset: { x: +$("offx").value || 0, y: +$("offy").value || 0 },
    note: "Reprint saved position. Millimetres from the bottom-left corner of the page: " +
          "x " + pt2mm(p.x).toFixed(1) + ", y " + pt2mm(p.y).toFixed(1) +
          ", " + pt2mm(p.w).toFixed(1) + " wide, " + pt2mm(p.h).toFixed(1) + " tall."
  };
  download(JSON.stringify(preset, null, 2), (state.baseName || "reprint") + ".position.json", "application/json");
  presetNote("Saved. Keep the file somewhere you'll find it next month.");
});

$("loadPreset").addEventListener("click", () => $("presetFile").click());

$("presetFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";                       // so the same file can be picked twice
  let j;
  try { j = JSON.parse(await f.text()); }
  catch (_) { presetNote("That file isn't a saved position — it couldn't be read at all."); return; }
  try {
    if (j === null || typeof j !== "object" || j.app !== PRESET_SIG) {
      presetNote("That isn't a Reprint position file."); return;
    }
    const q = j.placement || {};
    const num = v => typeof v === "number" && isFinite(v);
    if (!num(q.x) || !num(q.y) || !(q.width > 0) || !(q.height > 0)) {
      presetNote("That position file is damaged — the numbers in it don't make sense."); return;
    }
    const p = P(), s = state.pageSizes[state.cur];
    if (!p || !s) { presetNote("Load both files first, then load the position."); return; }

    p.x = q.x; p.y = q.y; p.w = q.width; p.h = q.height;
    p.rot = [0, 90, 180, 270].indexOf(q.rotation) > -1 ? q.rotation : 0;
    p.on = true;
    if (j.printerOffset && num(j.printerOffset.x) && num(j.printerOffset.y)) {
      $("offx").value = j.printerOffset.x;
      $("offy").value = j.printerOffset.y;
    }
    syncFields(); drawBox();

    // Warn rather than silently placing the box somewhere it doesn't belong.
    const msgs = [], was = j.pageSize;
    if (was && (Math.abs(was.width - s.w) > 1 || Math.abs(was.height - s.h) > 1)) {
      msgs.push("This position was saved for a " + pt2mm(was.width).toFixed(0) + " × " +
                pt2mm(was.height).toFixed(0) + " mm page, but this page is " +
                pt2mm(s.w).toFixed(0) + " × " + pt2mm(s.h).toFixed(0) + " mm. Check it before printing.");
    }
    if (p.x + p.w < 0 || p.y + p.h < 0 || p.x > s.w || p.y > s.h) msgs.push("It lands completely off this page.");
    else if (p.x < 0 || p.y < 0 || p.x + p.w > s.w || p.y + p.h > s.h) msgs.push("Part of it hangs off the edge of this page.");
    presetNote(msgs.length ? "⚠ " + msgs.join(" ")
                           : "Position loaded" + (j.name ? " from “" + j.name + "”." : "."));
  } catch (err) {
    presetNote("Something went wrong loading that position file.");
    console.error(err);
  }
});
function presetNote(t){ $("presetNote").textContent = t; }

/* ---------------------------- export ---------------------------- */

// drawPage/drawImage rotate about (x,y); shift the anchor so the footprint stays put.
function anchor(p, ox, oy){
  const x = p.x + ox, y = p.y + oy;
  switch (p.rot) {
    case 90:  return { x: x + p.w, y: y,       w: p.h, h: p.w };
    case 180: return { x: x + p.w, y: y + p.h, w: p.w, h: p.h };
    case 270: return { x: x,       y: y + p.h, w: p.h, h: p.w };
    default:  return { x: x,       y: y,       w: p.w, h: p.h };
  }
}

$("export").addEventListener("click", () => runJob($("export"), $("status"), async say => {
  say("Building…");
  const out = await loadPdf(state.baseBytes);
  const pages = out.getPages();
  const ox = mm2pt(+$("offx").value || 0), oy = mm2pt(+$("offy").value || 0);
  const cache = {};
  let ovDoc = null, count = 0;

  for (let i = 0; i < pages.length; i++) {
    const p = state.placements[i];
    if (!p || !p.on) continue;
    const o = state.origins[i] || { x: 0, y: 0 };
    const a = anchor(p, ox + o.x, oy + o.y);
    if (state.ovKind === "pdf") {
      if (!cache[p.ovPage]) {
        // embed exactly the part of the page the preview showed: its crop box
        ovDoc = ovDoc || await loadPdf(state.ovBytes);
        const src = ovDoc.getPage(p.ovPage), cb = src.getCropBox();
        cache[p.ovPage] = await out.embedPage(src,
          { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height });
      }
      pages[i].drawPage(cache[p.ovPage], { x: a.x, y: a.y, width: a.w, height: a.h, rotate: degrees(p.rot) });
    } else {
      if (!cache.img) cache.img = state.ovKind === "png" ? await out.embedPng(state.ovBytes) : await out.embedJpg(state.ovBytes);
      pages[i].drawImage(cache.img, { x: a.x, y: a.y, width: a.w, height: a.h, rotate: degrees(p.rot) });
    }
    count++;
  }
  if (!count) { say("Nothing placed — tick “Add content to this page”.", "warn"); return; }
  download(await out.save(), (state.baseName || "reprint") + " - merged.pdf");
  say("Done — content placed on " + count + " page(s).", "ok");
}));

$("ruler").addEventListener("click", () => runJob($("ruler"), $("status"), async say => {
  const out = await loadPdf(state.baseBytes);
  const font = await out.embedFont(StandardFonts.Helvetica);
  const blue = rgb(0.25, 0.45, 0.8);
  for (const page of out.getPages()) {
    const { x: x0, y: y0, width, height } = page.getCropBox();
    for (let x = 0; x <= pt2mm(width); x += 10) {
      const px = x0 + mm2pt(x);
      page.drawLine({ start: { x: px, y: y0 }, end: { x: px, y: y0 + height }, thickness: 0.3, color: blue, opacity: 0.5 });
      if (x % 20 === 0) page.drawText(String(x), { x: px + 1.5, y: y0 + 4, size: 5, font, color: blue });
    }
    for (let y = 0; y <= pt2mm(height); y += 10) {
      const py = y0 + mm2pt(y);
      page.drawLine({ start: { x: x0, y: py }, end: { x: x0 + width, y: py }, thickness: 0.3, color: blue, opacity: 0.5 });
      if (y % 20 === 0) page.drawText(String(y), { x: x0 + 3, y: py + 1.5, size: 5, font, color: blue });
    }
  }
  download(await out.save(), "reprint-alignment-sheet.pdf");
  say("Alignment sheet downloaded. Numbers are millimetres from the bottom-left corner.", "ok");
}));

let rt = null;
window.addEventListener("resize", () => {
  if (!state.baseDoc || $("tool-overlay").hidden) return;
  clearTimeout(rt); rt = setTimeout(renderPage, 150);
});
// a hidden section has no width, so redraw when the tool is shown
window.addEventListener("reprint:tool", e => { if (e.detail === "overlay" && state.baseDoc) renderPage(); });

ready();      // sets the "choose a file" button text and inert state on load, like every other tool's refresh()

Reprint.overlay = { state, renderPage, inkGrid, findBlankAreas, anchor, syncFields };
})();
