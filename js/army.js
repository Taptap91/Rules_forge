/* RulesForge · army.js
 * Army rules and list legality (battle sizes, detachments, enhancements, attachments).
 */
import { DB, state, toast } from "./core.js?v=10.07";
import { gameOfList, listDocs, profileOfList } from "./games.js?v=10.07";
import { detUnique, keywordGrants, tidyDatasheet, viewerDatasheet } from "./datasheets.js?v=10.07";
import { attackBuffs, loadoutIssues, loadoutOf, loadoutProblem, weaponSummary } from "./loadout.js?v=10.07";
import { factionMatches } from "./search.js?v=10.07";
import { keywordList, normName, stripRich, } from "./text.js?v=10.07";
import { battleSizes, compareEditions } from "./rules-doc.js?v=10.07";

/* Lists are built from the structured faction data (converted faction workbooks).
   Battle sizes (points, detachment points, enhancement and unit limits) come from the Core Rules in the Library,
   with any newer update laid over them (Core Rules 25.03); without them, the 11th edition table is used. */

/** The battle size a points total plays at: the smallest that fits, or the largest if it's over every size. */
function sizeRules(pts) {
  const sizes = battleSizes();
  const s = sizes.find(b => pts <= b.points) || sizes[sizes.length - 1];
  return { name: s.name, points: s.points, dp: s.dp, enh: s.enh, dup: s.units, over: pts > s.points };
}
/** Points totals offered when creating a list: one per battle size. */
const pointSizes = () => battleSizes().map(b => b.points);
/** "Adeptus Astartes Infantry / Mounted model only" → who an enhancement or upgrade can go on. */
function parseRestriction(text) {
  const plain = stripRich(text || "").replace(/\s+/g, " ");
  // Look at each sentence; the restriction is a short one naming keywords and ending in "only".
  const named = a => a.replace(/\(.*?\)/g, " ").split(/\s+|\//).filter(Boolean).every(w => /^[A-Z0-9’'“"-]/.test(w) || /^(of|the|and|or|with|a|an)$/i.test(w));
  let m = null;
  for (const sentence of plain.split(/(?<=[.!])\s+/)) {
    const t = sentence.trim();
    const x = t.match(/^(.{2,120}?)\s+(model|unit)\b([^.]*?)\bonly\b/i) || t.match(/^(.{2,80}?)\s+()()only\.?$/i);
    if (x && t.length <= 160 && named(x[1])) { m = x; break; }
  }
  if (!m) return null;
  return {
    upgrade: /unit/i.test(m[2] || ""),
    alts: m[1].replace(/^(friendly|a|an)\s+/i, "").split(/\s*\/\s*/).map(a => a.toUpperCase().replace(/^FRIENDLY\s+/, "").replace(/\s+/g, " ").trim()).filter(Boolean),
    excluding: (plain.match(/\(excluding ([^)]+)\)/i)?.[1] || "").toUpperCase().replace(/S\b/g, ""),
    ability: ((m[3] || "").match(/with the (.+?) ability/i)?.[1] || "").toUpperCase(),
  };
}

/** True if every word group of `alt` is one of the unit's keywords (or its name). */
function keywordsCover(alt, unit) {
  let rest = ` ${alt} `;
  for (const k of [...unit.all].sort((a, b) => b.length - a.length)) rest = rest.replace(` ${k} `, " ");
  return !rest.trim();
}

/** How many of the same enhancement an army can include (Core Rules 25.04): one, or three for an Upgrade,
 *  unless its own text says otherwise ("up to 2 units per army"). */
function enhLimit(enh) {
  const t = stripRich(enh?.text || "");
  const m = t.match(/\bup to (\d+) (?:times|units|models)\b/i) || t.match(/\b(\d+) (?:times|units|models) per army\b/i) || t.match(/\blimit(?: of)?:?\s*(\d+)\b/i);
  return m ? Math.max(1, +m[1]) : enh?.upgrade ? 3 : 1;
}

function canTakeEnhancement(unit, enh) {
  if (unit.epic) return false;
  // Keywords given by the enhancement's own detachment count too.
  const extra = (enh.grants || []).filter(g => g.alts.some(a => keywordsCover(a, unit))).map(g => g.kw);
  if (extra.length && !unit._granted?.has(extra.join("|"))) {
    unit = { ...unit, all: new Set([...unit.all, ...extra]), kws: [...unit.kws, ...extra], _granted: new Set([extra.join("|")]) };
  }
  // Only Characters take enhancements; Upgrades can also go on other units (Core Rules 25.04).
  const req = enh.req;
  if (!enh.upgrade && !unit.character) return false;
  if (!req) return true;
  if (req.excluding && unit.kws.some(k => req.excluding.includes(k.replace(/S$/, "")))) return false;
  if (req.ability && !unit.core.some(c => c.startsWith(req.ability))) return false;
  return req.alts.some(a => keywordsCover(a, unit));
}

