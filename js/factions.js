/* RulesForge · factions.js
 * Factions page: a faction's army rules, detachments and units on the left (30%), the selected one in full on the right (70%).
 */
import { $, DB, esc, icon, isPhone, kebabIcon, openSheet, state, store, toast, settingsTabsHTML } from "./core.js?v=10.07";
import { armyData } from "./army.js?v=10.07";
import { DATASHEET_GROUPS, baseSizeHTML, datasheetDetailsHTML, detUnique, panelHTML, statsHTML, tidyDatasheet, wargearOptionsHTML, armyRuleParts, pluralKind, weaponPanelsHTML } from "./datasheets.js?v=10.07";
import { factionMatches } from "./search.js?v=10.07";
import { defaultColours, kitPending, kitSymbol } from "./pack-rules.js?v=10.07";
import { keywordList, normName, richHTML, richInline, softenCaps } from "./text.js?v=10.07";
import { sectionCount, sectionItems, TABS as MISSION_TABS, tabHTML as missionTabHTML } from "./mission-viewer.js?v=10.07";
import { bodyHTML, linkIndex, linkRules, partOfChapter, ruleKey, rulesLeftHTML, rulesRightHTML, rulesSideHTML, searchRules, sectionsGrouped } from "./rules-viewer.js?v=10.07";
import { libraryHTML } from "./library.js?v=10.07";
import { packScreenOf } from "./games.js?v=10.07";

/** The back button to the Game Packs home screen (the Library), shown inside every banner — a faction's, a
 *  mission pack's, a rules document's, and a Game Pack's own sections screen. */
const HOME_LINK = `<button type="button" class="btn plain fp-homelink" data-fp-home>‹ Back</button>`;

/** A full-width search bar, placed under a screen's banner: Core Rules, a faction, and a Game Pack's
 *  own sections screen each get one, searching only what's on that screen. Matching (applySearch,
 *  below) is a plain case-insensitive substring test against each box's own text — no AI, no fuzzy or
 *  keyword-expanded matching. */
const SEARCH_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
const searchBarHTML = scope => `<div class="fp-search-wrap"><div class="fp-search">${SEARCH_SVG}<input type="text" class="input" data-fp-search placeholder="Search ${esc(scope)}…" value="${esc(fUI.search)}" aria-label="Search ${esc(scope)}"></div></div>`;

/** Hides whatever in `root` doesn't match `query` (a plain, case-insensitive substring test against
 *  each box's own data-search text — everything printed on or inside it, not just its name) and shows
 *  the rest; a hidden box collapses away rather than leaving a gap, and a chapter or section with
 *  nothing left inside it hides too (reopening if it's a closed chapter that now has a match). Shared
 *  by the search bar on Core Rules, a faction, and a Game Pack's own sections screen. */
function applySearch(root, query) {
  if (!root) return;
  const q = query.trim().toLowerCase();
  let shown = 0;
  for (const el of root.querySelectorAll("[data-search]")) {
    const hit = !q || el.dataset.search.includes(q);
    if (el.tagName === "SUMMARY") { el.dataset.hit = hit ? "1" : ""; if (hit) shown++; continue; }   // a section's own heading row: it stays put, its match only keeps the section in view
    (el.closest(".fp-detwrap") || el).hidden = !hit;
    if (hit) shown++;
  }
  for (const g of root.querySelectorAll(".fp-grp, .fp-sgrp")) {
    const any = [...g.querySelectorAll("[data-search]")].some(el => el.tagName === "SUMMARY" ? el.dataset.hit === "1" : !(el.closest(".fp-detwrap") || el).hidden);
    g.hidden = !any;
    if (q && any && g.tagName === "DETAILS") g.open = true;
  }
  const none = root.querySelector(".fp-search-none");
  if (none) none.hidden = shown > 0;
}
/** Search on the Warhammer 40,000 Pack Contents screen. Armies: a plain name match over every army and its Combat Patrols, across
 *  all three groups while there is a search and within the chosen group when there isn't. Rules and Missions: the same
 *  whole-content match the other screens use, hiding sections that end up empty (and their entry in the list). */
function packSearch(root, query) {
  const q = query.trim().toLowerCase(), mode = root.dataset.pkmode;
  let shown = 0;
  if (mode === "armies") {
    for (const r of root.querySelectorAll(".fp-pk-row")) { r.hidden = q ? !r.dataset.name.includes(q) : r.dataset.group !== root.dataset.pkgroup; if (!r.hidden) shown++; }
    root.querySelector(".fp-pk-tabs")?.toggleAttribute("hidden", !!q);
    // While there is a search the chosen army steps aside: the list is what's being narrowed, and picking a row opens it.
    root.querySelector(".fp-pk-army").hidden = !!q;
    const hint = root.querySelector(".fp-pk-hint");
    hint.hidden = !q;
    hint.textContent = shown ? `${shown} ${shown === 1 ? "army matches" : "armies match"}. Choose one from the list.` : "No army matches your search.";
  } else {
    for (const sec of root.querySelectorAll(".fp-csec")) {
      let any = 0;
      for (const b of sec.querySelectorAll("[data-search]")) { const hit = !q || b.dataset.search.includes(q); b.hidden = !hit; if (hit) any++; }
      sec.hidden = !any; shown += any;
      root.querySelector(`[data-fp-jump="${sec.dataset.sec}"]`)?.toggleAttribute("hidden", !any);
    }
  }
  const none = root.querySelector(".fp-search-none");
  if (none) none.hidden = !q || shown > 0;
}
/** Re-applies the current screen's search (if any) to whatever was just rendered — a fresh render has
 *  no memory of which boxes a moment-ago search had hidden. */
function applyCurrentSearch() {
  const pk = fUI.bundle && document.querySelector("#factionsHost .fp-packscreen");
  if (pk) return packSearch(pk, fUI.search);
  const root = fUI.bundle ? document.querySelector("#factionsHost .fp-bundle-sections")
    : (fUI.rulesDoc || fUI.faction) ? document.querySelector("#factionsHost .fp-left")
    : null;
  if (fUI.rulesDoc) searchRules(root, fUI.search); else applySearch(root, fUI.search);
}

// Every menu in a faction's list starts closed (allClosed), each time the faction is opened.
/** The ids of every dropdown in a faction's list (see leftHTML and patrolLeftHTML): all of them closed, which is how the page opens. */
function allClosed() {
  return new Set(["faq", "army", "det", "datasheets", "crusade", "pmission", "prule", "pextra", "punits", ...DATASHEET_GROUPS.map(([t]) => t)]);
}
const fUI = { faction: store.get("rf.faction", ""), sel: null, search: "", open: false, home: true, collapsed: allClosed(), mission: null, missionTab: "battle", bundle: null, rulesDoc: null, ruleSel: null, facGroup: "All", packMode: "armies", packArmy: null, packJump: 0, back: null };
// On phones and tablets every category starts closed, Army Rules and Detachments too.
if (matchMedia("(max-width: 1279px), (pointer: coarse) and (max-width: 1400px)").matches) { fUI.collapsed.add("army"); fUI.collapsed.add("det"); }
/** Phones and tablets: the bottom menu bar, closed categories, swipe to go back. */
const TOUCH_LAYOUT = "(max-width: 1279px), (pointer: coarse) and (max-width: 1400px)";
const isTouchLayout = () => matchMedia(TOUCH_LAYOUT).matches;
const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const factionDocs = f => state.docs.filter(d => d.structured?.datasheets && factionMatches(d.faction, f));
const factionNames = () => [...new Set(state.docs.filter(d => d.structured?.datasheets && d.faction).map(d => d.faction))].sort();

/** Everything shown for one faction, merged from its documents (the newest copy of a name wins). */
function factionContent(f) {
  const docs = factionDocs(f).sort((a, b) => b.importedAt - a.importedAt);
  const seen = new Set(), add = (list, x) => { const k = normName(x.name); if (!seen.has(list + k)) { seen.add(list + k); return true; } return false; };
  const armyRules = docs.flatMap(d => d.structured.armyRules || []).filter(r => add("a", r));
  const detachments = docs.flatMap(d => d.structured.detachments || []).filter(d => add("d", d)).sort((a, b) => a.name.localeCompare(b.name));
  const datasheets = docs.flatMap(d => d.structured.datasheets || []).filter(ds => add("u", ds)).map(tidyDatasheet);
  // Points as the list builder uses them (the newest Munitorum Field Manual wins over the pack).
  const priced = new Map(armyData(f).units.map(u => [u.key, u]));
  // The list shows each army rule once; "[Name] Ability" rules appear inside the rule they belong to.
  // A Combat Patrol (one ready-made force, no detachments) carries its own rules, mission, enhancements and unit list.
  const patrol = docs.map(d => d.structured.patrol).find(Boolean) || null;
  // Where the faction's workbook sits in its Game Pack: an army rule's pictures are in that folder's images/ (see armySectionsHTML).
  const pack = docs.find(d => d.pack?.bundleId)?.pack || null;
  // The faction's Crusade Rules, a list of chapters (see structuredFromWorkbook); each is shown like an army rule with sections.
  const crusade = docs.flatMap(d => d.structured.crusade || []).filter(ch => add("c", ch));
  // The FAQ_Errata sheet's questions and answers (see structuredFromWorkbook), shown as one box in the list.
  const faq = docs.flatMap(d => d.structured.faq || []).filter(x => add("q", { name: x.q }));
  // The lore printed under the faction's heading (Flavour_text, scope Faction); a Combat Patrol keeps its own with the patrol.
  const lore = docs.map(d => d.structured.lore?.length ? d.structured.lore : d.structured.patrol?.lore).find(x => x?.length) || [];
  return { armyRules, topRules: armyRules.filter(r => !r.partOf), detachments, datasheets, priced, patrol, pack, crusade, faq, lore };
}

/* ---------- Faction buttons: colours and symbol ---------- */

/* Default colours and symbols come from the faction pack ruleset (pack-rules.js), so they match on every device. */
function factionStyle(f) {
  const saved = store.get("rf.facStyle", {})[f] || {};
  const docs = factionDocs(f).sort((a, b) => b.importedAt - a.importedAt);
  // A Combat Patrol takes the colours and symbol of the faction it is drawn from.
  const look = docs.find(d => d.parent)?.parent || f;
  const def = defaultColours(look, docs.find(d => d.theme)?.theme);
  // The symbol: one you chose (this browser only), else the icon read from the faction's PDF ("Books" table).
  // Order: your own image (this browser), the app's faction kit image, then the icon from the faction's PDF.
  const kit = kitSymbol(look), pdfIcon = docs.find(d => d.icon)?.icon || "", base = kit || (kitPending(look) ? "" : pdfIcon);
  return { c1: saved.c1 || def[0], c2: saved.c2 || def[1], img: saved.img || base, own: !!saved.img, pdfIcon: base, kit: !!kit, def };
}
/** Accent colours for keywords, checkboxes and selected weapons: the faction's (default) or the app's own. */
const useFactionAccents = () => store.get("rf.accent", "faction") !== "app";
const luminance = hex => { const v = (parseInt(String(hex).slice(1), 16) || 0), ch = n => { const c = ((v >> n) & 255) / 255; return c <= .04 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }; return .2126 * ch(16) + .7152 * ch(8) + .0722 * ch(0); };
function applyAccent(el, f) {
  if (!el) return;
  const on = useFactionAccents() && f;
  el.classList.toggle("acc-faction", !!on);
  // A very dark main colour (Black Templars, Chaos Space Marines) would hide checkboxes and tags, so the trim colour is used.
  if (on) { const st = factionStyle(f), [a, b] = luminance(st.c1) < 0.06 ? [st.c2, st.c1] : [st.c1, st.c2]; el.style.setProperty("--acc", a); el.style.setProperty("--acc2", b); }
  else { el.style.removeProperty("--acc"); el.style.removeProperty("--acc2"); }
}
function saveFactionStyle(f, patch) {
  const all = store.get("rf.facStyle", {});
  all[f] = { ...(all[f] || {}), ...patch };
  for (const k of Object.keys(all[f])) if (all[f][k] == null || all[f][k] === "") delete all[f][k];
  store.set("rf.facStyle", all);
}
function factionButton(f, on) {
  const st = factionStyle(f);
  return `<button type="button" class="fp-fac${on ? " on" : ""}${st.img ? " has-sym" : ""}" data-fac="${esc(f)}" aria-pressed="${on}" style="--c1:${st.c1};--c2:${st.c2}">
    <span class="fp-fac-name">${esc(f)}</span>
    ${st.img ? `<span class="fp-fac-sym" aria-hidden="true"><img src="${esc(st.img)}" alt=""></span>` : ""}</button>`;
}
/** Goes to the Game Packs home screen (the Library) — the page's default view. */
function goHome() { fUI.home = true; fUI.mission = null; fUI.bundle = null; fUI.rulesDoc = null; fUI.open = false; fUI.search = ""; fUI.back = null; renderFactionsPage(); }
/** Goes back exactly one level, rather than always to the Library home: a faction, mission pack or
 *  rules document opened from inside a Game Pack's own sections screen goes back to that Game Pack;
 *  anything else (opened from the Library itself, or the Game Pack's sections screen) goes Home. */
