/* Crop a PDF page (or every page) or an image to a custom size.

   The crop box is kept in the page as the user sees it — top-left origin, with
   any /Rotate already applied — and converted to PDF space only at export,
   using pdf.js's own viewport transform. That makes rotated and offset pages
   come out right without a special case for each.                            */
(() => {
"use strict";

const SIZES = {                     // exact output sizes, millimetres (portrait)
  a4: [210, 297], a5: [148, 210], a6: [105, 148], letter: [215.9, 279.4], legal: [215.9, 355.6],
  id: [85.6, 54], passport: [35, 45]
};
const RATIOS = { "1:1": 1, "4:3": 4 / 3, "3:4": 3 / 4, "3:2": 3 / 2, "2:3": 2 / 3, "16:9": 16 / 9, "9:16": 9 / 16,
                 "passport": 35 / 45, "a": 210 / 297 };

const cr = {
  kind: null, name: "", bytes: null,   // kind: "pdf" | "img"
  pdf: null, pages: 0, cur: 0, views: [], sizes: [],
  img: null, imgType: "", url: null,
  rects: [], shared: null, ratio: null, scale: 1, task: null
};
const unit = () => (cr.kind === "pdf" ? "mm" : "px");
const toUi = v => (cr.kind === "pdf" ? pt2mm(v) : v);
const fromUi = v => (cr.kind === "pdf" ? mm2pt(v) : v);
const MIN = () => (cr.kind === "pdf" ? mm2pt(5) : 8);

/* ---------------------------- loading ---------------------------- */

$("crFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  const st = $("crStatus"); st.classList.remove("err"); st.textContent = "";
  try {
    cr.name = baseName(f.name); cr.rects = []; cr.shared = null; cr.cur = 0;
    if (isPdfFile(f)) {
      cr.bytes = await readFile(f);
      cr.pdf = await openPdf(cr.bytes, f.name);
      cr.kind = "pdf"; cr.pages = cr.pdf.numPages; cr.views = []; cr.sizes = [];
      for (let i = 1; i <= cr.pages; i++) {
        const v = (await cr.pdf.getPage(i)).getViewport({ scale: 1 });   // as displayed
        cr.views.push(v); cr.sizes.push({ w: v.width, h: v.height });
      }
    } else {
      const im = await imageForPdf(f);
      cr.kind = "img"; cr.img = im.img; cr.url = im.url; cr.pages = 1;
      cr.imgType = sniffImage(im.bytes) === "jpg" ? "image/jpeg" : "image/png";
      cr.sizes = [{ w: im.width, h: im.height }];
    }
    $("crPdfOnly").hidden = cr.kind !== "pdf";
    document.querySelectorAll(".crUnit").forEach(el => { el.textContent = unit(); });
    $("crGo").disabled = false;
    $("crGo").textContent = cr.kind === "pdf" ? "Download cropped PDF" : "Download cropped image";
    applyShape();
    await draw();
  } catch (err) { st.textContent = friendly(err, f.name); st.classList.add("err"); }
});

/* ---------------------------- the crop rectangle ---------------------------- */

function rect(){
  const all = $("crAll").checked || cr.kind !== "pdf";
  if (all) {
    if (!cr.shared) cr.shared = defaultRect(0);
    return cr.shared;
  }
  if (!cr.rects[cr.cur]) cr.rects[cr.cur] = Object.assign({}, cr.shared || defaultRect(cr.cur));
  return cr.rects[cr.cur];
}
function defaultRect(i){
  const s = cr.sizes[i], m = Math.min(s.w, s.h) * 0.06;
  return { x: m, y: m, w: s.w - 2 * m, h: s.h - 2 * m };
}
// In page-by-page mode only pages the user actually adjusts get cropped —
// merely looking at a page must not change it.
function touch(){ if (cr.kind === "pdf" && !$("crAll").checked) rect().touched = true; }

// the same rectangle may be used on a smaller page: keep it inside that page
function fitted(r, i){
  const s = cr.sizes[i];
  const w = Math.min(r.w, s.w), h = Math.min(r.h, s.h);
  return { x: clamp(r.x, 0, s.w - w), y: clamp(r.y, 0, s.h - h), w, h };
}

// Shape and exact-size presets. An exact size also fixes the shape.
function applyShape(){
  if (!cr.kind) return;
  const s = cr.sizes[cr.cur], r = rect();
  const size = cr.kind === "pdf" ? $("crSize").value : "";
  const shape = $("crRatio").value;
  if (size && SIZES[size]) {
    let [w, h] = SIZES[size].map(mm2pt);
    if ($("crLandscape").checked !== (w > h)) [w, h] = [h, w];
    if (w > s.w || h > s.h) {
      crSay("That size is bigger than this page (" + pt2mm(s.w).toFixed(0) + " × " +
            pt2mm(s.h).toFixed(0) + " mm), so it can't be cut from it.", true);
      $("crSize").value = ""; return applyShape();
    }
    cr.ratio = w / h;
    r.x = (s.w - w) / 2; r.y = (s.h - h) / 2; r.w = w; r.h = h;
  } else {
    cr.ratio = shape === "free" ? null : shape === "orig" ? s.w / s.h : RATIOS[shape];
    if (cr.ratio) {                 // largest box of that shape, centred on the current one
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      let w = r.w, h = w / cr.ratio;
      if (h > r.h) { h = r.h; w = h * cr.ratio; }
      if (w < MIN() * 4) { w = s.w * 0.8; h = w / cr.ratio; if (h > s.h * 0.8) { h = s.h * 0.8; w = h * cr.ratio; } }
      r.w = w; r.h = h;
      r.x = clamp(cx - w / 2, 0, s.w - w); r.y = clamp(cy - h / 2, 0, s.h - h);
    }
  }
  crSay("");
  sync();
}

function sync(){
  if (!cr.kind) return;
  const r = fitted(rect(), cr.cur), k = cr.scale, box = $("crBox");
  box.hidden = false;
  box.style.left = r.x * k + "px"; box.style.top = r.y * k + "px";
  box.style.width = r.w * k + "px"; box.style.height = r.h * k + "px";
  const d = cr.kind === "pdf" ? 1 : 0;
  $("crX").value = toUi(r.x).toFixed(d); $("crY").value = toUi(r.y).toFixed(d);
  $("crW").value = toUi(r.w).toFixed(d); $("crH").value = toUi(r.h).toFixed(d);
  $("crResult").textContent = "Result: " +
    (cr.kind === "pdf" ? pt2mm(r.w).toFixed(1) + " × " + pt2mm(r.h).toFixed(1) + " mm"
                       : Math.round(r.w) + " × " + Math.round(r.h) + " pixels");
}

// Whichever field was just typed in wins. People fill these in order — left, top,
// width, height — so moving the box must shrink it to fit rather than throw the
// typed position away, and resizing it must slide it rather than ignore the size.
["crX", "crY", "crW", "crH"].forEach(id => $(id).addEventListener("change", () => {
  if (!cr.kind) return;
  const s = cr.sizes[cr.cur], r = rect(), min = MIN();
  let w = clamp(fromUi(+$("crW").value || 0), min, s.w);
  let h = clamp(fromUi(+$("crH").value || 0), min, s.h);
  let x = clamp(fromUi(+$("crX").value || 0), 0, s.w - min);
  let y = clamp(fromUi(+$("crY").value || 0), 0, s.h - min);
  if (cr.ratio) {
    if (id === "crH") w = h * cr.ratio; else h = w / cr.ratio;
    if (w > s.w) { w = s.w; h = w / cr.ratio; }
    if (h > s.h) { h = s.h; w = h * cr.ratio; }
  }
  if (id === "crX" || id === "crY") {
    if (x + w > s.w) { w = s.w - x; if (cr.ratio) h = w / cr.ratio; }
    if (y + h > s.h) { h = s.h - y; if (cr.ratio) w = h * cr.ratio; }
  } else {
    x = clamp(x, 0, s.w - w); y = clamp(y, 0, s.h - h);
  }
  r.x = x; r.y = y; r.w = w; r.h = h;
  touch(); sync();
}));
$("crRatio").addEventListener("change", () => { $("crSize").value = ""; applyShape(); touch(); });
$("crSize").addEventListener("change", () => { applyShape(); touch(); });
$("crLandscape").addEventListener("change", () => { applyShape(); touch(); });
$("crAll").addEventListener("change", () => { if ($("crAll").checked) cr.rects = []; sync(); });
$("crReset").addEventListener("click", () => {
  if (!cr.kind) return;
  $("crRatio").value = "free"; $("crSize").value = ""; cr.ratio = null;
  Object.assign(rect(), defaultRect(cr.cur)); touch(); sync();
});

/* ---------------------------- dragging ---------------------------- */

let drag = null;
$("crBox").addEventListener("pointerdown", e => {
  if (!cr.kind) return;
  drag = { h: e.target.dataset.h || null, sx: e.clientX, sy: e.clientY, o: Object.assign({}, fitted(rect(), cr.cur)) };
  e.target.setPointerCapture(e.pointerId); e.preventDefault();
});
window.addEventListener("pointermove", e => {
  if (!drag) return;
  const s = cr.sizes[cr.cur], k = cr.scale, o = drag.o, r = rect(), min = MIN();
  const dx = (e.clientX - drag.sx) / k, dy = (e.clientY - drag.sy) / k;
  if (!drag.h) {
    r.x = clamp(o.x + dx, 0, s.w - o.w); r.y = clamp(o.y + dy, 0, s.h - o.h);
    r.w = o.w; r.h = o.h;
  } else {
    const west = drag.h.includes("w"), north = drag.h.includes("n");
    const ax = west ? o.x + o.w : o.x, ay = north ? o.y + o.h : o.y;       // the corner that stays put
    const availW = west ? ax : s.w - ax, availH = north ? ay : s.h - ay;
    let w = clamp(west ? o.w - dx : o.w + dx, min, availW);
    let h = clamp(north ? o.h - dy : o.h + dy, min, availH);
    if (cr.ratio) { w = Math.min(w, availW, availH * cr.ratio); h = w / cr.ratio; }
    r.w = w; r.h = h;
    r.x = west ? ax - w : ax; r.y = north ? ay - h : ay;
  }
  touch(); sync();
});
window.addEventListener("pointerup", () => { drag = null; });

/* ---------------------------- preview ---------------------------- */

async function draw(){
  if (!cr.kind) return;
  const s = cr.sizes[cr.cur];
  const stageW = Math.max(240, Math.min(720, document.querySelector("#tool-crop .stage").clientWidth - 30));
  cr.scale = Math.min(stageW / s.w, 900 / s.h);
  const c = $("crCanvas"), sheet = $("crSheet");
  const cssW = s.w * cr.scale, cssH = s.h * cr.scale;
  sheet.style.width = cssW + "px"; sheet.style.height = cssH + "px";
  c.style.width = cssW + "px"; c.style.height = cssH + "px";
  $("crPage").textContent = cr.kind === "pdf"
    ? "Page " + (cr.cur + 1) + " of " + cr.pages + " · " + pt2mm(s.w).toFixed(0) + " × " + pt2mm(s.h).toFixed(0) + " mm"
    : s.w + " × " + s.h + " pixels";
  $("crPrev").hidden = $("crNext").hidden = cr.kind !== "pdf" || cr.pages < 2;
  sync();
  const dpr = window.devicePixelRatio || 1;
  if (cr.kind === "pdf") {
    const page = await cr.pdf.getPage(cr.cur + 1);
    await rasterize(page, cr.scale * dpr, { canvas: c });
  } else {
    c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr);
    c.getContext("2d").drawImage(cr.img, 0, 0, c.width, c.height);
  }
}

