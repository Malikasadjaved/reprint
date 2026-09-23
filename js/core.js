/* Reprint — shared helpers.

   Plain scripts rather than ES modules, on purpose: modules refuse to load from
   file://, and "open index.html from a USB stick" is a promise this project
   keeps. Everything in this file is global; each tool lives in its own file and
   exposes itself on window.Reprint.                                            */
"use strict";

const { PDFDocument, PDFName, PDFNumber, PDFRawStream, degrees, rgb, StandardFonts } = PDFLib;
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

// Opened straight from a folder (file://), Chrome refuses to start pdf.js's worker
// thread and every page render hangs forever. With the worker code already on the
// page, pdf.js runs it on the main thread instead — slower on very large files, but
// it works. Websites keep the real worker.
const pdfWorkerReady = location.protocol !== "file:" ? Promise.resolve() : new Promise(resolve => {
  const s = document.createElement("script");
  s.src = PDFJS_WORKER;
  s.integrity = "sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==";
  s.crossOrigin = "anonymous"; s.referrerPolicy = "no-referrer";
  s.onload = s.onerror = () => resolve();
  document.head.appendChild(s);
});

const Reprint = window.Reprint = {};
const $ = id => document.getElementById(id);
const MM = 25.4 / 72;                        // PDF points -> millimetres
const mm2pt = v => v / MM;
const pt2mm = v => v * MM;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Phones and tablets get lower limits: they run out of memory long before a desktop does.
const IS_MOBILE = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
const MAX_PIXELS = IS_MOBILE ? 16e6 : 50e6;  // iOS Safari refuses canvases much above 16.7M pixels
const SIZE_WARN = IS_MOBILE ? 50e6 : 250e6;

/* ---------------------------- messages people can act on ---------------------------- */

class UserError extends Error {}

function friendly(err, fileName){
  if (err instanceof UserError) return err.message;
  const name = (err && err.name) || "", msg = String((err && err.message) || err);
  const who = fileName ? "“" + fileName + "”" : "This PDF";
  if (name === "PasswordException" || /encrypt/i.test(msg))
    return who + " is password-protected. Open it in your PDF reader, save a copy without the password, and try that.";
  if (name === "InvalidPDFException" || /No PDF header|Failed to parse|Invalid PDF|Invalid object/i.test(msg))
    return who + " doesn't look like a working PDF — it may be damaged, or not a PDF at all.";
  if (/memory|allocation|too large/i.test(msg))
    return "Your device ran out of memory. Try a smaller file, fewer pages, or a lower resolution.";
  return "Something went wrong" + (fileName ? " with “" + fileName + "”" : "") +
         ". The technical details are in the browser console.";
}

function fmtBytes(n){
  if (n < 1024) return n + " B";
  if (n < 1048576) return Math.round(n / 1024) + " KB";
  return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
}
const baseName = f => String(f).replace(/\.[^.\\/]+$/, "");

/* ---------------------------- files ---------------------------- */

function acceptFile(file){
  if (file.size <= SIZE_WARN) return true;
  return confirm("“" + file.name + "” is " + fmtBytes(file.size) + ". Files this large can make " +
    (IS_MOBILE ? "a phone" : "the browser") + " run out of memory and close the page.\n\nTry it anyway?");
}
async function readFile(file){ return new Uint8Array(await file.arrayBuffer()); }
const isPdfFile = f => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

async function loadPdf(bytes, name){          // pdf-lib: for building and editing
  try { return await PDFDocument.load(bytes); }
  catch (e) { console.error(e); throw new UserError(friendly(e, name)); }
}
async function openPdf(bytes, name){          // pdf.js: for drawing pages
  await pdfWorkerReady;
  // pdf.js hands the buffer to its worker and detaches it, so give it a copy.
  try { return await pdfjsLib.getDocument({ data: bytes.slice() }).promise; }
  catch (e) { console.error(e); throw new UserError(friendly(e, name)); }
}