/** Units and detachments for one faction, from the converted faction documents. */
/** The "Deathwatch Support" detachment, whole: its Detachments row, its rules (Detachment_abilities), Enhancements & Upgrades and Stratagems, taken from the
 *  Deathwatch faction's document in the Library and kept in state.deathwatchSupport ({ detachment, docId } or null).
 *
 *  Why it lives apart: every Space Marines page on Wahapedia prints this detachment, but it is the Deathwatch's. The converter therefore writes it
 *  only into the Deathwatch workbook and leaves it out of the other chapters' (Ultramarines, Dark Angels, ... and plain Space Marines), so a chapter
 *  that may take it has no copy of its own and must read this one. This only loads the data; which chapters may take it, and when, is list-building's
 *  decision and is not made here. Deathwatch's own Black Spear "Mission Tactics" and Imperial Agents' "Deathwatch Mission Tactics" are different
 *  rules with similar names and are not part of this detachment. */
function loadDeathwatchSupport() {
  const doc = state.docs.filter(d => d.structured?.detachments && normName(d.faction || "") === "deathwatch").sort((a, b) => b.importedAt - a.importedAt)[0];
  const detachment = doc?.structured.detachments.find(d => normName(d.name) === "deathwatch support") || null;
  const had = state.deathwatchSupport;
  if (had?.detachment === detachment) return had;          // unchanged: keep the same object so anything holding it stays valid
  return (state.deathwatchSupport = detachment ? { detachment, docId: doc.id } : null);
}

/** Units and detachments for a faction, from your library — or from `docs` given (an opponent's synced rules). */
function armyData(faction, docsGiven = null) {
  loadDeathwatchSupport();   // cheap, and keeps state.deathwatchSupport current whenever the app asks for army data
  const docs = docsGiven || state.docs.filter(d => d.structured?.datasheets && (!faction || factionMatches(d.faction, faction)));
  const units = new Map(), dets = new Map();
  for (const doc of docs) {
    for (const ds of doc.structured.datasheets) {
      tidyDatasheet(ds);
      if (!ds.points?.length || units.has(normName(ds.name))) continue;
      const v = viewerDatasheet(ds);
      const kws = keywordList(ds.keywords).map(k => k.toUpperCase());
      const fk = keywordList(ds.factionKeywords).map(k => k.toUpperCase());
      const u = {
        key: normName(ds.name), name: ds.name, ds, kws, fk, all: new Set([...kws, ...fk, ds.name.toUpperCase()]),
        options: ds.points.slice().sort((a, b) => a.models - b.models),
        character: kws.includes("CHARACTER") || kws.includes("EPIC HERO"), epic: kws.includes("EPIC HERO"),
        battleline: kws.includes("BATTLELINE"), transport: kws.includes("DEDICATED TRANSPORT"),
        core: (ds.coreAbilities || []).map(c => c.toUpperCase()),
        leads: [], supports: [], ledBy: [], supportedBy: [], buffs: attackBuffs(v.abilities, ds.name),
        supreme: ds.sections.some(x => /SUPREME COMMANDER/i.test(x.heading) || /^Supreme Commander:/i.test(x.text)) || (ds.abilities || []).some(a => /Supreme Commander/i.test(a.name)),
      };
      for (const l of v.leader) {
        const names = l.units.map(normName);
        if (/^led/i.test(l.heading)) u.ledBy.push(...names);
        else if (/^supported/i.test(l.heading)) u.supportedBy.push(...names);
        else if (/^support/i.test(l.heading)) u.supports.push(...names);
        else u.leads.push(...names);
      }
      units.set(u.key, u);
    }
    for (const det of doc.structured.detachments) {
      const key = normName(det.name);
      if (dets.has(key)) continue;
      const text = [det.description, ...det.rules.map(r => r.text), ...det.enhancements.map(e => e.text), ...det.stratagems.map(s => s.text)].join(" ").toUpperCase();
      const grants = keywordGrants(det);
      dets.set(key, { key, name: det.name, dp: parseInt(det.dp, 10) || 1, unique: detUnique(det), det, text, grants,
        enhancements: det.enhancements.map(e => {
          const req = parseRestriction(e.text);
          // Packs tag Upgrades ("UPGRADE"); older data only says "… unit only".
          const upgrade = e.upgrade != null ? !!e.upgrade : !!req?.upgrade;
          return { name: e.name, points: e.points || 0, text: e.text, detachment: det.name, req, grants, upgrade };
        }) });
    }
  }
  // Points from the newest Munitorum Field Manual replace the faction pack's.
  const mfm = pointsOverrides(faction);
  for (const u of units.values()) {
    const p = mfm.units.get(u.key);
    if (p) { u.options = p.rows; u.pointsFrom = p.from; }
  }
  for (const d of dets.values()) for (const e of d.enhancements) {
    const p = mfm.enh.get(normName(e.name));
    if (p != null) { e.points = p.points; e.pointsFrom = p.from; }
  }
  return { units: [...units.values()], detachments: [...dets.values()] };
}

