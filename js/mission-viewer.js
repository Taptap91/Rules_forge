/* RulesForge · mission-viewer.js
 * Builds the content for what was read from a mission pack: the battle sequence, Force Disposition
 * pairings, every Primary and Secondary Mission card, the Deployment maps, the Twists and the FAQ. The
 * page shell that shows this (sectioned on the left, content on the right, the same way a faction does) is
 * in factions.js, which calls into tabHTML/TABS here for each section's content.
 */
import { esc } from "./core.js?v=10.07";
import { richHTML, splitPipeTables } from "./text.js?v=10.07";

const TABS = [["battle", "Battle"], ["dispositions", "Force Dispositions"], ["primaries", "Primary Missions"], ["secondaries", "Secondary Missions"], ["deployments", "Deployments"], ["twists", "Twists"], ["chapters", "Event Rules"], ["faq", "FAQ"]];
const vpHTML = v => {
  if (!v) return "";
  if (typeof v === "object") return Object.entries(v).map(([k, x]) => `<span class="mc-vp"><b>${esc(x)}</b><small>${esc(k)}</small></span>`).join("");
  return `<span class="mc-vp"><b>${esc(v)}</b></span>`;
};
/* Keywords in capitals (AIRCRAFT, CHARACTER, BATTLELINE) are shown in small caps like the datasheets. */
const rich = t => esc(t || "").replace(/\b([A-Z]{4,}(?: [A-Z]{4,})*)\b/g, '<span class="mc-kw">$1</span>');

function missionCard(m, type, id = "") {
  const rules = m.rules.map(r => `<p>${r.label ? `<b>${esc(r.label)}:</b> ` : ""}${rich(r.text)}</p>`).join("");
  const actions = m.actions.map(a => `<div class="mc-action"><div class="mc-action-h">${esc(a.type)}${a.name && a.name.toLowerCase() !== m.name.toLowerCase() ? ` · ${esc(a.name)}` : ""}</div>
      ${[["Starts", a.starts], ["Units", a.units], ["Use limit", a.useLimit], ["Completes", a.completes], ["Effect", a.effect], ["Restrictions", a.restrictions]].filter(([, v]) => v).map(([k, v]) => `<p><b>${k}:</b> ${rich(v)}</p>`).join("")}</div>`).join("");
  const scoring = m.scoring.map(b => `<div class="mc-block">
      <div class="mc-round">${esc(b.round)}${b.cap ? `<span class="mc-cap">${esc(b.cap)}</span>` : ""}${b.cumulative ? `<span class="mc-cap">Cumulative</span>` : ""}</div>
      ${b.when ? `<div class="mc-when"><b>When:</b> ${esc(b.when)}</div>` : ""}
      ${b.rows.map(r => `${r.alt ? `<div class="mc-or">or</div>` : ""}<div class="mc-row${r.plus ? " plus" : ""}"><span>${r.plus ? "+ " : ""}${rich(r.text)}</span><span class="mc-vps">${vpHTML(r.vp)}${r.cumulative ? `<span class="mc-cap">Cumulative</span>` : ""}${r.cap ? `<span class="mc-cap">${esc(r.cap.replace(/^\(|\)$/g, "").replace(/^up to/i, "Up to"))}</span>` : ""}</span></div>`).join("")}
    </div>`).join("");
  return `<article class="mc mc-${type}"${id ? ` data-mp-sec="${id}"` : ""}>
    <header><h3>${esc(m.name)}</h3><span>${type === "primary" ? "Primary Mission" : "Secondary Mission"}${m.fixed ? " · Fixed or Tactical" : ""}</span></header>
    ${m.flavour ? `<p class="mc-flavour">${esc(m.flavour)}</p>` : ""}
    ${m.whenDrawn ? `<p class="mc-drawn"><b>When drawn:</b> ${rich(m.whenDrawn)}</p>` : ""}
    ${m.deck ? `<p class="mc-drawn"><b>Deck:</b> ${esc(m.deck)}</p>` : ""}
    ${rules}${actions}${scoring}
    ${m.note ? `<p class="mc-note"><b>Designer’s note:</b> ${esc(m.note)}</p>` : ""}
  </article>`;
}

/** Text from a workbook cell with its tables drawn as tables (the Teams scoring tables in step 17): paragraph lines go through `line`, and a
 *  run of " | " lines becomes a real table, its first line the header. A cell with no tables comes back as just its lines. */