function download(bytes, name, type){
  const url = URL.createObjectURL(new Blob([bytes], { type: type || "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// One file downloads as itself; several come as one ZIP rather than a burst of
// downloads the browser may block.
function downloadFiles(files, zipName){
  if (files.length === 1) download(files[0].bytes, files[0].name, files[0].type);
  else download(makeZip(files), zipName, "application/zip");
}

/* ---------------------------- rendering ---------------------------- */

// intent "print" matters: pdf.js paces "display" renders with requestAnimationFrame,
// which stops completely in a background tab — a long conversion would freeze the
// moment the user looked at another tab. Print renders run to completion.
async function rasterize(page, scale, opts){
  opts = opts || {};
  const rotation = opts.rotation === undefined ? page.rotate : opts.rotation;
  let vp = page.getViewport({ scale, rotation });
  let clamped = false;
  if (vp.width * vp.height > MAX_PIXELS) {
    vp = page.getViewport({ scale: scale * Math.sqrt(MAX_PIXELS / (vp.width * vp.height)), rotation });
    clamped = true;
  }
  const c = opts.canvas || document.createElement("canvas");
  c.width = Math.max(1, Math.floor(vp.width));
  c.height = Math.max(1, Math.floor(vp.height));
  const ctx = c.getContext("2d", { willReadFrequently: !!opts.readBack });
  await page.render({
    canvasContext: ctx, viewport: vp, intent: "print",
    background: opts.transparent ? "rgba(0,0,0,0)" : "#ffffff"
  }).promise;
  return { canvas: c, scale: vp.scale, clamped };
}

function canvasBytes(canvas, type, quality){
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob) { reject(new UserError("Your device ran out of memory making that image. Try a lower resolution.")); return; }
    blob.arrayBuffer().then(b => resolve(new Uint8Array(b)), reject);
  }, type, quality));
}

/* ---------------------------- bytes, CRC, ZIP ---------------------------- */

function concatBytes(parts){
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b){
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// Minimal "stored" ZIP (no compression). The contents are PDFs, JPEGs and PNGs,
// which are compressed already, so deflating them again would buy almost nothing
// — and this keeps the project free of another dependency.
function makeZip(files){
  const enc = new TextEncoder(), local = [], central = [];
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.bytes, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true);                    // bit 11: file names are UTF-8
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true);
    local.push(new Uint8Array(lh.buffer), name, data);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  let cdSize = 0; for (const c of central) cdSize += c.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return concatBytes(local.concat(central, [new Uint8Array(end.buffer)]));
}

/* ---------------------------- image resolution metadata ----------------------------
   Canvas encoders write no DPI, so Photoshop and Word assume 72 and a 300 dpi scan
   arrives four times too large. Writing the real resolution in fixes that.        */

function pngWithDpi(png, dpi){
  const ppm = Math.round(dpi / 0.0254);               // PNG stores pixels per metre
  const chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);            // "pHYs"
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // replace an existing pHYs if there is one; otherwise insert it after IHDR
  const pv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let o = 8; o + 8 <= png.length;) {
    const len = pv.getUint32(o);
    const type = String.fromCharCode(png[o + 4], png[o + 5], png[o + 6], png[o + 7]);
    if (type === "pHYs") return concatBytes([png.subarray(0, o), chunk, png.subarray(o + 12 + len)]);
    if (type === "IDAT" || type === "IEND") break;
    o += 12 + len;
  }
  return concatBytes([png.subarray(0, 33), chunk, png.subarray(33)]);   // 8 signature + 25 IHDR
}

function jpegWithDpi(jpg, dpi){
  const b = jpg.slice();
  // JFIF APP0: units at byte 13 (1 = dots per inch), then X and Y density
  if (b[2] === 0xFF && b[3] === 0xE0 && b[6] === 0x4A && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
  }
  return b;
}

/* ---------------------------- images ---------------------------- */

function sniffImage(b){
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return "png";
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return "jpg";
  return null;
}

// Phone photos are usually stored sideways with an EXIF "rotate me" flag. Browsers
// honour it on screen; a PDF embeds the raw pixels and would print them sideways.
function exifOrientation(b){
  if (b[0] !== 0xFF || b[1] !== 0xD8) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xFF) return 1;
    const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xDA) return 1;                   // image data starts: no EXIF found
    if (marker === 0xE1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 &&
        b[i + 7] === 0x66 && b[i + 8] === 0 && b[i + 9] === 0) {
      const t = i + 10, le = b[t] === 0x49;          // "II" little-endian, "MM" big-endian
      const u16 = o => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
      const u32 = o => le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
                          : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      const ifd = t + u32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 12 > b.length) break;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