/** Unit and enhancement points from Munitorum Field Manuals in the Library, newest last so it wins. */
function pointsOverrides(faction) {
  const docs = state.docs.filter(d => d.kind === "points" && d.points?.length).sort(compareEditions);
  const units = new Map(), enh = new Map();
  for (const d of docs) {
    const rows = d.points.filter(p => !p.section || !faction || factionMatches(p.section, faction) || factionMatches(d.faction || "", faction));
    const byUnit = new Map();
    for (const p of rows) {
      if (p.enh) { enh.set(normName(p.name), { points: p.points, from: d.title }); continue; }
      if (!(p.models > 0) || !(p.points >= 0)) continue;
      const k = normName(p.name);
      if (!byUnit.has(k)) byUnit.set(k, []);
      if (!byUnit.get(k).some(o => o.models === p.models)) byUnit.get(k).push({ models: p.models, points: p.points });
    }
    for (const [k, list] of byUnit) units.set(k, { rows: list.sort((a, b) => a.models - b.models), from: d.title });
  }
  return { units, enh };
}

/** A unit and the units attached to it count as one unit for enhancements (Core Rules 25.04). */
function attachedGroup(entries, x) {
  const host = x.attachTo ? entries.find(h => h.id === x.attachTo) || x : x;
  return [host, ...entries.filter(o => o.attachTo === host.id)];
}

/** Enhancements counted against the battle size's limit: every enhancement, but only the first copy of each Upgrade. */
function enhancementsCounted(picks) {
  const seen = new Set();
  let n = 0;
  for (const p of picks) {
    if (p.upgrade) { if (seen.has(p.name)) continue; seen.add(p.name); }
    n++;
  }
  return n;
}

/** Which slot a character fills when attached: "leader" or "support". */
const charSlot = u => (u.supports.length && !u.leads.length ? "support" : "leader");
function canAttach(ch, unit, slot = charSlot(ch)) {
  if (!ch.character || unit.character) return false;
  return slot === "support"
    ? ch.supports.includes(unit.key) || unit.supportedBy.includes(ch.key)
    : ch.leads.includes(unit.key) || unit.ledBy.includes(ch.key);
}

function detachmentsBudgetOK(dets, rules) {
  const dp = dets.reduce((s, d) => s + d.dp, 0);
  if (dets.length === 1 && rules.name === "Incursion" && dets[0].dp === 3) return true;
  return dp <= rules.dp;
}

/** Totals and the only checks every game shares: the list limit, and units still being in the library. */
function evaluatePlain(list, data) {
  const limit = profileOfList(list).limit;
  const byKey = new Map(data.units.map(u => [u.key, u]));
  const entries = list.units.map(e => {
    const unit = byKey.get(e.key);
    if (!unit) return { ...e, unit: null, cost: 0, enhCost: 0, total: 0, picks: [], problems: [] };
    const opt = unit.options.find(o => o.models === e.models) || unit.options[0];
    return { ...e, unit, opt, copy: 1, cost: opt.points, enhCost: 0, total: opt.points, picks: [], problems: [], loadout: loadoutOf({ ...e, unit }), loadoutProblems: {} };
  });
  const total = entries.reduce((s, x) => s + x.total, 0);
  const issues = [];
  if (limit && list.points && total > list.points) issues.push(`${total - list.points} ${limit.unit} over the ${list.points} limit.`);
  for (const e of entries.filter(x => !x.unit)) issues.push(`“${e.name || e.key}” isn't in your library any more.`);
  const rules = { name: "the pack's rules", points: list.points, dp: 0, enh: 0, dup: Infinity, over: false };
  return { entries, total, left: (list.points || 0) - total, issues, rules, dets: [], enhPool: [], dpUsed: 0, enhCount: 0 };
}

