/* Compress a PDF, in the browser.

   Two modes, and the difference is spelled out to the user:
   - "Keep text": re-encode the photos inside the PDF smaller. Text, vector
     graphics, links and selectability are untouched. Most scanned and
     photo-heavy PDFs are large because of their photos, so this is usually
     where nearly all the saving is.
   - "Turn pages into images": every page is redrawn as one JPEG. Smallest
     file, but the text stops being text — you can no longer select, search or
     copy it. Only ever used when the user explicitly ticks it.            */
(() => {
"use strict";

const { PDFArray, PDFRef } = PDFLib;
const LEVELS = {
  light:    { maxSide: 2400, q: 0.82, dpi: 150, rq: 0.8 },
  balanced: { maxSide: 1800, q: 0.72, dpi: 120, rq: 0.7 },
  strong:   { maxSide: 1300, q: 0.60, dpi: 96,  rq: 0.6 }
};
const cp = { bytes: null, name: "", size: 0, result: null };

$("cpFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  const st = $("cpStatus"); st.classList.remove("err"); st.textContent = "";
  $("cpResult").hidden = true; cp.result = null;
  try {
    const bytes = await readFile(f);
    const doc = await loadPdf(bytes, f.name);
    cp.bytes = bytes; cp.name = baseName(f.name); cp.size = f.size;
    $("cpInfo").textContent = doc.getPageCount() + " pages · " + fmtBytes(f.size);
    $("cpGo").disabled = false; $("cpGo").textContent = "Compress";
  } catch (err) {
    st.textContent = friendly(err, f.name); st.classList.add("err");
    $("cpGo").disabled = true; $("cpGo").textContent = "Choose a PDF first";
  }
});
$("cpRaster").addEventListener("change", () => { $("cpRasterWarn").hidden = !$("cpRaster").checked; });

/* ---------------------------- mode 1: shrink the photos ---------------------------- */

const N = s => PDFName.of(s);

async function recompressImages(doc, lvl, say){
  const ctx = doc.context, IMG = N("Image"), DCT = N("DCTDecode");
  const images = [], smasks = new Set();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(N("Subtype")) !== IMG) continue;
    images.push([ref, obj]);
    const sm = obj.dict.get(N("SMask"));
    if (sm instanceof PDFRef) smasks.add(sm.toString());
  }
  let done = 0, kept = 0, savedBytes = 0;
  for (let n = 0; n < images.length; n++) {
    const [ref, obj] = images[n], d = obj.dict;
    say("Looking at image " + (n + 1) + " of " + images.length + "…");
    if (!safeToReencode(ctx, ref, d, smasks, DCT)) { kept++; continue; }
    let bmp;
    try { bmp = await createImageBitmap(new Blob([obj.contents], { type: "image/jpeg" })); }
    catch (_) { kept++; continue; }                     // a JPEG the browser can't read: leave it
    const k = Math.min(1, lvl.maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(bmp, 0, 0, w, h); bmp.close();
    const nb = await canvasBytes(c, "image/jpeg", lvl.q);
    c.width = c.height = 0;
    if (nb.length > obj.contents.length * 0.9) { kept++; continue; }   // not worth the quality
    d.set(N("Width"), PDFNumber.of(w)); d.set(N("Height"), PDFNumber.of(h));
    d.set(N("ColorSpace"), N("DeviceRGB")); d.set(N("BitsPerComponent"), PDFNumber.of(8));
    d.set(N("Filter"), DCT);
    ctx.assign(ref, PDFRawStream.of(d, nb));
    savedBytes += obj.contents.length - nb.length; done++;
  }
  return { total: images.length, done, kept, savedBytes };
}

