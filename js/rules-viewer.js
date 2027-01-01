/* RulesForge · rules-viewer.js
 * Builds the content for a Core Rules or Updates document opened on its own: its chapters in a
 * narrow list on the left (each folding out into its rules), the selected rule's full text on the right,
 * and a slide-out panel for a rule that the text mentions (factions.js calls into this).
 */
import { esc, icon } from "./core.js?v=10.07";
import { blockPlain, cardOf, richHTML, seqRowOf, sheetOf, softenCaps, tableOf } from "./text.js?v=10.07";
import { renderCard } from "./card-templates.js?v=10.07";
/** A section has no stable id of its own, so its number (or, when unnumbered, its title) stands in for one. */
/** A page is found by its number and title; a page with no number (the companion documents) also by its chapter, since Crucible of Champions has an "01 – Archetype" under every faction. */
const ruleKey = s => s.num ? `${s.num}|${s.title}` : `|${s.title}${s.chapter ? `|${s.chapter}` : ""}`;

/** When a subsection's title repeats its own position as a leading "N. " (e.g. num "02.03", title
 *  "3. Abilities"), that numbering is redundant once the "##.##" number is already shown, so it's
 *  dropped for display only — `ruleKey` above still uses the untouched title, so selection state,
 *  which depends on it, is unaffected. */
const displayTitle = s => s.num ? s.title.replace(/^\d+\.\s*/, "") : s.title;

/** A section's heading: its number in its own, unbolded span, then a dash with a little extra
 *  breathing room either side, then the (bold) title. Shared by the left list and the right header. */
const ruleLabelHTML = s => s.num
  ? `<span class="fp-rulenum">${esc(s.num)}</span><span class="fp-ruledash"> - </span>${esc(softenCaps(displayTitle(s)))}`
  : esc(softenCaps(displayTitle(s)));

/** Sections grouped by chapter, keeping the document's own order. */
/** What a rule's search matches: its title, chapter and full text, without the pack's picture markers or colour/bold markup
 *  (so searching "image" or "side" doesn't light up every rule that has a picture). A sequence row (a Hit/Wound/Save Roll
 *  step) is swapped for its own condition and result text first, so "invulnerable save" or "fails" can still find it. */
const MARKUP = /\[(?:image|side|icon|die): [^\]]*\]|\[\/side\]|\{c:#[0-9a-f]{6}\||[{}*]/gi;
function ruleSearchText(s) {
  const raw = Object.entries(s || {}).filter(([k, v]) => typeof v === "string" && k !== "rich").map(([, v]) => v).join(" ");
  const unrowed = raw.replace(/\[seqrow: [^\]]+\]/g, m => { const r = seqRowOf(m); return r ? `${r.cond} ${r.result}` : ""; });
  const unblocked = unrowed.replace(/\[(?:table|sheet): [^\]]+\]/g, blockPlain);
  return unblocked.replace(MARKUP, " ").replace(/\s+/g, " ").toLowerCase();
}

/** The 40k Core Rules' contents are printed in sections, each holding a run of numbered chapters. The
 *  ranges live here, not in the workbook, so older conversions (which lack most of the section sheets) group
 *  the same way. */
const PARTS_40K = [["Basic Rules", 1, 6], ["The Battle Round", 7, 12], ["Battlefields & Tactics", 13, 16], ["Advanced Rules", 17, 23], ["Reference", 24, 25]];
const partsFor = doc => doc?.kind === "core" && /warhammer 40/i.test(doc.pack?.game || "") && !/kill team/i.test(doc.pack?.game || "") ? PARTS_40K : [];
const partName = c => String(c || "").toLowerCase().replace(/\band\b/g, "&");
/** The Rules Appendix's short entries, which the rules point to by number ("01.02.01"). Their chapters are named
 *  after the rules chapters they add to, marked "(Appendix)" (see excel.js), and make a section of their own. */
const isAppendix = c => / \(Appendix\)$/.test(c || "");
/** The section a chapter ("07 The Battle Round") belongs to, if any. */
const partOfChapter = (doc, chapter) => { if (doc?.structured?.partOf?.[chapter]) return doc.structured.partOf[chapter]; if (isAppendix(chapter)) return partsFor(doc).length ? "Appendix" : null; const n = +(/^\d+/.exec(chapter || "")?.[0] || 0); return partsFor(doc).find(([, from, to]) => n >= from && n <= to)?.[0] || null; };

function sectionsGrouped(doc) {
  const groups = [];
  const byChapter = new Map();
  for (const s of doc.structured.sections) {
    const key = s.chapter || "";
    if (!byChapter.has(key)) { const g = { chapter: key, items: [] }; byChapter.set(key, g); groups.push(g); }
    byChapter.get(key).items.push(s);
  }
  // A section's own sheet ("Basic Rules") is only its title: the list draws that itself, with nothing to read.
  const titles = new Set([...partsFor(doc).map(([name]) => partName(name)), ...(doc.structured.partTitles || []).map(partName)]);
  return groups.filter(g => !titles.has(partName(g.chapter)));
}

/** A section's own row (its heading repeated as a rule) carries the text that sits between the heading and its first sub-rule. */
const isChapterRow = s => !!s.chapter && s.title === s.chapter && !s.num;

/** The same idea one level down: a subchapter's own row (its part repeated as a rule) carries the text that
 *  sits between the subchapter's heading and its first item. */
const isPartRow = s => !!s.part && s.title === s.part && !s.num;

/** A chapter's sheet is named "01 Core Concepts": the number gets its own column in the list, so it is split off here. */
const chapterParts = c => { c = String(c).replace(/ \(Appendix\)$/, ""); const m = /^(\d+)\s+(.*)$/.exec(c); return m ? { num: m[1], name: m[2] } : { num: "", name: c }; };

