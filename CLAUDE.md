# RulesForge

A static, no-build Progressive Web App for Warhammer-adjacent tabletop rules, army list building,
and battle tracking. Plain HTML/CSS/JS ES modules — no bundler, no framework, no build step.
Edits to `.js`/`.css`/`.html` take effect immediately on page reload.

## Layout

- `index.html` — the single page; every view is a `<section class="view" id="view-*">` toggled
  via `.hidden`.
- `js/` — the app itself.
  - `core.js` — shared kernel: `$`/`$$` (query selectors), `esc`, `state` (the single in-memory
    store), `DB` (IndexedDB wrapper), `toast`, `openSheet`/`confirmSheet`, `openPopMenu`/
    `closePopMenu`, `icon()`/`kebabIcon()`. Check here before adding a new helper elsewhere —
    duplication has crept in before (see "Known rough edges").
  - `main.js` — bootstraps the app and owns manual view routing (`showView()`); no router library.
  - `text.js` / `search.js` / `rules-doc.js` — text formatting, faction-name matching
    (`factionMatches`), and rules-document helpers.
  - `games.js` — per-game profiles. Each pack's `packs/<pack>/game.json` says which list and battle
    steps its game has; screens read that through this module rather than testing a game's name.
  - `library.js`, `packs.js`, `collections.js`, `factions.js`, `list-editor.js` — one file per
    major feature area (Library/Game Packs, Collections, Factions/Army, List Builder).
- `battle/` — the Battle Tracker, a semi-separate module that imports shared helpers from
  `js/core.js`.
- `packs/` — game-pack data (`.xlsx` workbooks) plus a generated `index.json` catalog.
- `tools/` — maintainer-only utilities, not part of the running app:
  - `build_pack_index.py` regenerates `packs/index.json` from the `.xlsx` files; run automatically
    by `.github/workflows/update-pack-index.yml` whenever `packs/` changes. Don't hand-edit
    `packs/index.json`.
  - `app-builder/` is a standalone local desktop tool (Python + HTML) for visually restyling the
    app; it writes `custom/custom.json`, which `js/custom.js` applies at runtime. It's optional
    and never invoked by the app or CI.

## Conventions

- Every import uses a `?v=9.10`-style cache-busting query string. When bumping the version, update
  it everywhere alongside `APP_VERSION` in `core.js` and the version shown in the UI together.
- `state` (from `core.js`) is the single source of in-memory truth; `DB` persists to IndexedDB.
  Don't introduce a second store.
- Reuse shared UI primitives (`icon()`, `kebabIcon()`, `openPopMenu`, `factionMatches`, etc.)
  instead of inlining another copy of a button/menu/icon — grep for existing patterns first.
- Source comments are long-form and explain *why* a thing is the way it is, not just what it does.
  Match that style when adding non-obvious code.
- No automated test suite and no build step. Verify changes by serving the repo root with a static
  file server (e.g. `python3 -m http.server`) and checking the browser console for errors; a
  headless browser (e.g. Playwright) is useful for scripted smoke checks across views.

## Before making changes

Confirm the working tree is clean/committed before anything risky — there's no CI test gate to
catch a regression, so an easy revert point matters.

## Known rough edges

- `js/packs.js`'s `downloadPack(..., only)` parameter and the `comp` branch in its click handler
  are currently unreachable (their one caller was removed) but were left in place rather than
  changing a shared function's signature. Worth revisiting.
- `js/search.js` is now just the single `factionMatches` function (its retrieval/indexing code was
  removed along with the old AI rules-chat feature) — could arguably be merged into `text.js` or
  renamed.
