/* RulesForge · excel.js
 * Reading a Game Pack .xlsx (one saved by the HTML2Excel converter, Excel or Numbers) and turning it into faction data.
 */
import { groupArmyRules, tidyApostrophes } from "./faction-parser.js?v=10.07";
import { titleCase } from "./text.js?v=10.07";

/** Unzips an .xlsx: { path: Uint8Array }. Handles stored and deflated entries. */
async function unzipEntries(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("this isn't a valid Excel file");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = {}, dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true), csize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + csize);
    if (method === 0) out[name] = raw;
    else if (method === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("this browser can't open compressed Excel files; update it and try again");
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out[name] = new Uint8Array(await new Response(stream).arrayBuffer());
    }
  }
  return out;
}

/** Reads every sheet of an .xlsx into rows of strings: { "Sheet name": [[cell, …], …] }. */
async function readXlsx(buffer) {
  const files = await unzipEntries(buffer);
  const text = path => files[path] ? new TextDecoder().decode(files[path]) : "";
  const parse = xml => new DOMParser().parseFromString(xml, "application/xml");
  const all = (node, tag) => [...node.getElementsByTagNameNS("*", tag)];
  const shared = all(parse(text("xl/sharedStrings.xml") || "<sst/>"), "si").map(si => all(si, "t").map(t => t.textContent).join(""));
  const rels = {};
  for (const r of all(parse(text("xl/_rels/workbook.xml.rels") || "<Relationships/>"), "Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
  const out = {};
  for (const sh of all(parse(text("xl/workbook.xml")), "sheet")) {
    const id = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    let target = rels[id] || "";
    target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    const doc = parse(text(target));
    const rows = [];
    for (const row of all(doc, "row")) {
      const r = (+row.getAttribute("r") || rows.length + 1) - 1;
      const cells = [];
      let next = 0;
      for (const c of all(row, "c")) {
        const ref = c.getAttribute("r");
        let col = next;
        if (ref) { col = 0; for (const ch of ref.replace(/\d+$/, "")) col = col * 26 + (ch.charCodeAt(0) - 64); col -= 1; }
        const t = c.getAttribute("t"), v = all(c, "v")[0]?.textContent ?? "";
        cells[col] = t === "s" ? shared[+v] ?? "" : t === "inlineStr" ? all(c, "t").map(x => x.textContent).join("") : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : v;
        next = col + 1;
      }
      rows[r] = Array.from(cells, x => x ?? "");
    }
    out[sh.getAttribute("name")] = Array.from(rows, x => x || []);
  }
  return out;
}

/** Sheet-table reader: lower-cases headers, trims blank rows, and hands
 *  back one plain { header: value } object per data row. */
/** Start case: the first letter of every word capitalised, the rest lower case. */
function startCase(text) {
  return String(text).toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
}

function sheetReader(book) {
  return name => {
    const key = Object.keys(book).find(k => k.trim().toLowerCase() === name.toLowerCase());
    const rows = key ? book[key] : [];
    const head = (rows[0] || []).map(h => String(h || "").trim().toLowerCase());
    return rows.slice(1).filter(r => r && r.some(c => String(c ?? "").trim())).map(r => {
      const o = {};
      head.forEach((h, i) => { if (h) o[h] = String(r[i] ?? "").replace(/\r\n?/g, "\n").trim(); });
      return o;
    });
  };
}

/** Rebuilds the faction data the app uses from a faction workbook made by the HTML2Excel converter from
 *  the live wahapedia.ru pages - the sheet set and column names follow Wahapedia's own published Export
 *  Data spec (Datasheets.csv, Datasheets_wargear.csv, …), plus a few sheets (Datasheets_core_abilities,
 *  Datasheets_army_rules) the converter adds because Wahapedia's own "CORE ABILITIES" / "ARMY RULES" box
 *  on the page already gives us that split directly. This is the only faction format the app reads - every
 *  faction pack comes from this converter now, so List Builder, Battle Tracker and the Library viewer all
 *  work from this one shape. */
function structuredFromWorkbook(book) {
  const sheet = sheetReader(book);
  const dsRows = sheet("Datasheets");
  if (!dsRows.length) throw new Error("this Excel file has no Datasheets sheet. Convert the faction's Wahapedia page with the HTML2Excel converter first.");
  const num = s => { const n = parseFloat(String(s).replace(/[^\d.]/g, "")); return isFinite(n) ? n : null; };
  const kwUpper = list => list.map(k => k.toUpperCase()).join(", ");
  // "Name(40mm)" / "Name (40mm)" -> "Name" - only when the parenthesis looks like a base size, so a unit
  // whose real name happens to end in parentheses for some other reason is left alone.
  const stripBaseSize = s => { const m = String(s || "").match(/^(.*?)\s*\(([^()]*)\)\s*$/); return m && /mm|⌀/i.test(m[2]) ? m[1].trim() : String(s || "").trim(); };
  // A Yes/TRUE cell. The converter writes "Yes" for Legends / Forge World / italic flags; an older workbook has no such column and reads as "no".
  const yes = v => /^(yes|true|1)$/i.test(String(v ?? "").trim());
  const byKey = (rows, col) => { const m = new Map(); for (const r of rows) { const k = String(r[col] ?? "").trim(); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

  const models = byKey(sheet("Datasheets_models"), "datasheet_id");
  const wargear = byKey(sheet("Datasheets_wargear"), "datasheet_id");
  const dsAbilities = byKey(sheet("Datasheets_abilities"), "datasheet_id");
  // Sections the converter had no sheet of its own for (1.12.2 on): LORD OF THE DEATH GUARD, SUPREME COMMANDER, DAMAGED, TRANSPORT.
  // One row per paragraph with the heading repeated; an older workbook has no such sheet and sheet() gives an empty list.
  const extraSecs = byKey(sheet("Datasheets_sections"), "datasheet_id");
  const keywordRows = byKey(sheet("Datasheets_keywords"), "datasheet_id");
  const composition = byKey(sheet("Datasheets_unit_composition"), "datasheet_id");
  const modelsCost = byKey(sheet("Datasheets_models_cost"), "datasheet_id");
  const options = byKey(sheet("Datasheets_options"), "datasheet_id");
  const leaderRows = byKey(sheet("Datasheets_leader"), "datasheet_id");
  const coreRows = byKey(sheet("Datasheets_core_abilities"), "datasheet_id");
  const armyRows = byKey(sheet("Datasheets_army_rules"), "datasheet_id");

  const datasheets = dsRows.filter(d => d.id).map(d => {
    const id = d.id;
    const own = (dsAbilities.get(id) || []).map(a => ({ name: a.name || "", text: a.description || "" }));
    const coreNames = (coreRows.get(id) || []).map(r => r.name).filter(Boolean);
    const armyNames = (armyRows.get(id) || []).map(r => r.name).filter(Boolean);
    const kws = (keywordRows.get(id) || []);
    const compLines = (composition.get(id) || []).map(r => r.description).filter(Boolean);
    const optLines = (options.get(id) || []).map(r => r.description).filter(Boolean);
    // Datasheets_leader currently stores one row per badge WORD rather than per unit name on some pages
    // (e.g. "Blade", "Champion" instead of one "Blade Champion" row) - a known HTML2Excel gap, not
    // something to paper over here, so the raw rows are kept as-is rather than guessed back together.
    const ledNames = (leaderRows.get(id) || []).map(r => r.leader).filter(Boolean);
    const sections = [];
    if (optLines.length) sections.push({ heading: "WARGEAR OPTIONS", text: optLines.join("\n"), lines: optLines });
    if (own.length) sections.push({ heading: "ABILITIES", text: own.map(a => `${a.name}: ${a.text}`).join("\n\n"), lines: own.map(a => `${a.name}: ${a.text}`) });
    if (compLines.length || d.loadout) {
      const lines = [...compLines, ...(d.loadout ? d.loadout.split("\n").filter(Boolean) : [])];
      sections.push({ heading: "UNIT COMPOSITION", text: lines.join("\n"), lines });
    }
    // Each heading becomes one section, its paragraphs kept in page order (datasheets.js shows it as a panel after Datasheet Abilities).
    for (const r of (extraSecs.get(id) || []).filter(r => r.heading && r.description)) {
      const last = sections[sections.length - 1];
      if (last && last.extra && last.heading === r.heading) { last.lines.push(r.description); last.text += "\n" + r.description; }
      else sections.push({ heading: r.heading, text: r.description, lines: [r.description], extra: true });
    }
    if (ledNames.length) sections.push({ heading: "LED BY", text: ledNames.join(" "), lines: ledNames.map(n => n.toUpperCase()) });
    const invRow = (models.get(id) || []).find(m => m.inv_sv);
    // Keywords (converter 1.13.x). Three kinds of row, told apart by two pairs of columns that an older workbook simply doesn't have
    // (every row then reads as group 1 with no condition, which is exactly how the unit was shown before):
    //  - condition / condition_name: the keyword only applies while a given army or detachment is chosen (Ynnari's "Devoted of Ynnead",
    //    the Dark Angels chapter's DEATHWING / RAVENWING). Nothing here knows which army is chosen, so these are never part of the unit's
    //    keywords: they are kept apart in conditionalKeywords for display only, which keeps unit type and Battleline from changing.
    //  - group / group_name: group 1 is the unit's own keywords; a later group belongs to one named model in the unit (a Way Seeker's
    //    PSYKER), so it is kept with that model in modelKeywords and not given to the whole unit.
    const isFac = k => String(k.is_faction_keyword).toUpperCase() === "TRUE";
    const condOf = k => String(k.condition || "").trim();
    const groupOf = k => Math.max(1, Math.floor(+k.group) || 1);
    const live = kws.filter(k => k.keyword && !condOf(k));
    const unitKws = live.filter(k => groupOf(k) === 1);
    const groupNumbers = [...new Set(live.map(groupOf).filter(g => g > 1))].sort((a, b) => a - b);
    const modelKeywords = groupNumbers.map(g => {
      const rows = live.filter(k => groupOf(k) === g);
      return { model: titleCase(rows.find(k => k.group_name)?.group_name || `Model ${g}`), keywords: kwUpper(rows.map(k => k.keyword)) };
    });
    const conditionalKeywords = kws.filter(k => k.keyword && condOf(k)).map(k => ({ keyword: k.keyword.toUpperCase(), faction: isFac(k), condition: condOf(k), conditionName: k.condition_name || "" }));
    const keywordsUpper = kwUpper(unitKws.filter(k => !isFac(k)).map(k => k.keyword)).split(/\s*,\s*/);
    // Wahapedia doesn't export a unit-type field directly, so it's worked out from the keywords the
    // same way the PDF reader does (faction-parser.js): the first of these keywords the unit has.
    const unitType = titleCase(["INFANTRY", "MOUNTED", "VEHICLE", "MONSTER", "BEAST", "SWARM", "FORTIFICATION", "EPIC HERO", "CHARACTER", "BATTLELINE", "DEDICATED TRANSPORT"].filter(k => keywordsUpper.includes(k)).join(" "));
    return {
      name: stripBaseSize(d.name), unitType,
      profiles: (models.get(id) || []).map(m => ({ name: startCase(m.name || ""),M: m.m || "", T: m.t || "", SV: m.sv || "", W: m.w || "", LD: m.ld || "", OC: m.oc || "" })),
      invuln: invRow ? invRow.inv_sv : "",
      weapons: (wargear.get(id) || []).map(w => ({ type: /melee/i.test(w.type) ? "Melee" : "Ranged", name: w.name || "", range: w.range || "", A: w.a || "", skill: w.bs_ws || "", S: w.s || "", AP: w.ap || "", D: w.d || "", tags: startCase(w.description || ""),
        // The converter (1.12.0 on) says which rows are profiles of one weapon: "weapon" is the weapon's name and "profile" the
        // profile's, empty for a plain weapon. Left off for older workbooks so the app knows to fall back to the dash.
        ...("weapon" in w ? { weapon: w.weapon || w.name || "", profile: w.profile || "" } : {}) })),
      sections,
      keywords: kwUpper(unitKws.filter(k => !isFac(k)).map(k => k.keyword)),
      factionKeywords: kwUpper(unitKws.filter(isFac).map(k => k.keyword)),
      // label: the converter's clean "1 model – 255 pts (3rd+ unit)"; models/points stay numbers because list building does sums with them.
      // tier is the wording the page puts over the row ("YOUR UNIT COSTS"). Both are empty in an older workbook, and the app then builds the line itself.
      points: (modelsCost.get(id) || []).map(p => ({ models: num(p.description) || 1, points: num(p.cost) || 0, ...(p.label ? { label: p.label } : {}), ...(p.tier ? { tier: p.tier } : {}) })),
      legends: yes(d.legends), forgeWorld: yes(d.forge_world),
      // base_size is free text (40mm, "Use model", "60mm flying base", a per-model list), shown as it is written.
      baseSizes: (models.get(id) || []).filter(m => m.base_size).map(m => ({ model: startCase(m.name || ""), size: m.base_size })),
      stratagems: [],
      abilities: own.map(a => ({ name: a.name, text: a.text, rich: "", wargear: false })),
      coreAbilities: coreNames, armyRuleNames: armyNames,
      leader: ledNames.length ? [{ heading: "Led By", intro: "This unit can be led by the following units:", units: ledNames.map(titleCase) }] : [],
      modelKeywords, conditionalKeywords, detachmentAbilities: [], enhancementOptions: [], unsorted: [],
    };
  });

  const detRules = byKey(sheet("Detachment_abilities"), "detachment_id");
  // The sheet can be called "Enhancements & Upgrades" or plain "Enhancements"; use whichever one the workbook has.
  const enhSheet = sheet("Enhancements & Upgrades").length ? sheet("Enhancements & Upgrades") : sheet("Enhancements & Upgrades");
  const enhRows = byKey(enhSheet, "detachment_id");
  const stratRows = byKey(sheet("Stratagems"), "detachment_id");
  const fl = r => (r.legend || "").trim() ? { flavour: r.legend.trim() } : {};
  // Flavour_text (1.13.6): the lore printed on the page, in page order. scope Faction is the paragraph under the faction's heading, scope Detachment
  // belongs to the detachment named by detachment_id; kind is Introduction or Tagline. The italic column says Yes on every row, and lore is always
  // shown in italics, so it is not looked at again here. An older workbook has no such sheet and gets no lore.
  const loreRows = sheet("Flavour_text").filter(r => r.text).sort((a, b) => (+a.order || 0) - (+b.order || 0));
  const loreOf = r => ({ kind: r.kind || "Introduction", text: r.text });
  const factionLore = loreRows.filter(r => /^faction$/i.test(r.scope)).map(loreOf);
  const loreByDet = byKey(loreRows.filter(r => /^detachment$/i.test(r.scope)), "detachment_id");
  const detachments = sheet("Detachments").filter(d => d.name).map(d => ({
    ...((loreByDet.get(d.id) || []).length ? { lore: loreByDet.get(d.id).map(loreOf) } : {}),
    name: tidyApostrophes(d.name), dp: `${(d.dp || "1").replace(/\s+/g, "")}DP`,
    unique: "", description: "", ...(d.errata ? { errata: d.errata } : {}),
    rules: (detRules.get(d.id) || []).map(r => ({ name: r.name || "", text: r.description || "", rich: "", ...fl(r) })),
        force_disposition: (detRules.get(d.id) || []).map(r => r.force_disposition).find(Boolean) || "",
    enhancements: (enhRows.get(d.id) || []).map(e => ({ name: e.name || "", points: num(e.cost), type: e.type || "", text: e.description || "", rich: "", ...(e.errata ? { errata: e.errata } : {}), ...fl(e) })),
    stratagems: (stratRows.get(d.id) || []).map(s => ({ name: s.name || "", cp: String(s.cp_cost || ""), category: "", ...(s.type ? { type: s.type } : {}), text: s.description || "", rich: "", ...fl(s) })),
    fromExcel: true,
  }));
  // Ka'tah-style boxes ("[Name] Ability") are filed under the army rule they belong to as soon as they are read.
  // An army rule that isn't one card (Death Guard's Nurgle's Gift) has its sub-sections in the Abilities_sections sheet, one row
  // each in page order: level 2 is a heading of the rule, level 3 a named item inside it. Their text is rich text and may hold
  // "[image: images/x.avif]" lines. Linked to the rule by its id.
  const abSections = byKey(sheet("Abilities_sections"), "ability_id");
  const sectionsOf = a => (abSections.get(String(a.id ?? "").trim()) || []).filter(x => x.heading || x.description)
    .sort((x, y) => (+x.line || 0) - (+y.line || 0))
    .map(x => ({ heading: x.heading || "", level: +x.level === 3 ? 3 : 2, text: x.description || "", ...fl(x) }));
  const armyRules = groupArmyRules(sheet("Abilities").filter(a => a.name).map(a => {
    const sections = sectionsOf(a);
    return { name: a.name, special: false, text: a.description || "", rich: "", ...(a.legend ? { flavour: a.legend } : {}), ...(a.errata ? { errata: a.errata } : {}), ...(sections.length ? { sections } : {}) };
  }));
  // A faction's Crusade Rules (Boons of Nurgle, Crusade Relics ...) come from the Crusade_rules sheet in page order: a "Chapter" row
  // starts a chapter, each "Sub-heading" row after it is one of its headings, and a "Continued" row carries on the text of the row
  // before it (a text too long for one cell). The chapter that only lists the others (the one named "Crusade Rules") is left out:
  // the left list is that list. Each chapter has the same shape as an army rule with sections, so the page shows it the same way.
  const crusade = [];
  for (const r of sheet("Crusade_rules").filter(x => x.heading || x.description).sort((x, y) => (+x.line || 0) - (+y.line || 0))) {
    const level = String(r.level || "").trim().toLowerCase(), text = r.description || "", last = crusade[crusade.length - 1];
    if (level === "chapter" || !last) crusade.push({ name: r.heading || r.chapter || "", text, sections: [], chapter: r.chapter || "" });
    else if (level === "continued") { const tail = last.sections[last.sections.length - 1] || last; tail.text = `${tail.text}\n${text}`; }
    else last.sections.push({ heading: r.heading || "", level: 2, text });
  }
  // The chapter named "Crusade Rules" is the section's introduction (what the rules are, then a list of the chapters below with a line about
  // each). It used to be dropped on the grounds that the left list is that list, but its text is more than the names, so it is kept as the
  // first box, called "Introduction" because the group above it already says "Crusade Rules".
  const crusadeRules = crusade.map(c => String(c.name).trim().toLowerCase() === "crusade rules" ? { ...c, name: "Introduction" } : c).filter(c => c.name || c.text || c.sections.length);
  // A Combat Patrol is one ready-made force, not an army: no Detachments sheet, but its own rules, Enhancements, Stratagems,
  // Primary Mission and the list of units it is made of. They are kept together so the faction page can show the force
  // as it is printed (see factions.js) instead of as a detachment to choose.
  const patrol = sheet("Detachments").some(d => d.name) ? null : readPatrol(sheet, fl, num, factionLore);
  const faction = dsRows.find(d => d.faction)?.faction || sheet("Detachments").find(d => d.faction)?.faction
    || sheet("Abilities").find(a => a.faction)?.faction || "";
  // The FAQ_Errata sheet: the faction's rules questions and their answers. Wahapedia lists some twice (once with straight and once with curly
  // apostrophes), so a question already seen is skipped.
  const faqSeen = new Set(), faq = [];
  for (const r of sheet("FAQ_Errata")) {
    const q = (r.question_details || "").trim(), a = (r.answer_details || "").trim(), key = q.replace(/[’']/g, "'").toLowerCase();
    if (!q && !a || faqSeen.has(key)) continue;
    faqSeen.add(key); faq.push({ q, a });
  }
  return { datasheets, detachments, armyRules, faction, theme: null, ...(factionLore.length ? { lore: factionLore } : {}), ...(crusadeRules.length ? { crusade: crusadeRules } : {}), ...(faq.length ? { faq } : {}), ...(patrol ? { patrol } : {}) };
}

/** The parts of a Combat Patrol workbook (null for any other workbook): Primary Mission cards (one row per scoring block,
 *  each way to score as "text :: 2VP"), the units the force is made of, its Detachment Rule(s), Enhancements and Stratagems. */
function readPatrol(sheet, fl, num, lore = []) {
  const missionRows = sheet("Primary_missions").filter(r => r.name), unitRows = sheet("Patrol_units").filter(r => r.unit);
  const rules = sheet("Detachment_abilities").filter(r => r.name), enh = sheet("Enhancements & Upgrades").filter(r => r.name), strat = sheet("Stratagems").filter(r => r.name);
  if (!missionRows.length && !unitRows.length && !rules.length && !enh.length && !strat.length) return null;
  const missions = [];
  for (const r of missionRows) {
    let m = missions.find(x => x.name === r.name);
    if (!m) missions.push(m = { name: r.name, type: r.type || "", flavour: r.legend || "", blocks: [] });
    m.blocks.push({ round: r.round || "", when: r.when || "", scoring: String(r.scoring || "").split("\n").filter(Boolean).map(line => {
      const i = line.lastIndexOf(" :: "); return i < 0 ? { text: line, vp: "" } : { text: line.slice(0, i), vp: line.slice(i + 4) }; }) });
  }
  // Patrol_info (1.13.4): the patrol's DP and its Force Disposition, one row. Shown as information only, nothing in the app selects or counts by it.
  const info = sheet("Patrol_info")[0] || null;
  return {
    missions,
    ...(info ? { dp: info.dp || "", forceDisposition: info.force_disposition || "" } : {}),
    ...(lore.length ? { lore } : {}),
    units: unitRows.map(r => ({ name: r.unit, count: +r.count || 1, models: +r.models || 0 })),
    rules: rules.map(r => ({ name: r.name, text: r.description || "", rich: "", ...(r.force_disposition ? { forceDisposition: r.force_disposition } : {}), ...fl(r) })),
    enhancements: enh.map(e => ({ name: e.name, points: num(e.cost), type: e.type || "", text: e.description || "", rich: "", ...fl(e) })),
    stratagems: strat.map(s => ({ name: s.name, cp: String(s.cp_cost || ""), category: "", ...(s.type ? { type: s.type } : {}), text: s.description || "", rich: "", ...fl(s) })),
  };
}

/** A core rules workbook made by the converter's core_rules layout: one sheet per chapter (the sheet's name is the
 *  chapter), one row per heading or FAQ/Errata box, with the columns Section, Subchapter, Heading, Level and Text.
 *  The Rules Appendix, when it was converted too, is one more sheet of numbered entries ("01.02.01") that the rules link to.
 *  A row whose Level is "Subchapter" starts a part: the rows after it belong to that part. Returns { sections } in the shape the Core Rules view and search read. */
function coreRulesFromWorkbook(book) {
  const sheet = sheetReader(book);
  const sections = [];
  // A sheet holding nothing but a "Section" row is a title for the chapter sheets after it (Crucible of Champions' "Reference"
  // holds one sheet per faction): the reader lists those chapters under a box of that name, as the Core Rules' sections are.
  const partOf = {}, titles = [];
  let section = "";
  const names = Object.keys(book), appendix = names.filter(n => /appendix/i.test(n));
  for (const sheetName of names.filter(n => !appendix.includes(n))) {
    let part = "";
    const rows = sheet(sheetName);
    if (rows.length && rows.every(r => r.level === "Section")) { section = rows[0].heading || sheetName; titles.push(sheetName); }
    else if (section) partOf[sheetName] = section;
    // Excel cuts a sheet's name at 31 characters, so a long chapter name ("Monsters And Those Who Hunt Them") reads
    // short in the sheet's tab; the chapter's own heading row has the whole name.
    const full = rows.find(r => r.level === "Chapter")?.heading || "";
    const chapter = sheetName.length >= 31 && full.length > sheetName.length && full.startsWith(sheetName.slice(0, 25)) ? full : sheetName;
    for (const r of rows) {
      if (r.level === "Subchapter") part = r.heading;   // its own text (and pictures) still belong to it
      const box = r.level === "FAQ" || r.level === "Errata" || r.level === "FAQ/Errata";
      sections.push({ chapter, num: r.section || "", title: box ? `${r.heading} (${r.level})` : r.heading, part, text: r.text || "" });
    }
  }
  // The Rules Appendix is one sheet, but it is read chapter by chapter like the rules it adds to: an entry's number
  // ("13.09.01") says which chapter that is. It always comes last, whichever page the converter was given first.
  const chapterOf = new Map(names.map(n => [/^\d\d/.exec(n)?.[0], n]));
  const extra = appendix.flatMap(sheet).map(r => {
    const num = r.section || "", box = r.level === "FAQ" || r.level === "Errata" || r.level === "FAQ/Errata";
    // the closing updates have headings but no numbers, so they make a chapter of their own
    const home = num ? chapterOf.get(num.slice(0, 2)) || num.slice(0, 2) : "Universal Rules Updates";
    return { chapter: `${home} (Appendix)`, num, title: box ? `${r.heading} (${r.level})` : r.heading, part: "", text: r.text || "" };
  });
  extra.sort((a, b) => (a.num.slice(0, 2) || "99").localeCompare(b.num.slice(0, 2) || "99"));   // stable: page order within a chapter
  sections.push(...extra);
  return { sections, partOf, partTitles: titles };
}

/** Rebuilds a mission pack - the shape js/mission-viewer.js and the Battle tracker read (battle sequence, VP limits,
 *  Force Dispositions, Primary and Secondary Missions, Deployments, Twists, FAQ) - from a Mission Pack workbook
 *  made by the converter's Mission Packs layout (mission_packs.py). The workbook keeps one row per rule, action
 *  and scoring line on sheets of their own; they are joined back to their mission here by its kind and name.
 *  `image` turns a picture's path in the workbook ("images/deployment-tipping-point.avif") into an address the
 *  browser can load, since the pictures sit beside the workbook in the Game Pack, not inside it. */
function missionPackFromWorkbook(book, image = p => p) {
  const sheet = sheetReader(book);
  const yes = v => /^(yes|true|1)$/i.test(String(v || "").trim());
  const pic = v => (v ? image(v) : "");
  const info = Object.fromEntries(sheet("Info").map(r => [(r.field || "").toLowerCase(), r.value || ""]));
  const sequence = sheet("Sequence").map(r => ({ n: +r.step || 0, title: r.title || "", text: r.text || "" }));
  // Warhammer Doubles / Teams / Event Companion carry the mission decks but no battle sequence of their own (their pages don't lay
  // one out the way the Mission Deck's does), so a pack needs only one of the two; a workbook with neither is empty.
  if (!sequence.length && !sheet("Primary Missions").length) throw new Error("this Excel file has no missions in it (its Sequence and Primary Missions sheets are empty). Convert the mission deck page with the HTML2Excel converter's Mission Packs layout first.");
  const limits = sheet("Limits").map(r => ({ source: r.source || "", max: r["maximum vp"] || "", perRound: r["per battle round"] || "", note: r.note || "" }));
  const pairings = sheet("Pairings");
  const dispositions = sheet("Dispositions").map(r => ({
    name: r["force disposition"] || "", flavour: r.flavour || "", icon: pic(r.icon),
    missions: pairings.filter(x => x.player === r["force disposition"]).map(x => ({ vs: x.opponent, mission: x["primary mission"] })),
  }));
  const by = (name) => { const m = new Map(); for (const r of sheet(name)) { const k = `${r.kind}|${r.mission}`; (m.get(k) || m.set(k, []).get(k)).push(r); } return m; };
  const rules = by("Mission Rules"), actions = by("Mission Actions"), scoring = by("Mission Scoring");
  const card = (r, kind) => {
    const k = `${kind}|${r.mission}`;
    const blocks = [];
    for (const row of scoring.get(k) || []) {
      let b = blocks.find(x => x.id === row.block);
      if (!b) blocks.push(b = { id: row.block, round: row.round || "", when: row.when || "", rows: [] });
      const split = row["fixed vp"] || row["tactical vp"];
      b.rows.push({ text: row.text || "", vp: split ? { Fixed: row["fixed vp"], Tactical: row["tactical vp"] } : row.vp || "",
        plus: yes(row.plus), alt: yes(row.or), cumulative: yes(row.cumulative), cap: row.cap || "" });
    }
    return {
      name: r.mission, player: r.player || "", opponent: r.opponent || "", flavour: r.flavour || "", whenDrawn: r["when drawn"] || "",
      deck: r.deck || "", fixed: yes(r.fixed), note: r["designer's note"] || "",
      rules: (rules.get(k) || []).map(x => ({ label: x.label || "", text: x.text || "" })),
      actions: (actions.get(k) || []).map(x => ({ type: x.type || "Objective Action", name: x.action || "", starts: x.starts || "", units: x.units || "", useLimit: x["use limit"] || "",
        completes: x.completes || "", effect: x.effect || "", restrictions: x.restrictions || "" })),
      scoring: blocks.map(({ id, ...b }) => b),
    };
  };
  const rolls = new Map();
  for (const r of sheet("Twist Table")) (rolls.get(r.twist) || rolls.set(r.twist, []).get(r.twist)).push({ roll: r.roll || "", result: r.result || "" });
  return {
    name: info.title || "", title: info.title || "", edition: info.edition || "", intro: info.intro || "", sequence, limits, dispositions,
    primaries: sheet("Primary Missions").map(r => card(r, "Primary")),
    secondaries: sheet("Secondary Missions").map(r => card(r, "Secondary")),
    deployments: sheet("Deployments").map(r => ({ name: r.deployment || "", image: pic(r.map) })),
    layouts: sheet("Layouts").map(r => ({ number: +r.number || 0, disposition: r.disposition || "", other: r["disposition (other)"] || "", layout: r.layout || "", image: pic(r.image) })),
    key: sheet("Key").map(r => ({ name: r.name || "", description: r.description || "", image: pic(r.image) })),
    twists: sheet("Twists").map(r => ({ name: r.twist || "", flavour: r.flavour || "", text: r.text || "", note: r["designer's note"] || "", table: rolls.get(r.twist) || [] })),
    faq: sheet("FAQ").map(r => ({ about: r.about || "", q: r.question || "", a: r.answer || "" })),
    // Chapters (1.13.6): the prose of a Doubles / Teams / Event Companion pack, in the order printed. Level is Chapter (starts one) or Section
    // (a heading inside the chapter above it). Text keeps the converter's marks: *italic* lore, "• " bullets, and " | " table lines (see splitPipeTables).
    chapters: sheet("Chapters").filter(r => r.heading || r.text).sort((a, b) => (+a.order || 0) - (+b.order || 0))
      .map(r => ({ chapter: r.chapter || r.heading || "", heading: r.heading || r.chapter || "", level: /^section$/i.test(r.level) ? "Section" : "Chapter", text: r.text || "" })),
  };
}

/** Which edition of the faction reader (structuredFromWorkbook) parsed a stored document. A Game Pack download keeps only what the reader made
 *  of the workbook, not the workbook, so when the reader learns a new sheet (the Crusade intro, errata, FAQs) a document stored by an
 *  older one lacks it until it is downloaded again. Raise this number whenever the reader gains something; bundleStatus (packs.js) then
 *  counts those documents as out of date and the pack's Update button fetches them afresh. */
const FACTION_READER = 4;

export { FACTION_READER, readXlsx, structuredFromWorkbook, coreRulesFromWorkbook, missionPackFromWorkbook };
