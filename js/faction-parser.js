/* RulesForge · faction-parser.js
 * Small text-tidying helpers shared by the Excel faction reader (excel.js) and the List Builder (main.js). Faction
 * packs are read from Wahapedia-shaped workbooks now (see excel.js); this file used to also parse faction PDFs
 * directly, but that reader was retired along with the rest of the PDF-conversion pipeline.
 */
import { normName, stripRich, titleCase } from "./text.js?v=10.00";

/** Apostrophes in names: no space either side, and the letters after it stay lower case ("EMPEROR ’ S" → "Emperor’s").
 *  A one-letter start keeps its capital, as in N’Kari. */
const tidyApostrophes = name => String(name).replace(/(\w\w)\s*([’'])\s*([A-Za-z]+)/g, (m, a, q, b) => a + q + b.toLowerCase());

/** Rules headed "[Name] Ability" (Conservai: "KA’TAH ABILITY") belong to the earlier army rule whose name has that
 *  name in it (Martial Ka’tah). They're kept as parts of it, so the army rules list stays short. Safe to run again. */
function groupArmyRules(rules) {
  const out = (rules || []).map(r => ({ ...r }));
  out.forEach((r, i) => {
    if (r.partOf || r.special) return;
    const first = stripRich(r.text || "").split("\n")[0].trim();
    const m = first.match(/^(.{2,40}?)\s+abilit(?:y|ies)$/i);
    if (!m) return;
    const want = " " + normName(m[1]) + " ";
    const parent = out.slice(0, i).reverse().find(p => !p.partOf && !p.special && (" " + normName(p.name) + " ").includes(want));
    if (!parent) return;
    r.partOf = parent.name;
    r.kind = titleCase(first.toUpperCase());
    r.text = (r.text || "").split("\n").slice(1).join("\n").trim();
    if (r.rich) {
      const [f, ...rest] = r.rich.split("\n");
      r.rich = ((f.match(/\*\*/g) || []).length % 2 ? "**" : "") + rest.join("\n");
    }
  });
  return out;
}

export { tidyApostrophes, groupArmyRules };
