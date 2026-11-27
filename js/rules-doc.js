/* RulesForge · rules-doc.js
 * Core Rules and rules updates (FAQs, errata, Balance Dataslates) as numbered rule sections already in the
 * Library: which version is newest, their search passages, and the rules currently in force.
 */
import { state } from "./core.js?v=8.99";
import { normName } from "./text.js?v=8.99";

/** Used until a Core Rules file says otherwise (Core Rules 25.03). */
const DEFAULT_BATTLE_SIZES = [
  { name: "Incursion", points: 1000, dp: 2, enh: 2, units: 2 },
  { name: "Strike Force", points: 2000, dp: 3, enh: 4, units: 3 },
];

/* ---------- Which version is newest ---------- */

const versionParts = v => String(v || "").split(".").map(n => +n || 0);
/** Sorts oldest first: by date, then version number, then when it was added. */
function compareEditions(a, b) {
  const da = a.edition?.date ?? null, db = b.edition?.date ?? null;
  if (da != null && db != null && da !== db) return da - db;
  const va = versionParts(a.edition?.version), vb = versionParts(b.edition?.version);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) if ((va[i] || 0) !== (vb[i] || 0)) return (va[i] || 0) - (vb[i] || 0);
  return (a.importedAt || 0) - (b.importedAt || 0);
}
const editionLabel = ed => [ed?.version ? `v${ed.version}` : "", ed?.date != null ? new Date(ed.date).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : ""].filter(Boolean).join(" · ");

/** Search passages from rules sections: one per section, long ones split at paragraphs. */
function sectionChunks(sections) {
  const chunks = [];
  for (const s of sections) {
    const head = `${s.num ? s.num + " " : ""}${s.title.toUpperCase()}${s.chapter ? ` (${s.chapter})` : ""}`;
    const paras = String(s.text || "").split("\n");
    let buf = "";
    const flush = () => { if (buf.trim()) chunks.push({ page: chunks.length + 1, text: `${head}\n${buf.trim()}`, cite: `${s.num ? s.num + " " : ""}${s.title}` }); buf = ""; };
    for (const p of paras) { if (buf && buf.length + p.length > 2400) flush(); buf += p + "\n"; }
    flush();
    if (!s.text) chunks.push({ page: chunks.length + 1, text: head, cite: `${s.num} ${s.title}` });
  }
  return chunks;
}

/* ---------- The rules in force ---------- */

/** An Event Companion (Doubles, Teams, …) or a Collection (a bestiary, spell list, any game's reference tables): laid
 *  out like the Core Rules, but its entries are its own — never merged into them. */
const isReferenceDoc = d => (d.kind === "companion" || d.kind === "collection") && !!d.structured?.sections;
const isRulesDoc = d => (d.kind === "core" || d.kind === "updates") && d.structured?.sections;
let cache = { key: "", value: null };

/** Core Rules with every update laid over them, oldest to newest: a section with the same number
 *  (or, when unnumbered, the same name) in a newer document replaces the older one. */
function effectiveRules() {
  const docs = state.docs.filter(isRulesDoc);
  const key = docs.map(d => `${d.id}:${d.importedAt}:${d.edition?.date}:${d.edition?.version}`).join("|");
  if (cache.key === key && cache.value) return cache.value;
  const ordered = [...docs.filter(d => d.kind === "core").sort(compareEditions), ...docs.filter(d => d.kind === "updates").sort(compareEditions)];
  const byNum = new Map(), byTitle = new Map(), list = [];
  let battleSizes = null, sizesFrom = null;
  for (const doc of ordered) {
    const source = { docId: doc.id, title: doc.title, kind: doc.kind, edition: doc.edition || {} };
    for (const s of doc.structured.sections) {
      const t = normName(s.title.replace(/\(.*?\)/g, ""));
      // Only a different (newer) document replaces a rule; repeats inside one document are kept.
      let old = (s.num && byNum.get(s.num)) || (!s.num && t && byTitle.get(t)) || (doc.kind === "updates" && t && byTitle.get(t));
      if (old && old.source.docId === doc.id) old = null;
      const entry = { ...s, num: s.num || old?.num || "", source, replaces: old ? (old.replaces ? [...old.replaces, old.source] : [old.source]) : [] };
      if (old) list[list.indexOf(old)] = entry; else list.push(entry);
      if (entry.num && (!byNum.has(entry.num) || old)) byNum.set(entry.num, entry);
      if (t && (!byTitle.has(t) || old || byTitle.get(t).source.docId !== doc.id)) byTitle.set(t, entry);
    }
    if (doc.structured.battleSizes?.length) { battleSizes = doc.structured.battleSizes; sizesFrom = source; }
  }
  cache = { key, value: { sections: list, battleSizes: battleSizes || DEFAULT_BATTLE_SIZES, sizesFrom, docs: ordered } };
  return cache.value;
}

/** Battle sizes in force, smallest first. */
const battleSizes = () => effectiveRules().battleSizes.slice().sort((a, b) => a.points - b.points);

/** A core ability's rules text ("Deep Strike", "Deadly Demise 1", "Feel No Pain 5+"), if the Core Rules are loaded. */
function coreAbilityRule(name) {
  // The value after the name isn't part of it: "Scouts 6\"", "Feel No Pain 5+", "Deadly Demise D6+2", "Damaged 4".
  const key = normName(String(name).replace(/\[|\]/g, "").replace(/^(anti)[\s-]+.*$/i, "$1").replace(/\s+(d?\d+(\+\d+)?\+?"?|x)$/i, ""));
  if (!key) return null;
  const list = effectiveRules().sections.filter(s => /core abilit|weapon abilit/i.test(s.chapter || ""));
  return list.find(s => normName(s.title.replace(/\[|\]/g, "").replace(/\s+X$/i, "")) === key)
    || list.find(s => s.title.split("/").map(x => normName(x)).includes(key)) || null;
}

export { battleSizes, compareEditions, coreAbilityRule, editionLabel, effectiveRules, isReferenceDoc, isRulesDoc, sectionChunks };
