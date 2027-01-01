/* RulesForge · packs.js
 * Game Packs: a catalog of ready-made rules/faction data, built by volunteers and downloaded straight into
 * the Library — no PDF, no AI parsing wait, no in-app upload. Each catalog entry is a bundle (e.g.
 * "Warhammer 40K - 11th Edition") made up of several components — Core Rules, updates, mission packs, and
 * every faction — and downloading it installs every component in one go. A volunteer contributes a
 * component by committing the .xlsx this module downloads (made by the HTML2Excel converter, in the
 * shape the Adeptus Custodes faction pack uses - see library.js importWorkbookBuffer), with a matching
 * entry added to packs/index.json. This module only handles the browsing/downloading side, once a bundle
 * is already published there.
 */
import { $, DB, esc, icon, openSheet, state, toast } from "./core.js?v=10.07";
import { FACTION_READER } from "./excel.js?v=10.07";
import { importWorkbookBuffer } from "./library.js?v=10.07";
import { renderAll, showView } from "./main.js?v=10.07";
import { openBundleFromLibrary } from "./factions.js?v=10.07";

/** Where the catalog and its files live: the repo's own local packs/ folder when running from a local dev
 *  server or opened straight from disk, otherwise this branch's own packs/ folder on GitHub - pinned to
 *  GAMEPACKS_BRANCH by name, not a relative path, so a deployed copy always reads this branch's catalog
 *  even if it's ever served from somewhere other than this branch's own GitHub Pages build. Branch renamed
 *  or this work merged elsewhere? Update GAMEPACKS_BRANCH below, and IMG_BASE in rules-viewer.js, to match. */
const GAMEPACKS_BRANCH = "step2-app-reads-converter-1-13-8"; // TEMP: revert to the merge target before merging (see REVERT-BEFORE-MERGE.md)
const PACKS_BASE = (() => {
  try {
    const { protocol, hostname } = location;
    if (protocol === "file:" || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "") return "packs/";
  } catch { /* no `location` (e.g. a test runner) - fall through to the remote catalog */ }
  return `https://raw.githubusercontent.com/Taptap91/Rules_forge/${GAMEPACKS_BRANCH}/packs/`;
})();
const PACKS_INDEX_URL = PACKS_BASE + "index.json";

let catalog = null;   // cached for the session once fetched
let loadError = null;

