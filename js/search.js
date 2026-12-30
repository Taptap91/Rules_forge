/* RulesForge · search.js
 * Faction tag matching, shared across the app (datasheets, army lists, library, the faction picker).
 */
import { normName } from "./text.js?v=10.03";

function factionMatches(tag, wanted) {
  const a = normName(tag || ""), b = normName(wanted || "");
  // "Chaos Space Marines" contains "Space Marines" but is a different faction: without this, adding one replaced the other.
  if (a.startsWith("chaos ") !== b.startsWith("chaos ") && (a.includes(b) || b.includes(a))) return false;
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
}

export { factionMatches };
