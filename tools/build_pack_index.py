#!/usr/bin/env python3
"""Rebuild packs/index.json from the files in the packs/ folders.

Every folder directly under packs/ is a game pack (a bundle). Every .xlsx inside it, at any depth, is one of
its components. The folder a workbook sits in sets its kind:

    factions/    -> kind "faction"   (the faction is read from the workbook's own Datasheets sheet)
    core-rules/  -> core-rules/core-rules/ is kind "core" (the Core Rules, its images/ folder beside the workbook); any
                    other folder in it (core-rules/crusade-rules/) is a "companion", listed beside the Core Rules box.
                    The older core_rules/ still counts as kind "core".
    updates/     -> kind "updates"
    chapter-approved/, the-maelstrom/, crusade-mission-packs/ -> kind "missions"  (Mission Pack workbooks, or "companion" for a rules-style workbook, each in a
                         folder of its own with its images/ folder beside it). The folder's name, as a title, is the
                         section the Game Pack lists it under: "Chapter Approved", "The Maelstrom", "Crusade Mission
                         Packs". The older mission_packs/ still counts, as Chapter Approved.
    combat-patrol/ -> the Combat Patrol rules, by the folder inside it: combat-patrol-core-rules/ is a "companion" filed with the
                    Core Rules (beside its box, as the Crusade rules are), combat-patrol-missions/ a "companion" in a "Combat
                    Patrol" group, and combat-patrols/ holds one "faction" workbook per patrol, filed under "Combat Patrols"
                    and given its parent faction's colours and symbol (see PATROL_PARENTS)
    any other    -> kind "collection", filed under a section named after that folder

Each component's version is a short hash of its file, so changing a workbook is all it takes for the app to
pick it up - nothing is bumped by hand. Its size is taken from the file.

A pack folder's game.json, if it has one, is copied into its entry as "profile".

Anything typed into index.json by hand is kept: a component's title, faction, description and section, a
bundle's title, game and editionTag, and the order of entries. Entries whose file no longer exists are
dropped, and new files get sensible defaults. Run with no arguments from anywhere in the repository:

    python tools/build_pack_index.py
"""
import hashlib
import json
import re
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
INDEX = PACKS / "index.json"

KIND_BY_FOLDER = {"factions": "faction", "core-rules": "core", "core_rules": "core", "updates": "updates", "mission_packs": "missions",
                  "chapter-approved": "missions", "the-maelstrom": "missions", "crusade-mission-packs": "missions"}
# The faction each Combat Patrol belongs to (by workbook name). A patrol is its own faction in the app - its own rules and
# datasheets under its own name, so it never replaces the codex it is drawn from - and takes that parent's colours and symbol.
PATROL_PARENTS = {
    "vow-sworn-of-vedrenn": "Black Templars", "sanguinary-spearhead": "Blood Angels", "the-vengeful-brethren": "Dark Angels",
    "assault-force": "Space Marines", "askars-wolfpack": "Space Wolves", "sanctuary-guardians": "Adepta Sororitas",
    "aquilan-talon": "Adeptus Custodes", "aquilan-wing": "Adeptus Custodes", "tristraens-gilded-blades": "Adeptus Custodes",
    "purge-corps-deltic-9": "Adeptus Mechanicus", "draydens-lance": "Astra Militarum", "crowes-sanctifiers": "Grey Knights",
    "inquisitors-hand": "Imperial Agents", "zarkans-daemonkin": "Chaos Space Marines", "maggot-lords": "Death Guard",
    "callous-blades": "Emperor's Children", "prism-of-zadophon": "Thousand Sons", "frenzied-reavers": "World Eaters",
    "kygharils-protectors": "Aeldari", "coven-of-agonies": "Drukhari", "claw-of-ascension": "Genestealer Cults",
    "bane-slayers-bulwark": "Leagues of Votann", "amonhotekhs-guard": "Necrons", "ardmob": "Orks",
    "sudden-dawn-cadre": "T'au Empire", "assault-brood": "Tyranids", "the-vardenghast-swarm": "Tyranids",
}
PATROL_SECTION, PATROL_MISSIONS_SECTION = "Combat Patrols", "Combat Patrol"
README = ("The Game Packs catalog. Generated from the files in the packs/ folders by tools/build_pack_index.py "
          "(run automatically by .github/workflows/update-pack-index.yml when a pack file changes). Titles, "
          "factions, descriptions and sections can be edited here by hand and are kept on the next run.")