function goBack() {
  if (fUI.back && bundleDocs(fUI.back).length) { const keep = fUI.packKeep; openBundleFromLibrary(fUI.back, true); restorePackScroll(keep); }
  else goHome();
}
/** The sliding highlight behind the selected button of the two switches on the Pack Contents screen (Rules and Missions | Armies, and
 *  Imperium | Chaos | Xenos). Every change re-renders the screen, which would make a highlight painted on the button itself jump, so
 *  each switch gets one `.fp-pill` element instead: it is put back where it last was, then moved to the new button with a
 *  transition, which reads as one pill gliding along. Where it last was is remembered per switch in `pillAt`. The first time a
 *  switch appears (and always with reduced motion) the pill is simply placed, with no slide. */
const pillAt = {}, pillDur = {};
const PILL_SWITCHES = [["mode", ".fp-pk-top .segmented", '[aria-pressed="true"]'], ["tabs", ".fp-pk-tabs", ".on"]];
function placePills() {
  for (const [key, boxSel, onSel] of PILL_SWITCHES) {
    const box = document.querySelector(`#factionsHost ${boxSel}`), btn = box?.querySelector(onSel);
    if (!box || !btn || !btn.offsetWidth || box.querySelector(".fp-pill")) continue;
    const pill = document.createElement("span");
    pill.className = "fp-pill"; pill.setAttribute("aria-hidden", "true");
    box.classList.add("has-pill"); box.prepend(pill);
    const put = g => { pill.style.setProperty("--px", `${g.x}px`); pill.style.setProperty("--py", `${g.y}px`); pill.style.setProperty("--pw", `${g.w}px`); pill.style.setProperty("--ph", `${g.h}px`); };
    const to = { x: btn.offsetLeft, y: btn.offsetTop, w: btn.offsetWidth, h: btn.offsetHeight };
    const from = pillAt[key];
    pillAt[key] = to;
    put(from && !prefersReducedMotion() ? from : to);
    pill.style.setProperty("--pd", pillDur[key] || ".28s"); delete pillDur[key];
    if (from && !prefersReducedMotion()) { void pill.offsetWidth; pill.classList.add("fp-pill-go"); put(to); }
  }
}
new MutationObserver(placePills).observe(document.getElementById("factionsHost") || document.body, { childList: true });

/** Switches the Pack Contents screen with a two-step slide in the direction opposite the pill: the pill glides toward the new button
 *  (`dir` is "right" or "left"), the content that is showing slides out the other way (about 130ms), the screen changes, and the new
 *  content slides in from the pill's side. The faction groups slide the list and the right pane together; the Rules and Missions |
 *  Armies switch slides the whole area under the row. Because the screen is re-rendered half way, the pill's live position is
 *  handed over so its glide carries on from where it had got to instead of starting again. A second tap during the slide is ignored. */
let packBusy = false;
function slidePack(kind, dir, btn, mutate) {
  const root = document.querySelector("#factionsHost .fp-packscreen");
  if (!root || prefersReducedMotion()) { mutate(); return; }
  if (packBusy) return;
  packBusy = true;
  const key = kind === "mode" ? "mode" : "tabs", box = btn.parentElement, pill = box?.querySelector(".fp-pill");
  if (pill) {
    void pill.offsetWidth;
    pill.classList.add("fp-pill-go");
    pill.style.setProperty("--pd", ".28s");
    pill.style.setProperty("--px", `${btn.offsetLeft}px`); pill.style.setProperty("--py", `${btn.offsetTop}px`);
    pill.style.setProperty("--pw", `${btn.offsetWidth}px`); pill.style.setProperty("--ph", `${btn.offsetHeight}px`);
  }
  const outs = kind === "mode" ? [root.querySelector(".fp-pk-body")] : [root.querySelector(".fp-pk-list"), root.querySelector(".fp-pk-right")];
  for (const el of outs) el?.classList.add(`fp-pk-out-${dir === "right" ? "left" : "right"}`);
  setTimeout(() => {
    if (pill?.isConnected) {
      const pr = pill.getBoundingClientRect(), br = box.getBoundingClientRect();
      pillAt[key] = { x: pr.left - br.left - box.clientLeft, y: pr.top - br.top - box.clientTop, w: pr.width, h: pr.height };
      pillDur[key] = ".15s";
    }
    mutate();
    packBusy = false;
    playPackIn(kind, dir);
  }, 130);
}
/** Plays a short entrance on part of the Pack Contents screen just after it re-renders, so a change inside the screen reads as a
 *  change rather than a flash: `"mode"` slides the whole body in from the side the new tab sits on (Armies is on the right of the
 *  switch, Rules and Missions on the left), `"army"` lets the right pane rise and fade in, and `"group"` slides the list and pane in
 *  the direction the pill moved (further along the tabs arrives from the right).
 *  It only plays in: the screen answers a tap at once, with nothing to wait for. Reduced motion is handled in the CSS. */
function playPackIn(kind, dir) {
  const root = document.querySelector("#factionsHost .fp-packscreen");
  if (!root) return;
  // `dir` is the way the switch's pill travelled: "right" means the new content arrives from the right.
  const side = `fp-pk-in-${dir || (fUI.packMode === "rules" ? "left" : "right")}`;
  const targets = kind === "mode" ? [[root.querySelector(".fp-pk-body"), side]]
    : kind === "army" ? [[root.querySelector(".fp-pk-right"), "fp-pk-in-up"]]
    : [[root.querySelector(".fp-pk-list"), side], [root.querySelector(".fp-pk-right"), side]];
  for (const [el, cls] of targets) {
    if (!el) continue;
    el.classList.remove("fp-pk-in-left", "fp-pk-in-right", "fp-pk-in-up", "fp-pk-in-fade");
    void el.offsetWidth; // restart the animation if the same change is made twice in a row
    el.classList.add(cls);
    el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
  }
}
/** Opening an army, mission pack or rules document from the Pack Contents screen replaces that screen, so its scroll
 *  positions are noted first; Back puts the same army, mode and scroll place on screen again instead of starting afresh. */
function rememberPack() {
  const root = document.querySelector("#factionsHost .fp-packscreen");
  fUI.packKeep = root ? { listX: root.querySelector(".fp-pk-list")?.scrollLeft || 0, list: root.querySelector(".fp-pk-list")?.scrollTop || 0, right: root.querySelector(".fp-pk-right")?.scrollTop || 0 } : null;
}
/** Scrolls the Rules and Missions pane so a section's heading sits exactly 16px below the top of the panel (the Rules and Missions pane's own top padding),
 *  however far down the section is. A section near the end of a short page can't normally reach the top, so a spacer under the last
 *  section (`.fp-pk-tail`) is grown by exactly the shortfall first; every section then lands the same way. */
function packJumpTo(pane, sec) {
  if (!pane || !sec) return;
  const tail = pane.querySelector(".fp-pk-tail");
  tail?.style.setProperty("height", "0px");
  const top = sec.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 16;
  const short = top - (pane.scrollHeight - pane.clientHeight);
  if (tail && short > 0) tail.style.setProperty("height", `${Math.ceil(short)}px`);
  pane.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? "instant" : "smooth" });
}
function restorePackScroll(keep) {
  if (!keep) return;
  const root = document.querySelector("#factionsHost .fp-packscreen");
  const list = root?.querySelector(".fp-pk-list"), right = root?.querySelector(".fp-pk-right");
  if (list) { list.scrollTop = keep.list; list.scrollLeft = keep.listX; }
  if (right) right.scrollTop = keep.right;
}
function openFactionFromLibrary(f) {
  fUI.collapsed = allClosed();
  fUI.back = fUI.bundle; fUI.faction = f; store.set("rf.faction", f); fUI.sel = null; fUI.open = false; fUI.search = ""; fUI.home = false; fUI.mission = null; fUI.bundle = null; fUI.rulesDoc = null;
  renderFactionsPage();
}
const missionDocs = () => state.docs.filter(d => d.kind === "missions" && d.structured?.missionPack).sort((a, b) => a.title.localeCompare(b.title));
function openMissionFromLibrary(docId) {
  fUI.back = fUI.bundle; fUI.mission = docId; fUI.missionTab = "battle"; fUI.mpOpen = new Set(["battle"]); fUI.open = false; fUI.home = false; fUI.bundle = null; fUI.rulesDoc = null; fUI.search = "";
  renderFactionsPage();
}
/** A Game Pack's box in the Library opens this: its contents split into Rules, Mission Packs and
 *  Factions (A–Z), each shown as a box laid out like the Library's own, so picking one opens it the
 *  same way picking it from the Library would. */
function openBundleFromLibrary(bundleId, keep = false) {
  fUI.bundle = bundleId; fUI.mission = null; fUI.rulesDoc = null; fUI.open = false; fUI.home = false; fUI.search = ""; fUI.back = null;
  // Coming back from an item keeps the army, group and section that were showing; a fresh open from the Library starts at the top.
  if (!keep) { fUI.facGroup = "All"; fUI.packArmy = null; fUI.packJump = 0; }
  renderFactionsPage();
}
/** A Rules box (Core Rules or an Update) inside a Game Pack's sections opens its own full-page view:
 *  numbered rules on the left, the selected one's text on the right. */
function openRulesFromLibrary(docId) {
  fUI.back = fUI.bundle; fUI.rulesDoc = docId; fUI.ruleSel = null; fUI.rvOpen = undefined; fUI.rvParts = undefined; fUI.rvSide = null; fUI.bundle = null; fUI.mission = null; fUI.open = false; fUI.home = false; fUI.search = "";
  renderFactionsPage();
}
const bundleDocs = bundleId => state.docs.filter(d => d.pack?.bundleId === bundleId);

/** Which of the three broad groups a faction belongs to, for the All/Imperium/Chaos/Xenos toggle in a
 *  Game Pack's Factions section. Anything not listed (every Xenos faction, and any new one the app
 *  doesn't know yet) falls into Xenos. */
const FACTION_GROUPS = [
  ["Imperium", ["Adepta Sororitas", "Adeptus Custodes", "Adeptus Mechanicus", "Astra Militarum", "Black Templars", "Blood Angels", "Dark Angels",
    "Deathwatch", "Grey Knights", "Imperial Agents", "Imperial Fists", "Imperial Knights", "Iron Hands", "Raven Guard", "Salamanders", "Space Marines",
    "Space Wolves", "Ultramarines", "White Scars"]],
  ["Chaos", ["Chaos Daemons", "Chaos Knights", "Chaos Space Marines", "Death Guard", "Emperor's Children", "Thousand Sons", "World Eaters"]],
  ["Xenos", null],
];
/** Kill Team's teams, grouped the same way. A team not listed here falls into Xenos until it is added. */
const KILL_TEAM_GROUPS = [
  ["Imperium", []],
  ["Chaos", ["Nemesis Claw"]],
  ["Xenos", null],
];
/** The group a faction or team is in: the one its pack gave (Imperium, Chaos or Xenos) when there is one, otherwise worked out from its name. */
const GROUP_NAMES = ["Imperium", "Chaos", "Xenos"];
const groupOfDoc = (d, groups) => GROUP_NAMES.includes(d.group) ? d.group : (groups.find(([, list]) => list && list.some(x => normName(x) === normName(d.faction || d.title))) || groups[groups.length - 1])[0];

/** Pack Contents: one layout for every game, in the site map's order. Core Rules, Scenarios / Missions,
 *  Updates & FAQs, Tournament / Event Rules, then other reference (each under its own section's name), with Factions /
 *  Teams below them. A section a pack has nothing for isn't shown. */
