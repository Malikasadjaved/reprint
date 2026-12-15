// Builds the public website into dist/: one obfuscated script, minified HTML and CSS.
// Only dist/ is ever deployed; the readable source in js/ stays in the private repository.
//
//   npm run build
//
// Optional environment variables (set them in Cloudflare Pages → Settings → Variables):
//   SITE_URL     public address of the site, e.g. https://reprint.pages.dev/
//                (rewrites the canonical link, social-preview tags and sitemap)
//   DOMAIN_LOCK  comma-separated hostnames the script may run on, e.g. reprint.pages.dev
//                Copied to any other website, the script refuses to run. Leave unset for
//                local previews, which run on localhost.
import { readFile, writeFile, mkdir, rm, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import JavaScriptObfuscator from "javascript-obfuscator";
import { minify as minifyHtml } from "html-minifier-terser";
import CleanCSS from "clean-css";

const OUT = "dist";
const ORIGINAL_URL = "https://malikasadjaved.github.io/reprint/";
// Load order matters: core.js defines what the tools use.
const SCRIPTS = ["core", "overlay", "duplex", "merge", "organize", "crop", "convert", "transparent", "compress"];

const siteUrl = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/?$/, "/") : ORIGINAL_URL;
const domainLock = (process.env.DOMAIN_LOCK || "").split(",").map(s => s.trim()).filter(Boolean);

await rm(OUT, { recursive: true, force: true });
await mkdir(`${OUT}/js`, { recursive: true });
await mkdir(`${OUT}/css`, { recursive: true });

/* ---- JavaScript: join, wrap in one closure, obfuscate ---- */
let joined = "";
for (const name of SCRIPTS) {
  let src = await readFile(`js/${name}.js`, "utf8");
  if (name === "core") {
    // Don't hand the internals to anyone with a console open.
    const before = src;
    src = src.replace("const Reprint = window.Reprint = {};", "const Reprint = {};");
    if (src === before) throw new Error("build: expected `const Reprint = window.Reprint = {};` in js/core.js");
  }
  joined += `\n;// ${name}\n${src}\n`;
}
// One closure turns every top-level name into a local the obfuscator may rename.
const wrapped = `(function () {\n"use strict";\n${joined}\n})();`;

const obfuscated = JavaScriptObfuscator.obfuscate(wrapped, {
  target: "browser",
  compact: true,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,           // the only globals are browser APIs and the two PDF libraries
  stringArray: true,
  stringArrayThreshold: 0.75,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  // Measured on "Remove white background" (0.6 s unobfuscated): base64 string encoding,
  // string-array wrappers, split strings and control-flow flattening each multiplied the
  // time of the per-pixel loops 5-18x. With them off it stays at ~0.7 s.
  stringArrayEncoding: [],
  stringArrayWrappersCount: 0,
  splitStrings: false,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  numbersToExpressions: false,
  simplify: true,
  selfDefending: true,            // breaks if someone reformats the file to read it
  disableConsoleOutput: false,    // keep error messages visible for real users
  unicodeEscapeSequence: false,
  sourceMap: false,
  ...(domainLock.length ? { domainLock, domainLockRedirectUrl: "about:blank" } : {}),
}).getObfuscatedCode();

const hash = s => createHash("sha256").update(s).digest("hex").slice(0, 10);
const jsName = `js/app.${hash(obfuscated)}.js`;
await writeFile(`${OUT}/${jsName}`, obfuscated);

/* ---- CSS ---- */
const css = new CleanCSS({ level: 2 }).minify(await readFile("css/app.css", "utf8"));
if (css.errors.length) throw new Error("build: CSS errors: " + css.errors.join("; "));
const cssName = `css/app.${hash(css.styles)}.css`;
await writeFile(`${OUT}/${cssName}`, css.styles);

/* ---- HTML ---- */
let html = await readFile("index.html", "utf8");
const scriptTags = SCRIPTS.map(n => `<script defer src="js/${n}.js"></script>`);
for (const tag of scriptTags) {
  if (!html.includes(tag)) throw new Error(`build: index.html no longer contains ${tag}`);
}
html = html.replace(scriptTags[0], `<script defer src="${jsName}"></script>`);
for (const tag of scriptTags.slice(1)) html = html.replace(tag + "\n", "").replace(tag, "");
if (!html.includes('href="css/app.css"')) throw new Error('build: index.html no longer links css/app.css');
html = html.replace('href="css/app.css"', `href="${cssName}"`);
html = html.split(ORIGINAL_URL).join(siteUrl);
html = await minifyHtml(html, {
  collapseWhitespace: true,
  conservativeCollapse: true,
  removeComments: true,
  minifyCSS: true,
  minifyJS: true,
});
await writeFile(`${OUT}/index.html`, html);

/* ---- everything else ---- */
await copyFile("og-image.png", `${OUT}/og-image.png`);
await writeFile(`${OUT}/sitemap.xml`, (await readFile("sitemap.xml", "utf8")).split(ORIGINAL_URL).join(siteUrl));
await copyFile("_headers", `${OUT}/_headers`);

const kb = n => (n / 1024).toFixed(0) + " KB";
console.log(`Built ${OUT}/ for ${siteUrl}`);
console.log(`  ${jsName}  ${kb(obfuscated.length)} (from ${kb(joined.length)} of readable source)`);
console.log(`  ${cssName}  ${kb(css.styles.length)}`);
console.log(`  domain lock: ${domainLock.length ? domainLock.join(", ") : "off"}`);