function loadImg(src){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new UserError(
      "That image couldn't be opened. It may be damaged, or in a format this browser can't read."));
    img.src = src;
  });
}

function hasAlpha(ctx, w, h){
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

// Something pdf-lib can embed. PNG and JPEG go in untouched, with no quality loss;
// anything else the browser can decode (WebP, GIF, BMP, AVIF...) is converted —
// to PNG if it has transparency, JPEG if not. `width`/`height` are as displayed.
async function imageForPdf(file){
  const bytes = await readFile(file);
  const url = URL.createObjectURL(file);
  const img = await loadImg(url);
  const w = img.naturalWidth, h = img.naturalHeight;
  const kind = sniffImage(bytes);
  if (kind === "png") return { kind, bytes, width: w, height: h, orientation: 1, url, img };
  if (kind === "jpg") return { kind, bytes, width: w, height: h, orientation: exifOrientation(bytes), url, img };
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const alpha = hasAlpha(ctx, w, h);
  const out = await canvasBytes(c, alpha ? "image/png" : "image/jpeg", 0.92);
  return { kind: alpha ? "png" : "jpg", bytes: out, width: w, height: h, orientation: 1, url, img, converted: true };
}

// Same, but with any EXIF rotation applied to the pixels, for places that can't
// rotate the drawing itself.
async function uprightImage(file){
  const im = await imageForPdf(file);
  if (im.orientation === 1) return im;
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
  c.getContext("2d").drawImage(im.img, 0, 0);        // the browser applies the rotation here
  return Object.assign(im, { kind: "jpg", bytes: await canvasBytes(c, "image/jpeg", 0.95), orientation: 1 });
}

/* ---------------------------- page ranges ---------------------------- */

// "1-3, 7, 10-" -> [0,1,2,6,9,10,...]. Order is kept as typed; repeats are dropped.
function parseRanges(text, count){
  const s = String(text || "").trim().replace(/\s*[-–—]\s*/g, "-");
  if (!s || /^all$/i.test(s)) return Array.from({ length: count }, (_, i) => i);
  const out = [], seen = new Set();
  const add = i => { if (!seen.has(i)) { seen.add(i); out.push(i); } };
  for (const tok of s.split(/[\s,;]+/).filter(Boolean)) {
    let m;
    if ((m = tok.match(/^(\d+)$/))) {
      const n = +m[1];
      if (n < 1 || n > count) throw new UserError(pageMissing(n, count));
      add(n - 1);
    } else if ((m = tok.match(/^(\d*)-(\d*)$/)) && (m[1] || m[2])) {
      const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : count;
      if (a < 1 || a > count) throw new UserError(pageMissing(a, count));
      if (b < 1 || b > count) throw new UserError(pageMissing(b, count));
      if (a > b) throw new UserError("“" + tok + "” runs backwards — did you mean " + b + "-" + a + "?");
      for (let i = a; i <= b; i++) add(i - 1);
    } else {
      throw new UserError("I couldn't understand “" + tok + "”. Use page numbers like 1-3, 7, 10-12.");
    }
  }
  return out;
}
function pageMissing(n, count){
  return "There is no page " + n + " — this document has " + count + " page" + (count === 1 ? "" : "s") + ".";
}

/* ---------------------------- running a job ---------------------------- */

// Disable the button (with a spinner, never a text swap — several tools set
// their own label depending on state, and clobbering it on completion would
// undo that), keep the status line honest, and turn any failure into a
// sentence rather than a stack trace.
//
// `say(text, kind)` — kind is "ok" (green, a finished result), "warn" (amber,
// stopped short of an error) or omitted (a plain progress line). Errors from
// a thrown UserError or exception are always styled "err" automatically.
async function runJob(btn, statusEl, job){
  if (btn.dataset.busy) return;
  btn.dataset.busy = "1"; btn.disabled = true; btn.classList.add("busy");
  if (statusEl) statusEl.className = "note";
  const say = (t, kind) => {
    if (!statusEl) return;
    statusEl.textContent = (kind === "ok" ? "✓ " : "") + t;
    statusEl.className = "note" + (kind ? " " + kind : "");
  };
  try { await job(say); }
  catch (e) { console.error(e); say(friendly(e), "err"); }
  finally { delete btn.dataset.busy; btn.disabled = false; btn.classList.remove("busy"); }
}
function setProgress(el, frac){ if (el) el.firstElementChild.style.width = (clamp(frac, 0, 1) * 100) + "%"; }

// A reorderable list of files, shared by Merge and Images-to-PDF.
function renderFileList(ul, items, opts){
  ul.innerHTML = "";
  items.forEach((it, i) => {
    const li = document.createElement("li");
    const num = document.createElement("span"); num.className = "num"; num.textContent = i + 1; li.appendChild(num);
    if (it.thumb) { const im = document.createElement("img"); im.src = it.thumb; im.alt = ""; li.appendChild(im); }
    const nm = document.createElement("span"); nm.className = "name"; nm.textContent = it.name; nm.title = it.name; li.appendChild(nm);
    const meta = document.createElement("span"); meta.className = "meta"; meta.textContent = it.meta || ""; li.appendChild(meta);
    const ctl = document.createElement("span"); ctl.className = "ctl";
    const mk = (txt, label, fn, dis) => {
      const b = document.createElement("button"); b.className = "icon"; b.textContent = txt;
      b.setAttribute("aria-label", label + " " + it.name); b.disabled = !!dis;
      b.addEventListener("click", fn); ctl.appendChild(b);
    };
    mk("↑", "Move up", () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; opts.onChange(); }, i === 0);
    mk("↓", "Move down", () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; opts.onChange(); }, i === items.length - 1);
    mk("✕", "Remove", () => { items.splice(i, 1); opts.onChange(); });
    li.appendChild(ctl);
    ul.appendChild(li);
  });
}