// Only plain RGB or grayscale JPEGs are re-encoded. Everything else — CMYK,
// masks, unusual decode settings — is left exactly as it was: a slightly larger
// file beats a page with the wrong colours.
function safeToReencode(ctx, ref, d, smasks, DCT){
  if (smasks.has(ref.toString())) return false;       // a soft mask must stay grayscale
  let f = d.get(N("Filter"));
  if (f instanceof PDFArray) f = f.size() === 1 ? f.get(0) : null;
  if (f !== DCT) return false;
  if (d.get(N("Decode")) || d.get(N("DecodeParms")) || d.get(N("Mask")) || d.get(N("ImageMask"))) return false;
  const bpc = d.get(N("BitsPerComponent"));
  if (bpc && bpc.asNumber() !== 8) return false;
  let cs = d.get(N("ColorSpace"));
  if (cs instanceof PDFRef) cs = ctx.lookup(cs);
  if (cs === N("DeviceRGB") || cs === N("DeviceGray")) return true;
  if (cs instanceof PDFArray && cs.get(0) === N("ICCBased")) {
    const prof = ctx.lookup(cs.get(1));
    const comps = prof && prof.dict && prof.dict.get(N("N"));
    return !!comps && (comps.asNumber() === 3 || comps.asNumber() === 1);
  }
  return false;
}

/* ---------------------------- mode 2: pages as images ---------------------------- */

async function rasterizeAll(bytes, lvl, say, prog){
  const src = await openPdf(bytes);
  const out = await PDFDocument.create();
  for (let i = 1; i <= src.numPages; i++) {
    say("Page " + i + " of " + src.numPages + "…");
    const page = await src.getPage(i);
    const v = page.getViewport({ scale: 1 });          // as displayed, rotation applied
    const r = await rasterize(page, lvl.dpi / 72);
    const img = await out.embedJpg(await canvasBytes(r.canvas, "image/jpeg", lvl.rq));
    r.canvas.width = r.canvas.height = 0;
    out.addPage([v.width, v.height]).drawImage(img, { x: 0, y: 0, width: v.width, height: v.height });
    setProgress(prog, i / src.numPages);
  }
  return out;
}

/* ---------------------------- run ---------------------------- */

$("cpGo").addEventListener("click", () => runJob($("cpGo"), $("cpStatus"), async say => {
  const lvl = LEVELS[$("cpLevel").value], raster = $("cpRaster").checked, prog = $("cpProgress");
  $("cpResult").hidden = true; prog.hidden = !raster; setProgress(prog, 0);
  let doc, report = null;
  if (raster) doc = await rasterizeAll(cp.bytes, lvl, say, prog);
  else { doc = await loadPdf(cp.bytes, cp.name); report = await recompressImages(doc, lvl, say); }
  say("Saving…");
  const bytes = await doc.save({ useObjectStreams: true });
  const before = cp.bytes.length, after = bytes.length;

  const res = $("cpResult"); res.hidden = false;
  if (after >= before * 0.98) {
    cp.result = null;
    $("cpResultText").innerHTML = "";
    $("cpResultText").append(bold("This PDF is already about as small as it gets."),
      document.createElement("br"),
      raster ? "Even as images it came out " + fmtBytes(after) + " — no smaller than the original."
             : "Its size is mostly text and graphics rather than photos, and those are already compressed" +
               (report && report.total ? " (" + report.kept + " of " + report.total + " images couldn't be made meaningfully smaller)." : "."));
    $("cpDownload").hidden = true;
    say("");
    return;
  }
  cp.result = bytes;
  const pct = Math.round((1 - after / before) * 100);
  $("cpResultText").innerHTML = "";
  $("cpResultText").append(bold(fmtBytes(before) + " → " + fmtBytes(after)), " · " + pct + "% smaller",
    document.createElement("br"),
    raster ? "Every page is now an image. Text can no longer be selected or searched."
           : report.done + " of " + report.total + " image" + (report.total === 1 ? "" : "s") + " made smaller" +
             (report.kept ? "; " + report.kept + " left exactly as they were" : "") + ". All text is untouched.");
  $("cpDownload").hidden = false;
  say("");
}));

$("cpDownload").addEventListener("click", () => {
  if (cp.result) download(cp.result, cp.name + " - compressed.pdf");
});
function bold(t){ const b = document.createElement("b"); b.textContent = t; return b; }

Reprint.compress = { cp, recompressImages, safeToReencode, LEVELS };
})();