/** Prices, attachments and rule checks for a list. */
function evaluateList(list, data = armyData(list.faction, listDocs(list))) {
  // Detachments, enhancements, Warlords and unit limits are Warhammer 40,000's; other games only get what's
  // true of any of them until their packs can describe more.
  if (profileOfList(list).listRules !== "wh40k") return evaluatePlain(list, data);
  const rules = sizeRules(list.points);
  const byKey = new Map(data.units.map(u => [u.key, u]));
  const dets = list.detachments.map(n => data.detachments.find(d => d.name === n)).filter(Boolean);
  const enhPool = dets.flatMap(d => d.enhancements);
  const copies = {}, issues = [];
  const entries = list.units.map(e => {
    const unit = byKey.get(e.key);
    if (!unit) return { ...e, unit: null, cost: 0, enhCost: 0, total: 0 };
    copies[e.key] = (copies[e.key] || 0) + 1;
    const opt = unit.options.find(o => o.models === e.models) || unit.options[0];
    const copy = copies[e.key];
    const cost = copy >= 3 && opt.later ? opt.later : opt.points;
    // Stored as enh (enhancement) or upg (Upgrade); a unit should only have one of them.
    const picks = [e.enh, e.upg].filter(Boolean).map(n => enhPool.find(x => x.name === n) || { name: n, missing: true, points: 0 });
    const enhCost = picks.reduce((s, p) => s + (p.points || 0), 0);
    return { ...e, unit, opt, copy, cost, picks, enhObj: picks.find(p => !p.missing && p.name === e.enh) || null, enhCost, total: cost + enhCost };
  });
  const total = entries.reduce((s, x) => s + x.total, 0);
  // Weapon loadouts, checked against the datasheet's wargear options
  for (const x of entries) {
    x.problems = [];
    if (!x.unit) continue;
    x.loadout = loadoutOf(x);
    x.loadoutProblems = {};
    for (const g of x.loadout) {
      const p = loadoutProblem(g, x.models);
      if (p) { x.loadoutProblems[g.name] = loadoutIssues(g, x.models); x.problems.push(p); (x.loadoutText ||= []).push(p); issues.push(`${x.unit.name} — ${p}`); }
    }
  }

  if (total > list.points) issues.push(`${total - list.points} points over the ${list.points} limit.`);
  for (const e of entries.filter(x => !x.unit)) issues.push(`“${e.name || e.key}” isn't in your library any more.`);
  const dpUsed = dets.reduce((s, d) => s + d.dp, 0);
  if (!dets.length) issues.push("Choose at least one detachment.");
  else if (!detachmentsBudgetOK(dets, rules)) issues.push(`Detachments use ${dpUsed} DP; ${rules.name} allows ${rules.dp} DP.`);
  const uniques = {};
  for (const d of dets.filter(d => d.unique)) (uniques[d.unique] ||= []).push(d.name);
  for (const [tag, names] of Object.entries(uniques)) if (names.length > 1) issues.push(`${names.join(" and ")} are both Unique: ${tag}; take only one.`);

  // Copy limits
  for (const [key, n] of Object.entries(copies)) {
    const u = byKey.get(key);
    const max = unitMax(u, rules);
    if (n > max) { issues.push(`${n}× ${u.name}: the limit is ${max}.`); for (const x of entries.filter(x => x.key === key).slice(max)) x.problems?.push(`Over the limit of ${max}.`); }
  }
  if (rules.over) issues.push(`${list.points} points is more than the largest battle size (${rules.name}, ${rules.points} points).`);

  // Enhancements and upgrades (Core Rules 25.04)
  const enhs = entries.flatMap(x => (x.picks || []).map(p => ({ x, p })));
  const counted = enhancementsCounted(enhs.map(e => e.p));
  if (counted > rules.enh) issues.push(`${counted} enhancements: ${rules.name} allows ${rules.enh} (extra copies of an Upgrade don't count).`);
  const groupsDone = new Set();
  for (const x of entries.filter(x => x.unit)) {
    const group = attachedGroup(entries, x);
    if (groupsDone.has(group[0].id)) continue;
    groupsDone.add(group[0].id);
    const held = group.flatMap(o => (o.picks || []).map(p => ({ o, p })));
    if (held.length > 1) {
      const msg = group.length > 1
        ? `${group.map(o => o.unit?.name).join(" + ")} form one attached unit, which can only have one enhancement (${held.map(h => h.p.name).join(", ")}).`
        : `${x.unit.name} can only have one enhancement (${held.map(h => h.p.name).join(", ")}).`;
      issues.push(msg);
      for (const h of held) h.o.problems.push("Only one enhancement per unit (attached units count as one).");
    }
  }
  const seenEnh = new Map();
  for (const { x, p } of enhs) {
    const flag = msg => { issues.push(msg); x.problems?.push(msg); };
    if (p.missing) flag(`${p.name} isn't from your chosen detachments.`);
    else if (!canTakeEnhancement(x.unit, p)) flag(`${x.unit.name} can't take ${p.name}.`);
    const n = (seenEnh.get(p.name) || 0) + 1, max = enhLimit(p);
    if (n > max) flag(max === 1 ? `${p.name} is taken more than once.` : `${p.name} is taken ${n} times: the most is ${max}.`);
    seenEnh.set(p.name, n);
  }

  // Attachments
  const slotUse = {};
  for (const x of entries.filter(x => x.attachTo)) {
    const host = entries.find(h => h.id === x.attachTo);
    if (!host?.unit || !x.unit) continue;
    const slot = x.slot || charSlot(x.unit);
    if (!canAttach(x.unit, host.unit, slot)) { issues.push(`${x.unit.name} can't be attached to ${host.unit.name}.`); x.problems.push(`Can't be attached to ${host.unit.name}.`); }
    const k = host.id + slot;
    slotUse[k] = (slotUse[k] || 0) + 1;
    if (slotUse[k] === 2) { issues.push(`${host.unit.name} has more than one ${slot === "support" ? "support character" : "leader"}.`); host.problems.push(`More than one ${slot === "support" ? "support character" : "leader"} attached.`); }
  }
  const chars = entries.filter(x => x.unit?.character);
  for (const x of chars.filter(x => x.unit.supreme && !x.warlord)) { issues.push(`${x.unit.name} is a Supreme Commander and must be your Warlord.`); x.problems.push("Supreme Commander: must be your Warlord."); }
  if (!chars.length && entries.length) issues.push("Add at least one Character to be your Warlord.");
  else if (chars.length && entries.filter(x => x.warlord).length !== 1) issues.push("Choose one Character as your Warlord.");

  return { entries, total, left: list.points - total, issues, rules, dets, enhPool, dpUsed, enhCount: counted };
}/** Plain-text army list for copying or saving as a file. */
function listToText(list) {
  const r = evaluateList(list), p = profileOfList(list), unit = p.limit?.unit || "pts";
  const size = p.limit ? `${r.total} / ${list.points} ${unit}` : `${r.total} ${unit}`;
  const lines = [`${list.name}`, [gameOfList(list), list.format, list.faction, size].filter(Boolean).join(" · ")];
  if (p.listOptions === "detachments") lines.push(`Detachments: ${list.detachments.join(", ") || "none"}`);
  lines.push("");
  const line = (x, indent = "") => `${indent}${x.warlord ? "★ " : ""}${x.unit?.name || x.key} (${x.models} model${x.models === 1 ? "" : "s"}) — ${x.cost} ${unit}${(x.picks || []).map(q => `\n${indent}   • ${q.name} (+${q.points} ${unit})`).join("")}${weaponSummary(x) ? `\n${indent}   ${weaponSummary(x)}` : ""}`;
  for (const x of r.entries.filter(x => !x.attachTo)) {
    lines.push(line(x));
    for (const c of r.entries.filter(c => c.attachTo === x.id)) lines.push(line(c, "   ↳ "));
  }
  return lines.join("\n");
}
let listSaveTimer = null;
function saveList(list, now = false) {
  list.updatedAt = Date.now();
  const i = state.lists.findIndex(l => l.id === list.id);
  if (i < 0) state.lists.push(list); else state.lists[i] = list;
  clearTimeout(listSaveTimer);
  const doSave = () => DB.put("lists", list).catch(() => toast("Couldn't save the list"));
  if (now) return doSave();
  listSaveTimer = setTimeout(doSave, 400);
}

/** Highest number of copies allowed for a unit. */
/** Copies of one datasheet allowed: doubled for Battleline and Dedicated Transports, one for an Epic Hero (Core Rules 25.03). */
const unitMax = (u, rules) => (u.epic ? 1 : u.battleline || u.transport ? rules.dup * 2 : rules.dup);

export { loadDeathwatchSupport, attachedGroup, enhLimit, pointSizes, armyData, canAttach, canTakeEnhancement, charSlot, detachmentsBudgetOK, evaluateList, listToText, saveList, sizeRules, unitMax };