def title_from_slug(slug: str) -> str:
    return " ".join(word.capitalize() for word in re.split(r"[-_\s]+", slug) if word)


def faction_in_workbook(path: Path) -> str:
    """The faction named on a workbook's Datasheets sheet (or its Abilities/Detachments sheet), or ""."""
    try:
        book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception:
        return ""
    try:
        for sheet in ("Datasheets", "Detachments", "Abilities"):
            if sheet not in book.sheetnames:
                continue
            rows = book[sheet].iter_rows(values_only=True)
            header = [str(h or "").strip().lower() for h in next(rows, ())]
            if "faction" not in header:
                continue
            col = header.index("faction")
            for row in rows:
                if row and col < len(row) and row[col]:
                    return str(row[col]).strip()
    finally:
        book.close()
    return ""


def file_version(path: Path, placement: str = "") -> str:
    """A short hash of the workbook and of where the catalog files it (its path and section). Where it is filed is stored
    with the installed copy, so moving a file or changing its section has to look like a new version too, or a Game Pack
    update would skip it and leave the old placement showing."""
    return hashlib.sha256(path.read_bytes() + placement.encode("utf-8")).hexdigest()[:12]


def scan_bundle(bundle_dir: Path) -> list[Path]:
    return sorted(p for p in bundle_dir.rglob("*.xlsx") if not p.name.startswith("~$"))


def is_mission_workbook(path: Path) -> bool:
    """True for a Mission Pack workbook (cards and a battle sequence: it has a Primary Missions or Sequence sheet),
    False for a page of rules text laid out by headings (Dominatus, the Crusade rules, the Crucible of Champions)."""
    try:
        book = openpyxl.load_workbook(path, read_only=True)
    except Exception:
        return True
    try:
        return bool({"Primary Missions", "Sequence"} & set(book.sheetnames))
    finally:
        book.close()


def kind_for(path: Path, bundle_dir: Path) -> str:
    """The kind a workbook has, from the folder it sits in (always, so a moved file is never left with an old kind).
    The Mission Pack folders (chapter-approved/ and the like) hold both Mission Packs and rules-style documents, which
    the app reads the way it reads an Event Companion ("companion"), so those are told apart by their sheets."""
    folders = path.relative_to(bundle_dir).parts[:-1]
    if folders and folders[0].lower() == "combat-patrol":
        return "faction" if len(folders) > 1 and folders[1].lower() == "combat-patrols" else "companion"
    kind = KIND_BY_FOLDER.get(folders[0].lower() if folders else "", "collection")
    if kind == "missions" and not is_mission_workbook(path):
        return "companion"
    # core-rules/ holds the Core Rules in its own core-rules/ folder, and the Crusade rules (a companion to them) in
    # a folder beside it; only the first is "the" Core Rules, which the app keeps one of.
    if kind == "core" and folders and folders[0].lower() == "core-rules" and (len(folders) < 2 or folders[1].lower() != "core-rules"):
        return "companion"
    return kind


def mission_section(folders) -> str:
    """The section a Mission Pack workbook is listed under: its folder's name as a title (the old mission_packs/
    folder was where the Mission Deck lived, so it reads as Chapter Approved)."""
    name = folders[0] if folders else ""
    if name.lower() == "combat-patrol":      # the Core Rules for it sit with the Core Rules, its missions in a group of their own
        return "Core Rules" if len(folders) > 1 and folders[1].lower() == "combat-patrol-core-rules" else PATROL_MISSIONS_SECTION
    return "Chapter Approved" if name.lower() in ("", "mission_packs") else title_from_slug(name)


def faction_info(path: Path) -> tuple[str, str]:
    """A Combat Patrol's name and group (Imperium, Chaos or Xenos) from its Faction_info sheet."""
    try:
        book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception:
        return "", ""
    try:
        if "Faction_info" not in book.sheetnames:
            return "", ""
        rows = list(book["Faction_info"].iter_rows(values_only=True))
        return (str(rows[1][0] or "").strip(), str(rows[1][1] or "").strip()) if len(rows) > 1 else ("", "")
    finally:
        book.close()


def is_patrol(path: Path, bundle_dir: Path) -> bool:
    folders = path.relative_to(bundle_dir).parts[:-1]
    return len(folders) > 1 and folders[0].lower() == "combat-patrol" and folders[1].lower() == "combat-patrols"


