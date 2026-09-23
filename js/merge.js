/* Merge any number of PDFs, in an order the user controls. */
(() => {
"use strict";

const items = [];     // { name, bytes, pages, size }

$("mgFile").addEventListener("change", async e => {
  const files = Array.from(e.target.files);
  e.target.value = "";                               // pick the same file again if wanted
  const st = $("mgStatus"); st.classList.remove("err");
  const problems = [];
  for (const f of files) {
    if (!acceptFile(f)) continue;
    try {
      const bytes = await readFile(f);
      const doc = await loadPdf(bytes, f.name);       // fail now, not at merge time
      items.push({ name: f.name, bytes, pages: doc.getPageCount(), size: f.size });
    } catch (err) { problems.push(friendly(err, f.name)); }
  }
  refresh();
  if (problems.length) { st.textContent = problems.join(" "); st.classList.add("err"); }
  else st.textContent = "";
});

function refresh(){
  items.forEach(it => { it.meta = it.pages + " page" + (it.pages === 1 ? "" : "s") + " · " + fmtBytes(it.size); });
  renderFileList($("mgList"), items, { onChange: refresh });
  $("mgEmpty").hidden = items.length > 0;
  const total = items.reduce((s, it) => s + it.pages, 0);
  $("mgGo").disabled = items.length < 2;
  $("mgGo").textContent = items.length < 2 ? "Add at least 2 PDFs"
    : "Merge " + items.length + " files into one PDF (" + total + " pages)";
}

$("mgGo").addEventListener("click", () => runJob($("mgGo"), $("mgStatus"), async say => {
  const out = await PDFDocument.create();
  for (let i = 0; i < items.length; i++) {
    say("Adding " + items[i].name + " (" + (i + 1) + " of " + items.length + ")…");
    const src = await loadPdf(items[i].bytes, items[i].name);
    // one copyPages call per file, so fonts and images shared across its pages are copied once
    (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  }
  const bytes = await out.save({ useObjectStreams: true });
  download(bytes, baseName(items[0].name) + " - merged.pdf");
  say("Done — " + out.getPageCount() + " pages in one file, " + fmtBytes(bytes.length) + ".", "ok");
  refresh();
}));

$("mgClear").addEventListener("click", () => { items.length = 0; refresh(); $("mgStatus").textContent = ""; });

refresh();
Reprint.merge = { items, refresh };
})();