async function loadCatalog(force = false) {
  if (catalog && !force) return catalog;
  loadError = null;
  try {
    // A plain cache-busting query string, not just cache:"reload" - raw.githubusercontent.com's own CDN
    // caches a URL's response for a few minutes after a push regardless of the browser's own cache, so a
    // catalog edit can otherwise look "still broken" or "still old" for a while even to someone reloading
    // the page right after fixing it. A unique query string is a different URL to that CDN, so it always
    // goes back to GitHub for the latest file.
    const res = await fetch(`${PACKS_INDEX_URL}?t=${Date.now()}`, { cache: "reload" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const json = await res.json();
    catalog = Array.isArray(json.packs) ? json.packs : [];
  } catch (err) {
    catalog = null;
    loadError = err.message || String(err);
  }
  return catalog;
}

/** Matches an installed doc back to the catalog component it came from, so the Library can check for updates. */
const componentKey = c => c.kind === "faction" ? `faction:${(c.faction || "").trim().toLowerCase()}` : c.kind === "core" ? "core"
  : c.kind === "collection" ? `collection:${(c.section || "").trim().toLowerCase()}:${(c.title || "").trim().toLowerCase()}` : `${c.kind}:${(c.title || "").trim().toLowerCase()}`;

/** Whether a bundle is installed, and whether any of its components has a newer version than what's in
 *  the Library (so the sheet can say "Installed" / "Update" instead of just "Download" every time). `have`
 *  maps each installed component's key to the version the user has, so an update can tell a missing
 *  component (never installed) apart from a changed one (installed but out of date) and leave an
 *  up-to-date component untouched. */
function bundleStatus(bundle) {
  const installed = state.docs.filter(d => d.pack?.bundleId === bundle.id);
  // A faction stored by an older reader (see FACTION_READER) is listed under a version that matches nothing, so it counts as out of date
  // and is fetched again by the Update button even though its file has not changed.
  const have = new Map(installed.map(d => [d.pack.componentKey, d.kind === "faction" && d.reader !== FACTION_READER ? `${d.pack.version}#old-reader` : d.pack.version]));
  if (!installed.length) return { have: false, update: false, haveMap: have };
  // Installed files the catalog no longer lists count as an update too: applying it removes them.
  const update = staleDocs(bundle).length > 0 || bundle.components.some(c => have.get(componentKey(c)) !== (c.version || ""));
  return { have: true, update, haveMap: have };
}

/** Installed files of this bundle that the catalog no longer lists (removed or renamed by the converter). */
function staleDocs(bundle) {
  const listed = new Set(bundle.components.map(componentKey));
  return state.docs.filter(d => d.pack?.bundleId === bundle.id && !listed.has(d.pack.componentKey));
}

/** Takes these documents out of the Library and off the device. */
async function removeDocs(docs) {
  if (!docs.length) return;
  const ids = new Set(docs.map(d => d.id));
  for (const id of ids) await DB.del("docs", id);
  state.docs = state.docs.filter(d => !ids.has(d.id));
}

function bundleSummary(components) {
  const counts = {};
  for (const c of components) counts[c.kind] = (counts[c.kind] || 0) + 1;
  const parts = [];
  if (counts.core) parts.push("Core Rules");
  if (counts.updates) parts.push(`${counts.updates} Update${counts.updates === 1 ? "" : "s"}`);
  if (counts.missions) parts.push(`${counts.missions} Mission Pack${counts.missions === 1 ? "" : "s"}`);
  if (counts.faction) parts.push(`${counts.faction} Faction${counts.faction === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function packRow(bundle) {
  const { have, update } = bundleStatus(bundle);
  const status = !have ? "" : update ? `<span class="pk-tag pk-tag-new">Update available</span>` : `<span class="pk-tag">Installed</span>`;
  // Nothing installed yet: a plain download, same as "update" (every component is new). Already installed
  // and current: offer a full "Re-download" that replaces every file. Already installed with something
  // stale: "Update" touches only what's missing or changed, leaving up-to-date files alone.
  const mode = !have ? "update" : update ? "update" : "redownload";
  const label = !have ? "Download" : update ? "Update" : "Re-download";
  return `<div class="pk-row" role="button" tabindex="0" data-pk-id="${esc(bundle.id)}" data-pk-get="${esc(bundle.id)}" data-pk-mode="${mode}">
    <div class="pk-head">
      <div class="pk-icon">${icon("book")}</div>
      <div class="pk-text"><div class="pk-name">${esc(bundle.title)}${status}</div>
        <div class="pk-meta">${esc([bundle.editionTag, bundleSummary(bundle.components)].filter(Boolean).join(" · "))}</div></div>
      <div class="pk-get" aria-hidden="true">${label}</div>
    </div>
  </div>`;
}

/** One bundle on the sheet: always a single row, Core Rules/Mission Packs/Expansions/Kill Teams and every
 *  faction included. Downloading it installs everything; downloading it again ("Update") only re-fetches
 *  whatever the catalog has a newer version of (see downloadPack's mode "update") — the Download/Update/
 *  Re-download label already reflects that, so there's no need to show (or download) a bundle's files one
 *  by one. */
function bundleBlock(bundle) {
  return `<div data-pk-bundle="${esc(bundle.id)}">${packRow(bundle)}</div>`;
}

/** Choose a game, then a pack: the catalog's games first, then the chosen game's packs. */
function groupedHTML(bundles, game = "") {
  if (!bundles.length) return `<p class="bt-hint">No packs in the catalog yet.</p>`;
  const groups = new Map();
  for (const b of bundles) {
    const key = b.game || "Other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  if (groups.has(game)) return `<button type="button" class="btn plain" data-pk-back>‹ Games</button>
    <div class="pk-group"><h3>${esc(game)}</h3>${groups.get(game).map(bundleBlock).join("")}</div>`;
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([title, list]) => `
    <div class="pk-row" role="button" tabindex="0" data-pk-game="${esc(title)}">
      <div class="pk-head"><div class="pk-icon">${icon("book")}</div>
        <div class="pk-text"><div class="pk-name">${esc(title)}</div><div class="pk-meta">${list.length} pack${list.length === 1 ? "" : "s"}</div></div>
        <div class="pk-get" aria-hidden="true">Choose</div></div>
    </div>`).join("");
}

async function openPacksSheet() {
  const d = openSheet(`
    <div class="sheet-head"><h2>Download Game Pack</h2><p>Ready-made rules and faction data, made by volunteers. Download one to add everything — Core Rules, updates, mission packs and every faction — straight to your Library.</p></div>
    <div class="sheet-body" id="packsBody"><p class="bt-hint">Loading the catalog…</p></div>
    <div class="sheet-foot"><button class="btn" type="button" data-close>Cancel</button></div>`, true, "pk-pop");
  const body = $("#packsBody");
  // Always fetch fresh (bypassing any cached copy, in memory or in the browser's HTTP cache) rather than
  // reusing whatever was loaded earlier in the session — a volunteer's new or updated file on GitHub
  // should show up next time this sheet opens, not only after a full page reload.
  const bundles = await loadCatalog(true);
  if (!bundles) {
    body.innerHTML = `<p class="bt-hint">Couldn't load the pack catalog (${esc(loadError || "unknown error")}). Check your connection and try again.</p>
      <button type="button" class="btn" id="pkRetry">Try Again</button>`;
    $("#pkRetry", body).onclick = async () => { body.innerHTML = `<p class="bt-hint">Loading the catalog…</p>`; const p = await loadCatalog(true); body.innerHTML = p ? groupedHTML(p) : `<p class="bt-hint">Still couldn't reach it.</p>`; };
    return;
  }
  body.innerHTML = groupedHTML(bundles);
  const activate = async row => {
    if (row.classList.contains("busy")) return;
    const bundle = bundles.find(b => b.id === row.dataset.pkGet);
    if (!bundle) return;
    const mode = row.dataset.pkMode === "redownload" ? "redownload" : "update";
    // A box for one workbook updates just that workbook and keeps the sheet open; a whole-bundle row closes it, as before.
    const comp = row.dataset.pkCfile ? bundle.components.find(c => c.file === row.dataset.pkCfile) : null;
    if (comp) { showInstallFailures(bundle, await downloadPack(bundle, row, body, mode, [comp])); return; }
    const failures = await downloadPack(bundle, row, body, mode);
    d.close();
    // A downloaded pack leads straight into its Pack Contents.
    if (state.docs.some(x => x.pack?.bundleId === bundle.id)) { showView("factions"); openBundleFromLibrary(bundle.id); }
    showInstallFailures(bundle, failures);   // after closing: the report uses the same pop-up
  };
  const pick = e => {
    const game = e.target.closest("[data-pk-game]");
    if (game) { body.innerHTML = groupedHTML(bundles, game.dataset.pkGame); return true; }
    if (e.target.closest("[data-pk-back]")) { body.innerHTML = groupedHTML(bundles); return true; }
    return false;
  };
  d.onclick = e => { if (pick(e)) return; const row = e.target.closest("[data-pk-get]"); if (row) activate(row); };
  d.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.closest("[data-pk-game]")) { e.preventDefault(); pick(e); return; }
    const row = e.target.closest("[data-pk-get]");
    if (!row) return;
    e.preventDefault();
    activate(row);
  });
}