def default_component(rel: str, path: Path, bundle_dir: Path) -> dict:
    """A new component's defaults, from the folder it sits in and its own workbook."""
    folders = path.relative_to(bundle_dir).parts[:-1]
    kind = kind_for(path, bundle_dir)
    item = {"kind": kind}
    if is_patrol(path, bundle_dir):
        name, group = faction_info(path)
        name = name or title_from_slug(path.stem)
        item.update({"title": name, "faction": name, "section": PATROL_SECTION})
        if group:
            item["group"] = group
        if path.stem in PATROL_PARENTS:
            item["parent"] = PATROL_PARENTS[path.stem]
    elif kind == "faction":
        faction = faction_in_workbook(path) or title_from_slug(path.stem)
        item.update({"title": f"{faction} Codex", "faction": faction})
    elif kind == "core":
        item["title"] = "Core Rules"
    else:
        item["title"] = title_from_slug(path.stem)
        if kind == "collection":
            item["section"] = title_from_slug(folders[0]) if folders else ""
        elif kind in ("missions", "companion"):
            item["section"] = mission_section(folders)      # core-rules/ reads "Core Rules": the Crusade rules sit beside the Core Rules box
    item.update({"version": "", "description": "", "file": rel, "sizeKB": 0})
    return item


def build() -> dict:
    old = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else {}
    old_bundles = {b.get("id"): b for b in old.get("packs", [])}
    old_components = {c.get("file"): c for b in old.get("packs", []) for c in b.get("components", [])}

    bundles = []
    for bundle_dir in sorted(p for p in PACKS.iterdir() if p.is_dir() and not p.name.startswith(".")):
        bundle_id = bundle_dir.name
        bundle = dict(old_bundles.get(bundle_id, {}))
        bundle.setdefault("id", bundle_id)
        bundle.setdefault("title", title_from_slug(bundle_id))
        bundle.setdefault("game", "")
        bundle.setdefault("editionTag", "")

        # Files already in index.json keep their place; new files follow them, in file-name order.
        found = {path.relative_to(PACKS).as_posix(): path for path in scan_bundle(bundle_dir)}
        known = [c["file"] for b in old.get("packs", []) if b.get("id") == bundle_id
                 for c in b.get("components", []) if c.get("file") in found]
        order = known + sorted(rel for rel in found if rel not in known)
        components = []
        for rel in order:
            path = found[rel]
            item = dict(old_components.get(rel) or default_component(rel, path, bundle_dir))
            item["file"] = rel
            item["kind"] = kind_for(path, bundle_dir)
            if is_patrol(path, bundle_dir):     # always these: an entry made before patrols had their own kind is brought in line
                for key, value in default_component(rel, path, bundle_dir).items():
                    if key in ("faction", "section", "group", "parent") or (key == "title" and item.get("title", "").endswith(" Codex")):
                        item[key] = value
            elif item["kind"] == "companion" and (folders := path.relative_to(bundle_dir).parts[:-1]) and folders[0].lower() == "combat-patrol":
                item["section"] = mission_section(folders)
            if item["kind"] in ("missions", "companion") and not item.get("section"):    # listed by folder (see default_component)
                item["section"] = default_component(rel, path, bundle_dir).get("section", "")
            item["version"] = file_version(path, "" if item["kind"] == "faction" else f"{rel}|{item.get('section') or ''}")
            item["sizeKB"] = max(1, round(path.stat().st_size / 1024))
            components.append(item)
        if components:
            # The pack's own game.json says which steps the app's screens have for this game (see js/games.js).
            # It's re-read every time, so removing the file removes the profile from the catalog too.
            profile = bundle_dir / "game.json"
            if profile.exists():
                bundle["profile"] = json.loads(profile.read_text(encoding="utf-8"))
            else:
                bundle.pop("profile", None)
            bundle["components"] = components
            bundles.append(bundle)
    return {"_readme": README, "packs": bundles}


def main() -> None:
    index = build()
    text = json.dumps(index, indent=2, ensure_ascii=False) + "\n"
    old_text = INDEX.read_text(encoding="utf-8") if INDEX.exists() else ""
    if text == old_text:
        print("index.json is up to date")
        return
    INDEX.write_text(text, encoding="utf-8")
    count = sum(len(b["components"]) for b in index["packs"])
    print(f"index.json rebuilt: {len(index['packs'])} pack(s), {count} component(s)")


if __name__ == "__main__":
    main()
