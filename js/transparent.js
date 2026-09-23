/* Remove the white background: PDF pages (InPage, Word, Corel exports) or images
   become PNGs with only the text and artwork, ready to place in Photoshop.

   This is not a threshold. Each pixel is treated as ink laid on white paper and
   the paper is mathematically removed ("colour to alpha"): a pixel's alpha is
   how far it is from white, and its colour is what the ink must have been. Soft
   anti-aliased edges and coloured text survive intact, and the PNG placed back
   on white reproduces the original page pixel for pixel.                      */
(() => {
"use strict";

const tp = { kind: null, bytes: null, pdf: null, img: null, name: "", pages: 0 };

$("tpFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  const st = $("tpStatus"); st.classList.remove("err"); st.textContent = "";
  try {
    tp.name = baseName(f.name);
    if (isPdfFile(f)) {
      tp.bytes = await readFile(f);
      tp.pdf = await openPdf(tp.bytes, f.name);
      tp.kind = "pdf"; tp.pages = tp.pdf.numPages; tp.img = null;
    } else {
      const im = await imageForPdf(f);
      tp.kind = "img"; tp.img = im.img; tp.pages = 1; tp.pdf = null;
    }
    $("tpPdfOnly").hidden = tp.kind !== "pdf";
    $("tpInfo").textContent = tp.kind === "pdf"
      ? tp.pages + " page" + (tp.pages === 1 ? "" : "s")
      : tp.img.naturalWidth + " × " + tp.img.naturalHeight + " pixels";
    $("tpGo").disabled = false; $("tpGo").textContent = "Download transparent PNG";
    await preview();
  } catch (err) {
    st.textContent = friendly(err, f.name); st.classList.add("err");
    $("tpGo").disabled = true; $("tpGo").textContent = "Choose a file first";
  }
});

/* ---------------------------- the core operation ---------------------------- */

// tol (0..0.4) additionally treats near-white as paper, for scans on off-white or
// cream stock. At 0 the operation is exact.
function whiteToAlpha(d, tol){
  const inv = tol > 0 ? 1 / (1 - tol) : 1;
  for (let i = 0; i < d.length; i += 4) {
    const a0 = d[i + 3];
    if (a0 === 0) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    let a = (255 - Math.min(r, g, b)) / 255;          // how much ink: distance from white
    if (tol > 0) a = a <= tol ? 0 : (a - tol) * inv;
    const A = Math.round(a * 255);
    if (A === 0) { d[i + 3] = 0; continue; }
    // Un-mix the paper using the alpha actually stored, so re-mixing is exact:
    // shown = a*ink + (1-a)*white  =>  ink = (shown - 255*(1-a)) / a
    const aq = A / 255, paper = 255 * (1 - aq);
    d[i]     = clamp(Math.round((r - paper) / aq), 0, 255);
    d[i + 1] = clamp(Math.round((g - paper) / aq), 0, 255);
    d[i + 2] = clamp(Math.round((b - paper) / aq), 0, 255);
    d[i + 3] = Math.round(A * a0 / 255);
  }
}

// bounding box of everything that isn't fully transparent
function inkBounds(d, w, h){
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (d[row + x * 4 + 3]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Draw the source at `scale` on white (a PDF page) or as-is (an image), remove
// the paper, and optionally trim to the ink.
async function processed(pageIndex, scale, tol, trim){
  let c, dpi = null;
  if (tp.kind === "pdf") {
    const r = await rasterize(await tp.pdf.getPage(pageIndex + 1), scale, { readBack: true });
    c = r.canvas; dpi = Math.round(r.scale * 72);
  } else {
    c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(tp.img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(tp.img.naturalHeight * scale));
    c.getContext("2d", { willReadFrequently: true }).drawImage(tp.img, 0, 0, c.width, c.height);
  }
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const id = ctx.getImageData(0, 0, c.width, c.height);
  whiteToAlpha(id.data, tol);
  const box = trim ? inkBounds(id.data, c.width, c.height) : { x: 0, y: 0, w: c.width, h: c.height };
  if (!box) { c.width = c.height = 0; return { canvas: null, dpi }; }   // nothing but paper
  const out = document.createElement("canvas");
  out.width = box.w; out.height = box.h;
  out.getContext("2d").putImageData(id, -box.x, -box.y);
  c.width = c.height = 0;
  return { canvas: out, dpi };
}

const tol = () => (+$("tpTol").value || 0) / 100;

/* ---------------------------- preview ---------------------------- */

let previewToken = 0;
async function preview(){
  if (!tp.kind) return;
  const token = ++previewToken;
  let first = 0;
  if (tp.kind === "pdf") { try { first = parseRanges($("tpRange").value, tp.pages)[0] || 0; } catch (_) {} }
  const target = 700;
  let scale;
  if (tp.kind === "pdf") {
    const v = (await tp.pdf.getPage(first + 1)).getViewport({ scale: 1 });
    scale = Math.min(2, target / v.width);
  } else scale = Math.min(1, target / tp.img.naturalWidth);
  const r = await processed(first, scale * (window.devicePixelRatio || 1), tol(), $("tpTrim").checked);
  if (token !== previewToken) return;               // a newer preview has started
  const holder = $("tpPreview");
  holder.replaceChildren();
  if (!r.canvas) { holder.textContent = "This page is completely blank."; return; }
  r.canvas.style.width = Math.round(r.canvas.width / (window.devicePixelRatio || 1)) + "px";
  holder.appendChild(r.canvas);
  $("tpPreviewNote").textContent = tp.kind === "pdf"
    ? "Preview of page " + (first + 1) + ". The checkerboard is where the background is now see-through."
    : "The checkerboard is where the background is now see-through.";
}
let pt = null;
const later = () => { clearTimeout(pt); pt = setTimeout(preview, 250); };
$("tpTol").addEventListener("input", () => { $("tpTolVal").textContent = $("tpTol").value + "%"; later(); });
$("tpTrim").addEventListener("change", later);
$("tpRange").addEventListener("change", later);

/* ---------------------------- export ---------------------------- */

$("tpGo").addEventListener("click", () => runJob($("tpGo"), $("tpStatus"), async say => {
  const idx = tp.kind === "pdf" ? parseRanges($("tpRange").value, tp.pages) : [0];
  const dpi = +$("tpDpi").value, trim = $("tpTrim").checked, t = tol();
  const files = [], blank = [], digits = String(tp.pages).length, prog = $("tpProgress");
  let smallest = dpi;
  prog.hidden = false; setProgress(prog, 0);
  for (let n = 0; n < idx.length; n++) {
    say(tp.kind === "pdf" ? "Page " + (idx[n] + 1) + " (" + (n + 1) + " of " + idx.length + ")…" : "Working…");
    const r = await processed(idx[n], tp.kind === "pdf" ? dpi / 72 : 1, t, trim);
    if (!r.canvas) { blank.push(idx[n] + 1); setProgress(prog, (n + 1) / idx.length); continue; }
    let bytes = await canvasBytes(r.canvas, "image/png");
    // tell Photoshop the real resolution, so it places at the right physical size
    if (r.dpi) { bytes = pngWithDpi(bytes, r.dpi); smallest = Math.min(smallest, r.dpi); }
    files.push({ name: tp.name + (tp.kind === "pdf" ? " - page " + String(idx[n] + 1).padStart(digits, "0") : "") +
                       " - transparent.png", bytes, type: "image/png" });
    r.canvas.width = r.canvas.height = 0;
    setProgress(prog, (n + 1) / idx.length);
  }
  if (!files.length) throw new UserError("Every page you chose is blank — there's nothing to keep.");
  downloadFiles(files, tp.name + " - transparent PNGs.zip");
  let msg = files.length === 1 ? "Saved a transparent PNG." : "Saved " + files.length + " transparent PNGs in a ZIP file.";
  if (tp.kind === "pdf") msg += " Resolution: " + smallest + " dpi" +
    (smallest < dpi ? " (the page was too large for this device at " + dpi + ")" : "") + ".";
  if (blank.length) msg += " Skipped blank page" + (blank.length > 1 ? "s " : " ") + blank.join(", ") + ".";
  say(msg, "ok");
}));

Reprint.transparent = { tp, whiteToAlpha, inkBounds, processed };
})();