/* ---------------------------- navigation ---------------------------- */

const HOME = "home";
const SITE_TITLE = "Reprint — print on pre-printed pages, plus private PDF tools";
let routed = false;
function route(){
  const want = (location.hash || "").slice(1) || HOME;
  const id = $("tool-" + want) ? want : HOME;
  document.querySelectorAll(".tool").forEach(s => { s.hidden = s.id !== "tool-" + id; });
  // the specific tool link, wherever it appears (desktop dropdown panel, mobile menu)
  document.querySelectorAll(".navpanel a, .mobileMenu a:not(.navhome)").forEach(a =>
    a.classList.toggle("active", a.getAttribute("href") === "#" + id));
  // "All tools" itself, on the home page
  document.querySelectorAll(".navhome").forEach(a => a.classList.toggle("active", id === HOME));
  // the group a tool belongs to, e.g. "Pages ▾" stays highlighted while any of
  // Merge / Delete-add-extract / Crop is open, so people can tell where they are
  document.querySelectorAll(".navgroup").forEach(g =>
    g.classList.toggle("active", (g.dataset.tools || "").split(",").includes(id)));
  document.title = id === HOME ? SITE_TITLE
    : $("tool-" + id).querySelector(".tooltitle").textContent + " — free, private, no upload · Reprint";
  // arriving at a tool from a card halfway down the home page should start at its top
  if (routed) window.scrollTo(0, 0);
  routed = true;
  closeNav();
  window.dispatchEvent(new CustomEvent("reprint:tool", { detail: id }));
}
window.addEventListener("hashchange", route);

/* ---------------------------- header dropdowns ----------------------------
   Desktop: four small group menus ("Printing", "Pages", "Convert", "Shrink").
   Below 760px the whole toolbar-nav is hidden by CSS and .menuBtn opens
   .mobileMenu instead — same tools, grouped the same way, as one scrollable
   sheet rather than four separate small dropdowns (which are fiddly to tap). */

function closeNav(){
  document.querySelectorAll(".navgroup.open").forEach(g => {
    g.classList.remove("open"); g.querySelector("button").setAttribute("aria-expanded", "false");
  });
  const mm = $("mobileMenu"), mb = $("menuBtn");
  if (mm && mm.classList.contains("open")) {
    mm.classList.remove("open"); mm.hidden = true;
    mb.setAttribute("aria-expanded", "false");
    $("menuIcon").setAttribute("href", "#i-menu");
  }
}

