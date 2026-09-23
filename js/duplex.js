/* Print both sides on a single-sided printer. */
(() => {
"use strict";

const dx = { bytes: null, name: "document", pages: 0 };

$("dxFile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!acceptFile(f)) { e.target.value = ""; return; }
  $("dxInfo").classList.remove("err");
  try {
    const bytes = await readFile(f);
    const doc = await loadPdf(bytes, f.name);
    dx.bytes = bytes; dx.name = baseName(f.name); dx.pages = doc.getPageCount();
    const sheets = Math.ceil(dx.pages / 2);
    $("dxInfo").textContent =
      dx.pages + " page(s) → " + sheets + " sheet(s) of paper" +
      (dx.pages % 2 ? ", and the back of the last sheet stays blank." : ".");
    $("dxGo").disabled = false;
    $("dxGo").textContent = "Split into front and back files";
  } catch (err) {
    $("dxInfo").textContent = friendly(err, f.name); $("dxInfo").classList.add("err");
    $("dxGo").disabled = true; $("dxGo").textContent = "Choose a PDF first";
  }
});

$("dxGo").addEventListener("click", () => runJob($("dxGo"), $("dxStatus"), async say => {
  say("Splitting…");
  const src = await loadPdf(dx.bytes);
  const n = src.getPageCount(), sheets = Math.ceil(n / 2);
  const flip180 = $("dxFlip").value === "short";

  // Sheet i carries page 2i on the front and page 2i+1 on the back (0-based).
  // The back list is always padded to one entry per sheet, so the two stacks
  // can never drift apart when the page count is odd.
  const frontIdx = [], backSlots = [];
  for (let i = 0; i < sheets; i++) {
    frontIdx.push(2 * i);
    const b = 2 * i + 1;
    const cb = src.getPage(2 * i).getCropBox();      // a blank back matches the visible front
    backSlots.push({ idx: b < n ? b : -1, size: { width: cb.width, height: cb.height } });
  }

  const fronts = await PDFDocument.create();
  (await fronts.copyPages(src, frontIdx)).forEach(p => fronts.addPage(p));

  const backs = await PDFDocument.create();
  const copied = await backs.copyPages(src, backSlots.filter(s => s.idx >= 0).map(s => s.idx));
  let k = 0;
  const seq = backSlots.map(s => ({ page: s.idx >= 0 ? copied[k++] : null, size: s.size }));
  if ($("dxOrder").value === "reverse") seq.reverse();
  for (const s of seq) {
    if (s.page) {
      if (flip180) s.page.setRotation(degrees((s.page.getRotation().angle + 180) % 360));
      backs.addPage(s.page);
    } else {
      backs.addPage([s.size.width, s.size.height]);   // blank back of the final sheet
    }
  }

  const frontBytes = await fronts.save(), backBytes = await backs.save();
  const files = [
    { name: dx.name + " - 1 FRONTS.pdf", bytes: frontBytes, type: "application/pdf" },
    { name: dx.name + " - 2 BACKS.pdf", bytes: backBytes, type: "application/pdf" }
  ];
  if ($("dxCombined").checked) {
    const comb = await PDFDocument.create();
    for (const bytes of [frontBytes, backBytes]) {
      const d = await PDFDocument.load(bytes);
      (await comb.copyPages(d, d.getPageIndices())).forEach(p => comb.addPage(p));
    }
    files.push({ name: dx.name + " - COMBINED.pdf", bytes: await comb.save(), type: "application/pdf" });
  }
  // Separate downloads, not a ZIP: people print these straight from the downloads bar.
  files.forEach((f, i) => setTimeout(() => download(f.bytes, f.name), i * 400));

  say("Ready. Print the FRONTS file, put the stack back in flipped over, then print the BACKS file. " +
      sheets + " sheet(s), " + ($("dxOrder").value === "reverse" ? "backs reversed" : "backs in order") +
      ", " + (flip180 ? "turned 180° for short-edge flipping." : "upright for long-edge flipping."), "ok");
}));

$("dxTest").addEventListener("click", () => runJob($("dxTest"), $("dxStatus"), async say => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.1, 0.1, 0.12), grey = rgb(0.45, 0.45, 0.5);

  ["FRONT", "BACK"].forEach((word, i) => {
    const W = 595.28, H = 841.89, cx = W / 2;
    const page = doc.addPage([W, H]);
    const w = font.widthOfTextAtSize(word, 90);
    page.drawText(word, { x: cx - w / 2, y: H / 2 - 30, size: 90, font, color: ink });

    // arrow pointing at the top edge of the sheet
    const tip = H - 70;
    page.drawLine({ start: { x: cx, y: tip - 150 }, end: { x: cx, y: tip }, thickness: 6, color: ink });
    page.drawLine({ start: { x: cx - 28, y: tip - 34 }, end: { x: cx, y: tip }, thickness: 6, color: ink });
    page.drawLine({ start: { x: cx + 28, y: tip - 34 }, end: { x: cx, y: tip }, thickness: 6, color: ink });

    const cap = "THIS EDGE WENT INTO THE PRINTER FIRST";
    const cw = body.widthOfTextAtSize(cap, 11);
    page.drawText(cap, { x: cx - cw / 2, y: tip - 178, size: 11, font: body, color: grey });

    const note = i === 0
      ? "Print ONLY this page. Then put this same sheet back in the tray, flipped the way you normally would, and print only page 2."
      : "Compare: if BACK is upright and its arrow points the same way as FRONT's, choose Long edge. If BACK is upside down, choose Short edge.";
    wrap(page, note, body, 11, 60, 150, W - 120, grey);
    page.drawText("Reprint · feed test · page " + (i + 1) + " of 2", { x: 60, y: 45, size: 9, font: body, color: grey });
  });

  download(await doc.save(), "reprint-feed-test.pdf");
  say("Feed test downloaded. Print page 1 only, re-feed that sheet, then print page 2 only.", "ok");
}));

function wrap(page, text, font, size, x, y, maxW, color){
  let line = "", ly = y;
  for (const wd of text.split(" ")) {
    const t = line ? line + " " + wd : wd;
    if (font.widthOfTextAtSize(t, size) > maxW) {
      page.drawText(line, { x, y: ly, size, font, color });
      line = wd; ly -= size * 1.5;
    } else line = t;
  }
  if (line) page.drawText(line, { x, y: ly, size, font, color });
}

Reprint.duplex = { dx };
})();