/** The floating progress box for an update started from a Game Pack's menu: it sits at the bottom of the Game Packs screen,
 *  80% of that screen's width (see .pk-float), and downloadPack fills it the same way as a row's corner. */
function floatBox() {
  const box = document.createElement("div");
  box.className = "pk-float";
  box.setAttribute("role", "status");
  ($("#view-factions") || document.body).appendChild(box);
  return box;
}

/** mode "redownload" replaces every component in the bundle, same as a first-time download. mode "update"
 *  only fetches components that are missing or whose catalog version differs from what's installed —
 *  anything already matching the catalog is left alone (and not even fetched). */
async function downloadPack(bundle, row, body, mode = "update", only = null) {
  row?.classList.add("busy");
  // Started from a row on the catalog sheet, progress shows in that row's corner. Started from a Game Pack's menu there is no
  // row, so a floating box over the Game Packs screen shows it instead (floatBox, made once there are files to fetch).
  let chip = row?.querySelector(".pk-get") || null;
  // The catalog is the source of truth: anything installed that it no longer lists is removed first, so the
  // Library and every count match what the Game Pack actually contains. (Not when only one box was clicked.)
  const stale = only ? [] : staleDocs(bundle);
  await removeDocs(stale);
  const removedNote = stale.length ? ` (${stale.length} no longer in the catalog, removed)` : "";
  const { haveMap } = bundleStatus(bundle);
  const pool = only || bundle.components;
  const toFetch = mode === "redownload" ? pool
    : pool.filter(c => haveMap.get(componentKey(c)) !== (c.version || ""));
  const skipped = pool.length - toFetch.length;
  // Redraws this bundle's part of the sheet (its boxes or its row) with the new installed state.
  const refreshRow = () => {
    const block = body?.querySelector(`[data-pk-bundle="${CSS.escape(bundle.id)}"]`);
    if (!block) return;
    const fresh = document.createElement("template");
    fresh.innerHTML = bundleBlock(bundle).trim();
    block.replaceWith(fresh.content);
  };
  if (!toFetch.length) {
    row?.classList.remove("busy");
    toast(stale.length ? `${bundle.title}: removed ${stale.length} file${stale.length === 1 ? "" : "s"} no longer in the catalog` : `${bundle.title} is already up to date`);
    renderAll();
    refreshRow();
    return [];
  }
  const total = toFetch.length;
  // Progress is a fixed-width label and bar in the row's own corner (see .pk-progress), so the row doesn't change size
  // as the count changes. The bar's width is a CSS variable (--p, a percentage) that eases to each new value, and it
  // is moved in three steps per file (started, downloaded, installed) so it keeps creeping while a big file loads.
  chip ??= floatBox();
  chip.classList.add("pk-progress");
  chip.innerHTML = `<span class="pk-count"></span><span class="pk-bar"><span class="pk-fill"></span></span>`;
  const countEl = chip.querySelector(".pk-count"), fillEl = chip.querySelector(".pk-fill");
  // The floating box has room for more, so it also names the file and says what is happening to it: "Updating" when only
  // changed files are fetched, "Replacing" when everything is re-downloaded. The row's corner is narrow and keeps the count.
  const verb = mode === "redownload" ? "Replacing" : "Updating";
  const progress = (word, i, step) => {
    if (countEl) countEl.textContent = row ? `${word} ${i + 1} of ${total}…` : `${verb} ${i + 1} of ${total}: ${toFetch[i].title || toFetch[i].file.split("/").pop()}`;
    fillEl?.style.setProperty("--p", String(Math.round(((i + step) / total) * 1000) / 10));
  };
  const failures = [];
  const gone = [];   // listed in the catalog but no longer published (404): reported apart from real failures
  for (let i = 0; i < total; i++) {
    const c = toFetch[i];
    progress("Downloading", i, 0.4);
    // Cache-busted by the component's own version, not a fresh one every time: a download of a version
    // already fetched by someone else can still come from the CDN's cache, but a volunteer bumping a
    // component's version (as updating its file should) always reaches GitHub for the new one rather
    // than getting the previous version's still-cached bytes under the same file name.
    const url = `${PACKS_BASE}${c.file}?v=${encodeURIComponent(c.version || "")}`;
    let stage = "Downloading";   // which step failed, for the failure report
    try {
      const res = await fetch(url);
      if (res.status === 404) {
        gone.push(c);
        await removeDocs(state.docs.filter(d => d.pack?.bundleId === bundle.id && d.pack.componentKey === componentKey(c)));
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const buffer = await res.arrayBuffer();
      stage = "Installing";
      progress("Installing", i, 0.8);
      await importWorkbookBuffer(buffer, c.file.split("/").pop(), {
        title: c.title,
        kind: c.kind,
        group: c.group || "",
        parent: c.parent || "",
        faction: c.kind === "faction" ? (c.faction || c.title) : "",
        pack: { bundleId: bundle.id, bundleTitle: bundle.title, componentKey: componentKey(c), version: c.version || "", game: bundle.game || "", editionTag: bundle.editionTag || "", profile: bundle.profile || null, section: c.section || "", docDir: c.file.includes("/") ? c.file.slice(bundle.id.length + 1, c.file.lastIndexOf("/")) : "" },
      });
    } catch (err) {
      // Reported, not handled differently: the file simply isn't installed, exactly as before, and anything
      // already installed from it stays. The details are kept so the report can say what went wrong where.
      const failure = { title: c.title, file: c.file, kind: c.kind || "", version: c.version || "", url, stage,
        reason: String(err?.message || err), error: err?.name && err.name !== "Error" ? err.name : "" };
      failures.push(failure);
      console.error(`[RulesForge] Game Pack install failed: ${bundle.title} / ${c.title} (${c.file})`, failure, err);
    }
    fillEl?.style.setProperty("--p", String(Math.round(((i + 1) / total) * 1000) / 10));
  }
  if (!row) chip.remove();   // the floating box goes before the result toast, which appears in the same spot
  renderAll();
  const listed = total - gone.length;   // files the catalog lists and still publishes
  const installedCount = listed - failures.length;
  const skippedNote = skipped ? ` (${skipped} already up to date)` : "";
  const goneNote = gone.length ? ` (${gone.length} listed file${gone.length === 1 ? "" : "s"} not published, skipped)` : "";
  toast(failures.length ? `${bundle.title}: installed ${installedCount} of ${listed}${skippedNote}${goneNote}${removedNote} (${failures.length} couldn't be installed)`
    : mode === "update" ? `${bundle.title}: updated ${installedCount} file${installedCount === 1 ? "" : "s"}${skippedNote}${goneNote}${removedNote}`
    : `${bundle.title} added to your Library${goneNote}${removedNote}`);
  refreshRow();
  return failures;
}

/** One line per failed file, as plain text: what the report shows and what "Copy details" copies. */
const failureText = (bundle, failures) => [`Game Pack: ${bundle.title}`, `When: ${new Date().toString()}`, "",
  ...failures.flatMap(f => [`${f.title}`, `  File: ${f.file}`, `  Kind: ${f.kind || "(none)"} · Version: ${f.version || "(none)"}`,
    `  Failed while: ${f.stage}`, `  Reason: ${f.error ? f.error + ": " : ""}${f.reason}`, `  URL: ${f.url}`, ""])].join("\n");

/** Shows every file that couldn't be installed, with the file name and the actual reason, so it can be fixed later. */
function showInstallFailures(bundle, failures) {
  if (!failures?.length) return;
  const d = openSheet(`
    <div class="sheet-head"><h2>${failures.length} file${failures.length === 1 ? "" : "s"} couldn't be installed</h2>
      <p>${esc(bundle.title)}. Anything already in your Library from these files is unchanged.</p></div>
    <div class="sheet-body">${failures.map(f => `
      <div style="margin:0 0 14px">
        <b>${esc(f.title)}</b>
        <div class="lb-subtle" style="word-break:break-all">${esc(f.file)}</div>
        <div>Failed while ${esc(f.stage.toLowerCase())}: ${esc(f.error ? f.error + ": " : "")}${esc(f.reason)}</div>
      </div>`).join("")}
      <pre id="pkFailText" style="white-space:pre-wrap;word-break:break-all;font-size:12px;user-select:text;margin:0">${esc(failureText(bundle, failures))}</pre>
    </div>
    <div class="sheet-foot">
      <button class="btn" type="button" id="pkFailCopy">Copy Details</button>
      <button class="btn primary" type="button" id="pkFailClose">Close</button>
    </div>`);
  $("#pkFailClose").onclick = () => d.close();
  $("#pkFailCopy").onclick = () => {
    try { navigator.clipboard.writeText(failureText(bundle, failures)).then(() => toast("Copied"), () => toast("Couldn't copy — select the text instead")); }
    catch { toast("Couldn't copy — select the text instead"); }
  };
}

/** For a Game Pack's menu: looks the bundle up in the live catalog and says whether it has files the
 *  user doesn't have yet (or newer versions of ones they do). null when the catalog can't be reached. */
async function checkBundle(bundleId) {
  const bundles = await loadCatalog(true);
  const bundle = bundles?.find(b => b.id === bundleId);
  return bundle ? { bundle, update: bundleStatus(bundle).update } : null;
}

/** Menu action: "Update" fetches only what's new or changed, "Re-download" replaces every file. */
async function refreshBundle(bundleId) {
  toast("Checking for the latest files…");
  const found = await checkBundle(bundleId);
  if (!found) { toast(`Couldn't reach the Game Pack catalog${loadError ? ` (${loadError})` : ""}. Check your connection and try again.`); return; }
  showInstallFailures(found.bundle, await downloadPack(found.bundle, null, null, found.update ? "update" : "redownload"));
}

export { checkBundle, openPacksSheet, refreshBundle };