document.querySelectorAll(".navgroup > button").forEach(btn => {
  btn.addEventListener("click", e => {
    e.stopPropagation();
    const group = btn.parentElement, wasOpen = group.classList.contains("open");
    closeNav();                                       // only one thing open at a time
    if (!wasOpen) { group.classList.add("open"); btn.setAttribute("aria-expanded", "true"); }
  });
});

if ($("menuBtn")) $("menuBtn").addEventListener("click", e => {
  e.stopPropagation();
  const mm = $("mobileMenu"), open = mm.classList.contains("open");
  closeNav();
  if (!open) {
    mm.hidden = false; mm.classList.add("open");
    $("menuBtn").setAttribute("aria-expanded", "true");
    $("menuIcon").setAttribute("href", "#i-close");
  }
});

// route()'s own closeNav() covers a real navigation, but clicking a link to the
// page already open fires no hashchange at all — close explicitly on any link click
document.querySelectorAll(".navpanel a, .mobileMenu a").forEach(a => a.addEventListener("click", closeNav));
document.addEventListener("click", e => {
  if (!e.target.closest(".navgroup, .mobileMenu, .menuBtn")) closeNav();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") closeNav(); });
// a group's own panel links navigating via hashchange already calls closeNav()
// through route(); this only additionally covers resizing PAST the mobile
// breakpoint mid-use (e.g. rotating a tablet) — not every resize, which on a
// phone also fires when the browser's own address bar hides while scrolling,
// and would otherwise slam the menu shut under the user's thumb
let wasMobile = matchMedia("(max-width: 759px)").matches;
window.addEventListener("resize", () => {
  const isMobile = matchMedia("(max-width: 759px)").matches;
  if (isMobile !== wasMobile) closeNav();
  wasMobile = isMobile;
});
route();

/* ---------------------------- theme ---------------------------- */

// Three states, because "follow my device" is the right default and an override
// is only occasionally wanted. Stored locally; it never leaves the browser.
const THEME_KEY = "reprint-theme";
const THEMES = { system: ["#i-auto", "Theme: follows your device"],
                 light:  ["#i-sun",  "Theme: always light"],
                 dark:   ["#i-moon", "Theme: always dark"] };
let themeMode = "system";
try { themeMode = localStorage.getItem(THEME_KEY) || "system"; } catch (_) {}
if (!THEMES[themeMode]) themeMode = "system";

function applyTheme(){
  const [icon, label] = THEMES[themeMode];
  const root = document.documentElement;
  if (themeMode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", themeMode);
  const use = $("themeIcon"), btn = $("themeBtn");
  if (use) use.setAttribute("href", icon);
  if (btn) { btn.title = label + " — click to change"; btn.setAttribute("aria-label", label); }
  try { localStorage.setItem(THEME_KEY, themeMode); } catch (_) {}
}
applyTheme();
if ($("themeBtn")) $("themeBtn").addEventListener("click", () => {
  themeMode = themeMode === "system" ? "light" : themeMode === "light" ? "dark" : "system";
  applyTheme();
});

/* ---------------------------- file drop zones ----------------------------
   The file input lies invisible across the whole zone, so clicking and
   dropping are the browser's own behaviour. This only adds the highlight
   while dragging and the name of what was chosen.                        */

document.querySelectorAll(".drop").forEach(zone => {
  const input = zone.querySelector("input[type=file]");
  if (!input) return;
  const picked = zone.nextElementSibling && zone.nextElementSibling.classList.contains("picked")
    ? zone.nextElementSibling : null;
  ["dragenter", "dragover"].forEach(t => input.addEventListener(t, () => zone.classList.add("over")));
  ["dragleave", "drop", "change", "blur"].forEach(t => input.addEventListener(t, () => zone.classList.remove("over")));
  input.addEventListener("change", () => {
    if (!picked) return;
    const f = input.files;
    picked.textContent = !f || !f.length ? ""
      : f.length === 1 ? f[0].name + " · " + fmtBytes(f[0].size)
      : f.length + " files chosen";
  });
});