function bundleSectionsHTML(bundleId) {
  const docs = bundleDocs(bundleId);
  const title = docs[0]?.pack?.bundleTitle || bundleId;
  const isKT = /kill\s*team/i.test(title);
  const groups = isKT ? KILL_TEAM_GROUPS : FACTION_GROUPS;
  const groupFor = d => groupOfDoc(d, groups);
  const core = docs.find(d => d.kind === "core");
  const updates = docs.filter(d => d.kind === "updates").sort((a, b) => a.title.localeCompare(b.title));
  const missions = docs.filter(d => d.kind === "missions").sort((a, b) => a.title.localeCompare(b.title));
  // Event Companions: Dominatus sits beside the Mission Packs; the rest read Event Companion, Doubles, Teams from the top.
  // A companion filed under the Kill Teams section (a kill team dropped as a ready-made chapter workbook, which can
  // only ever be kind "companion") is a team, not an Expansion, so it's kept out of comps here and folded into
  // teamList below instead.
  // A rules-style document filed in one of the Mission Pack folders (Crusade Mission Packs, The Maelstrom, Dominatus under
  // Chapter Approved) is listed with that folder's boxes, so it is kept out of the companion lists here.
  const SECTION_ORDER = ["Chapter Approved", "The Maelstrom", "Crusade Mission Packs"];
  // The Crusade Rules are filed with the Core Rules (core-rules/crusade-rules/) and sit in that group, beside its box.
  // The Combat Patrol missions (combat-patrol/) are a rules-style document too, listed in a group of their own after those.
  const inFolderGroup = d => d.kind === "companion" && (d.pack?.section === "Core Rules" || SECTION_ORDER.includes(d.pack?.section) || d.pack?.section === "Combat Patrol");
  const comps = docs.filter(d => d.kind === "companion" && d.pack?.section !== "Kill Teams" && !inFolderGroup(d));
  const folderDocs = docs.filter(inFolderGroup);
  const teamCompanions = docs.filter(d => d.kind === "companion" && d.pack?.section === "Kill Teams");
  const rank = d => [/event companion/i, /doubles/i, /teams/i].findIndex(r => r.test(d.title)) + 1 || 9;
  const dominatus = comps.filter(d => /dominatus/i.test(d.title)).sort((a, b) => a.title.localeCompare(b.title));
  const events = comps.filter(d => !dominatus.includes(d)).sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
  // Collections (any game's reference entries) each get a column named by their own Section.
  const collections = new Map();
  for (const d of docs.filter(x => x.kind === "collection").sort((a, b) => a.title.localeCompare(b.title))) collections.set(d.section || "Reference", [...(collections.get(d.section || "Reference") || []), d]);
  // Combat Patrols are factions in their own right but are listed under their own title, below the Factions.
  const isPatrol = d => d.pack?.section === "Combat Patrols";
  const patrolDocs = docs.filter(d => d.kind === "faction" && isPatrol(d)).sort((a, b) => String(a.faction).localeCompare(String(b.faction)));
  const allFacs = docs.filter(d => d.kind === "faction" && !isPatrol(d)).sort((a, b) => String(a.faction || a.title).localeCompare(String(b.faction || b.title)));
  // Kill Team: its teams are the faction-style files, any Sections file named "Kill Teams", and any ready-made
  // chapter workbook filed under the Kill Teams section (teamCompanions, above).
  const teamList = isKT ? [...allFacs, ...(collections.get("Kill Teams") || []), ...teamCompanions] : allFacs;
  const facGroup = [...teamList, ...patrolDocs].some(d => groupFor(d) === fUI.facGroup) || fUI.facGroup === "All" ? fUI.facGroup : "All";
  const facs = facGroup === "All" ? teamList : teamList.filter(d => groupFor(d) === facGroup);
  const patrols = facGroup === "All" ? patrolDocs : patrolDocs.filter(d => groupFor(d) === facGroup);

  // Each card's data-search covers that whole component's own content (every rule, stratagem, unit…),
  // not just its name — so a search here can find a term buried inside any of a Game Pack's sections.
  const coreCard = d => `<div class="lib-card lib-core" role="button" tabindex="0" data-rules-open="${esc(d.id)}" data-search="${esc(searchBlob(d.structured))}">
      <div class="lib-icon">${icon("book")}</div>
      <div class="lib-text"><div class="lib-name">Core Rules</div></div></div>`;
  const updateCard = d => `<div class="lib-card" role="button" tabindex="0" data-rules-open="${esc(d.id)}" data-search="${esc(searchBlob(d.title, d.structured))}">
      <div class="lib-icon">${icon("clock")}</div>
      <div class="lib-text"><div class="lib-name">${esc(d.title)}</div></div></div>`;
  const missionCard = d => `<div class="lib-card lib-pack" role="button" tabindex="0" data-mission-open="${esc(d.id)}" data-search="${esc(searchBlob(d.title, d.structured))}">
      <div class="lib-icon">${icon("flag")}</div>
      <div class="lib-text"><div class="lib-name">${esc(d.title)}</div></div></div>`;
  const companionCard = (d, ic = "users") => `<div class="lib-card${ic === "flag" ? " lib-pack" : ""}" role="button" tabindex="0" data-rules-open="${esc(d.id)}" data-search="${esc(searchBlob(d.title, d.structured))}">
      <div class="lib-icon">${icon(ic)}</div>
      <div class="lib-text"><div class="lib-name">${esc(d.title)}</div></div></div>`;
  const facCard = d => {
    const st = factionStyle(d.faction || "");
    const c = factionContent(d.faction);
    return `<div class="lib-card lib-fac${st.img ? " has-mark" : ""}" role="button" tabindex="0" data-lib-open="${esc(d.faction)}" style="--c1:${st.c1};--c2:${st.c2}" data-search="${esc(searchBlob(d.faction, c.armyRules, c.detachments, c.datasheets))}">
      ${st.img ? `<img class="lib-mark" src="${esc(st.img)}" alt="">` : ""}
      <div class="lib-text"><div class="lib-name">${esc(d.faction)}</div></div></div>`;
  };
  // One titled group of boxes, stacked down the screen, each group's boxes four to a row (see .fp-faccards in styles.css).
  const column = (cls, label, cards) => cards ? `<div class="fp-sgrp bs-col ${cls}"><div class="group-title">${esc(label)}</div><div class="lib-cards fp-faccards">${cards}</div></div>` : "";
  // Imperium / Chaos / Xenos only means something where the pack actually has factions in the first two.
  const facToggle = ![...teamList, ...patrolDocs].some(d => groupFor(d) !== "Xenos") ? "" : `<div class="set-tabs fp-facgroup-tabs" role="tablist" aria-label="Faction group">
      ${["All", ...groups.map(([g]) => g)].map(g => `<button type="button" role="tab" class="set-tab${facGroup === g ? " on" : ""}" aria-selected="${facGroup === g}" data-fp-facgroup="${esc(g)}">${esc(g)}</button>`).join("")}
    </div>`;
  const teamCard = d => (d.kind === "faction" ? facCard(d) : companionCard(d, "users"));
  // A Kill Team's extra chapters are expansions to play, not event rules.
  // A Game Pack's Mission Pack workbooks are listed under the section of the folder they sit in (Chapter Approved, The
  // Maelstrom, Crusade Mission Packs - see tools/build_pack_index.py), in that order; one with no section, or a
  // section of its own, still gets a group rather than going missing. Kill Team keeps its single Scenarios group.
  const missionSections = new Map(SECTION_ORDER.map(s => [s, []]));
  const coreCompanions = folderDocs.filter(d => d.pack?.section === "Core Rules");
  for (const d of [...missions, ...folderDocs.filter(d => !coreCompanions.includes(d))].sort((a, b) => a.title.localeCompare(b.title))) {
    const s = d.pack?.section || "Chapter Approved";
    if (!missionSections.has(s)) missionSections.set(s, []);
    missionSections.get(s).push(d);
  }
  const companionFlags = (isKT ? comps : dominatus).map(d => companionCard(d, "flag"));
  const scenarios = [...missions.map(missionCard), ...companionFlags].join("");
  const missionGroups = isKT ? column("bs-mis", "Scenarios / Missions", scenarios)
    : [...missionSections].map(([label, ds]) => column("bs-mis", label, [...ds.map(d => d.kind === "companion" ? companionCard(d, "flag") : missionCard(d)), ...(label === "Chapter Approved" ? companionFlags : [])].join(""))).join("");
  // Warhammer 40,000 (see packScreen in js/games.js): the screen is one search bar and two sides instead of every
  // group stacked down one long page. Rules and Missions is a short list of sections with the boxes under each;
  // Armies is the Imperium / Chaos / Xenos list with the chosen army's Combat Patrols and Codex beside it.
  if (packScreenOf(docs[0]) === "armies") {
    const CHEV = `<span class="fp-chev" aria-hidden="true">${icon("chevron")}</span>`;
    const stackBox = (d, name, ic, attr, meta, cls = "") => `<div class="lib-card${cls}" role="button" tabindex="0" ${attr}="${esc(d.id)}" data-search="${esc(searchBlob(name, d.structured))}">
      <div class="lib-icon">${icon(ic)}</div><div class="lib-text"><div class="lib-name">${esc(name)}</div><div class="lib-meta">${esc(meta)}</div></div>${CHEV}</div>`;
    // A rules-style document opens in the reader, a mission pack in the mission viewer; Companions of a Mission Pack folder get the flag.
    const docBox = (d, flag) => d.kind === "core" ? stackBox(d, "Core Rules", "book", "data-rules-open", "Rulebook", " lib-core")
      : d.kind === "missions" ? stackBox(d, d.title, "flag", "data-mission-open", "Mission pack", " lib-pack")
      : stackBox(d, d.title, flag ? "flag" : "book", "data-rules-open", flag ? "Mission pack" : "Rulebook", flag ? " lib-pack" : "");
    const isCPRules = d => /combat patrol/i.test(d.title);
    const sections = [];   // [label, boxes HTML]
    const add = (label, html) => { if (html) sections.push([label, html]); };
    add("Core Rules", [core ? docBox(core) : "", ...coreCompanions.filter(d => !isCPRules(d)).map(d => docBox(d))].join(""));
    for (const [label, ds] of missionSections) {
      if (label === "Combat Patrol") continue;
      add(label, [...ds.map(d => docBox(d, true)), ...(label === "Chapter Approved" ? dominatus.map(d => docBox(d, true)) : [])].join(""));
    }
    add("Combat Patrol", [...coreCompanions.filter(isCPRules), ...(missionSections.get("Combat Patrol") || [])].map(d => docBox(d, !coreCompanions.includes(d))).join(""));
    add("Updates & FAQs", updates.map(d => stackBox(d, d.title, "clock", "data-rules-open", "Update")).join(""));
    add("Tournament / Event Rules", isKT ? "" : events.map(d => stackBox(d, d.title, "users", "data-rules-open", "Event rules")).join(""));
    for (const [label, ds] of collections) add(label, ds.map(d => docBox(d)).join(""));

    // Armies: every Codex plus every army that only has a Combat Patrol installed, each in its Imperium / Chaos / Xenos group.
    const armyOf = d => (d.parent || d.faction || d.title);
    const armies = new Map();
    for (const d of teamList.filter(x => x.kind === "faction")) armies.set(normName(armyOf(d)), { name: armyOf(d), codex: d, patrols: [], group: groupFor(d) });
    for (const p of patrolDocs) {
      const k = normName(armyOf(p));
      if (!armies.has(k)) armies.set(k, { name: armyOf(p), codex: null, patrols: [], group: groupFor(p) });
      armies.get(k).patrols.push(p);
    }
    const armyList = [...armies.values()].sort((a, b) => a.name.localeCompare(b.name));
    const groupNames = groups.map(([g]) => g).filter(g => armyList.some(a => a.group === g));
    const byName = n => armyList.find(a => a.name === n);
    const army = fUI.packArmy === "" ? null : byName(fUI.packArmy) || armyList.find(a => a.group === (groupNames.includes(fUI.facGroup) ? fUI.facGroup : groupNames[0])) || armyList[0] || null;
    const group = army ? army.group : groupNames.includes(fUI.facGroup) ? fUI.facGroup : groupNames[0];
    const mode = fUI.packMode === "rules" ? "rules" : "armies";
    const armyBox = (d, meta) => {
      const st = factionStyle(d.faction || "");
      return `<div class="lib-card lib-fac${st.img ? " has-mark" : ""}" role="button" tabindex="0" data-lib-open="${esc(d.faction)}" style="--c1:${st.c1};--c2:${st.c2}">
        ${st.img ? `<img class="lib-mark" src="${esc(st.img)}" alt="">` : ""}<div class="lib-text"><div class="lib-name">${esc(d.faction)}</div><div class="lib-meta">${meta}</div></div>${CHEV}</div>`;
    };
    const rows = armyList.map(a => {
      const st = factionStyle(a.name);
      return `<button type="button" class="fp-pk-row${army === a ? " on" : ""}" data-fp-army="${esc(a.name)}" data-group="${esc(a.group)}" data-name="${esc([a.name, ...a.patrols.map(p => p.faction)].join(" ").toLowerCase())}" style="--c1:${st.c1};--c2:${st.c2}"><span class="fp-pk-sw">${st.img ? `<img src="${esc(st.img)}" alt="">` : ""}</span><span class="fp-pk-name">${esc(a.name)}</span></button>`;
    }).join("");
    const heading = t => `<h2 class="fp-chead">${esc(t)}</h2>`;
    const armyPane = army
      ? [army.patrols.length ? `<section class="fp-csec">${heading("Combat Patrol")}<div class="fp-stack">${army.patrols.map(p => armyBox(p, "Combat Patrol")).join("")}</div></section>` : "",
         army.codex ? `<section class="fp-csec">${heading("Codex")}<div class="fp-stack">${armyBox(army.codex, "Codex")}</div></section>` : ""].join("")
      : `<p class="fp-empty">Choose an army from the list.</p>`;
    const left = mode === "rules"
      ? `<div class="fp-pk-list">${sections.map(([label, html], i) => `<button type="button" class="fp-pk-row${i === (fUI.packJump || 0) ? " on" : ""}" data-fp-jump="${i}" data-jumpkey="${i}"><span class="fp-pk-name">${esc(label)}</span><span class="fp-pk-count">${(html.match(/class="lib-card/g) || []).length}</span></button>`).join("")}</div>`
      : `<div class="set-tabs fp-pk-tabs" role="tablist" aria-label="Faction group">${groupNames.map(g => `<button type="button" role="tab" class="set-tab${group === g ? " on" : ""}" aria-selected="${group === g}" data-fp-facgroup="${esc(g)}">${esc(g)}</button>`).join("")}</div><div class="fp-pk-list">${rows}</div>`;
    const right = mode === "rules"
      ? sections.map(([label, html], i) => `<section class="fp-csec" data-sec="${i}">${heading(label)}<div class="fp-stack">${html}</div></section>`).join("") + `<div class="fp-pk-tail" aria-hidden="true"></div>`
      : `<div class="fp-pk-army">${armyPane}</div><p class="fp-empty fp-pk-hint" hidden></p>`;
    const chip = mode === "armies" && army ? `<span class="fp-pk-chip">${esc(army.name)}<button type="button" data-fp-armyclear aria-label="Clear army">×</button></span>` : "";
    return `<div class="fp-banner"><div class="fp-banner-text">${HOME_LINK}<div class="fp-banner-kicker">Pack Contents</div><div class="fp-banner-name">${esc(title)}</div></div></div>
    <div class="fp-packscreen" data-pkmode="${mode}" data-pkgroup="${esc(group || "")}">
      <div class="fp-pk-top"><div class="segmented" role="group" aria-label="Pack Contents">
        <button type="button" aria-pressed="${mode === "rules"}" data-fp-packmode="rules">Rules and Missions</button><button type="button" aria-pressed="${mode === "armies"}" data-fp-packmode="armies">Armies</button></div>
        <div class="fp-pk-search">${SEARCH_SVG}${chip}<input type="text" data-fp-search placeholder="${mode === "rules" ? "Search rules and missions…" : "Search, or filter by army…"}" value="${esc(fUI.search)}" aria-label="Search this Game Pack"></div></div>
      <div class="fp-pk-body"><div class="fp-pk-left">${left}</div><div class="fp-pk-right">${right}<p class="fp-empty fp-search-none" hidden>Nothing in this Game Pack matches your search.</p></div></div>
    </div>`;
  }
  return `<div class="fp-banner"><div class="fp-banner-text">${HOME_LINK}<div class="fp-banner-kicker">Pack Contents</div><div class="fp-banner-name">${esc(title)}</div></div></div>${searchBarHTML("this Game Pack")}
    <div class="fp-bundle-sections">
      <div class="bs-groups">
        ${column("bs-core", "Core Rules", [core ? coreCard(core) : "", ...coreCompanions.map(d => companionCard(d, "book"))].join(""))}
        ${missionGroups}
        ${column("bs-upd", "Updates & FAQs", updates.map(updateCard).join(""))}
        ${column("bs-comp", "Tournament / Event Rules", isKT ? "" : events.map(d => companionCard(d)).join(""))}
        ${[...collections].filter(([label]) => !(isKT && label === "Kill Teams")).map(([label, ds]) => column("bs-ref", label, ds.map(d => companionCard(d, "book")).join(""))).join("")}
      </div>
      ${teamList.length ? `<div class="fp-sgrp"><div class="group-title">${isKT ? "Factions / Teams" : "Factions"}</div>${facToggle}<div class="lib-cards fp-faccards">${facs.length ? facs.map(teamCard).join("") : `<p class="fp-empty">Nothing in ${esc(facGroup)}.</p>`}</div></div>` : ""}
      ${patrols.length ? `<div class="fp-sgrp"><div class="group-title">Combat Patrols</div><div class="lib-cards fp-faccards">${patrols.map(facCard).join("")}</div></div>` : ""}
      <p class="fp-empty fp-search-none" hidden>Nothing in this Game Pack matches your search.</p>
    </div>`;
}
/** The header above the page content: just the title (in index.html) and this one download button —
 *  whatever's downloaded or not, and wherever you are in the page, the header never shows anything else.
 *  Browsing (factions, mission packs, rules, a Game Pack's own sections) all happens in the content area. */
function renderFactionBar() {
  const tools = $("#factionsToolbar");
  tools.innerHTML = `<button type="button" class="btn primary fp-packs" data-lib-packs title="Download Game Pack" aria-label="Download a Game Pack">${icon("download")}<span>Download Game Pack</span></button>`;
}

/* ---------- The faction banner (full width, above both columns, always in view) ---------- */
const newestDoc = f => factionDocs(f).sort((a, b) => b.importedAt - a.importedAt)[0];
/** Phones and tablets with a unit open: the banner becomes the unit's header (Back, faction, unit name, models and points). */
const unitMode = () => isTouchLayout() && fUI.sel?.t === "unit" && (fUI.open || !isPhone());
function bannerHTML(f, c) {
  const st = factionStyle(f), art = newestDoc(f)?.banner || "";
  const ds = unitMode() && c.datasheets.find(x => normName(x.name) === fUI.sel.k);
  if (ds) {
    const u = c.priced.get(normName(ds.name)), opts = u?.options || ds.points || [];
    // The converter's own label ("1 model – 255 pts (3rd+ unit)") when the workbook has one; points from a Munitorum Field Manual have none and are laid out here.
    const cost = opts.map(o => o.label ? `<span>${esc(o.label)}</span>` : `<span><b>${o.models}</b> model${o.models === 1 ? "" : "s"} – <b>${o.points}</b> pts</span>`).join("") || "<span>No points listed</span>";
    // Shown beside the name once the header has shrunk (the model counts are hidden then).
    const pts = opts.length ? `${opts.map(o => o.points).join(" / ")} pts` : "";
    return `<div class="fp-banner fp-unitbanner${art ? " has-art" : ""}" style="--c1:${st.c1};--c2:${st.c2}${art ? `;--art:url('${art}')` : ""}">
    ${!art && st.img ? `<img class="fp-banner-mark" src="${esc(st.img)}" alt="">` : ""}
    <div class="fp-banner-text"><button type="button" class="btn fp-bannerback" data-fp-back>‹ Back</button><div class="fp-banner-nameline"><span class="fp-banner-name">${esc(ds.name)}</span>${pts ? `<span class="fp-banner-pts">${esc(pts)}</span>` : ""}</div><div class="fp-banner-counts">${cost}${baseSizeHTML(ds, "fp-base")}</div></div>
  </div>`;
  }
  return `<div class="fp-banner${art ? " has-art" : ""}" style="--c1:${st.c1};--c2:${st.c2}${art ? `;--art:url('${art}')` : ""}">
    ${!art && st.img ? `<img class="fp-banner-mark" src="${esc(st.img)}" alt="">` : ""}
    <div class="fp-banner-text">${HOME_LINK}<div class="fp-banner-kicker">Faction</div><div class="fp-banner-name">${esc(f)}</div></div>
    <button type="button" class="fp-style" data-fp-style title="Symbol, banner &amp; colours" aria-label="Symbol, banner and colours">${kebabIcon(20)}</button>
  </div>`;
}

/** A sheet for choosing the faction's symbol (an image of your own) and its two colours. */
function openStyleSheet(f = fUI.faction || factionNames()[0]) {
  if (!f) return openDefaultColours();
  const draw = () => {
    const st = factionStyle(f);
    const d = openSheet(`
      ${settingsTabsHTML("colours")}<div class="sheet-head"><h2>${esc(f)}: Symbol, Banner and Colours</h2><p>Shown on the faction's button when it's selected. The symbol comes from the faction's PDF (the icon beside its name in the Books table), or you can choose your own image (PNG, JPG, SVG or WebP); Your own image, banner and colours are kept only in this browser; everyone who adds the same faction pack starts from the same symbol and colours.</p></div>
      <div class="sheet-body fp-stylebody">
        ${factionNames().length > 1 ? `<div class="field"><label for="fsFaction">Faction / Team</label><select class="select" id="fsFaction">${factionNames().map(n => `<option ${n === f ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>` : ""}
        <div class="fp-stylepreview">${factionButton(f, true)}</div>
        <div class="field"><label>Symbol</label><div class="fp-stylerow">
          <button class="btn" type="button" id="fsPick">${st.img ? "Change Image…" : "Choose Image…"}</button>
          ${st.own ? `<button class="btn plain" type="button" id="fsNoImg">${st.kit ? "Use the App's Symbol" : st.pdfIcon ? "Use the PDF's Icon" : "Remove Image"}</button>` : `<span class="lb-subtle">${st.kit ? "Using the app's symbol for this faction." : st.pdfIcon ? "Using the icon from the faction's PDF." : "No icon was found in this faction's PDF. Add the PDF again to look for one, or choose an image."}</span>`}
          <input type="file" id="fsFile" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></div></div>
        <div class="field"><label>Banner image</label><div class="fp-stylerow">
          <button class="btn" type="button" id="fsArt">${newestDoc(f)?.banner ? "Change Banner Image…" : "Choose Banner Image…"}</button>
          ${newestDoc(f)?.banner ? `<button class="btn plain" type="button" id="fsNoArt">Remove Banner Image</button>` : ""}
          <input type="file" id="fsArtFile" accept="image/png,image/jpeg,image/webp" hidden></div>
          <span class="hint">A wide picture works best (about 1600 × 300). It fills the right side of the banner and fades into the faction's colours behind the name.</span></div>
        <div class="field"><label>Accent colours</label><div class="fp-stylerow" role="radiogroup">
          <label class="fp-colour"><input type="radio" name="fsAcc" value="faction" ${useFactionAccents() ? "checked" : ""}> Faction Colours</label>
          <label class="fp-colour"><input type="radio" name="fsAcc" value="app" ${useFactionAccents() ? "" : "checked"}> Default Colours</label></div>
          <span class="hint">Used for weapon keywords, checkboxes and selected weapons, here and in list building (every faction).</span></div>
        <div class="fp-stylerow">
          <label class="fp-colour">First colour <input type="color" id="fsC1" value="${st.c1}"></label>
          <label class="fp-colour">Second colour <input type="color" id="fsC2" value="${st.c2}"></label>
          <button class="btn plain" type="button" id="fsReset">Default Colours</button>
        </div>
      </div>
      <div class="sheet-foot"><button class="btn primary" type="button" data-close>Done</button></div>`);
    const live = () => { const b = d.querySelector(".fp-stylepreview .fp-fac"); b.style.setProperty("--c1", $("#fsC1").value); b.style.setProperty("--c2", $("#fsC2").value); };
    $("#fsC1").oninput = $("#fsC2").oninput = live;
    $("#fsC1").onchange = $("#fsC2").onchange = () => { saveFactionStyle(f, { c1: $("#fsC1").value, c2: $("#fsC2").value }); repaint(); };
    $("#fsReset").onclick = () => { saveFactionStyle(f, { c1: null, c2: null }); repaint(); draw(); };
    $("#fsPick").onclick = () => $("#fsFile").click();
    if ($("#fsNoImg")) $("#fsNoImg").onclick = () => { saveFactionStyle(f, { img: null }); repaint(); draw(); };
    $("#fsFile").onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try { saveFactionStyle(f, { img: await shrinkImage(file) }); repaint(); draw(); }
      catch { toast("That image couldn't be read. Try a PNG or JPG."); }
    };
    const setArt = async art => {
      const doc = newestDoc(f);
      if (!doc) return;
      if (art) doc.banner = art; else delete doc.banner;
      try { await DB.put("docs", doc); } catch { toast("That image is too large to keep. Try a smaller one."); }
      repaint(); draw();
    };
    d.querySelectorAll("input[name=fsAcc]").forEach(i => i.onchange = () => { store.set("rf.accent", i.value); repaint(); });
    if ($("#fsFaction")) $("#fsFaction").onchange = e => openStyleSheet(e.target.value);
    $("#fsArt").onclick = () => $("#fsArtFile").click();
    if ($("#fsNoArt")) $("#fsNoArt").onclick = () => setArt(null);
    $("#fsArtFile").onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try { await setArt(await shrinkImage(file, 1800, 600, "image/jpeg")); }
      catch { toast("That image couldn't be read. Try a PNG or JPG."); }
    };
    d.querySelector("[data-close]").onclick = () => d.close();
  };
  const repaint = () => { $("#factionsToolbar").dataset.key = ""; renderFactionBar(factionNames()); renderFactionsPage(); };
  draw();
  return true;
}
/** Settings → Colours before any faction is downloaded: there's only the choice between Default and Faction Colours. */
function openDefaultColours() {
  const d = openSheet(`${settingsTabsHTML("colours")}<div class="sheet-head"><h2>Colours</h2><p>Faction Colours come from a Game Pack. Download one to change a faction's symbol, banner and colours.</p></div>
    <div class="sheet-body"><div class="field"><div class="fp-stylerow" role="radiogroup">
      <label class="fp-colour"><input type="radio" name="fsAcc" value="app" ${useFactionAccents() ? "" : "checked"}> Default Colours</label>
      <label class="fp-colour"><input type="radio" name="fsAcc" value="faction" ${useFactionAccents() ? "checked" : ""}> Faction Colours</label></div></div></div>
    <div class="sheet-foot"><button class="btn primary" type="button" data-close>Done</button></div>`);
  d.querySelectorAll("input[name=fsAcc]").forEach(i => i.onchange = () => store.set("rf.accent", i.value));
  return true;
}
/** Scales an image down (96×96 for symbols, 1800×600 for banners) so it stays small enough to keep in the browser. */
function shrinkImage(file, maxW = 96, maxH = 96, type = "image/png") {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxW / (img.naturalWidth || maxW), maxH / (img.naturalHeight || maxH));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round((img.naturalWidth || 96) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || 96) * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL(type, 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

/** Left list: one box per section that has anything in it (Battle, Force Dispositions, Primary/Secondary
 *  Missions, Deployments, Twists, FAQ), built from the Core Rules reader's own section boxes (.rv-group >
 *  .rv-chbtn.section-title) so a mission pack looks and sizes like Core Rules. A box unfolds into its entries
 *  (.subchapter rows), and tapping an entry scrolls the page on the right to it, as a rule does in Core Rules. */
function missionLeftHTML(pack) {
  const items = MISSION_TABS.filter(([k]) => sectionCount(pack, k));
  return `<div class="rv-chapters">${items.map(([k, label]) => {
    const open = fUI.mpOpen.has(k);
    return `<div class="rv-group${open ? " open" : ""}" data-group="${esc(k)}">
      <button type="button" class="rv-chbtn section-title${fUI.missionTab === k ? " on" : ""}" data-fp-mission="${esc(k)}" aria-expanded="${open}"><span class="rv-name">${esc(label)}</span><span class="rv-num">${sectionCount(pack, k)}</span><span class="rv-chev" aria-hidden="true">›</span></button>
      <div class="rv-fold"><div class="rv-foldin">${sectionItems(pack, k).map(it => `<button type="button" class="subchapter" data-mp-item="${esc(it.id)}" data-mp-tab="${esc(k)}"><span class="rv-name">${esc(it.name)}</span><span class="rv-num">${esc(it.num || "")}</span></button>`).join("")}</div></div></div>`;
  }).join("")}</div>`;
}
/** Right pane: the open section in the Core Rules reader's page shape (.rv-page > .rv-sec: underlined title, then the
 *  content), the content wrapped in .mp-text, which sets the reading size the cards inside it follow. */
function missionRightHTML(pack) {
  const label = (MISSION_TABS.find(([k]) => k === fUI.missionTab) || [])[1] || "";
  return `<div class="rv-page"><section class="rv-sec"><div class="fp-head"><h2>${esc(label)}</h2></div><div class="mp-text">${missionTabHTML(pack, fUI.missionTab)}</div></section></div>`;
}

function renderFactionsPage() {
  const host = $("#factionsHost");
  const names = factionNames();
  const missions = missionDocs();
  if (fUI.mission && !missions.some(d => d.id === fUI.mission)) fUI.mission = null;
  if (fUI.bundle && !bundleDocs(fUI.bundle).length) fUI.bundle = null;
  if (fUI.rulesDoc && !state.docs.some(d => d.id === fUI.rulesDoc && (d.kind === "core" || d.kind === "updates" || d.kind === "companion" || d.kind === "collection"))) fUI.rulesDoc = null;
  if (fUI.faction && !names.includes(fUI.faction)) fUI.faction = "";
  // Nothing in particular selected (or it just got deleted out from under us): the Game Packs home screen.
  if (!fUI.bundle && !fUI.rulesDoc && !fUI.mission && !fUI.faction) fUI.home = true;
  renderFactionBar();
  // The "Game Packs" title bar and its download button are the home screen's own header — once the user is
  // inside a bundle, a faction, Core Rules, or a mission pack, that screen has its own banner (with a Back
  // button), so the home header is redundant and hides.
  $("#view-factions").classList.toggle("fp-home", fUI.home);
  $("#view-factions").classList.remove("fp-unitmode");
  if (fUI.home) {
    host.innerHTML = libraryHTML();
    host.classList.add("fp-has-wide");
    applyAccent(host, "");
    return;
  }
  if (fUI.bundle) {
    host.innerHTML = bundleSectionsHTML(fUI.bundle);
    host.classList.add("fp-has-wide");
    applyAccent(host, "");
    applyCurrentSearch();
    return;
  }
  if (fUI.rulesDoc) {
    const doc = state.docs.find(d => d.id === fUI.rulesDoc);
    const flat = sectionsGrouped(doc).flatMap(g => g.items);
    if (!fUI.ruleSel || !flat.some(s => ruleKey(s) === fUI.ruleSel)) fUI.ruleSel = flat[0] ? ruleKey(flat[0]) : null;
    const sel = flat.find(s => ruleKey(s) === fUI.ruleSel);
    if (fUI.rvOpen === undefined) fUI.rvOpen = sel?.chapter || null;
    if (fUI.rvParts === undefined) fUI.rvParts = new Set([partOfChapter(doc, sel?.chapter)].filter(Boolean));
    const side = flat.find(s => ruleKey(s) === fUI.rvSide);
    const named = doc.kind === "companion" || doc.kind === "collection";   // named for itself, not for the game
    const title = named ? doc.title : doc.kind === "core" ? "Core Rules" : "Update";
    const game = named ? "" : [doc.pack?.game || doc.title, doc.pack?.editionTag].filter(Boolean).join(" · ");
    // On a phone, an open rule gets the whole screen: the toolbar gives way to a slim bar with a way back to the list.
    const top = fUI.open && isPhone()
      ? `<div class="fp-readbar"><button type="button" class="btn plain fp-readback" data-fp-back>‹ Rules</button><span class="fp-readname">${esc(named ? doc.title : (doc.pack?.game || doc.title))}</span></div>`
      : `<header class="toolbar rv-toolbar"><button type="button" class="btn plain" data-fp-home>‹ Back</button><h1>${esc(title)}</h1><span class="rv-game">${esc(game)}</span></header>`;
    host.innerHTML = `${top}<div class="fp-shell rv-shell${fUI.open ? " show-detail" : ""}">
        <div class="fp-left rv-list">${searchBarHTML("the rules")}${rulesLeftHTML(doc, fUI.ruleSel, fUI.rvOpen, fUI.rvParts)}</div>
        <div class="fp-right rv-read" id="fpRight">${rulesRightHTML(sel, doc)}</div>
        <aside class="rv-side${side ? " open" : ""}" aria-label="Linked rule"><div class="rv-sidein">${side ? rulesSideHTML(side, doc) : ""}</div></aside>
      </div>`;
    host.classList.add("fp-has-wide");
    applyAccent(host, "");
    applyCurrentSearch();
    rvIndex = linkIndex(doc);
    rvLinkPage(host.querySelector(".rv-read"));
    rvJump(host.querySelector(".rv-read"), fUI.ruleSel);
    if (side) linkRules(host.querySelector(".rv-side"), rvIndex, fUI.rvSide);
    return;
  }
  if (fUI.mission) {
    const missionDoc = missions.find(d => d.id === fUI.mission), pack = missionDoc.structured.missionPack;
    if (!MISSION_TABS.some(([k]) => k === fUI.missionTab && sectionCount(pack, k))) fUI.missionTab = MISSION_TABS.find(([k]) => sectionCount(pack, k))?.[0] || "battle";
    if (!fUI.mpOpen) fUI.mpOpen = new Set([fUI.missionTab]);
    // The same frame Core Rules gets (toolbar with a way back and the game's name, then the list and the reading
    // pane), and on a phone the same slim bar once a section is open.
    const game = [missionDoc.pack?.game || missionDoc.title, missionDoc.pack?.editionTag].filter(Boolean).join(" · ");
    const top = fUI.open && isPhone()
      ? `<div class="fp-readbar"><button type="button" class="btn plain fp-readback" data-fp-back>‹ Sections</button><span class="fp-readname">${esc(missionDoc.title || pack.name)}</span></div>`
      : `<header class="toolbar rv-toolbar"><button type="button" class="btn plain" data-fp-home>‹ Back</button><h1>${esc(missionDoc.title || pack.name)}</h1><span class="rv-game">${esc(game)}</span></header>`;
    host.innerHTML = `${top}<div class="fp-shell rv-shell${fUI.open ? " show-detail" : ""}">
        <div class="fp-left rv-list">${missionLeftHTML(pack)}</div>
        <div class="fp-right rv-read" id="fpRight">${missionRightHTML(pack)}</div>
      </div>`;
    host.classList.add("fp-has-wide");
    applyAccent(host, "");
    return;
  }
  const c = factionContent(fUI.faction);
  if (!fUI.sel) fUI.sel = c.topRules[0] ? { t: "army", k: normName(c.topRules[0].name) } : c.detachments[0] ? { t: "det", k: normName(c.detachments[0].name) } : null;
  host.innerHTML = `${bannerHTML(fUI.faction, c)}${unitMode() ? "" : searchBarHTML(fUI.faction)}<div class="fp-shell${fUI.open ? " show-detail" : ""}">
      <div class="fp-left fp-fac-list">${leftHTML(c)}</div>
      <div class="fp-right" id="fpRight">${rightHTML(c)}</div>
    </div>`;
  host.classList.add("fp-has-wide");
  $("#view-factions").classList.toggle("fp-unitmode", unitMode());
  host.querySelector(".fp-right").onscroll = shrinkBanner;
  applyAccent(host, fUI.faction);
  applyCurrentSearch();
}

/** Unit header: shrinks once the datasheet is scrolled down, and grows again only when it's back near the top
   (different points either way, so it doesn't flicker at the edge). */
function shrinkBanner(e) {
  const b = document.querySelector("#factionsHost .fp-unitbanner");
  if (!b) return;
  const y = e.target.scrollTop;
  if (y > 48 && !b.classList.contains("compact")) b.classList.add("compact");
  else if (y < 12 && b.classList.contains("compact")) b.classList.remove("compact");
}

/** Everything searchable about a rule, detachment or unit — not just its name — as one lowercase blob
 *  for the search bar's substring matching. A plain dump of the underlying data rather than a
 *  hand-picked list of fields, so nothing printed on the box (or on its stratagems/enhancements/
 *  abilities) is ever missed. */
const searchBlob = (...parts) => JSON.stringify(parts).toLowerCase();

/** A Combat Patrol's own groups on the left, between its Army Rules and its datasheets: the Primary Mission, the Detachment Rule,
 *  Enhancements & Upgrades, Stratagems and the list of units the force is made of. */
function patrolLeftHTML(c, item, group) {
  const p = c.patrol;
  return `${p.dp || p.forceDisposition ? group("pinfo", "Combat Patrol", [item("pinfo", "all", "Patrol Details", p.dp ? `${parseInt(p.dp, 10) || p.dp} DP` : "", searchBlob(p.dp, p.forceDisposition))]) : ""}
    ${group("pmission", "Primary Mission", p.missions.map(m => item("pmission", normName(m.name), m.name, "", searchBlob(m))))}
    ${group("prule", p.rules.length > 1 ? "Detachment Rules" : "Detachment Rule", p.rules.map(r => item("prule", normName(r.name), r.name, "", searchBlob(r))))}
    ${p.enhancements.length || p.stratagems.length ? group("pextra", "Enhancements & Stratagems", [
      p.enhancements.length ? item("penh", "all", "Enhancements & Upgrades", String(p.enhancements.length), searchBlob(p.enhancements)) : "",
      p.stratagems.length ? item("pstrat", "all", "Stratagems", String(p.stratagems.length), searchBlob(p.stratagems)) : ""].filter(Boolean)) : ""}
    ${p.units.length ? group("punits", "Units", [item("punits", "all", "Units in This Combat Patrol", String(p.units.reduce((n, u) => n + u.count, 0)), searchBlob(p.units))]) : ""}`;
}
/** WHEN / TARGET / EFFECT labels in bold, as a stratagem prints them. */
const labelled = t => String(t || "").replace(/^(WHEN|TARGET|EFFECT|RESTRICTIONS?):/gm, "**$1:**");

function leftHTML(c) {
  const item = (t, k, name, meta = "", search = "") => `<button type="button" class="fp-item${fUI.sel?.t === t && fUI.sel.k === k ? " on" : ""}" data-fp="${t}" data-k="${esc(k)}" data-name="${esc(normName(name))}" data-search="${esc(searchBlob(name, search))}">
      <span class="fp-iname">${esc(softenCaps(name))}</span>${meta ? `<span class="fp-imeta">${esc(meta)}</span>` : ""}</button>`;
  const group = (id, title, items) => items.length ? `<details class="fp-grp" data-grp="${esc(id)}" ${fUI.collapsed.has(id) ? "" : "open"}>
      <summary><span class="lb-grp-title">${esc(title)}</span></summary><div class="fp-items">${items.join("")}</div></details>` : "";
  const groups = DATASHEET_GROUPS.map(([title]) => ({ title, items: [] }));
  // Legends and Forge World datasheets can each be hidden from the list (the choice is kept in this browser). Hiding only takes them out of
  // this list: a unit already in a saved list, or open on the right, is untouched.
  const nLegends = c.datasheets.filter(ds => ds.legends).length, nForge = c.datasheets.filter(ds => ds.forgeWorld).length;
  const hide = { legends: store.get("rf.hideLegends", false), forge: store.get("rf.hideForgeWorld", false) };
  const filterBtn = (key, label, n) => `<button type="button" class="set-tab${hide[key] ? "" : " on"}" aria-pressed="${!hide[key]}" data-fp-dsfilter="${key}">${label} <span class="fp-imeta">${n}</span></button>`;
  const dsFilter = nLegends || nForge ? `<div class="fp-dsfilter" role="group" aria-label="Datasheets to show"><div class="set-tabs">${nLegends ? filterBtn("legends", "Legends", nLegends) : ""}${nForge ? filterBtn("forge", "Forge World", nForge) : ""}</div></div>` : "";
  for (const ds of c.datasheets.filter(ds => !(hide.legends && ds.legends) && !(hide.forge && ds.forgeWorld))) {
    const kws = keywordList(ds.keywords).map(k => k.toUpperCase());
    groups[DATASHEET_GROUPS.findIndex(([, test]) => test(kws))].items.push(ds);
  }
  // Detachments: name on the left, DP on the right, and the Unique tag on its own line below so it can't be read as part of the name.
  // A detachment stays open in the list while any of its own parts (the page, Stratagems or Enhancements) is selected.
  const inDet = k => ["det", "dstrat", "denh"].includes(fUI.sel?.t) && fUI.sel.k === k;
  const detItem = d => {
    const k = normName(d.name), uq = detUnique(d), dp = parseInt(d.dp, 10);
    // One line: name, then the Unique tag, then DP at the right edge.
    return `<button type="button" class="fp-item fp-det${inDet(k) ? " on" : ""}" data-fp="det" data-k="${esc(k)}" data-name="${esc(k)}" data-search="${esc(searchBlob(d))}" title="${esc(d.name)}${uq ? ` · Unique: ${esc(uq)}` : ""}">
      <span class="fp-irow"><span class="fp-iname">${esc(softenCaps(d.name))}</span>${uq ? `<span class="fp-uq"><span class="fp-uq-k">Unique</span><span class="fp-uq-v">${esc(uq)}</span></span>` : ""}${dp ? `<span class="fp-dp">${dp} DP</span>` : ""}</span></button>`;
  };
  const pts = ds => { const u = c.priced.get(normName(ds.name)); const o = u?.options || ds.points || []; return o.length ? `${Math.min(...o.map(p => p.points))} pts` : ""; };
  // An army rule with sub-sections (Nurgle's Gift: Contagion Range, Afflicted) opens a list of them under itself while it is selected.
  // Choosing one scrolls the rule's page to it.
  return `${group("lore", "Introduction", c.lore.length ? [item("lore", "all", c.patrol ? "About This Combat Patrol" : "About This Faction", "", searchBlob(c.lore))] : [])}
    ${group("faq", "FAQs & Errata", c.faq.length ? [item("faq", "all", "Questions and Answers", `${c.faq.length}`, c.faq.map(x => x.q + " " + x.a).join(" "))] : [])}
    ${group("army", "Army Rules", c.topRules.map(r => { const ps = armyRuleParts(r, c.armyRules), k = normName(r.name);
      const it = item("army", k, r.name, r.special ? "Special move" : ps.length ? `${ps.length} ${pluralKind(ps[0].kind, ps.length)}` : "", searchBlob(r, ps));
      return r.sections?.length ? `<div class="fp-detwrap" data-name="${esc(k)}">${it}${fUI.sel?.t === "army" && fUI.sel.k === k ? armySubsHTML(r) : ""}</div>` : it; }))}
    ${c.patrol ? patrolLeftHTML(c, item, group) : ""}
    ${group("det", "Detachments", c.detachments.map(d => { const k = normName(d.name);
      return `<div class="fp-detwrap" data-name="${esc(k)}">${detItem(d)}${inDet(k) ? detSubsHTML(d) : ""}</div>`; }))}
    ${group("datasheets", "Datasheets", [dsFilter, groups.map(g => group(g.title, g.title, g.items.sort((a, b) => a.name.localeCompare(b.name)).map(ds => item("unit", normName(ds.name), ds.name, pts(ds), searchBlob(ds))))).join("")].filter(Boolean))}
    ${group("crusade", "Crusade Rules", c.crusade.map(ch => { const k = normName(ch.name), it = item("crusade", k, ch.name, "", searchBlob(ch));
      return ch.sections.length ? `<div class="fp-detwrap" data-name="${esc(k)}">${it}${fUI.sel?.t === "crusade" && fUI.sel.k === k ? armySubsHTML(ch) : ""}</div>` : it; }))}
    <div class="fp-none fp-search-none" hidden>Nothing matches your search.</div>`;
}

/** Under a selected detachment in the list: two boxes, Stratagems then Enhancements. Choosing one shows its entries in the right column. */
/** The Force Disposition icons, one per term: named after the term in lower case with underscores (take_and_hold.png). */
const DISP_DIR = "packs/warhammer-40k-11th-edition/factions-kit/disposition_icons/";
/** Force Disposition terms, one per line (split on "&"). Each icon sits in a shared column, so they all line up. */
function dispositionList(text) {
  const terms = String(text).split("&").map(t => t.trim()).filter(Boolean);
  return `<div class="fp-fd-list">${terms.map(t => {
    const file = t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") + ".png";
    return `<span class="fp-fd-name">${esc(t)}</span><img class="fp-fd-icon" src="${DISP_DIR}${file}" alt="">`;
  }).join("")}</div>`;
}
/** One box in a list under a selected item, with the bent arrow beside it. `attrs` is the button's own attributes. */
const subRowHTML = (title, attrs, on = false) => `<div class="fp-subrow"><svg class="fp-arrow" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1v8.5h8"/><path d="M8.5 6.5 11 9l-2.5 2.5"/></svg><button type="button" class="fp-subbox${on ? " on" : ""}" ${attrs}>${title}</button></div>`;
function detSubsHTML(d) {
  const k = normName(d.name);
  const box = (t, title, n) => subRowHTML(title, `data-fp="${t}" data-k="${esc(k)}"`, fUI.sel?.t === t && fUI.sel.k === k);
  return `<div class="fp-subs">${box("dstrat", "Stratagems", d.stratagems.length)}${box("denh", "Enhancements & Upgrades", d.enhancements.length)}</div>`;
}
/** Under a selected army rule in the list: one box for each of its headings (level 2). The index is the section's place in the rule,
 *  which armySectionsHTML puts on the matching block of the page (data-fp-secbox). */
const armySubsHTML = r => `<div class="fp-subs">${r.sections.map((x, i) => x.level === 2 && x.heading ? subRowHTML(esc(softenCaps(x.heading)), `data-fp-sec="${i}"`) : "").join("")}</div>`;

/** An army rule's sub-sections for the right column: each heading (level 2) is a panel holding its flavour (in italics), its text and the
 *  named items under it (level 3, e.g. the three Plagues; each is a full-width stack - name, flavour, text - because a section without pictures has no use for columns). Text with pictures goes through the Core Rules' own reader so the pictures sit
 *  beside their text the same way (.fv-figs); the pictures are in the images/ folder beside the faction's workbook in the Game Pack. */
function armySectionsHTML(r, pack) {
  const groups = [];
  r.sections.forEach((x, i) => { if (x.level === 3 && groups.length) groups[groups.length - 1].items.push(x); else groups.push({ x, i, items: [] }); });
  const flav = x => x.flavour ? `<p class="fv-flavour">${richInline(x.flavour, { keepCaps: true })}</p>` : "";
  const body = text => /^\[(?:image|table): /m.test(text) && pack?.bundleId ? `<div class="fv-figs"><div class="fv-rich fp-text">${bodyHTML(text, pack.bundleId, false, "", pack.docDir)}</div></div>` : richHTML(text);
  return groups.map(g => panelHTML(g.x.heading ? esc(softenCaps(g.x.heading)) : "", `${flav(g.x)}${g.x.text ? `<div class="fv-rich">${body(g.x.text)}</div>` : ""}${g.items.map(it =>
    `<div class="fv-ab fv-ab-solo"><div class="fv-ab-name">${esc(softenCaps(it.heading))}</div>${flav(it)}<div class="fv-rich">${richHTML(it.text)}</div></div>`).join("")}`, "").replace("<section ", `<section data-fp-secbox="${g.i}" `)).join("");
}

/** Keywords in a piece of text, written in square brackets ("[Devastating Wounds]"), become the same faction-coloured buttons a datasheet's
 *  keywords are; one opens the keyword's rules in the popup datasheets.js shows for any [data-core] button. The brackets are left off, as
 *  they are on a datasheet. */
const kwLinks = html => html.replace(/\[([A-Za-z][A-Za-z' -]{1,40}?)\]/g, (m, n) => `<button type="button" class="fv-kw fv-kw-btn fv-kw-inline" data-core="${esc(n)}" aria-haspopup="dialog">${esc(softenCaps(n))}</button>`);

/** An official correction printed with a rule (the workbook's "errata" column): the lines of text, in a panel of its own under the rule. */
const errataPanel = text => panelHTML("Errata", `<div class="fv-rich">${richHTML(text)}</div>`);
/** The same, as a note inside an entry (an enhancement), under its text. */
const errataNote = text => `<div class="fv-errata"><span class="fv-errata-k">Errata</span>${richHTML(text)}</div>`;

function rightHTML(c) {
  const s = fUI.sel;
  const loreHTML = list => list.map(x => String(x.text).split("\n").filter(Boolean).map(t => `<p class="fv-flavour">${richInline(t, { keepCaps: true })}</p>`).join("")).join("");
  if (!s) return `${c.lore.length ? panelHTML("", loreHTML(c.lore)) : ""}<div class="fp-empty">Choose an army rule, detachment or unit on the left.</div>`;
  // The faction's lore, always in italics, in the order the page prints it.
  if (s.t === "lore") return `<div class="fp-head"><h2>${c.patrol ? "About This Combat Patrol" : "About This Faction"}</h2><div class="fp-sub">${esc(fUI.faction)}</div></div>${panelHTML("", loreHTML(c.lore))}`;
  // Patrol_info: the patrol's DP and Force Disposition, for reading only. Nothing in the app counts or chooses by either.
  if (c.patrol && s.t === "pinfo") {
    const p = c.patrol;
    return `<div class="fp-head"><h2>Patrol Details</h2><div class="fp-sub">Combat Patrol · ${esc(fUI.faction)}</div></div>
      ${p.dp ? panelHTML("Detachment Points", `<div class="fp-disp"><span class="fp-disp-name">${esc(String(p.dp).replace(/(\d+)\s*DP/i, "$1").trim())} DP</span></div>`, "fv-panel-flush") : ""}
      ${p.forceDisposition ? panelHTML("", `<h3 class="fp-fd-head">Force Disposition</h3><div class="fp-fd-rule"></div>${dispositionList(p.forceDisposition)}`, "fv-panel-flush") : ""}`;
  }
  if (s.t === "faq") {
    return `<div class="fp-head"><h2>Questions and Answers</h2><div class="fp-sub">FAQs &amp; Errata · ${esc(fUI.faction)}</div></div>
      <div class="fv-faq">${c.faq.map(x => `<div class="fv-faq-q"><span class="fv-faq-k">Q:</span><div class="fv-rich">${kwLinks(richInline(x.q))}</div></div>
        <div class="fv-faq-a"><span class="fv-faq-k">A:</span><div class="fv-rich">${kwLinks(richHTML(x.a))}</div></div>`).join("")}</div>`;
  }
  if (s.t === "army") {
    const r = c.armyRules.find(x => normName(x.name) === s.k);
    if (!r) return "";
    const ps = armyRuleParts(r, c.armyRules);
    return `<div class="fp-head"><h2>${esc(softenCaps(r.name))}</h2><div class="fp-sub">Army Rule${r.special ? " · Special move" : ""}${ps.length ? ` · ${ps.length} ${esc(pluralKind(ps[0].kind, ps.length))}` : ""} · ${esc(fUI.faction)}</div></div>
      ${panelHTML("", `${r.flavour ? `<p class="fv-flavour">${richInline(r.flavour, { keepCaps: true })}</p>` : ""}<div class="fv-rich fv-army fp-text">${richHTML(r.rich || r.text)}</div>`)}
      ${r.sections?.length ? armySectionsHTML(r, c.pack) : ""}
      ${r.errata ? errataPanel(r.errata) : ""}
      ${ps.length ? panelHTML(esc(pluralKind(ps[0].kind, ps.length)), ps.map(p => `<div class="fv-ab"><div class="fv-ab-name">${esc(softenCaps(p.name))}</div><div class="fv-rich">${richHTML(p.rich || p.text)}</div></div>`).join("")) : ""}`;
  }
  if (s.t === "crusade") {
    const ch = c.crusade.find(x => normName(x.name) === s.k);
    if (!ch) return "";
    return `<div class="fp-head"><h2>${esc(softenCaps(ch.name))}</h2><div class="fp-sub">Crusade Rules · ${esc(fUI.faction)}</div></div>
      ${ch.text ? panelHTML("", `<div class="fv-figs"><div class="fv-rich fp-text">${bodyHTML(ch.text, c.pack?.bundleId, false, "", c.pack?.docDir)}</div></div>`) : ""}
      ${ch.sections.length ? armySectionsHTML(ch, c.pack) : ""}`;
  }
  if (c.patrol && s.t === "pmission") {
    const m = c.patrol.missions.find(x => normName(x.name) === s.k);
    if (!m) return "";
    return `<div class="fp-head"><h2>${esc(softenCaps(m.name))}</h2><div class="fp-sub">Primary Mission · ${esc(fUI.faction)}</div></div>
      ${m.flavour ? `<p class="fv-flavour">${richInline(m.flavour, { keepCaps: true })}</p>` : ""}
      ${m.blocks.map(b => panelHTML(esc(b.round || "Scoring"), `${b.when ? `<div class="fv-rich"><p><strong>WHEN:</strong> ${esc(b.when)}</p></div>` : ""}
        <div class="fv-pm-scores">${b.scoring.map(x => `<div class="fv-pm-score"><span class="fv-rich">${richHTML(x.text)}</span>${x.vp ? `<span class="fv-pm-vp">${esc(x.vp)}</span>` : ""}</div>`).join("")}</div>`)).join("")}`;
  }
  if (c.patrol && s.t === "prule") {
    const r = c.patrol.rules.find(x => normName(x.name) === s.k);
    if (!r) return "";
    return `<div class="fp-head"><h2>${esc(softenCaps(r.name))}</h2><div class="fp-sub">Detachment Rule · ${esc(fUI.faction)}</div></div>
      ${panelHTML("", `${r.flavour ? `<p class="fv-flavour">${richInline(r.flavour, { keepCaps: true })}</p>` : ""}<div class="fv-rich fp-text">${richHTML(r.rich || r.text)}</div>`)}
      ${r.forceDisposition ? panelHTML("", `<h3 class="fp-fd-head">Force Disposition</h3><div class="fp-fd-rule"></div>${dispositionList(r.forceDisposition)}`, "fv-panel-flush") : ""}`;
  }
  if (c.patrol && s.t === "punits") {
    // The force as it is bought: each unit's count and models, tapping one opens its datasheet.
    const rows = c.patrol.units.map(u => `<button type="button" class="fp-unitrow" data-fp="unit" data-k="${esc(normName(u.name))}">
        <span class="fp-unitcount">${u.count}</span><span class="fp-unitname">${esc(softenCaps(u.name))}</span>${u.models ? `<span class="fp-unitmodels">${u.models} model${u.models === 1 ? "" : "s"}</span>` : ""}</button>`).join("");
    return `<div class="fp-head"><h2>Units in This Combat Patrol</h2><div class="fp-sub">${esc(fUI.faction)}</div></div>${panelHTML("", `<div class="fp-unitlist">${rows}</div>`)}`;
  }
  if (s.t === "dstrat" || s.t === "denh" || (c.patrol && (s.t === "pstrat" || s.t === "penh"))) {
    const patrolPart = s.t === "pstrat" || s.t === "penh";
    const d = patrolPart ? { ...c.patrol, name: fUI.faction } : c.detachments.find(x => normName(x.name) === s.k);
    if (!d) return "";
    const priced = armyData(fUI.faction).detachments.find(x => x.name === d.name);
    const enhPts = e => priced?.enhancements.find(x => x.name === e.name)?.points ?? e.points;
    const isUp = e => priced?.enhancements.find(x => x.name === e.name)?.upgrade;
    const fl = x => x.flavour ? `<p class="fv-flavour">${richInline(x.flavour, { keepCaps: true })}</p>` : "";
    const ab = (name, meta, body) => `<div class="fv-ab"><div class="fv-ab-name">${esc(softenCaps(name))}${meta ? `<span class="fv-ab-ref">${esc(meta)}</span>` : ""}</div><div class="fv-rich">${body}</div></div>`;
    const strat = s.t === "dstrat" || s.t === "pstrat";
    const items = strat
      ? d.stratagems.map(st => { const cp = String(st.cp || "");
          return `<div class="fv-strat"><div class="fv-strat-head"><span class="fv-strat-name">${esc(softenCaps(st.name))}</span>${cp ? ` - ${esc(cp)}` : ""}${st.type ? `<span class="fv-strat-type">${esc(st.type)}</span>` : ""}</div><div class="fv-rich">${fl(st) + richHTML(st.rich || labelled(st.text))}</div></div>`; })
      : d.enhancements.map(e => { const pts = enhPts(e) != null ? `${enhPts(e)} pts` : "";
          const head = [softenCaps(e.name), e.type, pts].filter(Boolean).map(esc).join(" - ");
          return `<div class="fv-strat"><div class="fv-strat-head"><span class="fv-strat-name">${head}</span></div><div class="fv-rich">${fl(e) + richHTML(e.rich || e.text)}${e.errata ? errataNote(e.errata) : ""}</div></div>`; });
    return `<div class="fp-head"><h2>${strat ? "Stratagems" : "Enhancements & Upgrades"}</h2><div class="fp-sub">${esc(d.name)}</div></div>
      ${items.length ? panelHTML("", items.join("")) : `<div class="fp-empty">None in this ${patrolPart ? "Combat Patrol" : "detachment"}.</div>`}`;
  }
  if (s.t === "det") {
    const d = c.detachments.find(x => normName(x.name) === s.k);
    if (!d) return "";
    const uq = detUnique(d);
    const disp = d.dispositions?.length ? d.dispositions : uq ? [uq] : [];
    const rivals = uq ? c.detachments.filter(o => o !== d && normName(detUnique(o)) === normName(uq)).map(o => o.name) : [];
    const rules = d.rules.filter(r => !/^unique\b/i.test(r.name));
    // Lore text (in italics) above the rules, when the faction pack prints any.
    const fl = x => x.flavour ? `<p class="fv-flavour">${richInline(x.flavour, { keepCaps: true })}</p>` : "";
    const ab = (name, meta, body) => `<div class="fv-ab"><div class="fv-ab-name">${esc(softenCaps(name))}${meta ? `<span class="fv-ab-ref">${esc(meta)}</span>` : ""}</div><div class="fv-rich">${body}</div></div>`;
      return `<div class="fp-head"><h2>${esc(d.name)}${d.dp ? ` <span class="fp-dp">${esc(String(d.dp).replace(/(\d+)\s*DP/i, "$1 DP"))}</span>` : ""}</h2><div class="fp-sub">Detachment</div></div>
      ${d.lore?.length ? panelHTML("", loreHTML(d.lore), "fv-panel-flush") : ""}
      ${uq ? `<div class="fv-unique"><b>Unique: ${esc(uq)}</b><span>${rivals.length ? `Can't be taken in the same army as ${esc(rivals.join(", "))}.` : "No other detachment in your army may share this tag."}</span></div>` : ""}
      ${disp.length ? panelHTML("Force Disposition:", `<div class="fp-disp"><span class="fp-disp-sym" aria-hidden="true">◆</span><span class="fp-disp-name">${esc(disp.join(", "))}</span></div>`, "fv-panel-flush") : ""}
      ${d.description ? panelHTML("", `<div class="fv-rich fp-text">${richHTML(d.description)}</div>`, "fv-panel-flush") : ""}
      ${rules.length ? panelHTML(rules.map(r => esc(softenCaps(r.name))).join(" · "), rules.map(r => `<div class="fv-ab fv-ab-solo"><div class="fv-rich">${fl(r) + richHTML(r.rich || r.text)}</div></div>`).join(""), "fv-panel-flush") : ""}
      ${d.force_disposition ? panelHTML("", `<h3 class="fp-fd-head">Force Disposition</h3><div class="fp-fd-rule"></div>${dispositionList(d.force_disposition)}`, "fv-panel-flush") : ""}
      ${d.errata ? errataPanel(d.errata) : ""}
      `;
  }
  const ds = c.datasheets.find(x => normName(x.name) === s.k);
  if (!ds) return "";
  const u = c.priced.get(normName(ds.name));
  const opts = u?.options || ds.points || [];

  if (unitMode()) return `${statsHTML(ds)}${weaponPanelsHTML(ds)}${wargearOptionsHTML(ds)}${datasheetDetailsHTML(ds, c.armyRules, { siblings: c.datasheets, link: true })}`;
  return `<div class="fp-head"><h2>${esc(ds.name)}${baseSizeHTML(ds)}</h2>
      <div class="fp-sub">${opts.map(o => o.label || `${o.models} model${o.models === 1 ? "" : "s"} – ${o.points} pts`).join(" · ") || (c.patrol ? "Combat Patrol" : "No points listed")}${u?.pointsFrom ? ` · points from ${esc(u.pointsFrom)}` : ""}</div></div>
    ${statsHTML(ds)}${weaponPanelsHTML(ds)}${wargearOptionsHTML(ds)}${datasheetDetailsHTML(ds, c.armyRules, { siblings: c.datasheets, link: true })}`;
}

/** Calls back on a mostly-horizontal swipe to the right — a finger on touch screens, or a two-finger
 *  swipe on a trackpad (which the browser reports as a horizontal wheel gesture) — started where
 *  `where(event)` allows. */
function onSwipeRight(el, where, cb) {
  let x0 = null, y0 = 0;
  el.addEventListener("touchstart", e => { const t = e.touches[0]; x0 = where(e) ? t.clientX : null; y0 = t.clientY; }, { passive: true });
  el.addEventListener("touchend", e => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = Math.abs(t.clientY - y0); x0 = null;
    if (dx > 70 && dy < dx * 0.6) cb();
  }, { passive: true });
  // Trackpad: a two-finger swipe arrives as a burst of wheel events. Add up each burst's horizontal
  // motion and fire once it clearly reads as a rightward swipe, then ignore the rest of that burst.
  let wx = 0, wy = 0, wTimer = null, wFired = false;
  el.addEventListener("wheel", e => {
    if (e.ctrlKey || !where(e)) return; // ctrlKey marks a pinch-zoom, not a swipe
    wx += e.deltaX; wy += e.deltaY;
    clearTimeout(wTimer);
    wTimer = setTimeout(() => { wx = 0; wy = 0; wFired = false; }, 220);
    if (!wFired && wx < -60 && Math.abs(wy) < Math.abs(wx) * 0.6) { wFired = true; cb(); }
  }, { passive: true });
}
/** Moves between screens with a short slide, in the direction the person is travelling: opening something (`"fwd"`) sends the
 *  current screen off to the left and brings the new one in from the right; going back (`"back"`) does the reverse, the way iOS
 *  navigation reads. Only the outgoing half waits (about 140ms) so the app still feels immediate, and a second tap during the
 *  slide is ignored rather than queued. People who ask for reduced motion get the change with no slide. */
let navBusy = false;
function animateNav(dir, mutate) {
  const host = document.getElementById("factionsHost");
  if (!host || prefersReducedMotion()) { mutate(); return; }
  if (navBusy) return;
  navBusy = true;
  host.classList.add(`fp-leaving-${dir}`);
  setTimeout(() => {
    mutate();
    const h = document.getElementById("factionsHost");
    navBusy = false;
    if (!h) return;
    h.classList.remove("fp-leaving-fwd", "fp-leaving-back");
    h.classList.add(`fp-entering-${dir}`);
    h.addEventListener("animationend", () => h.classList.remove("fp-entering-fwd", "fp-entering-back"), { once: true });
  }, 140);
}
const animateBack = mutate => animateNav("back", mutate);
/** Opens an item (army, mission pack, rules document or Game Pack) with the forward slide, noting the Pack Contents scroll first. */
const animateOpen = mutate => { rememberPack(); animateNav("fwd", mutate); };
/* ---------- A rules document's own clicks. They change the page in place instead of re-rendering it, so the chapter
   fold and the slide-out panel can animate and neither column loses its scroll position. ---------- */
let rvIndex = null;
const rvDoc = () => state.docs.find(d => d.id === fUI.rulesDoc);
const rvRule = key => rvDoc()?.structured.sections.find(s => ruleKey(s) === key);

/** A page of Crucible of Champions' Reference is one faction's (its chapter is the faction's name), so its weapon keywords take that
 *  faction's colours, as they do on a datasheet; every other page keeps the app's own. */
function rvAccent(read) {
  const doc = rvDoc(), chapter = rvRule(fUI.ruleSel)?.chapter;
  applyAccent(read, doc?.kind === "companion" && chapter && partOfChapter(doc, chapter) ? chapter : "");
}
/** Links the rules text on the page. A chapter page holds several rules, and each skips links to itself only. */
function rvLinkPage(read) {
  rvAccent(read);
  const secs = read.querySelectorAll("[data-rv-sec]");
  if (!secs.length) return linkRules(read, rvIndex, fUI.ruleSel);
  secs.forEach(sec => linkRules(sec, rvIndex, sec.dataset.rvSec));
}
/** Snaps the reading pane to a rule on the chapter page: no animation, the heading just arrives at the top. */
function rvJump(read, key, attr = "data-rv-sec", smooth = false) {
  const sec = read.querySelector(`[${attr}="${CSS.escape(key)}"]`);
  // A tap on a sub-chapter glides to it; the first paint of a page (smooth = false) just arrives there. Anyone who has asked
  // for reduced motion gets the instant snap either way.
  const glide = smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!sec || sec === read.querySelector(`[${attr}]`)) { read.scrollTo({ top: 0, behavior: glide ? "smooth" : "instant" }); return; }
  let at, started = 0;
  const go = () => {
    const top = read.scrollTop + sec.getBoundingClientRect().top - read.getBoundingClientRect().top - parseFloat(getComputedStyle(read).paddingTop);
    read.scrollTo({ top, behavior: glide ? "smooth" : "instant" });
    at = top; started = performance.now();
  };
  go();
  // Pictures above the rule that are still loading would push it back down, so it is aimed again as each arrives, unless the
  // reader has scrolled since. While a glide is still under way the pane is not at its target yet, so "has not scrolled" means
  // the glide began less than a second ago. (Some browsers hold the place themselves; then this changes nothing.)
  read.querySelectorAll("img").forEach(img => {
    if (img.complete || !(img.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    img.loading = "eager";
    img.addEventListener("load", () => { if (sec.isConnected && (Math.abs(read.scrollTop - at) < 2 || (glide && performance.now() - started < 1000))) go(); }, { once: true });
  });
}
function rvUnfold(view, chapter) {
  fUI.rvOpen = chapter;
  for (const el of view.querySelectorAll(".rv-ch[data-chapter]")) {
    const on = el.dataset.chapter === chapter;
    el.classList.toggle("open", on);
    el.querySelector(".rv-chbtn").setAttribute("aria-expanded", on);
  }
}
/** Opens or closes a section of the contents. Sections open independently, and reading is left as it is. */
function rvPart(view, name, on) {
  if (!name) return;
  fUI.rvParts[on ? "add" : "delete"](name);
  const el = view.querySelector(`.rv-group[data-group="${CSS.escape(name)}"]`);
  if (!el) return;
  el.classList.toggle("open", on);
  el.querySelector("[data-rv-gr]").setAttribute("aria-expanded", on);
}
function rvShowSide(view, key) {
  const panel = view.querySelector(".rv-side"), rule = key && rvRule(key);
  if (!panel) return;
  fUI.rvSide = rule ? key : null;
  panel.classList.toggle("open", !!rule);
  view.querySelectorAll(".rv-read .rv-link").forEach(b => b.classList.toggle("on", b.dataset.rvLink === fUI.rvSide));
  if (!rule) return;   // the old text stays put while the panel slides shut
  const inner = panel.querySelector(".rv-sidein");
  inner.innerHTML = rulesSideHTML(rule, rvDoc());
  linkRules(inner, rvIndex, key);
  inner.querySelector(".rv-sidebody").scrollTop = 0;
}
function rvSelect(view, key) {
  const rule = rvRule(key);
  if (!rule) return;
  fUI.ruleSel = key; fUI.rvSide = null;
  // A chapter with nothing under it ("Requisitions") has no fold to open: choosing it closes the chapter that was open, so only
  // its own box is lit (otherwise the old chapter keeps its open colour beside the newly chosen one).
  fUI.rvOpen = rule.chapter && view.querySelector(`.rv-ch[data-chapter="${CSS.escape(rule.chapter)}"]`) ? rule.chapter : null;
  rvPart(view, partOfChapter(rvDoc(), rule.chapter), true);   // the list shows where the open rule sits
  fUI.open = isPhone();
  if (fUI.open) {   // the phone swaps the whole screen, so draw it afresh
    const keep = view.querySelector(".rv-list")?.scrollTop;
    renderFactionsPage();
    view.querySelector(".rv-list").scrollTop = keep || 0;
    return;   // drawing the page already snapped to the rule
  }
  rvUnfold(view, fUI.rvOpen);
  view.querySelectorAll("[data-rv-rule]").forEach(b => b.classList.toggle("on", b.dataset.rvRule === key));
  const read = view.querySelector(".rv-read");
  // A rule on the chapter already showing only needs the snap; anything else is a new page.
  // A new page snaps (gliding across a page that has just been swapped out would scroll through the wrong text).
  const samePage = !!read.querySelector(`[data-rv-sec="${CSS.escape(key)}"]`);
  if (!samePage) {
    read.innerHTML = rulesRightHTML(rule, rvDoc());
    rvLinkPage(read);
  }
  rvJump(read, key, "data-rv-sec", samePage);
  rvShowSide(view, null);
  view.querySelector(".subchapter.on")?.scrollIntoView({ block: "nearest" });
}
/** True when the click belonged to the rules document and has been dealt with. */
function rvClick(view, e) {
  const link = e.target.closest("[data-rv-link]");
  if (link) { rvShowSide(view, link.dataset.rvLink); return true; }
  if (e.target.closest("[data-rv-close]")) { rvShowSide(view, null); return true; }
  const part = e.target.closest("[data-rv-gr]");
  if (part) { const name = part.closest(".rv-group").dataset.group; rvPart(view, name, !fUI.rvParts.has(name)); return true; }
  const chapter = e.target.closest("[data-rv-ch]");
  if (chapter) {
    const name = chapter.closest(".rv-ch").dataset.chapter;
    // Choosing a chapter also opens its page. On a phone the list and the page share the screen, so there the tap
    // only unfolds the chapter, and choosing a rule under it opens the page.
    if (!isPhone() && rvRule(fUI.ruleSel)?.chapter !== name) {
      const items = sectionsGrouped(rvDoc()).find(g => g.chapter === name)?.items || [], first = items.find(s => s.text) || items[0];   // a chapter that is only a title opens its first page with text
      if (first) { rvSelect(view, ruleKey(first)); return true; }
    }
    rvUnfold(view, fUI.rvOpen === name ? null : name);
    return true;
  }
  const rule = e.target.closest("[data-rv-open], [data-rv-rule], .rv-read [data-fp-rule]");
  if (rule) { rvSelect(view, rule.dataset.rvOpen || rule.dataset.rvRule || rule.dataset.fpRule); return true; }
  return false;
}

function wireFactionsPage() {
  const view = $("#view-factions");
  document.addEventListener("keydown", e => { if (e.key === "Escape" && fUI.rulesDoc && fUI.rvSide) rvShowSide(view, null); });
  view.addEventListener("click", e => {
    if (fUI.rulesDoc && rvClick(view, e)) return;
    // A heading under the selected army rule: the rule's page scrolls to it.
    const sec = e.target.closest("[data-fp-sec]");
    if (sec) { view.querySelector(`.fp-right [data-fp-secbox="${sec.dataset.fpSec}"]`)?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" }); return; }
    const dsf = e.target.closest("[data-fp-dsfilter]");
    if (dsf) {
      const key = dsf.dataset.fpDsfilter === "legends" ? "rf.hideLegends" : "rf.hideForgeWorld";
      store.set(key, !store.get(key, false));
      const left = view.querySelector(".fp-left"), keep = left?.scrollTop;
      renderFactionsPage();
      if (left) view.querySelector(".fp-left").scrollTop = keep;
      return;
    }
    const it = e.target.closest("[data-fp]");
    if (it) {
      // Clicking a detachment that's already open closes it; anything else selects as before.
      const alreadyOpen = it.dataset.fp === "det" && fUI.sel?.t === "det" && fUI.sel.k === it.dataset.k; fUI.sel = alreadyOpen ? null : { t: it.dataset.fp, k: it.dataset.k };
      fUI.open = isPhone();
      const left = view.querySelector(".fp-left"), keep = left?.scrollTop;
      renderFactionsPage();
      if (left) view.querySelector(".fp-left").scrollTop = keep;
      view.querySelector(".fp-right").scrollTop = 0;
      return;
    }
    if (e.target.closest("[data-fp-home]")) { animateBack(goBack); return; }
    const libFac = !e.target.closest(".lib-kebab") && e.target.closest("[data-lib-open]");
    if (libFac) return animateOpen(() => openFactionFromLibrary(libFac.dataset.libOpen));
    const missionOpen = !e.target.closest(".lib-kebab") && e.target.closest("[data-mission-open]");
    if (missionOpen) return animateOpen(() => openMissionFromLibrary(missionOpen.dataset.missionOpen));
    const bundleOpen = !e.target.closest(".lib-kebab") && e.target.closest("[data-bundle-open]");
    if (bundleOpen) return animateOpen(() => openBundleFromLibrary(bundleOpen.dataset.bundleOpen));
    const rulesOpen = !e.target.closest(".lib-kebab") && e.target.closest("[data-rules-open]");
    if (rulesOpen) return animateOpen(() => openRulesFromLibrary(rulesOpen.dataset.rulesOpen));
    // A mission pack's contents work like Core Rules': a section box unfolds its entries, and an entry scrolls the page to it.
    // On a phone a section box only folds and unfolds (the page takes the whole screen once an entry is chosen).
    const ms = e.target.closest("[data-fp-mission]"), mi = !ms && e.target.closest("[data-mp-item]");
    if (ms || mi) {
      const tab = ms ? ms.dataset.fpMission : mi.dataset.mpTab;
      const group = view.querySelector(`.rv-group[data-group="${CSS.escape(tab)}"]`);
      const fold = on => { fUI.mpOpen[on ? "add" : "delete"](tab); group?.classList.toggle("open", on); group?.querySelector("[data-fp-mission]")?.setAttribute("aria-expanded", on); };
      if (ms && (isPhone() || fUI.missionTab === tab)) { fold(!fUI.mpOpen.has(tab)); return; }
      const left = view.querySelector(".fp-left"), keep = left?.scrollTop, changed = fUI.missionTab !== tab, wasOpen = fUI.open;
      fUI.missionTab = tab; fUI.mpOpen.add(tab); fUI.open = isPhone();
      if (changed || fUI.open !== wasOpen) { renderFactionsPage(); if (left) view.querySelector(".fp-left").scrollTop = keep; }
      const read = view.querySelector(".rv-read");
      if (mi) rvJump(read, mi.dataset.mpItem, "data-mp-sec", !changed); else read.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const wrEl = e.target.closest("[data-wr]");
    if (wrEl) {
      // A weapon rule on a datacard (Piercing 1, Ceaseless...) explains itself: its text is looked up among the loaded rules by name.
      e.preventDefault();
      view.querySelectorAll(".rf-wr-pop").forEach(x => x.remove());
      const raw = wrEl.dataset.wr, base = raw.replace(/\s*(\d+\+?|X)\W*$/i, "").replace(/\s*\d+["”]?\s*$/, "").trim().toLowerCase();
      let found = null;
      for (const d of state.docs) for (const sec of d.structured?.sections || []) {
        const t = String(sec.title || "").replace(/^\d+(\.\d+)*\.?\s*/, "").trim().toLowerCase();
        if (t && (t === base || t === raw.toLowerCase())) { found = sec; break; }
      }
      const pop = document.createElement("div");
      pop.className = "rf-wr-pop";
      pop.innerHTML = `<b>${esc(raw)}</b><div>${found ? richHTML(found.rich || found.text || "") : "No explanation for this weapon rule is in the loaded rules yet."}</div>`;
      wrEl.closest(".rf-dc, .rf-aw")?.appendChild(pop);
      return;
    }
    if (e.target.closest("[data-fp-back]")) { animateBack(() => { if (!isPhone() && unitMode()) fUI.sel = null; fUI.open = false; renderFactionsPage(); }); return; }
    if (e.target.closest("[data-fp-style]")) openStyleSheet(fUI.faction);
    const pkMode = e.target.closest("[data-fp-packmode]");
    if (pkMode) {
      const to = pkMode.dataset.fpPackmode;
      if (fUI.packMode === to) return;
      // Armies is the right-hand button of the switch, so choosing it moves the pill right.
      slidePack("mode", to === "armies" ? "right" : "left", pkMode, () => { fUI.packMode = to; fUI.search = ""; renderFactionsPage(); });
      return;
    }
    const pkArmy = e.target.closest("[data-fp-army]");
    if (pkArmy) { const same = fUI.packArmy === pkArmy.dataset.fpArmy && !fUI.search; fUI.packArmy = pkArmy.dataset.fpArmy; fUI.facGroup = pkArmy.dataset.group; fUI.search = ""; const list = view.querySelector(".fp-pk-list"), keep = list?.scrollTop; renderFactionsPage(); const again = view.querySelector(".fp-pk-list"); if (again && !pkArmy.hidden) again.scrollTop = keep; if (!same) playPackIn("army"); return; }
    if (e.target.closest("[data-fp-armyclear]")) { fUI.packArmy = ""; renderFactionsPage(); playPackIn("army"); view.querySelector("[data-fp-search]")?.focus(); return; }
    const pkJump = e.target.closest("[data-fp-jump]");
    if (pkJump) {
      fUI.packJump = +pkJump.dataset.fpJump;
      for (const r of view.querySelectorAll("[data-fp-jump]")) r.classList.toggle("on", r === pkJump);
      packJumpTo(view.querySelector(".fp-pk-right"), view.querySelector(`.fp-csec[data-sec="${fUI.packJump}"]`));
      return;
    }
    const grp = e.target.closest("[data-fp-facgroup]");
    if (grp) {
      // Direction follows the pill: a group further along (Imperium, Chaos, Xenos) arrives from the right, an earlier one from the left.
      const order = [...view.querySelectorAll(".fp-pk-tabs [data-fp-facgroup]")].map(b => b.dataset.fpFacgroup);
      const dir = order.indexOf(grp.dataset.fpFacgroup) >= order.indexOf(view.querySelector(".fp-pk-tabs .on")?.dataset.fpFacgroup) ? "right" : "left";
      const here = view.querySelector(".fp-pk-tabs .on")?.dataset.fpFacgroup;
      if (here === grp.dataset.fpFacgroup) return;
      slidePack("group", dir, grp, () => { fUI.facGroup = grp.dataset.fpFacgroup; fUI.packArmy = null; fUI.search = ""; renderFactionsPage(); });
    }
  });
  // Phones and tablets: swipe right (finger or trackpad) on the datasheet to go back to the list.
  onSwipeRight(view, e => !!e.target.closest(".fp-shell.show-detail .fp-right"), () => { if (fUI.open) animateBack(() => { fUI.open = false; renderFactionsPage(); }); });
  // Anywhere else in a faction, mission pack, rules document or Game Pack's own sections screen:
  // swipe right (finger or trackpad) to go back one level (to the Game Pack it came from, or Home).
  onSwipeRight(view, e => !fUI.home && !fUI.open && !!e.target.closest(".fp-left, .fp-right, .fp-bundle-sections"), () => animateBack(goBack));
  // Keyboard: Enter or Space on a faction's, mission pack's, Game Pack's or rules box in the library opens it.
  view.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.matches?.("[data-lib-open]")) { e.preventDefault(); animateOpen(() => openFactionFromLibrary(e.target.dataset.libOpen)); }
    else if (e.target.matches?.("[data-mission-open]")) { e.preventDefault(); animateOpen(() => openMissionFromLibrary(e.target.dataset.missionOpen)); }
    else if (e.target.matches?.("[data-bundle-open]")) { e.preventDefault(); animateOpen(() => openBundleFromLibrary(e.target.dataset.bundleOpen)); }
    else if (e.target.matches?.("[data-rules-open]")) { e.preventDefault(); animateOpen(() => openRulesFromLibrary(e.target.dataset.rulesOpen)); }
  });
  view.addEventListener("input", e => { if (e.target.matches("[data-fp-search]")) { fUI.search = e.target.value; applyCurrentSearch(); } });
  view.addEventListener("toggle", e => {
    const g = e.target.dataset?.grp;
    if (g && !fUI.search) e.target.open ? fUI.collapsed.delete(g) : fUI.collapsed.add(g);
  }, true);
}

export { applyAccent, factionStyle, goHome, onSwipeRight, openBundleFromLibrary, openStyleSheet, renderFactionsPage, wireFactionsPage };