$("crPrev").addEventListener("click", () => { if (cr.cur > 0) { cr.cur--; draw(); } });
$("crNext").addEventListener("click", () => { if (cr.cur < cr.pages - 1) { cr.cur++; draw(); } });
window.addEventListener("reprint:tool", e => { if (e.detail === "crop" && cr.kind) draw(); });

/* ---------------------------- export ---------------------------- */

// displayed rectangle -> PDF user-space box, via pdf.js's own transform
function pdfBox(i){
  if (!$("crAll").checked && !(cr.rects[i] && cr.rects[i].touched)) return null;   // left as it was
  const r = fitted($("crAll").checked ? rect() : cr.rects[i], i), v = cr.views[i];
  const [ax, ay] = v.convertToPdfPoint(r.x, r.y);
  const [bx, by] = v.convertToPdfPoint(r.x + r.w, r.y + r.h);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

$("crGo").addEventListener("click", () => runJob($("crGo"), $("crStatus"), async say => {
  if (cr.kind === "pdf") {
    const doc = await loadPdf(cr.bytes);
    let n = 0;
    doc.getPages().forEach((pg, i) => {
      const b = pdfBox(i); if (!b) return;
      // set every box, so no viewer or printer falls back to the uncropped one
      pg.setMediaBox(b.x, b.y, b.w, b.h); pg.setCropBox(b.x, b.y, b.w, b.h);
      pg.setTrimBox(b.x, b.y, b.w, b.h); pg.setBleedBox(b.x, b.y, b.w, b.h); pg.setArtBox(b.x, b.y, b.w, b.h);
      n++;
    });
    download(await doc.save(), cr.name + " - cropped.pdf");
    say("Cropped " + n + " page" + (n === 1 ? "" : "s") + ".", "ok");
  } else {
    const r = fitted(rect(), 0);
    const x = Math.round(r.x), y = Math.round(r.y), w = Math.round(r.w), h = Math.round(r.h);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(cr.img, x, y, w, h, 0, 0, w, h);
    const ext = cr.imgType === "image/jpeg" ? "jpg" : "png";
    download(await canvasBytes(c, cr.imgType, 0.95), cr.name + " - cropped." + ext, cr.imgType);
    say("Cropped to " + w + " × " + h + " pixels.", "ok");
  }
}));

function crSay(t, isErr){ const el = $("crStatus"); el.textContent = t; el.classList.toggle("err", !!isErr); }

Reprint.crop = { cr, rect, pdfBox, sync, applyShape, draw };
})();
