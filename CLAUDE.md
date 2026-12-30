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

- Every import uses a `?v=10.06`-style cache-busting query string. When bumping the version, update
  it everywhere alongside `APP_VERSION` in `core.js` and the version shown in the UI together.
- `state` (from `core.js`) is the single source of in-memory truth; `DB` persists to IndexedDB.
  Don't introduce a second store.
- Reuse shared UI primitives (`icon()`, `kebabIcon()`, `openPopMenu`, `factionMatches`, etc.)
  instead of inlining another copy of a button/menu/icon — grep for existing patterns first.
- Text from a workbook can carry `**bold**`, `*italic*` and `{c:#rrggbb|colour}` marks. Multi-line fields go through `richHTML()`; a one-line field such as a flavour sentence goes through `richInline()` (both in `js/text.js`). Never `esc()` workbook text straight into the page, or the marks show as stray asterisks.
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

## Design standards

Follow these for every new screen, section or item, so it matches without follow-up tweaks. They
describe the app as it is. Older CSS has one-off values; don't copy those, and don't "tidy" existing
screens unless asked. Don't restyle anything as a side effect of adding something.

### Order of preference

1. **Reuse an existing component** (below) with its existing classes. Most additions need no CSS.
2. **Copy the closest existing screen's pattern**, including its wrapper and spacing.
3. **Only then write CSS**, using the tokens and scales here. Put it beside the related rules in
   `styles.css` (`battle/battle.css` for Battle), with a comment saying why. Don't use inline
   `style=""`, except to pass variables such as `style="--c1:…;--c2:…"` or `--n`/`--i`.

### Colour (dark theme only; use the variables in `:root`)

| Use | Token |
|---|---|
| App background, side columns | `--bg` |
| Main pane | `--window` |
| Sidebar, side rails | `--sidebar` |
| Cards, rows, dialogs | `--panel`; hover or selected surface `--panel-2` |
| Buttons, inputs, tracks | `--control`; hover `--control-hover` |
| Dividers and card edges | `--border`; inputs, buttons, emphasis `--border-strong` |
| Text | `--text`; secondary `--text-2`; faint `--text-3` |
| Actions, selection, focus | `--accent`; tinted fill `--accent-soft` |
| Legal or success / warning / error or delete | `--green` / `--orange` / `--red` |

Faction colours arrive as `--c1`, `--c2` and `--acc`. Use them only on faction-specific surfaces,
never for general buttons or text. The `.fp-text .rf-*` rulebook blocks have their own palettes;
those aren't a source for app UI.

### Typeface

- `var(--font)` (system stack) for all UI. `var(--mono)` only for codes and exported text.
- The Georgia serif is only for the large name in a faction or pack banner.
- No web fonts, icon fonts or CDN assets.
- Form controls and buttons inherit the font (`font: inherit` is set globally).

### Type scale

Base is `14px/1.45`. Use only these sizes in new CSS:

| Role | Size / weight |
|---|---|
| Tags, badges, small uppercase labels | 11px / 700 |
| Body, card names | 14px / 400, names 600 |
| Secondary text, meta, hints, field labels | 15px / 400 (labels 500), `--text-2`; hints `--text-3` |
| Card title in a list | 17px / 700 (`.lib-name`) |
| Screen title in the toolbar | 17px / 600 (`.toolbar h1`) |
| Dialog title | 16px / 600 |
| Back button at the top of a screen | 16px, line height 1.6 |
| App version number | 14px |
| Section heading inside a screen | 15px / 600, `--text-2` (`.group-title`) |
| Panel heading | 18px / 600 |
| Large figures (points, scores) | 20px or more / 700, `font-variant-numeric: tabular-nums` |

- Weights: 400, 500, 600, 700. 800 is only for the Battle tracker's scores and main buttons.
- **Secondary text is 15px on every screen**, phones and tablets included. That means meta lines,
  hints, descriptions, field labels, summaries and empty states in `--text-2` or `--text-3`. Don't
  add a smaller size in a media query. Controls, headings, tags and small uppercase labels aren't
  secondary text and keep their own sizes.
- Inputs must be 16px on touch devices (already global). Never set a smaller size on an input, or
  iOS zooms the page.

### Spacing

Use the steps **4, 6, 8, 10, 12, 14, 16, 18, 24px**.

| Where | Value |
|---|---|
| Icon or tag to its text; title to meta line | gap 2–8px |
| Field label to control | gap 6px |
| Between buttons, chips, cards in a list | gap 8–10px (`.lib-cards` is 10px) |
| Between blocks inside a card or dialog | gap 14px (`.stack`, `.sheet-body`) |
| Between sections on a screen | gap 18px (`.content`) |
| Card padding | 18px (`.card`) |
| Compact row or box padding | 10px 12px |
| List row padding | 11px 14px (`.list-row`) |
| Screen padding | `.scroll`: 22px desktop, 16px sides on phone, 24px on tablet |

- Space siblings with a parent's flex or grid `gap`, not margins on each child.
- Reset default margins on `h1`–`h4` and `p` (`margin: 0`) inside components.
- Reading-width screens sit in `.content` (max 760px, centred). Don't add another max-width.

### Shape, borders and depth

**Every corner is 8px: `border-radius: var(--radius)`.** Buttons, inputs, rows, boxes, cards,
dialogs, menus and tags all use it; for one-sided corners use it per corner
(`var(--radius) var(--radius) 0 0`). Don't type a pixel radius. The only exceptions are shapes:
`999px` for pills, switches and progress bars, and `50%` for circles.

