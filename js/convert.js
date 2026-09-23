/* PDF -> images, and images -> PDF. */
(() => {
"use strict";

/* ============================ PDF -> JPG / PNG ============================ */

const p2i = { bytes: null, pdf: null, name: "", pages: 0 };

$("p2iFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  const st = $("p2iStatus"); st.classList.remove("err"); st.textContent = "";
  try {
    p2i.bytes = await readFile(f);
    p2i.pdf = await openPdf(p2i.bytes, f.name);
    p2i.name = baseName(f.name); p2i.pages = p2i.pdf.numPages;
    $("p2iInfo").textContent = p2i.pages + " page" + (p2i.pages === 1 ? "" : "s") + " · " + fmtBytes(f.size);
    $("p2iGo").disabled = false; $("p2iGo").textContent = "Convert to images";
  } catch (err) {
    st.textContent = friendly(err, f.name); st.classList.add("err");
    $("p2iGo").disabled = true; $("p2iGo").textContent = "Choose a PDF first";
  }
});
$("p2iFormat").addEventListener("change", () => { $("p2iQualityRow").hidden = $("p2iFormat").value !== "jpg"; });

$("p2iGo").addEventListener("click", () => runJob($("p2iGo"), $("p2iStatus"), async say => {
  const idx = parseRanges($("p2iRange").value, p2i.pages);
  const png = $("p2iFormat").value === "png";
  const dpi = +$("p2iDpi").value, q = +$("p2iQuality").value;
  const files = [], digits = String(p2i.pages).length, prog = $("p2iProgress");
  let smallest = dpi;
  prog.hidden = false; setProgress(prog, 0);
  for (let n = 0; n < idx.length; n++) {
    say("Page " + (idx[n] + 1) + " (" + (n + 1) + " of " + idx.length + ")…");
    const page = await p2i.pdf.getPage(idx[n] + 1);
    const r = await rasterize(page, dpi / 72);
    const real = Math.round(r.scale * 72);                 // lower than asked if the page was too big
    smallest = Math.min(smallest, real);
    let bytes = await canvasBytes(r.canvas, png ? "image/png" : "image/jpeg", q);
    bytes = png ? pngWithDpi(bytes, real) : jpegWithDpi(bytes, real);
    files.push({ name: p2i.name + " - page " + String(idx[n] + 1).padStart(digits, "0") + (png ? ".png" : ".jpg"),
                 bytes, type: png ? "image/png" : "image/jpeg" });
    r.canvas.width = r.canvas.height = 0;                  // hand the memory back straight away
    setProgress(prog, (n + 1) / idx.length);
  }
  downloadFiles(files, p2i.name + " - " + (png ? "PNG" : "JPG") + " images.zip");
  say((files.length === 1 ? "Saved 1 image" : "Saved " + files.length + " images in a ZIP file") +
      (smallest < dpi ? ". Some pages were too large for this device at " + dpi + " dpi, so they were made at " +
                        smallest + " dpi instead." : "."), "ok");
}));

/* ============================ JPG / PNG -> PDF ============================ */

const imgs = [];       // { name, thumb, meta, im }

$("i2pFile").addEventListener("change", async e => {
  const files = Array.from(e.target.files);
  e.target.value = "";
  const st = $("i2pStatus"); st.classList.remove("err");
  const problems = [];
  for (const f of files) {
    if (!acceptFile(f)) continue;
    try {
      const im = await imageForPdf(f);
      imgs.push({ name: f.name, thumb: im.url, im, meta: im.width + " × " + im.height });
    } catch (err) {
      problems.push(/\.hei[cf]$/i.test(f.name)
        ? "“" + f.name + "” is an iPhone HEIC photo, which only Safari can open. Use Safari, or set the " +
          "iPhone camera to “Most Compatible” so it saves JPG."
        : friendly(err, f.name));
    }
  }
  refresh();
  st.textContent = problems.join(" "); st.classList.toggle("err", problems.length > 0);
});

function refresh(){
  renderFileList($("i2pList"), imgs, { onChange: refresh });
  $("i2pEmpty").hidden = imgs.length > 0;
  $("i2pGo").disabled = !imgs.length;
  $("i2pGo").textContent = imgs.length ? "Make a PDF from " + imgs.length + " image" + (imgs.length === 1 ? "" : "s")
                                       : "Add some images first";
}

const PAGE = { a4: [595.28, 841.89], letter: [612, 792] };
const A4_LONG = 841.89;

// EXIF orientation -> counter-clockwise rotation to draw the stored pixels upright.
const EXIF_ROT = { 1: 0, 3: 180, 6: 270, 8: 90 };

// pdf-lib rotates about (x,y); shift the anchor so the image keeps its footprint.
function placeRotated(page, image, box, rot){
  const { x, y, w, h } = box;
  const at = {
    0:   { x, y, width: w, height: h },
    90:  { x: x + w, y, width: h, height: w },
    180: { x: x + w, y: y + h, width: w, height: h },
    270: { x, y: y + h, width: h, height: w }
  }[rot];
  page.drawImage(image, Object.assign(at, { rotate: degrees(rot) }));
}

$("i2pGo").addEventListener("click", () => runJob($("i2pGo"), $("i2pStatus"), async say => {
  const out = await PDFDocument.create();
  const size = $("i2pSize").value, orient = $("i2pOrient").value, margin = mm2pt(+$("i2pMargin").value);
  let lossless = 0;
  for (let n = 0; n < imgs.length; n++) {
    say("Adding image " + (n + 1) + " of " + imgs.length + "…");
    let im = imgs[n].im;
    // mirrored orientations (2, 4, 5, 7) are rare; bake those into the pixels instead
    if (EXIF_ROT[im.orientation] === undefined) {
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
      c.getContext("2d").drawImage(im.img, 0, 0);
      im = Object.assign({}, im, { kind: "jpg", bytes: await canvasBytes(c, "image/jpeg", 0.95), orientation: 1 });
    }
    const image = im.kind === "png" ? await out.embedPng(im.bytes) : await out.embedJpg(im.bytes);
    if (im === imgs[n].im && !im.converted) lossless++;
    const iw = im.width * 0.75, ih = im.height * 0.75;    // as displayed, 96 dpi -> points

    let pw, ph;
    if (size === "fit") {
      const k = Math.min(1, A4_LONG / Math.max(iw, ih));   // never a page bigger than A4's long side
      pw = iw * k + 2 * margin; ph = ih * k + 2 * margin;
    } else {
      [pw, ph] = PAGE[size];
      const land = orient === "landscape" || (orient === "auto" && iw > ih);
      if (land) [pw, ph] = [ph, pw];
    }
    const s = Math.min((pw - 2 * margin) / iw, (ph - 2 * margin) / ih);
    const w = iw * s, h = ih * s;
    const page = out.addPage([pw, ph]);
    placeRotated(page, image, { x: (pw - w) / 2, y: (ph - h) / 2, w, h }, EXIF_ROT[im.orientation]);
  }
  const bytes = await out.save({ useObjectStreams: true });
  download(bytes, (imgs.length === 1 ? baseName(imgs[0].name) : "images") + ".pdf");
  say("Done — " + imgs.length + " page" + (imgs.length === 1 ? "" : "s") + ", " + fmtBytes(bytes.length) + "." +
      (lossless === imgs.length ? " Every JPG and PNG went in untouched, at full quality." : ""), "ok");
}));
$("i2pClear").addEventListener("click", () => { imgs.length = 0; refresh(); $("i2pStatus").textContent = ""; });
$("i2pSize").addEventListener("change", () => { $("i2pOrientRow").hidden = $("i2pSize").value === "fit"; });

refresh();
Reprint.convert = { p2i, imgs, placeRotated, EXIF_ROT };
})();
