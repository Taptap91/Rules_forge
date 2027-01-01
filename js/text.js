/* RulesForge · text.js
 * Text clean-up and formatting: titles, keywords, rich text (**bold**) and simple Markdown.
 */
import { esc } from "./core.js?v=10.07";

const letterCount = s => (s.match(/[A-Za-z]/g) || []).length;
/** Rejoins apostrophes a PDF split off ("NURGLE ’ S GIFT" → "NURGLE’S GIFT", "Nurgle ’ S" → "Nurgle’s"). */
const fixApostrophes = s => String(s ?? "").replace(/(\p{L})(?:\s+(['’])\s*|(['’])\s+)(s|t|re|ve|ll|d|m)(?![\p{L}])/giu,
  (m, a, q1, q2, suf) => a + (q1 || q2) + (a === a.toUpperCase() && a !== a.toLowerCase() ? suf : suf.toLowerCase()))
  // "Ka’Tah" → "Ka’tah" (a capital after an apostrophe only follows a one-letter start, as in N’Kari).
  .replace(/(\p{L}{2,}['’])(\p{Lu})(\p{Ll}{2,})/gu, (m, a, b, c) => a + b.toLowerCase() + c);
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "with"]);
const titleCase = s => (s = fixApostrophes(s)) === s.toUpperCase()
  ? s.toLowerCase().replace(/(^|[\s\-([])(\w+)/g, (m, a, w, i) => a + (i > 0 && a === " " && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
      .replace(/(?<![\w'’])(\w['’])([a-z])([a-z]{2,})/g, (m, a, b, c) => a + b.toUpperCase() + c)   // N’Kari, O’Brien
  : s;

/** Joins wrapped lines into paragraphs; "Name: …" lines and bullets start new ones. */
function joinParagraphs(lines) {
  const out = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    const startsNew = !out.length || /^(WHEN|TARGET|EFFECT|RESTRICTIONS)\s*:/i.test(t) || /^[•■▪\-–]\s/.test(t) ||
      /^[A-Z][A-Za-z'’ ,()\-]{1,60}( \([^)]*\))?:\s/.test(t) || /^\d+\s+[A-Z]/.test(t) && out[out.length - 1].endsWith(".");
    if (startsNew) out.push(t);
    else out[out.length - 1] = out[out.length - 1].replace(/-$/, "") + (out[out.length - 1].endsWith("-") ? "" : " ") + t;
  }
  return out.join("\n");
}

/** Joins wrapped lines into separate items (bullet points, "1 Sergeant model", sentences). */
function itemize(lines) {
  const out = [];
  for (const raw of lines) {
    const bullet = /^[•■▪\-–]\s*/.test(raw);
    const t = raw.replace(/^[•■▪\-–]\s*/, "").trim();
    if (!t) continue;
    const prev = out[out.length - 1];
    const startsNew = !prev || bullet || /[.:!]$/.test(prev) ||
      /^(\d+(-\d+)?\s|Every |This |For every |Any |Each |Up to |One |If |The |All )/.test(t);
    if (startsNew) out.push(t); else out[out.length - 1] = prev + " " + t;
  }
  return out;
}

/** Kill Team datacards: Kill Team content already in the Library keeps each card as one line of its text,
 *  "[datacard: <url-encoded JSON>]", which the rules viewer reads back here to draw the card. A card is { name, type, flavour, stats: [[label, value]], weapons: [{ n, a, h, d, w }], abilities: [{ n, t }], keywords, hot, base }. */
const cardOf = line => { const m = /^\[datacard: ([^\]]+)\]$/.exec(String(line || "").trim()); if (!m) return null; try { return JSON.parse(decodeURIComponent(m[1])); } catch { return null; } };
/** One step of a Core Rules "sequence" table (Hit Roll, Wound Roll, Save Rolls/Inflict Damage, and similar step-by-
 *  step tables): "[seqrow: <url-encoded JSON>]" holds { cond, result, ok } - a condition (in the usual bold/italic
 *  rich text), the result label ("FAILS", "INFLICTS DAMAGE", ...) and whether that result is a pass. */
const seqRowOf = line => { const m = /^\[seqrow: ([^\]]+)\]$/.exec(String(line || "").trim()); if (!m) return null; try { return JSON.parse(decodeURIComponent(m[1])); } catch { return null; } };
/** A table or a datasheet of a Core-Rules-style page (the converter's blocks.py): "[table: <url-encoded JSON>]" is
 *  { t: title, h: [header rows], r: [rows] } and "[sheet: <url-encoded JSON>]" is { n: name, s: [[label, value]], i: invulnerable
 *  save, b: [blocks], k: keywords, f: faction keywords }. A cell is a string of rich text, or { t, c: colspan, r: rowspan }. */
const blockOf = (kind, line) => { const m = new RegExp(`^\\[${kind}: ([^\\]]+)\\]$`).exec(String(line || "").trim()); if (!m) return null; try { return JSON.parse(decodeURIComponent(m[1])); } catch { return null; } };
const tableOf = line => blockOf("table", line), sheetOf = line => blockOf("sheet", line);
/** Every string inside a block, as one line of plain text: what a search matches. */
const blockPlain = line => { const o = tableOf(line) || sheetOf(line); const out = []; const walk = v => { if (typeof v === "string") out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") Object.values(v).forEach(walk); }; walk(o); return out.join(" "); };
const stripRich = s => String(s || "").replace(/\[(?:icon|die|pips|bar): [^\]]+\]/g, "").replace(/\{c:#[0-9a-f]{6}\|([^}]*)\}/gi, "$1").replace(/\*\*/g, "").replace(/(^|[^*])\*([^*\s][^*\n]*?)\*(?!\*)/g, "$1$2");/** Rich text (**bold**, "• " bullets, \n paragraphs) → HTML. */
/** A d6 face ("[die: 1]" .. "[die: 6]", from a sequence row's "Unmodified" condition) as a small inline pip-dot icon,
 *  matching the app's own line-icon style rather than relying on a Unicode die-face glyph the viewer's font may lack. */
const DIE_DOTS = { 1: [[50, 50]], 2: [[30, 30], [70, 70]], 3: [[30, 30], [50, 50], [70, 70]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]], 5: [[30, 30], [70, 30], [50, 50], [30, 70], [70, 70]],
  6: [[30, 30], [70, 30], [30, 50], [70, 50], [30, 70], [70, 70]] };
const dieSVG = n => `<svg class="rf-die" viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="6" width="88" height="88" rx="18" fill="none" stroke="currentColor" stroke-width="8"/>${(DIE_DOTS[n] || []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="currentColor"/>`).join("")}</svg>`;
/** A characteristic drawn as a row of boxes, some filled ("[pips: 3/6]": three of six), as Wahapedia draws a Crusade world's Fecundity,
 *  Population Density and Vulnerability. It carries its value as a label for a screen reader, since the boxes have no text. */
const pipsHTML = (n, of) => `<span class="rf-pips" role="img" aria-label="${n} of ${of}">${Array.from({ length: Math.min(of, 12) }, (_, i) => `<i${i < n ? ' class="on"' : ""}></i>`).join("")}</span>`;
/** Keywords printed in capitals ("DEATH GUARD INFANTRY model only") shown with capital first letters ("Death Guard Infantry"). */
const KEEP_CAPS = new Set(["FAQ", "CP", "OC", "AP", "WS", "BS", "SV", "LD", "HQ", "VP", "DP", "FNP", "OK", "II", "III", "IV", "AM", "PM"]);
const softenCaps = s => fixApostrophes(s).replace(/(?<![\w’'])[A-Z][A-Z’'-]+(?:(?:\s+|\s*\/\s*)[A-Z][A-Z’'-]+)*(?![\w’'])/g,
  m => (!/\s|\//.test(m) && KEEP_CAPS.has(m)) ? m : m.split(/(\s*\/\s*)/).map(p => /^\s*\/\s*$/.test(p) ? p : titleCase(p).replace(/\b(Cp|Oc|Ap|Ws|Bs|Hq|Vp|Dp|Fnp)\b/g, w => w.toUpperCase())).join(""));

/** Weapon names with capital first letters: "Plague knife – strike" → "Plague Knife – Strike". */
const capWords = s => String(s ?? "").replace(/(^|[\s(\/–-])([a-z])([\w’']*)/g, (m, a, c, rest) => a + ((a === " " && SMALL_WORDS.has(c + rest)) ? c : c.toUpperCase()) + rest);

/** One line of rich text as inline HTML, with no paragraph around it: **bold**, *italic*, ***both***, {c:#rrggbb|colour}
 *  and the [icon:] / [die:] marks. It's what richHTML draws each line with, and what a single-line field such as a
 *  flavour sentence uses so that an italic mark inside it shows as italic rather than as two stray asterisks. */
function richInline(t, opts = {}) {
  const soften = opts.keepCaps ? (x => x) : softenCaps;   // keepCaps: names printed in capitals (Kill Team units and models) stay in capitals
  const icons = h => (opts.iconBase ? h.replace(/\[icon: ([^\]]+)\]/g, (_, f) => `<img class="rf-icon" alt="" src="${opts.iconBase + f}">`) : h.replace(/\[icon: [^\]]+\]/g, ""))
    .replace(/\[die: ([1-6])\]/g, (_, n) => dieSVG(+n))
    .replace(/\[pips: (\d+)\/(\d+)\]/g, (_, n, of) => pipsHTML(+n, +of));
  return icons(esc(soften(t).replace(/(\w) +([,.;:])(?=\s|$)/g, "$1$2").replace(/(\S) +\)/g, "$1)")).replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>").replace(/\{c:(#[0-9a-f]{6})\|([^}]*)\}/gi, (_, c, x) => `<span class="rf-col" style="--rf-c:${c}">${x}</span>`));
}

function richHTML(text, opts = {}) {
  const inline = t => richInline(t, opts);
  let html = "", list = false;
  for (const line of String(text || "").split("\n").filter(l => l.trim())) {
    if (line.startsWith("• ")) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(line.slice(2))}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    const bar = /^\[bar: (.+)\]$/.exec(line.trim());     // a title bar over a table (a Crusade world's name)
    if (bar) { html += `<div class="rf-bar">${inline(bar[1])}</div>`; continue; }
    html += /^\*[^*].*[^*]\*$/.test(line.trim()) ? `<p class="rf-note">${inline(line)}</p>` : `<p>${inline(line)}</p>`;   // a wholly italic line is a note
  }
  return html + (list ? "</ul>" : "");
}
/** Splits a workbook text cell into paragraphs and tables. The converter writes a table as one line per row with the cells
 *  joined by " | " (the Teams scoring tables in a Mission Sequence step, the terrain footprint tables in a Chapters row), the
 *  first line being the header. A table is a run of at least two such lines with the same number of cells; two tables with a
 *  different number of cells that sit straight after one another (Teams step 17 has two) are therefore two tables, not one.
 *  A lone line with a pipe in it stays text, and a cell with no pipes comes back as a single text part, so old workbooks read as before.
 *  Returns [{ text } | { table: [[cell, ...], ...] }] in page order. */
function splitPipeTables(text) {
  const out = [], lines = String(text || "").split("\n"), cells = l => l.split(" | ").map(c => c.trim());
  let para = [], run = [];
  const flushPara = () => { if (para.length) out.push({ text: para.join("\n") }); para = []; };
  const flushRun = () => {
    if (run.length >= 2) { flushPara(); out.push({ table: run.map(cells) }); } else para.push(...run);
    run = [];
  };
  for (const line of lines) {
    const isRow = line.includes(" | ");
    if (isRow && run.length && cells(line).length !== cells(run[0]).length) flushRun();
    if (isRow) run.push(line);
    else { flushRun(); para.push(line); }
  }
  flushRun(); flushPara();
  return out;
}
const keywordList = s => String(s || "").split(/\s*,\s*/).filter(Boolean);
const niceKeywords = s => keywordList(s).map(k => titleCase(k.toUpperCase())).sort((a, b) => a.localeCompare(b)).join(", ");
function normName(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export { blockPlain, cardOf, sheetOf, tableOf, capWords, fixApostrophes, itemize, joinParagraphs, keywordList, letterCount, niceKeywords, normName, richHTML, richInline, seqRowOf, softenCaps, splitPipeTables, stripRich, titleCase };