function textWithTablesHTML(text, line) {
  return splitPipeTables(text).map(part => part.table
    ? `<div class="mc-tablewrap"><table class="mc-table"><thead><tr>${part.table[0].map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${part.table.slice(1).map(r => `<tr>${r.map((c, i) => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : part.text.split("\n").filter(l => l.trim()).map(line).join("")).join("");
}

/** The Chapters sheet as reading text. A Chapter row starts a chapter (a card), the Section rows after it are headings inside it. The text keeps the
 *  converter's marks, so lore is in italics and bullets are bullets; a table (terrain footprints) is a table. Chapters are numbered c0, c1... by
 *  their place among the chapters only, the same numbers sectionItems gives the left list. */
function chaptersHTML(pack) {
  const body = text => splitPipeTables(text).map(part => part.table
    ? textWithTablesHTML(part.table.map(r => r.join(" | ")).join("\n"), x => x)
    : richHTML(part.text)).join("");
  const out = []; let open = null;
  const close = () => { if (open) out.push(`${open}</article>`); open = null; };
  let n = -1;
  for (const r of pack.chapters) {
    if (r.level === "Chapter") { close(); n++; open = `<article class="mc mc-chapter" data-mp-sec="c${n}"><header><h3>${esc(r.heading)}</h3><span>Event Rules</span></header>${r.text ? `<div class="fv-rich mc-chtext">${body(r.text)}</div>` : ""}`; }
    else {
      if (!open) { n++; open = `<article class="mc mc-chapter" data-mp-sec="c${n}">`; }
      open += `<h4 class="group-title">${esc(r.heading)}</h4>${r.text ? `<div class="fv-rich mc-chtext">${body(r.text)}</div>` : ""}`;
    }
  }
  close();
  return out.join("");
}

function tabHTML(pack, tab) {
  if (tab === "battle") return `${pack.intro ? `<p class="mc-intro">${esc(pack.intro)}</p>` : ""}
    <ol class="mc-steps">${pack.sequence.map((s, i) => `<li data-mp-sec="s${i}"><div class="mc-step-h"><span>${s.n}</span>${esc(s.title)}</div>${textWithTablesHTML(s.text, p => `<p>${rich(p)}</p>`)}</li>`).join("")}</ol>
    ${pack.limits?.length ? `<div class="mc-block" data-mp-sec="limits"><div class="mc-round">Maximum VP</div>${pack.limits.map(l => `<div class="mc-row"><span>${esc(l.source)}${l.perRound ? ` <small class="lb-subtle">(up to ${esc(l.perRound)} per battle round)</small>` : ""}${l.note ? `<small class="lb-subtle"> ${esc(l.note)}</small>` : ""}</span><span class="mc-vps">${vpHTML(l.max)}</span></div>`).join("")}</div>` : ""}`;
  if (tab === "dispositions") {
    const order = pack.dispositions[0]?.missions.map(m => m.vs) || [];
    return `<p class="lb-subtle mc-hint">Your Force Disposition (left) against your opponent's (top) gives your Primary Mission.</p>
      <div class="mc-tablewrap" data-mp-sec="table"><table class="mc-table"><thead><tr><th><span class="mc-you">You</span> / Opponent</th>${order.map(o => `<th>${esc(o)}</th>`).join("")}</tr></thead>
      <tbody>${pack.dispositions.map(d => `<tr><th>${esc(d.name)}</th>${order.map(o => `<td>${esc(d.missions.find(m => m.vs === o)?.mission || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      ${pack.dispositions.map((d, i) => `<article class="mc" data-mp-sec="d${i}"><header>${d.icon ? `<img class="mc-icon" src="${d.icon}" alt="" width="40" height="40">` : ""}<h3>${esc(d.name)}</h3><span>Force Disposition</span></header><p class="mc-flavour">${esc(d.flavour)}</p></article>`).join("")}`;
  }
  if (tab === "primaries") return pack.primaries.map((m, i) => missionCard(m, "primary", `p${i}`)).join("");
  if (tab === "secondaries") return pack.secondaries.map((m, i) => missionCard(m, "secondary", `q${i}`)).join("");
  if (tab === "deployments") {
    const maps = `<div class="mc-maps">${pack.deployments.map((d, i) => `<figure class="mc-map" data-mp-sec="m${i}"><figcaption>${esc(d.name)}</figcaption>${d.image ? `<div class="map-frame"><img data-board-crop src="${d.image}" alt="${esc(d.name)} deployment map"></div>` : `<p class="lb-subtle">No map picture was read.</p>`}</figure>`).join("")}</div>`;
    // What each symbol on those maps means, and the recommended terrain layouts for each pair of Force Dispositions.
    const key = pack.key?.length ? `<h4 class="group-title" data-mp-sec="key">Deployment Card Key</h4><div class="mc-block">${pack.key.map(k => `<div class="mc-row mc-key"><span>${k.image ? `<img class="mc-icon" src="${k.image}" alt="" loading="lazy">` : ""}<span><b>${esc(k.name)}</b>${k.description ? `<small class="lb-subtle"> ${esc(k.description)}</small>` : ""}</span></span></div>`).join("")}</div>` : "";
    const layouts = pack.layouts?.length ? `<h4 class="group-title" data-mp-sec="layouts">Recommended Terrain Layouts</h4><div class="mc-maps">${pack.layouts.map(l => `<figure class="mc-map"><figcaption>${esc(l.disposition)} vs ${esc(l.other)} · Layout ${esc(l.layout)}</figcaption>${l.image ? `<img src="${l.image}" alt="${esc(l.disposition)} vs ${esc(l.other)}, layout ${esc(l.layout)}" loading="lazy">` : ""}</figure>`).join("")}</div>` : "";
    return maps + key + layouts;
  }
  if (tab === "twists") return pack.twists.map((t, i) => `<article class="mc mc-twist" data-mp-sec="w${i}"><header><h3>${esc(t.name)}</h3><span>Twist</span></header>${t.flavour ? `<p class="mc-flavour">${esc(t.flavour)}</p>` : ""}${t.text.split("\n").map(p => `<p>${rich(p)}</p>`).join("")}${t.note ? `<p class="mc-note"><b>Designer’s note:</b> ${esc(t.note)}</p>` : ""}</article>`).join("");
  if (tab === "chapters") return chaptersHTML(pack);
  if (tab === "faq") return pack.faq.map((f, i) => `<div class="mc-faq" data-mp-sec="f${i}"><p><b>Q:</b> ${esc(f.q)}</p><p><b>A:</b> ${esc(f.a)}</p></div>`).join("") || `<p class="lb-subtle">No FAQ was found.</p>`;
  return "";
}

/** How many entries a section has, for the count badge next to it in the left list. */
const sectionCount = (pack, k) => k === "battle" ? pack.sequence.length : k === "chapters" ? (pack.chapters || []).filter(r => r.level === "Chapter").length : (pack[k] || []).length;

/** What each section holds, for the boxes that unfold under it in the left list: [{ id, name, num }], where id is the
 *  data-mp-sec the matching element carries in tabHTML, so a tap on the entry can scroll the page to it. */
function sectionItems(pack, k) {
  const named = (list, prefix) => (list || []).map((x, i) => ({ id: `${prefix}${i}`, name: x.name }));
  if (k === "battle") return [...pack.sequence.map((s, i) => ({ id: `s${i}`, name: s.title, num: String(s.n) })), ...(pack.limits?.length ? [{ id: "limits", name: "Maximum VP" }] : [])];
  if (k === "dispositions") return [{ id: "table", name: "Mission Grid" }, ...named(pack.dispositions, "d")];
  if (k === "primaries") return named(pack.primaries, "p");
  if (k === "secondaries") return named(pack.secondaries, "q");
  if (k === "deployments") return [...named(pack.deployments, "m"), ...(pack.key?.length ? [{ id: "key", name: "Deployment Card Key" }] : []), ...(pack.layouts?.length ? [{ id: "layouts", name: "Recommended Terrain Layouts" }] : [])];
  if (k === "twists") return named(pack.twists, "w");
  if (k === "chapters") return pack.chapters.filter(r => r.level === "Chapter").map((r, i) => ({ id: `c${i}`, name: r.heading }));
  if (k === "faq") return (pack.faq || []).map((f, i) => ({ id: `f${i}`, name: f.about || f.q }));
  return [];
}

export { missionCard, sectionCount, sectionItems, TABS, tabHTML };