/** A numbered chapter's own heading row ("Core Concepts" inside "01 Core Concepts") holds the chapter's opening text.
 *  Listed under its own name it reads as a duplicate of the chapter, so the list calls it "Overview". */
const isOverview = s => !s.num && !!s.chapter && s.title === chapterParts(s.chapter).name && s.title !== s.chapter;

/** The chapter list. Each chapter's rules fold out under its own name (one chapter at a time), so the list stays one
 *  narrow column and the reading area gets the rest of the screen. openCh is the unfolded chapter. Opening and closing
 *  only toggles a class (see factions.js), never a re-render, so the fold can animate. */
function rulesLeftHTML(doc, selKey, openCh, openParts) {
  // data-search covers the rule's full text, not just its title, so a search finds a word buried in the body.
  const item = s => `<button type="button" class="subchapter${ruleKey(s) === selKey ? " on" : ""}" data-rv-rule="${esc(ruleKey(s))}" data-search="${esc(ruleSearchText(s))}">
    <span class="rv-name">${esc(isOverview(s) ? "Overview" : softenCaps(displayTitle(s)))}</span><span class="rv-num">${esc(s.num || "")}</span></button>`;
  // Rows carrying a "part" (a subchapter) sit under a small label naming it.
  const list = items => {
    let part = "";
    return items.map(s => {
      const label = s.part && s.part !== part && !isPartRow(s) ? `<div class="rv-part">${esc(softenCaps(s.part))}</div>` : "";
      part = s.part || "";
      return label + item(s);
    }).join("");
  };
  const groups = sectionsGrouped(doc);
  const chapterHTML = g => {
    const head = g.items.find(isChapterRow), kids = g.items.filter(s => s !== head);
    if (!g.chapter) return list(g.items);
    const { num, name } = chapterParts(g.chapter);
    const label = `<span class="rv-chnum">${esc(num)}</span><span class="${num || isAppendix(g.chapter) || partOfChapter(doc, g.chapter) ? "chapters" : "rv-name"}">${esc(softenCaps(name))}</span>`;
    // A companion (Crusade Rules, Crucible of Champions, the Crusade mission packs...) has no printed sections to group its chapters
    // under, so each chapter is a section box itself, as the Core Rules' sections are: its pages unfold beneath it.
    const box = doc.kind === "companion" && !partOfChapter(doc, g.chapter) ? " section-title" : "";
    // A chapter that is only its own text has nothing to unfold: its row opens that text.
    if (head && !kids.length) return `<div class="rv-ch"><button type="button" class="rv-chbtn${box || (partsFor(doc).length && g.chapter === "Introduction" ? " section-title" : "")}${ruleKey(head) === selKey ? " on" : ""}" data-rv-rule="${esc(ruleKey(head))}" data-search="${esc(ruleSearchText(head))}">${label}</button></div>`;
    const open = g.chapter === openCh;
    return `<div class="rv-ch${open ? " open" : ""}" data-chapter="${esc(g.chapter)}">
      <button type="button" class="rv-chbtn${box}" data-rv-ch aria-expanded="${open}" data-head="${esc(`${g.chapter.toLowerCase()} ${head ? ruleSearchText(head) : ""}`)}">${label}<span class="rv-chev" aria-hidden="true">›</span></button>
      <div class="rv-fold"><div class="rv-foldin">${list(kids)}</div></div></div>`;
  };
  // Chapters are gathered under their section's title, at the place the section's first chapter would sit.
  const done = new Set();
  const chapters = groups.map(g => {
    const part = partOfChapter(doc, g.chapter);
    if (!part) return chapterHTML(g);
    if (done.has(part)) return "";
    done.add(part);
    const open = !!openParts?.has(part);
    return `<div class="rv-group${open ? " open" : ""}" data-group="${esc(part)}">
      <button type="button" class="rv-chbtn section-title" data-rv-gr aria-expanded="${open}"><span class="rv-name">${esc(part)}</span><span class="rv-chev" aria-hidden="true">›</span></button>
      <div class="rv-fold"><div class="rv-foldin">${groups.filter(x => partOfChapter(doc, x.chapter) === part).map(chapterHTML).join("")}</div></div></div>`;
  }).join("");
  return `<div class="rv-chapters">${chapters}<div class="fp-empty fp-search-none" hidden>No rules match. Try another word.</div></div>`;
}

/** The search box's filter for the chapter list. While there is a query every chapter with a match shows unfolded
 *  (class "searching"); clearing it leaves whichever chapter was open before as it was. */
function searchRules(root, query) {
  const q = query.trim().toLowerCase();
  const box = root?.querySelector(".rv-chapters");
  if (!box) return;
  box.classList.toggle("searching", !!q);
  let shown = 0;
  for (const el of box.querySelectorAll(":scope > *, :scope > .rv-group > .rv-fold > .rv-foldin > .rv-ch")) {
    if (el.classList.contains("fp-search-none")) continue;
    if (el.classList.contains("subchapter")) { el.hidden = !!q && !el.dataset.search.includes(q); if (!el.hidden) shown++; continue; }
    if (!el.classList.contains("rv-ch")) continue;
    const head = el.querySelector(".rv-chbtn");
    const headHit = !q || (head.dataset.head || head.dataset.search || "").includes(q);
    let any = headHit;
    for (const it of el.querySelectorAll(".subchapter")) {
      // a match on the chapter itself keeps all of its rules, so it never unfolds to nothing
      it.hidden = !headHit && !it.dataset.search.includes(q);
      if (!it.hidden) any = true;
    }
    for (const label of el.querySelectorAll(".rv-part")) label.hidden = !!q;
    el.hidden = !any;
    if (any) shown++;
  }
  for (const group of box.querySelectorAll(":scope > .rv-group")) group.hidden = !group.querySelector(".rv-ch:not([hidden])");
  box.querySelector(".fp-search-none").hidden = shown > 0;
}

