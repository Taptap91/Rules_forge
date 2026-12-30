/* RulesForge · games.js
 * What differs from one tabletop game to the next. The app's screens (New List, New Battle, the tracker,
 * Pack Contents) are the same for every game; a Game Pack says which steps they have, what those steps are
 * called and what order they come in. It does that with a game.json in its packs/ folder, which
 * tools/build_pack_index.py copies into the catalog and packs.js stamps onto every document it installs
 * (doc.pack.profile). Nothing outside this module should test a game by its name.
 */
import { state } from "./core.js?v=10.06";
import { factionMatches } from "./search.js?v=10.06";

/** For a pack with no game.json: only what practically every tabletop game has, so nothing 40k-specific leaks in. */
const GENERIC = {
  teamLabel: "Faction / Team",
  packScreen: null,                              // "armies": Pack Contents shows a Rules and Missions side and an Armies side
  formats: [],                                   // e.g. ["Matched play", "Skirmish"]
  limit: { label: "Points", unit: "pts", sizes: [500, 1000, 2000] },   // null: the game has no list limit
  listOptions: null,                             // "detachments" is the only kind the app can read so far
  listRules: null,                               // "wh40k" turns on the Warhammer 40,000 legality checks
  battle: {
    steps: [["mode", "Game Size"], ["list", "Select List"], ["sync", "Sync with Opponent"], ["scenario", "Scenario Setup"],
      ["roles", "Player Roles"], ["hidden", "Hidden Choices"], ["deploy", "Deploy"]],
    scenario: null,                              // "missionPack": read from the pack's mission deck
    hidden: null,                                // "secondaries": the Tactical / Fixed choice
    firstTurnAt: "roles",
  },
  tracker: { rules: null, rounds: 5, phases: [["Turn", "TURN"]] },
};

/** Warhammer 40,000 as it was built into the app. Packs installed before game.json existed carry no profile
 *  (and the catalog a deployed copy reads may not have one yet), so this stands in for them; keep it in step
 *  with packs/warhammer-40k-11th-edition/game.json. */
const WH40K = {
  teamLabel: "Faction",
  packScreen: "armies",
  formats: ["Matched play"],
  limit: { label: "Points", unit: "pts", sizes: [1000, 2000] },
  listOptions: "detachments",
  listRules: "wh40k",
  battle: {
    steps: [["mode", "Game Size"], ["list", "Muster Armies"], ["sync", "Sync with Opponent"], ["scenario", "Mission & Battlefield"],
      ["roles", "Attacker and Defender"], ["hidden", "Secondaries"], ["deploy", "Deploy & Begin"]],
    scenario: "missionPack",
    hidden: "secondaries",
    firstTurnAt: "deploy",
  },
  tracker: { rules: "wh40k", rounds: 5, phases: [["Command", "CMD"], ["Movement", "MOVE"], ["Shooting", "SHO"], ["Charge", "CHG"], ["Fight", "FGT"], ["End", "END"]] },
};

const isWh40k = game => /warhammer\s*(40k|40,?000)/i.test(game || "") && !/kill\s*team/i.test(game || "");

/** A complete profile from whatever a pack supplies: anything it leaves out comes from the generic one. */
function fillProfile(p) {
  return { ...GENERIC, ...p, battle: { ...GENERIC.battle, ...(p.battle || {}) }, tracker: { ...GENERIC.tracker, ...(p.tracker || {}) } };
}
const gameOfDoc = d => d.pack?.game || d.pack?.bundleTitle || "Game";
function profileOfDoc(d) {
  if (d?.pack?.profile) return fillProfile(d.pack.profile);
  return fillProfile(!d?.pack || isWh40k(gameOfDoc(d)) ? WH40K : {});
}

/** Every downloaded Game Pack, in game then edition order: what the Select Game steps offer. */
function installedPacks() {
  const packs = new Map();
  for (const d of state.docs) {
    const id = d.pack?.bundleId;
    if (!id) continue;
    if (!packs.has(id)) packs.set(id, { bundleId: id, game: gameOfDoc(d), edition: d.pack.editionTag || d.pack.bundleTitle || id, factions: new Set(), profile: profileOfDoc(d) });
    // Only factions with datasheets can be built from.
    if (d.faction && d.structured?.datasheets) packs.get(id).factions.add(d.faction);
  }
  return [...packs.values()].map(p => ({ ...p, factions: [...p.factions].sort() }))
    .sort((a, b) => a.game.localeCompare(b.game) || a.edition.localeCompare(b.edition));
}
const installedGames = () => [...new Set(installedPacks().map(p => p.game))];
const packById = id => installedPacks().find(p => p.bundleId === id) || null;

/** The game a faction belongs to, for lists and battle records saved before they noted it themselves. */
const gameOfFaction = faction => {
  const d = state.docs.find(x => x.pack?.bundleId && x.structured?.datasheets && faction && factionMatches(x.faction, faction));
  return d ? gameOfDoc(d) : "";
};
const gameOfList = list => list?.game || packById(list?.bundleId)?.game || gameOfFaction(list?.faction);

/** The documents a list is built from: its own pack's copy of the faction, so two games that share a faction
 *  name don't mix their units. null when the list predates packs being recorded, or its pack has gone. */
function listDocs(list) {
  if (!list?.bundleId) return null;
  const docs = state.docs.filter(d => d.pack?.bundleId === list.bundleId && d.structured?.datasheets && factionMatches(d.faction, list.faction));
  return docs.length ? docs : null;
}

/** The profile a saved list plays by. Lists from before games were recorded could only be Warhammer 40,000. */
function profileOfList(list) {
  const pack = packById(list?.bundleId);
  if (pack) return pack.profile;
  const game = gameOfList(list);
  const same = installedPacks().find(p => p.game === game);
  return same ? same.profile : fillProfile(!game || isWh40k(game) ? WH40K : {});
}

/** Which Pack Contents layout a game uses. Packs installed before game.json had this setting carry a profile without it,
 *  so Warhammer 40,000 is recognised by the same stand-in profile the rest of this file uses. */
const packScreenOf = d => profileOfDoc(d).packScreen || (isWh40k(gameOfDoc(d)) ? "armies" : null);

export { packScreenOf, fillProfile, gameOfDoc, gameOfFaction, gameOfList, installedGames, installedPacks, listDocs, packById, profileOfDoc, profileOfList };
