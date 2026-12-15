# Reprint

**Stop feeding the same sheet through the printer twice.**

Reprint started with one everyday office problem, and grew a full set of PDF tools around it:

1. You print a document, then put that printed page **back** into the printer to add a second piece
   of content into its blank area. It jams, it prints crooked, and one mis-feed ruins the sheet.
   Reprint puts both contents into **one** PDF, so you print once.
2. Your printer only prints one side. Reprint splits the document into correctly ordered front and
   back files, so manual double-siding stops being guesswork.
3. And the tools you need around those jobs: **merge**, **delete, add and extract pages**, **crop**,
   **PDF ↔ JPG**, **remove a white background** for Photoshop, and **compress**.

**Try it: <https://malikasadjaved.github.io/reprint/>**

- Runs entirely in your browser — **no server, no upload, no account**. Your documents never leave
  your computer.
- No installation and no account.
- Millimetre-accurate, and every operation is verified against the PDF's own coordinate space.
- Free to use. The source code is proprietary — see [License](#license).

---

## For everyone: the simplest possible way to use this

**You don't need to install anything or understand anything technical.** Open the link above. The first page lists every tool as a card — click the one you want, or
use the bar along the top to switch at any time. Each tool then walks you through numbered steps,
and they all work the same way: **choose your file → pick options → download.**

The round button at the top right switches between light and dark; by default it follows your
device.

### Add something to a page you already print

1. Choose **Add to a printed page**.
2. First **Choose File**: the page you already print. Second: the image or PDF you want to add.
3. Click **Find the blank area for me** — Reprint puts your content in the empty space by itself.
   Or drag the green box where you want it.
4. Click **Download merged PDF** and print that. No re-feeding.

### Print both sides on a one-sided printer

1. Choose **Print both sides**, pick your PDF, click **Split into front and back files**.
2. Print the **FRONTS** file. Flip the stack, put it back in the tray. Print the **BACKS** file.

**Do the feed test first** — it tells you your printer's behaviour using one sheet of paper — and
**always try a long job on 4 sheets of scrap paper first.** Printers differ.

### Everything else, in one line each

| I want to… | Use | You get |
|---|---|---|
| Join several PDFs into one | **Merge** | One PDF, in the order you set |
| Remove pages, add a blank page, or add pages from another PDF | **Delete, add & extract** | The edited PDF |
| Save only some pages — say 1-3 and 7 — as a separate file | **Delete, add & extract** → type `1-3, 7` | A new PDF with just those pages |
| Cut a page or photo down to size — A5, ID card, passport photo, anything | **Crop** | The cropped PDF or image |
| Turn PDF pages into pictures | **PDF → JPG** | JPG or PNG images (a ZIP if there are several) |
| Turn photos or scans into a PDF | **JPG → PDF** | One PDF, a photo per page, the right way up |
| Put an InPage or Word page into Photoshop without the white background | **Remove white background** | A PNG with only the text, background see-through |
| Make a PDF small enough to email or upload | **Compress** | A smaller PDF, text still sharp |

---

## Features

### Add content to an already-printed page

| | |
|---|---|
| **Automatic blank-area detection** | One click: Reprint reads the page, finds the empty space and drops your content into it, scaled to fit and centred. Click again to cycle through the other empty areas it found — each one outlined on the preview. |
| **Any image, or a PDF** | JPG, PNG, WebP, GIF, BMP or a PDF page. Phone photos come out the right way up. |
| **Drag-and-drop placement** | Drag the box, or type exact millimetres. Corner handles resize; hold Shift to keep the shape. |
| **Rotation** | 0°, 90°, 180°, 270°, each landing on precisely the footprint you drew. |
| **Position presets** | Top half, bottom half, quadrants, centre, full page, and fit-to-aspect-ratio. |
| **Alignment test sheet** | Stamps a labelled 10 mm grid on your page so you can read the right coordinates straight off the paper. |
| **Saved positions** | Printing the same form every month? Save the position once and load it next time. It's a small file you can email to whoever else prints that form, and Reprint warns you if you load it onto a different page size. |
| **Printer offset** | One global nudge in tenths of a millimetre to correct a printer that feeds slightly off. |
| **Multi-page** | Copy one placement to every page, or map content page *n* onto base page *n*. |
| **Vector output** | Content is embedded as a Form XObject — real text and graphics, not a screenshot. Stays sharp, stays searchable. |

### Manual duplex

| | |
|---|---|
| **Correct page ordering** | Fronts and backs split into two files, already in printing order. |
| **Re-feed direction** | Reverse order (most printers) or same order. |
| **Flip edge** | Long edge for upright backs, short edge to turn the backs 180°. |
| **Odd page counts** | A 7-page document becomes 4 sheets with a blank back, padded automatically so the two stacks can never drift out of alignment. |
| **Feed test sheet** | A 2-page test that tells you your printer's behaviour using one sheet of paper. |

### Page tools

| | |
|---|---|
| **Merge** | Any number of PDFs, reordered with arrows. Fonts and images shared within a file are copied once, so merged files stay lean. |
| **Delete, add & extract** | Thumbnails of every page. Select (Shift for a run), delete, rotate, move, add a blank page, or add pages from another PDF. Save a range like `1-3, 7, 10-`, just the selected pages, one PDF per page, or the whole edited file. Nothing is built until you save, so every edit is instant and your original is never touched. |
| **Crop** | Drag a box, or type exact sizes. Standard sizes (A4, A5, A6, Letter, Legal, ID card, passport photo) and shapes (square, 4:3, 16:9, A-paper). Every page the same, or page by page — and in page-by-page mode, only the pages you actually adjust are changed. Works on images too. |

### Conversion

| | |
|---|---|
| **PDF → JPG / PNG** | 96 to 600 dpi, any page range. Each image records its real resolution, so Word and Photoshop place it at the right physical size. Several pages come as one ZIP. |
| **JPG / PNG → PDF** | JPG and PNG files go in **byte-for-byte untouched** — no re-compression, no quality loss. Phone photos stored sideways are turned upright losslessly, in the PDF itself. A4, Letter, or pages shaped to each image; margins optional. |
| **Remove the white background** | For pages made in InPage, Word or Corel. Not a threshold: each pixel is split into "how much ink" and "what colour ink" by mathematically removing the white paper, so soft edges and coloured text survive. **Laid back on white, the PNG matches the original page exactly** — measured at 0 difference on every pixel. Trims to the text, records its resolution for Photoshop, and has an optional clean-up for off-white scans. |

### Compress

| | |
|---|---|
| **Keep text sharp** (default) | Re-encodes the photos inside the PDF smaller and scales oversized ones down. Text, vector graphics and links are untouched. |
| **Safe by design** | Only plain RGB or grayscale JPEGs are touched. CMYK images, transparency masks and anything unusual are left exactly as they were — a slightly bigger file beats wrong colours. |
| **Maximum mode** | Turns each page into an image for the smallest possible file, with a clear warning that the text will no longer be selectable or searchable. Never used unless you tick it. |
| **Honest results** | Shows before and after sizes. If a PDF can't be made meaningfully smaller, it says so instead of handing you an identical file. |

---

## Troubleshooting

**It printed a few millimetres off.**
That's the printer's paper feed, not the file. Put the correction into **Printer offset** once and it
shifts every placement at export.

**My PDF won't open.**
Password-protected PDFs must be unlocked first: open it in your PDF reader and save a copy without the
password.

**My iPhone photo won't open.**
iPhones save HEIC photos, which only Safari can read. Use Safari, or set the iPhone camera to *Most
Compatible* so it saves JPG.

**Compress didn't make it much smaller.**
The PDF's size is mostly text and graphics rather than photos, and those are already compressed.
*Maximum* mode will shrink it further, at the cost of the text no longer being text.

**It's slow or crashes on my phone.**
Phones have far less memory than computers. Reprint warns you before opening a very large file and
automatically lowers the resolution when a page would be too big for the device — but a 200 MB scan
is still best handled on a computer.

**My page previews sideways in "Add to a printed page".**
That PDF carries a page-rotation flag. That tool previews it in the unrotated space your content is
actually placed into, and says so on screen. Trust the numbers, not the orientation.

---

## Deploying (Cloudflare Pages)

This repository is the private source. Visitors never get it: Cloudflare runs `npm run build`,
which writes the public site into `dist/` — the nine scripts in `js/` joined into **one obfuscated
file**, plus minified HTML and CSS — and serves only that folder.

**One-time setup**

1. Make this GitHub repository **private** (Settings → General → Danger Zone → Change visibility).
   Turn off GitHub Pages too (Settings → Pages), so the readable source isn't published there.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**, authorise
   GitHub and pick this repository.
3. Build settings:
   - Production branch: `main`
   - Framework preset: `None`
   - Build command: `npm run build`
   - Build output directory: `dist`
4. Under **Environment variables** add:
   - `SITE_URL` = your site address, e.g. `https://reprint.pages.dev/`
   - `DOMAIN_LOCK` = the host name(s) it may run on, comma-separated, e.g.
     `reprint.pages.dev,www.yourdomain.com`. Copied onto any other website, the script refuses to
     run. Add every domain you use, or the site goes blank there.
5. **Save and Deploy.** From then on every push to `main` redeploys by itself.

**Try a build locally:** `npm install`, then `npm run build` and `npm run preview`. Leave
`DOMAIN_LOCK` unset locally, otherwise the preview on `localhost` stays blank.

`_headers` sets security headers on Cloudflare, including one that stops other sites from showing
Reprint inside a frame.

**Get it into Google search** (for the live site; free, adds no tracking to the page):

1. Go to [Google Search Console](https://search.google.com/search-console), *Add property*, choose
   **URL prefix**, and enter your site address, e.g. `https://reprint.pages.dev/`.
2. Choose the **HTML tag** method. Paste the `<meta name="google-site-verification" …>` tag it gives
   you into `index.html`, where the comment marks the spot, and push. Click *Verify*.
3. In *Sitemaps*, submit `sitemap.xml`.

Search Console then shows which searches you appear for and how many people click — without a single
tracking script on the page.

**Fully offline:** the two libraries, [pdf-lib](https://pdf-lib.js.org/) and
[pdf.js](https://mozilla.github.io/pdf.js/), load from cdnjs with
[Subresource Integrity](https://developer.mozilla.org/docs/Web/Security/Subresource_Integrity) hashes,
so the browser refuses them if the CDN ever serves anything but the exact published files. To run with
no network at all, save `pdf-lib.min.js`, `pdf.min.js` and `pdf.worker.min.js` into the folder and
point the `src` attributes (and `workerSrc` in `js/core.js`) at the local copies.

---

## Ideas for what to add next

Every item below is an open issue with the reasoning and a starting point written out.

**Smaller pieces**

- [#2 Accept files by drag-and-drop](https://github.com/Malikasadjaved/reprint/issues/2) — file boxes
  already accept a dropped file natively; dropping anywhere on the page would be nicer still.
- [#3 Snap the box to page edges and margins](https://github.com/Malikasadjaved/reprint/issues/3)
- [#4 Undo and redo](https://github.com/Malikasadjaved/reprint/issues/4)
- [#13 Opacity and blend control for watermarks](https://github.com/Malikasadjaved/reprint/issues/13)
- [#9 Translations](https://github.com/Malikasadjaved/reprint/issues/9) — **you do not need to write
  code for this one.** Translated interface strings are a real contribution.

**Bigger pieces**

- [#7 Type text directly onto the page](https://github.com/Malikasadjaved/reprint/issues/7) —
  probably the most common real request: add a date, a signature, a stamp or a reference number
  without having to make a second PDF first.
- [#10 Install as an app and work offline](https://github.com/Malikasadjaved/reprint/issues/10) — the
  first step towards a phone app.
- [#5 N-up printing](https://github.com/Malikasadjaved/reprint/issues/5) — 2 or 4 pages per sheet.
- [#8 Booklet imposition](https://github.com/Malikasadjaved/reprint/issues/8) — saddle-stitch
  ordering for folded, stapled booklets.
- [#11 Batch mode across many PDFs](https://github.com/Malikasadjaved/reprint/issues/11)
- [#12 More than one piece of content per page](https://github.com/Malikasadjaved/reprint/issues/12)
- [#14 A command-line version](https://github.com/Malikasadjaved/reprint/issues/14)

---

## How it works, technically

```
index.html          the page: every tool's markup
css/app.css         all styling, light and dark
js/core.js          shared: file loading, plain-language errors, rendering, ZIP, image metadata
js/overlay.js       add to a printed page (blank-area detection, saved positions)
js/duplex.js        print both sides
js/merge.js         merge
js/organize.js      delete, add & extract pages
js/crop.js          crop
js/convert.js       PDF -> images, images -> PDF
js/transparent.js   remove the white background
js/compress.js      compress
```

Plain scripts rather than ES modules, on purpose: modules refuse to load from `file://`, and "open
`index.html` from a USB stick" is a promise this project keeps.

**Placement** is computed in PDF user-space points (1 pt = 1/72 in) and converted to millimetres only
for display. Coordinates are relative to the page's *visible* area, and the page's own origin is added
at export — a cropped page's visible area doesn't start at 0,0, and ignoring that would put content
tens of millimetres off. Rotation is applied about the box anchor with the offset compensation PDF
requires; all four angles are verified by replaying the transform matrices out of the exported file.

**Blank-area detection** reduces the rendered page to a coarse grid of "has ink / is empty" cells and
finds the largest all-empty rectangle with the standard largest-rectangle-in-a-histogram sweep,
claiming each result and repeating to collect further candidates. The page background is whichever
colour the page uses most, so it works on cream forms, coloured letterhead and scans; a cell needs
more than one differing pixel to count as ink, which keeps scanner speckle from swallowing an empty
area. Typical page: under 100 ms.

**Cropping** keeps the box in the page as the user sees it, with any `/Rotate` applied, and converts it
to PDF space only at export using pdf.js's own viewport transform. It is verified on all four page
rotations by finding where a marker appears on screen, cropping there, and checking the output
contains the marker and nothing else. All five PDF page boxes are set, so no viewer or printer falls
back to the uncropped page.

**Rendering** always uses pdf.js's `print` intent. The default `display` intent paces itself with
`requestAnimationFrame`, which stops completely in a background tab — a 100-page conversion would
silently freeze the moment you looked at another tab.

**Removing the white background** treats each pixel as ink on white paper and inverts the mix:
alpha is the distance from white, and colour is `(shown − 255·(1−α)) / α`, computed with the alpha
actually stored so that re-mixing on white is exact.

**Manual duplex:** sheet *i* carries page *2i* on the front and *2i+1* on the back. The back list is
always padded to one entry per sheet, which is what stops odd-length documents drifting out of
alignment when the stack order is reversed.

**ZIP files** are written by a ~40-line "stored" encoder in `core.js` rather than a library: the
contents are PDFs, JPEGs and PNGs, which are already compressed, so deflating them again would buy
almost nothing. Verified against Python's `zipfile`, including UTF-8 (Urdu) file names.

## Limits, stated honestly

- Encrypted PDFs must be unlocked first.
- Cropping a PDF *hides* what's outside the box; it does not erase it. Don't use crop to remove
  private information.
- Compress scales oversized photos by pixel size, not by how large they're printed on the page, so a
  small logo stored at huge resolution is treated like a full-page photo.
- Removing the white background produces images (PNG). The text in them is pixels, not editable
  text — use 300 or 600 dpi for print.
- Very large files are limited by your device's memory, especially on phones.
- Reprint cannot know your printer's feed behaviour — that's what the feed test is for.

## Author

**Malik Asad Javed** — <malik.asad1x@gmail.com>

## License

Proprietary — © 2026 Malik Asad Javed, all rights reserved. See [LICENSE](LICENSE). Using the
hosted website is free; copying, modifying, redistributing or re-hosting the code is not permitted
without written permission.