/** What rules text can link to, built from the document's own headings and numbers (packs carry no hyperlinks):
 *  a rule's number ("01.07"), a chapter's number in brackets ("(15)") and a rule's name. Only names of two or more
 *  words, or one long game word ("Coherency"), are linked: short ones ("Light", "Dice") are everyday words. */
function linkIndex(doc) {
  const nums = new Map(), chapters = new Map(), names = new Map();
  for (const g of sectionsGrouped(doc)) {
    const rules = g.items.filter(s => !isChapterRow(s) && !/\((FAQ|Errata|FAQ\/Errata)\)$/.test(s.title));
    const { num } = chapterParts(g.chapter);
    if (num && rules[0] && !isAppendix(g.chapter)) chapters.set(num, ruleKey(rules[0]));
    for (const s of rules) {
      if (s.num && !nums.has(s.num)) nums.set(s.num, ruleKey(s));
      if (isAppendix(g.chapter)) continue;   // by number only: names like "Destroyed" would turn every mention into a link
      const name = displayTitle(s).replace(/^\d+\.\s*/, "").trim().toLowerCase();
      if (!name || name === "see also" || !(/\s/.test(name) || name.length >= 8)) continue;
      const stem = name.replace(/s$/, "");
      if (!names.has(stem)) names.set(stem, ruleKey(s));
    }
  }
  const words = [...names.keys()].sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\((\\d\\d)\\)|\\b(\\d\\d\\.\\d\\d(?:\\.\\d\\d)?)\\b${words.length ? `|(?<![\\w-])((?:${words.join("|")})s?)(?![\\w-])` : ""}`, "gi");
  return { nums, chapters, names, re };
}

/** Turns mentions of other rules inside `root`'s rules text into buttons. It works on the drawn text nodes, so
 *  markup is never touched. A name links the first time only; a number always does, since it is an explicit reference. */
function linkRules(root, index, selfKey) {
  for (const box of root.querySelectorAll(".fp-text")) {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement.closest("button, a, h1, h2, h3, .rf-dc, .rf-act-bar, .rf-ploy-bar") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const seen = new Set();
    for (const node of nodes) {
      const text = node.nodeValue, out = [];
      let at = 0;
      for (const m of text.matchAll(index.re)) {
        const [all, chap, num, name] = m;
        const key = chap ? index.chapters.get(chap) : num ? index.nums.get(num) : index.names.get(name.toLowerCase().replace(/s$/, "")) || index.names.get(name.toLowerCase());
        if (!key || key === selfKey || (name && seen.has(key))) continue;
        // a lone word followed by a capitalised one is part of a longer term ("Objective Control"), not that rule
        if (name && !/\s/.test(name) && /^ [A-Z]/.test(text.slice(m.index + all.length))) continue;
        if (name) seen.add(key);
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "rv-link"; btn.dataset.rvLink = key;
        btn.textContent = chap || num || name;
        const start = m.index + (chap ? 1 : 0);
        out.push(text.slice(at, start), btn);
        at = start + btn.textContent.length;
      }
      if (out.length) node.replaceWith(...out, text.slice(at));
    }
  }
}

/** A run of consecutive "sequence" rows (see seqRowOf in text.js), drawn as Wahapedia's own step-by-step box:
 *  an arrow, the condition, and a coloured pass/fail result pill - one flowchart-style box per run, rather
 *  than each row sitting alone the way an image or a datacard does. */
const seqHTML = (rows, opts) => `<div class="rf-seq">${rows.map(r => `<div class="rf-seq-row rf-seq-${r.ok ? "ok" : "fail"}">
  <span class="rf-seq-arrow">${icon("arrow-right")}</span><div class="rf-seq-cond">${richHTML(r.cond, opts)}</div>
  <span class="rf-seq-result">${esc(r.result)}</span></div>`).join("")}</div>`;

/** A table block (see tableOf in text.js) as an HTML table: a title bar, header rows, then the rows. A cell holds rich text
 *  (and a picture, where the page has one in the cell); a table wider than the pane scrolls inside its own box rather
 *  than widening the page. `rich` draws a cell's text, `pic` a picture's tag. */
function cellHTML(c, tag, rich, pic) {
  const o = typeof c === "string" ? { t: c } : c;
  let html = "", buf = [];
  const flush = () => { if (buf.length) html += rich(buf.join("\n")); buf = []; };
  for (const l of String(o.t || "").split("\n")) {
    const m = /^\[image: (.+?)\]$/.exec(l.trim());
    if (m) { flush(); html += pic(m[1]); } else buf.push(l);
  }
  flush();
  return `<${tag}${o.c > 1 ? ` colspan="${o.c}"` : ""}${o.r > 1 ? ` rowspan="${o.r}"` : ""}>${html}</${tag}>`;
}
// short values under the first column (a weapon's A, BS, S, AP, D; a roll's result) sit centred and narrow, text-heavy tables left-aligned
const isNumeric = tb => !!(tb.r || []).length && tb.r.every(r => r.length > 2 && r.slice(1).every(c => String(typeof c === "string" ? c : c.t || "").length <= 9));
/** A weapon's keywords in capitals as the rules print them ("Rapid Fire 1", "Anti-Infantry 4+", "Twin-Linked"): the pages mix "Twin-linked" and "anti-infantry". */
const kwTitle = k => k.trim().replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
/** The keywords line of a weapon row ("Rapid Fire 2, anti-infantry 4+"), split on commas outside brackets. */
const kwSplit = line => line.split(/,\s*(?![^(]*\))/).map(kwTitle).filter(Boolean);
/** A weapons table's first cell is "**Name**" over "*keyword, keyword*". The keywords are drawn as a datasheet draws them: outlined
 *  tags in the faction's colours (the page's accent, see rvAccent in factions.js), each opening its Core Rules text in the same popup. */
function weaponCell(c, rich) {
  const m = typeof c === "string" && /^\*\*(.+?)\*\*\n\*(.+)\*$/s.exec(c.trim());
  if (!m) return null;
  const tags = kwSplit(m[2]).map(k => `<button type="button" class="fv-kw fv-kw-btn" data-core="${esc(k)}" aria-haspopup="dialog">${esc(k)}</button>`).join("");
  return `<td>${rich(`**${m[1]}**`)}<div class="fv-kws rf-wkws">${tags}</div></td>`;
}
/** A weapons table ("Ranged Weapons", "Pistols", "Melee Weapons") is told by its AP column. */
const isWeapons = tb => (tb.h?.[0] || []).some(c => /^ap$/i.test(String(typeof c === "string" ? c : c.t || "").replace(/[*_]/g, "").trim()));
const tableHTML = (tb, rich, pic) => `<div class="rf-table-box">${tb.t ? `<div class="rf-table-title">${rich(tb.t)}</div>` : ""}<div class="rf-table-scroll"><table class="rf-table${isNumeric(tb) ? " rf-short" : ""}">
  ${(tb.h || []).length ? `<thead>${tb.h.map(r => `<tr>${r.map(c => cellHTML(c, "th", rich, pic)).join("")}</tr>`).join("")}</thead>` : ""}
  <tbody>${(tb.r || []).map(r => `<tr>${r.map((c, i) => (i === 0 && isWeapons(tb) && weaponCell(c, rich)) || cellHTML(c, "td", rich, pic)).join("")}</tr>`).join("")}</tbody></table></div></div>`;

/** A datasheet block (see sheetOf in text.js): the name, the stat line in a row of boxes with the invulnerable save beside
 *  it, the sheet's parts under their small headings, then its keywords. */
const sheetHTML = (sh, rich, pic) => {
  const part = b => b.h ? `<div class="rf-sheet-h">${esc(b.h)}</div>`
    : b.kv ? `<div class="rf-sheet-kv">${b.kv.map(([k, v]) => `<div><span class="rf-kv-k">${esc(softenCaps(k))}</span><span>${esc(softenCaps(v))}</span></div>`).join("")}</div>`
    : b.tb ? tableHTML(b.tb, rich, pic) : rich(b.x || "");
  const stat = ([l, v], cls = "") => `<div class="rf-stat${cls}"><span class="rf-stat-l">${esc(l)}</span><span class="rf-stat-v">${esc(v)}</span></div>`;
  return `<div class="rf-sheet"><div class="rf-sheet-name">${esc(softenCaps(sh.n))}</div>
  <div class="rf-sheet-stats">${(sh.s || []).map(x => stat(x)).join("")}${sh.i ? stat(["Invuln", sh.i], " rf-stat-inv") : ""}</div>
  <div class="rf-sheet-body">${(sh.b || []).map(part).join("")}</div>
  ${sh.k || sh.f ? `<div class="rf-sheet-kw">${sh.k ? `<div><span class="rf-kv-k">Keywords</span>${esc(softenCaps(sh.k))}</div>` : ""}${sh.f ? `<div><span class="rf-kv-k">Faction keywords</span>${esc(softenCaps(sh.f))}</div>` : ""}</div>` : ""}</div>`;
};

/** Text with "[image: images/x.png]" placeholder lines: the pictures sit in the pack's own images folder on GitHub and are shown
 *  in place between the paragraphs around them. */
const IMG_BASE = "https://raw.githubusercontent.com/Taptap91/Rules_forge/step2-app-reads-converter-1-13-8/packs/";
function bodyHTML(text, bundleId, keepCaps, title, docDir) {
  const base = bundleId ? IMG_BASE + bundleId + "/" + (docDir ? docDir + "/" : "") : "";
  // A title inside a rule's text ("Moving in a Straight Line") is a line wholly in bold. It is marked so the reading pane can
  // underline it, one step lighter than a rule's own title. Bold sentences, labels ending in a colon, "See Also" and lone
  // letters or costs aren't titles.
  // the dice and unit-strength tables arrive as one bold line per cell, which mustn't be taken for titles
  const TABLE_LABEL = /^(?:fails|hit|wound|critical (?:hit|wound)|inflicts damage|required result|attack’s strength vs target’s toughness|(?:starting strength of .+|(?:below starting|at half-|below half-) ?strength|unit strength))$/i;
  const markTitles = h => h.replace(/<p>(<strong>(?:(?!<\/?p\b|<\/strong>)[\s\S])*<\/strong>)<\/p>/g, (all, inner) => {
    const t = inner.replace(/<[^>]+>/g, "").trim();
    return t.length < 4 || t.length > 70 || /[.:]/.test(t.slice(-1)) || /:\s|^\+|^(?:see also|faq|errata)$/i.test(t) || TABLE_LABEL.test(t) ? all : `<p class="rv-subhead">${inner}</p>`;
  });
  const rich = lines => markTitles(richHTML(lines.join("\n"), { keepCaps, iconBase: base }));
  const imgTag = f => `<img class="fp-img" loading="lazy" alt="" data-b="${esc(bundleId)}" data-img="${esc(f.split("/").pop())}" src="${esc(base + f)}">`;
  if (bundleId) layoutFor(bundleId);
  const bare = l => l.replace(/\{c:#[0-9a-fA-F]{6}\||[*}]/g, "").trim();
  // Q:/A: blocks sit in a quiet box (the colour of the boxes on the left, not clickable): Q: in bold, A: in bold orange
  const qaHTML = lines => {
    const segs = [];
    lines.forEach(l => {
      // a Q:/A: line that came through wholly bold (e.g. "**A: Yes.**") is still a Q/A line, not a bold sub-heading
      if (/^\*\*(?:Q|A):[^*]*\*\*$/.test(l.trim())) l = l.trim().slice(2, -2);
      const q = /^Q:/.test(bare(l)), head = /^\*\*[^*]+\*\*$/.test(l.trim());
      const last = segs[segs.length - 1];
      if (q) segs.push({ qa: true, lines: [l] });
      else if (last && last.qa && !head) last.lines.push(l);
      else if (last && !last.qa) last.lines.push(l);
      else segs.push({ qa: false, lines: [l] });
    });
    return segs.map(g => {
      const h = rich(g.lines);
      if (!g.qa) return h;
      const mark = x => x.replace(/<p>((?:<[^>]+>)*)(Q|A):/g, (_, w, k) => `<p>${w}<span class="rf-lab rf-lab-${k.toLowerCase()}">${k}:</span>`);
      const at = g.lines.findIndex(l => /^A:/.test(bare(l)));   // the question sits on a lighter band, the answer below it
      if (at < 1) return `<div class="rf-qa"><div class="rf-a">${mark(h)}</div></div>`;
      return `<div class="rf-qa"><div class="rf-q">${mark(rich(g.lines.slice(0, at)))}</div><div class="rf-a">${mark(rich(g.lines.slice(at)))}</div></div>`;
    }).join("");
  };
  // Line breaks come from the PDF's own column width, so a line that stops mid-sentence is joined to the next one: where text wraps is up to the screen.
  // Breaks after a finished sentence stay, and so do bullets, numbered lines, Q:/A: labels, bold-only lines and short title lines.
  const endsSentence = t => /[.!?:;]['"”’)\]]*$/.test(t) && !/\b(?:e\.g|i\.e|etc|vs|approx)\.$/i.test(t);
  const joinWraps = lines => lines.reduce((out, l) => {
    const t = bare(l), pv = out.length ? bare(out[out.length - 1]) : "";
    const keep = !out.length || /^\u2063/.test(l.trim()) || !t || !pv || /^\*\*[^*]+\*\*$/.test(l.trim()) || /^\*\*[^*]+\*\*$/.test(out[out.length - 1].trim())
      || /^(?:•|[QA]:|\d+[.)]\s)/.test(t) || endsSentence(pv) || /^\[/.test(l.trim())
      || !(pv.length >= 40 || /^[a-z]/.test(t));
    if (keep) out.push(l); else out[out.length - 1] = out[out.length - 1].replace(/\s+$/, "") + " " + l.replace(/^\s+/, "");
    return out;
  }, []);
  // A lone number line ("1") with a bold line under it is a numbered point: the number moves onto the bold line, in a small circle.
  const joinNums = lines => lines.reduce((out, l, i, all) => {
    if (out.skip === i) return out;
    const n = /^\d{1,2}$/.exec(bare(l));
    if (n && i + 1 < all.length && all[i + 1].trim().startsWith("**")) { out.push(`\u2063${n[0]}\u2063 ${all[i + 1].trim()}`); out.skip = i + 1; }
    else out.push(l);
    return out;
  }, []);
  let html = "", chunk = [], side = null, seqBuf = [];
  // An action ("1AP" on the first line) opens with an orange card like the rulebook's: the action's name and AP cost on a bar,
  // then its lines, a green arrow for what it does and a red diamond for when it can't be done.
  let lines = String(text || "").split("\n");
  const ap = /^(\d+|X)\s*AP$/i.exec((lines[0] || "").trim());
  if (ap && title) {
    let k = 1;
    while (k < lines.length && lines[k].trim() && !/^(?:\*|Q:|\[|•|\u2063)/.test(lines[k].trim())) k++;
    const rows = lines.slice(1, k).map(l => {
      const stop = /\bcannot perform this action\b|^(?:An operative )?cannot\b/i.test(bare(l));
      return `<div class="rf-act-row rf-act-${stop ? "stop" : "go"}"><span class="rf-act-mark" aria-hidden="true"></span><div>${richHTML(l, { keepCaps, iconBase: base })}</div></div>`;
    }).join("");
    html += `<div class="rf-act"><div class="rf-act-bar"><span class="rf-act-name">${esc(title)}</span><span class="rf-act-ap">${esc(ap[1])}AP</span></div><div class="rf-act-body">${rows}</div></div>`;
    lines = lines.slice(k);
  }
  // A ploy ("**Name**" followed by an italic "*... Ploy*" line) is a card: a dark bar with its name and CP cost, and the ploy's own lines inside the border.
  const ployCards = [];
  for (let i = 0; i < lines.length; i++) {
    if (!(/^\*\*[^*]+\*\*$/.test(lines[i].trim()) && /^\*[^*]*\bPloy\*$/i.test((lines[i + 1] || "").trim()))) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() && !/^(?:Q:|\[|\*\*|\u2063)/.test(lines[j].trim())) j++;
    const name = lines[i].trim().slice(2, -2);
    ployCards.push(`<div class="rf-ploy"><div class="rf-ploy-bar"><span class="rf-act-name">${esc(name)}</span><span class="rf-act-ap">1CP</span></div><div class="rf-ploy-body">${richHTML(lines.slice(i + 1, j).join("\n"), { keepCaps, iconBase: base })}</div></div>`);
    lines.splice(i, j - i, `[ployhtml: ${ployCards.length - 1}]`);
  }
  const flush = () => { if (chunk.length) html += qaHTML(joinWraps(joinNums(chunk))); chunk = []; };
  const flushSeq = () => { if (seqBuf.length) html += seqHTML(seqBuf, { keepCaps, iconBase: base }); seqBuf = []; };
  // Text and its picture are kept together so a wide reading pane can set them side by side (.rv-fig in styles.css):
  // a section starts at a bold title line or at the next picture. DOM order stays the page's own order, which is
  // what a narrow screen, showing one column, reads top to bottom.
  const figures = !!bundleId && /^\[image: /m.test(String(text || ""));
  let done = "", head = "", pic = "", before = "", series = false;
  const closeFig = () => {
    flush(); flushSeq();
    if (!pic) done += head + html;
    else if ((!html && !before) || series) done += head + before + pic + html;   // a picture with no text of its own keeps the whole width; so does the text after a series (see below)
    else done += `<div class="rv-fig">${head}<div class="rv-fig-grid"><div>${before}</div><div class="rv-fig-pic">${pic}</div><div>${html}</div></div></div>`;
    html = head = pic = before = ""; series = false;
  };
  for (const line of lines) {
    const t = line.trim();
    // a title straight after a picture, before any of its text, is part of that text. Numbered titles ("1. Hit Rolls")
    // are steps within one section, so they don't start a new one and stay beside its diagram.
    if (figures && !side && /^\*\*[^*\d][^*]{3,}\*\*$/.test(t) && !(pic && !chunk.length && !html)) { closeFig(); head = rich([line]); continue; }
    if (!t && seqBuf.length) continue;   // a blank line between two sequence rows doesn't split them into separate boxes
    const sq = seqRowOf(t);
    if (sq) { flush(); seqBuf.push(sq); continue; }
    flushSeq();
    const im = /^\[image: (.+?)\]$/.exec(t), sd = /^\[side: (.+?)\]$/.exec(t);
    if (sd) { flush(); side = sd[1]; continue; }
    const dc = cardOf(t);
    if (dc) { flush(); html += renderCard(dc, base); continue; }
    const tb = tableOf(t), sh = tb ? null : sheetOf(t);
    if (tb || sh) {
      flush();
      const cellRich = x => richHTML(x, { iconBase: base });   // caps softened: keywords print in capitals ("BATTLE SISTERS SQUAD")
      const cellPic = f => (bundleId ? `<img class="rf-cellimg" loading="lazy" alt="" src="${esc(base + f)}">` : "");
      html += tb ? tableHTML(tb, cellRich, cellPic) : sheetHTML(sh, cellRich, cellPic);
      continue;
    }
    const pl = /^\[ployhtml: (\d+)\]$/.exec(t);
    if (pl) { flush(); html += ployCards[+pl[1]]; continue; }
    if (t === "[/side]") {
      const body = chunk.length ? qaHTML(joinWraps(joinNums(chunk))) : ""; chunk = [];
      html += `<div class="fp-side">${bundleId && side ? imgTag(side) : ""}<div class="fp-side-text">${body}</div></div>`;
      side = null; continue;
    }
    if (!im) { chunk.push(line); continue; }
    flush();
    if (!bundleId) continue;
    if (!figures) { html += imgTag(im[1]); continue; }
    // A picture straight after another, with no text between, belongs to a series (Death Guard's Contagion Range diagrams). Text after the
    // last of a series is a note on all of them, not a caption for that one, so it goes underneath at full width instead of beside it.
    const follows = !!pic && !html;
    if (pic) closeFig();
    before = html; html = ""; pic = imgTag(im[1]); series = follows;
  }
  closeFig(); html = done;
  return html.replace(/\u2063(\d+)\u2063/g, '<span class="rf-num">$1</span>');
}

/* A pack can carry a layout.json beside its workbook: { "images": { "Core_Rules-p2-1.png": { "scale": 70, "row": "a" } } }.
 * "scale" is a percentage of the size the picture would otherwise show at; pictures that share a "row" sit side by side.
 * It is kept apart from the workbook so re-converting the PDF does not lose it. */
const layouts = {};
function layoutFor(bundleId) {
  if (bundleId in layouts) return layouts[bundleId];
  layouts[bundleId] = null;
  fetch(IMG_BASE + bundleId + "/layout.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    .then(j => { layouts[bundleId] = j || {}; applyLayouts(); });
  return null;
}
function applyLayout(img) {
  const e = layouts[img.dataset.b]?.images?.[img.dataset.img];
  const sc = Math.max(5, Math.min(100, +e?.scale || 100)) / 100;
  if (img.closest(".fp-side")) { img.style.setProperty("--sc", sc); return; }
  if (!img.naturalWidth) return;
  // an icon-sized picture (a turn marker, a phase symbol) stays in the line of text instead of taking a column of its own
  if (img.naturalWidth < 200) img.closest(".rv-fig")?.classList.add("rv-fig-small");
  // In the rules reader the stylesheet sizes pictures (.rv-pic), so they follow the pane as it narrows; it only needs the natural width.
  else if (img.closest(".rv-read, .rv-side, .fv-figs")) {
    img.classList.add("rv-pic");
    // 1.5 times as wide as tall or more: its rule goes to one column with the picture last (.rv-fig-wide in styles.css)
    const wide = img.naturalWidth >= 1.5 * img.naturalHeight;
    img.classList.toggle("rv-wide", wide);
    if (wide) img.closest(".rv-fig")?.classList.add("rv-fig-wide");   // only ever added: a rule with one wide picture stays single-column
    img.style.width = "";
    img.style.setProperty("--nw", img.naturalWidth + "px");
    img.style.setProperty("--sc", sc);
    return;
  }
  // phones: a large picture on its own fills the line (the desktop percentages would make diagrams unreadable), but a small one (a screenshot-sized picture) keeps its percentage
  if (matchMedia("(max-width: 760px)").matches && img.naturalWidth > 520) { img.style.width = ""; return; }
  const box = img.parentElement.clientWidth || img.naturalWidth;
  img.style.width = Math.round(Math.min(img.naturalWidth, box) * sc) + "px";
}
function applyLayouts(root = document) {
  const imgs = [...root.querySelectorAll("img.fp-img[data-img]")];
  const byRow = new Map();
  imgs.forEach(img => {
    const row = layouts[img.dataset.b]?.images?.[img.dataset.img]?.row;
    if (!row || img.closest(".fp-side") || img.closest(".fp-imgrow")) return;
    const key = img.parentElement;
    if (!byRow.has(key)) byRow.set(key, new Map());
    const m = byRow.get(key);
    if (!m.has(row)) m.set(row, []);
    m.get(row).push(img);
  });
  byRow.forEach(m => m.forEach(list => {
    if (list.length < 2) return;
    const wrap = document.createElement("div");
    wrap.className = "fp-imgrow";
    list[0].before(wrap);
    list.forEach(i => wrap.appendChild(i));
  }));
  imgs.forEach(img => applyLayout(img));
}
if (typeof document !== "undefined") {
  document.addEventListener("load", ev => { const t = ev.target; if (t && t.matches && t.matches("img.fp-img[data-img]")) { applyLayouts(t.closest(".fp-text") || document); } }, true);
  let rz = 0;
  window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => applyLayouts(), 120); });
}

/** Previous / Next buttons under a page (shown on phones and tablets, where reading on means going back to the list otherwise).
 *  A page is a whole chapter, so they step from chapter to chapter. */
function pagerHTML(section, doc) {
  const pages = doc?.structured?.sections ? sectionsGrouped(doc).flatMap(g => g.chapter ? [g] : g.items.map(x => ({ chapter: "", items: [x] }))) : [];
  const i = pages.findIndex(g => g.items.some(x => ruleKey(x) === ruleKey(section)));
  if (i < 0 || pages.length < 2) return "";
  const btn = (g, dir) => g ? `<button type="button" class="fp-pg fp-pg-${dir}" data-fp-rule="${esc(ruleKey(g.items[0]))}"><span class="fp-pg-dir">${dir === "prev" ? "‹ Previous" : "Next ›"}</span><span class="fp-pg-name">${g.chapter ? esc(softenCaps(chapterParts(g.chapter).name)) : ruleLabelHTML(g.items[0])}</span></button>` : `<span></span>`;
  return `<nav class="fp-pager" aria-label="Chapter navigation">${btn(pages[i - 1], "prev")}${btn(pages[i + 1], "next")}</nav>`;
}

/** Under an appendix entry, the way back: links to the rules that give its number ("See Also" mostly). A few entries
 *  are never mentioned, and those link to the rule their number sits under ("13.09.01" under 13.09). */
const appearances = new WeakMap();
function appearsHTML(section, doc) {
  if (!isAppendix(section.chapter) || !section.num) return "";
  let byNum = appearances.get(doc);
  if (!byNum) appearances.set(doc, byNum = new Map());
  if (!byNum.has(section.num)) {
    const rules = doc.structured.sections.filter(s => !isAppendix(s.chapter) && s.num && !/\((FAQ|Errata|FAQ\/Errata)\)$/.test(s.title));
    const given = new RegExp(`(?<![\\d.])${section.num.replace(/\./g, "\\.")}(?!\\.?\\d)`);
    let found = rules.filter(s => given.test(s.rich || s.text || ""));
    if (!found.length) found = rules.filter(s => s.num === section.num.replace(/\.\d\d$/, ""));
    // Last, a rules heading that is the entry itself: it carries the number in its title, or the same name.
    const bare = t => t.replace(/\s*\(.*\)$/, "").toLowerCase();
    if (!found.length) found = rules.concat(doc.structured.sections.filter(s => !isAppendix(s.chapter) && !s.num))
      .filter(s => s.title.includes(section.num) || bare(s.title) === bare(section.title));
    byNum.set(section.num, [...new Map(found.map(s => [ruleKey(s), s])).values()]);
  }
  const links = byNum.get(section.num).map(s => `<button type="button" class="rv-link" data-rv-link="${esc(ruleKey(s))}">${esc(`${s.num || ""} ${softenCaps(displayTitle(s))}`.trim())}</button>`);
  return links.length ? `<p class="rv-appears">Appears in ${links.join(", ")}</p>` : "";
}

/** A rule's heading and body: one stretch of the reading pane. */
function ruleBlockHTML(section, doc, breadcrumb) {
  const body = String(section.rich || section.text || "").trim();
  const isAct = /^(\d+|X)\s*AP\s*(\n|$)/i.test(body) || /^\[datacard: /.test(body);
  return `<div class="fp-head${isAct ? " fp-head-act" : ""}"><h2>${ruleLabelHTML(section)}</h2>${breadcrumb && section.chapter && !isChapterRow(section) ? `<div class="fp-sub">${esc(section.chapter)}</div>` : ""}</div>
    <div class="fv-rich fp-text">${groupedBodyHTML(section, doc, displayTitle(section))}</div>${appearsHTML(section, doc)}`;
}

/** The reading pane. A chapter reads as one page: its opening text, then every rule under it (FAQ rows included) in
 *  the document's order, each marked with its key so the list can jump to it (see factions.js). A rule that isn't part
 *  of a longer chapter, such as the Introduction, is a page of its own. */
function rulesRightHTML(section, doc) {
  if (!section) return `<div class="fp-empty">Choose a rule on the left.</div>`;
  const grp = doc?.structured?.sections ? sectionsGrouped(doc).find(g => g.chapter && g.chapter === section.chapter) : null;
  if (!grp || grp.items.length < 2) return `${ruleBlockHTML(section, doc, true)}${foldedHTML(section, doc)}${pagerHTML(section, doc)}`;
  // Normally the chapter's own row comes first and its heading is the page's title; without one, the title is added.
  // A numbered chapter's own row goes by the name alone ("Core Concepts" in "01 Core Concepts"), so it counts too.
  const title = isChapterRow(grp.items[0]) || isOverview(grp.items[0]) ? "" : `<div class="fp-head"><h2>${esc(softenCaps(chapterParts(grp.chapter).name))}</h2></div>`;
  return `<div class="rv-page">${title}${grp.items.map(s => `<section class="rv-sec" data-rv-sec="${esc(ruleKey(s))}">${ruleBlockHTML(s, doc, false)}</section>`).join("")}</div>${pagerHTML(section, doc)}`;
}

/** Rules documents converted before the converter kept the page's layout hold it as plain text. This
 *  restores what can be told from the text alone: "- " lines become bullets, lines in capitals and
 *  numbered rule titles become small headings, and labels such as "EFFECT:" turn bold. Text that already
 *  carries ** marks is left as it is. Bold and italic words inside a sentence can't be recovered. */
function tidyRulesText(text) {
  // Q and A tables came through as "Q: | question", sometimes with the answer on the next line.
  // Some conversions glued a rule's number to its title ("REMAIN STATIONARY09.04").
  const source = String(text || "").replace(/([A-Z’')])(?=\d\d\.\d\d)/g, "$1 ").replace(/^([ \t]*[QA]:)[ \t]*\|[ \t]*/gm, "$1 ").replace(/^([ \t]*[QA]:)[ \t]*\n\s*/gm, "$1 ");
  const lines = source.split("\n").map(line => {
    const t = line.trim();
    if (/^[-–■▪]\s+/.test(t)) return "• " + t.replace(/^[-–■▪]\s+/, "");
    if (t.includes("*") || t.startsWith("[")) return line;
    const title = /^([A-Z][A-Z’' \-]{3,}?)\s*(\d\d(?:\.\d\d){1,2})$/.exec(t);
    if (title) return `**${title[1]}** ${title[2]}`;
    if (/^\d\d(?:\.\d\d){1,2}\s+[A-Z]/.test(t) && !/[.:]$/.test(t)) return `**${t}**`;
    if (/^[A-Z][A-Z’' \-]{5,}$/.test(t)) return `**${t}**`;
    return line.replace(/^\s*([A-Z][A-Z ]{3,}:)/, "**$1**");
  });
  // Blank lines between two bullets would split them into separate lists, far apart on screen.
  const bullet = l => (l || "").startsWith("• ");
  return lines.filter((l, i) => l.trim() || !(bullet(lines.slice(0, i).reverse().find(x => x.trim())) && bullet(lines.slice(i + 1).find(x => x.trim())))).join("\n");
}

/** A rule's text with the printed rulebook's groupings: the "See Also" list in a box, and a side note (a
 *  title in capitals and its italic paragraphs) set off by a bar. Keywords keep their capitals, as printed.
 *  Text from older conversions has no italics to show where a note ends, so there a note is only recognised
 *  when nothing but plain paragraphs follows its title to the end of the rule. */
function groupedBodyHTML(section, doc, title) {
  const lines = tidyRulesText(section.rich || section.text).split("\n");
  const heading = l => /^\*\*[A-Z][A-Z’' \-]{5,}\*\*$/.test(l.trim());
  const italic = l => { const t = l.trim(); return /^\*/.test(t) && /\*$/.test(t) && !/^\*\*[^*]+\*\*$/.test(t); };
  const plain = l => !l.trim() || !/^(?:•|\*\*|\[|[QA]:)/.test(l.trim());
  const parts = [{ cls: "", lines: [] }];
  for (let i = 0; i < lines.length; ) {
    const t = lines[i].trim();
    let end = i + 1, cls = "";
    if (t === "**SEE ALSO**") {
      while (end < lines.length && (!lines[end].trim() || lines[end].startsWith("• "))) end++;
      cls = "rv-seealso";
    } else if (heading(t)) {
      while (end < lines.length && (!lines[end].trim() || italic(lines[end]))) end++;
      if (end > i + 1 && lines.slice(i + 1, end).some(italic)) cls = "rv-note";
      else if (lines.slice(i + 1).some(l => l.trim()) && lines.slice(i + 1).every(plain)) { cls = "rv-note"; end = lines.length; }
      else end = i + 1;
    }
    if (cls) parts.push({ cls, lines: lines.slice(i, end) }, { cls: "", lines: [] });
    else parts[parts.length - 1].lines.push(...lines.slice(i, end));
    i = end;
  }
  return parts.filter(p => p.lines.some(l => l.trim())).map(p => {
    const html = bodyHTML(p.lines.join("\n"), doc?.pack?.bundleId, true, title, doc?.pack?.docDir);
    return p.cls ? `<div class="${p.cls}">${html}</div>` : html;
  }).join("");
}

/** A rule's FAQ and Errata, folded under it as on the printed page. They keep their own entries in the list too. */
function foldedHTML(section, doc) {
  const own = String(section.title || "") + " (";
  return (doc?.structured?.sections || []).filter(x => x.chapter === section.chapter && x.num === section.num && String(x.title).startsWith(own) && /\((?:FAQ|Errata|FAQ\/Errata)\)$/.test(x.title))
    .map(x => `<details class="rv-faq"><summary>${esc(x.title.slice(own.length, -1))}</summary><div class="fv-rich fp-text">${groupedBodyHTML(x, doc)}</div></details>`).join("");
}

/** The slide-out panel's content: the linked rule, read beside the one that mentions it. */
function rulesSideHTML(section, doc) {
  return `<div class="rv-sidehead"><span class="rv-sidelabel">Linked Rule</span><button type="button" class="btn" data-rv-close>Close</button></div>
    <div class="rv-sidebody"><div class="fp-head"><h2>${ruleLabelHTML(section)}</h2>${section.chapter && !isChapterRow(section) ? `<div class="fp-sub">${esc(section.chapter)}</div>` : ""}</div>
    <div class="fv-rich fp-text">${groupedBodyHTML(section, doc, displayTitle(section))}</div>${foldedHTML(section, doc)}${appearsHTML(section, doc)}
    <button type="button" class="btn primary rv-open" data-rv-open="${esc(ruleKey(section))}">Open This Rule</button></div>`;
}

export { IMG_BASE, bodyHTML, linkIndex, linkRules, partOfChapter, ruleKey, rulesLeftHTML, rulesRightHTML, rulesSideHTML, searchRules, sectionsGrouped };