- Surfaces are separated by a `1px solid var(--border)` edge, not shadows. Shadows are only for
  floating things: dialogs, menus, toasts, floating buttons.
- Selected: `border-color: var(--accent)` with `--accent-soft` or `--panel-2`.
  Invalid: `--red`. Disabled: opacity `.35`–`.45` and `cursor: not-allowed`.

### Non-faction Game Pack content

Anything in a 40k Game Pack that isn't a faction pack (Core Rules, updates, companions, collections, Mission Packs, and
whatever comes next) uses the Core Rules reader's frame and sizes: `toolbar rv-toolbar` on top, `fp-shell rv-shell` with
`fp-left rv-list` (section boxes `.rv-chbtn.section-title`, chapters 20px, subchapters 18px) and `fp-right rv-read`
(page title 28px with its underline, reading text 18px / 1.6, 24px 32px padding). Don't give a new kind of document its
own banner or its own sizes; build on `.rv-*` and take the rest from the Core Rules rules in `styles.css`.

### Components to reuse

| Need | Use |
|---|---|
| Screen header | `<header class="toolbar"><h1>Title</h1><div class="spacer"></div>…actions…</header>` |
| Scrolling body | `.scroll` > `.content` |
| Buttons | `.btn`; main action `.btn.primary` (one per screen or dialog); `.btn.plain` for links and Back; `.btn.danger` to delete; `.btn.large` for a page's submit button |
| Text field, dropdown | `.field` > `label` + `.input` / `.select`; help text `span.hint`; side by side in `.row` |
| Boxed form or notice | `.card`, plus `.stack` for spaced children |
| Simple rows | `.list` > `.list-row` > `.main` > `.title` + `.meta` |
| Large tappable cards | `.lib-cards` > `.lib-card` (`.lib-text` > `.lib-name` + `.lib-meta`); add `role="button" tabindex="0"` |
| Section heading | `.group-title` |
| Few exclusive choices | `.segmented` with `aria-pressed` |
| Tabs or filters | `.set-tabs` > `.set-tab.on`; the game filter is `gameFilterHTML()` |
| Dialog | `openSheet()` with `.sheet-head`, `.sheet-body`, `.sheet-foot`; Cancel first, main action last |
| Confirm a delete | `confirmSheet()`, never `confirm()` |
| Ask for one value | `askText()` |
| "More" menu | `kebabIcon()` in `.kebab-btn` + `openPopMenu()` |
| Short feedback | `toast()` |
| Empty state | `.empty`, saying what to do next |
| Icons | `icon(name)`; add new ones to `ICONS`: 24×24 viewBox, stroke 2, `currentColor`. No emoji |

Battle setup has its own set: `.bs-section`, `.bs-field`, `.bs-toggle`, `.bs-navrow`. Use those
there.

### Layout and breakpoints

Use these exact queries; don't invent new ones.

- **Compact (phones and tablets):** `@media (max-width: 1279px), (pointer: coarse) and (max-width: 1400px)`.
  The sidebar becomes a bottom bar.
- **Phone:** `@media (max-width: 760px)`. Columns collapse to one (`isPhone()` in JS matches).
- Inside a resizable column, prefer the existing container queries over screen width.
- In the compact layout, tappable controls are at least 44px high (48px in Battle).
- Only inner panes scroll, never the page. Keep fixed or bottom-anchored items clear of the bottom
  bar and `env(safe-area-inset-bottom)`.
- Long names must wrap or ellipsise: `min-width: 0` on the flex child.

### Motion and accessibility

- Transitions 0.15–0.3s ease, on opacity, transform or colour. Every new animation needs a
  `prefers-reduced-motion: reduce` override.
- Use real `<button>`, `<label>` and headings. Icon-only buttons need `aria-label`.
- Keep a visible focus state: `outline: 2px solid var(--accent); outline-offset: 2px`.

### Wording

- British spelling ("Colours").
- **Capitals: do you tap it or find your way by it, or do you read it?**

| Title Case: "Choose Detachments" | Sentence case: "Choose detachments" |
|---|---|
| Buttons and menu items | Hints and help text |
| Navigation and tabs | Descriptions |
| Screen titles | Field labels ("List name", "Battle size") |
| Section and dialog headings | Placeholder text inside boxes |
| Battle step names | Empty-screen messages |
| Toggle and filter choices | Toasts, errors and tooltips |
| Names on cards ("Core Rules") | Full sentences and questions, headings included ("Delete this list?") |

  - In Title Case, these stay lower case unless first: a, an, and, as, at, by, for, in, of, on, or,
    the, to, with. Everything else is capitalised ("Choose Your List", "Copy as Text").
  - Game terms and proper names keep their capitals even inside a sentence ("Choose a Primary
    Mission to continue.").
  - Text from users and packs (list names, unit names) is shown as written.
- Back buttons read `‹ Back` or `‹ <place>`.
- Say "Faction / Team" and take game-specific words (points, limits, steps) from the game's profile
  (`js/games.js`). Don't hardcode 40k terms on shared screens.
- Escape all pack or user text with `esc()`.

### Before calling it done

Screenshot the changed screen at 1440×900, 820×1180 and 390×844. Compare it with a neighbouring
screen for alignment, spacing and text size; check long names, the empty state and the console.
If something here can't cover a request, follow the nearest pattern and say what you chose.
