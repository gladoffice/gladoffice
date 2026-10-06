# Roadmap

What is left to do, most valuable first. Each item says why it matters and
where to start. Tick items off (or delete them) as they land.

_Last updated: 2026-09-26, after the UX overhaul (commits `255edbe`,
`b5abcd2`, `bee9ffb`)._

## Next up

- [ ] **Shrink the 6 MB first-load bundle.** `packages/templates/src/index.json`
  (3,363 entries with EN/FR/ZH names, tags and descriptions) is imported
  statically and lands in the main chunk of every page. Load it on demand
  (fetch a static JSON, or split per category/locale) and/or drop fields
  the gallery doesn't show until the preview dialog opens. Target: main
  chunk under 1 MB. Entry points: `packages/templates/src/index.ts`
  (`TEMPLATE_INDEX`), `apps/web/src/pages/*`, `EditorPage.svelte`.
  *Progress (2026-10-05):* the index is split — `index.json` keeps names, tags
  and derived fields (1.67 MB); descriptions, i18n tags and on-canvas text moved
  to `search-data.json`, a separate chunk loaded on first search. The main chunk
  went from ~6 MB to 2.94 MB; still above the 1 MB target.
- [ ] **Built-in photo & illustration library.** 1,791 of 3,363 templates
  (53%) contain empty photo frames, and the catalog ships zero images, so
  galleries look unfinished and users have nothing to drop in. Bundle a
  small curated CC0 set (works offline) and optionally an opt-in online
  source (e.g. Openverse). Consider showing sample photos inside gallery
  thumbnails only (never written into the document). Photo frames already
  accept click / drop / paste — see `components/canvas/placeholders.ts`.
  The tooling is ready: templates can ship `asset:` images (`packages/templates/assets/`), made with
  `tools/images/{art,gen,import}.mjs` — see `packages/templates/IMAGES.md`.

## Large projects

- [ ] **Rich text (per-character styling).** `TextElement.text` is a plain
  string, so users can't bold or recolor a single word — the most common
  wall for people coming from Canva. Needs a span/run model, a migration
  for existing documents (`schema` bump), editing in `components/canvas/TextBody.svelte`
  (`EditableText`), and export parity.
- [ ] **Continuous multi-page canvas.** Only one page is visible at a time;
  decks and multi-page documents would read better as a vertically
  scrolling stack (the page strip then becomes optional).
- [ ] **Structured-code HTML export.** Today's HTML export
  (`packages/editor/src/export/html/`) is pixel-faithful: every element is
  absolutely positioned and the page is scaled. A second mode should emit
  semantic, responsive code (header/nav/section/footer, flex/grid, real
  `<button>`s and lists, CSS from `tokens.css`) by inferring rows, columns
  and repeated cards from element geometry — or by handing the README +
  visual export to an AI agent. Start from `buildHtmlFiles` and the page
  data in `readme.ts`.
- [ ] **Desktop app: native open/save.** `apps/desktop` only wraps the web
  app (IndexedDB storage). Wire `@tauri-apps/plugin-dialog` / `plugin-fs`
  (already registered in `src-tauri/src/lib.rs`) through `EditorConfig.onSave`
  / `onOpenFile`, and save `.oab` files to disk. Needs a Rust toolchain to
  test. Update the README's "Private by design" bullet when done.

## Smaller improvements

- [ ] SVG export: optional **text to outlines** (convert `<text>` to paths
  with the font's glyphs, e.g. via opentype.js) so the file looks identical
  without Google Fonts and opens correctly in tools that don't load web fonts.
  Entry point: `textSvg()` in `packages/editor/src/export/svg.ts`.
- [ ] Persist undo history across reloads (last N steps in IndexedDB); today
  a refresh empties it.
- [ ] Manually verify in a real browser: **Copy this page as an image** and
  **transparent PNG** export (not verifiable headless).
- [ ] Icon search is English-only — add FR/ZH keywords for the featured icons
  (`components/panels/IconsSection.svelte`).
- [ ] "Resized copies created" toast: add an **Open** action (needs a host
  callback that navigates to a document).
- [ ] Language detection leaves ~6% of templates `und` (mostly name-only
  business cards) — extend word lists in
  `packages/templates/scripts/detect-lang.mjs`, then rerun
  `node scripts/build-index.mjs`.
- [x] Document the derived index fields (`lang`, `pageCount`, `photos`, `images`) in
  `packages/templates/AUTHORING.md` — authors must not set them by hand.
- [ ] Component tests for the new dialogs (bulk create, resize copies,
  command palette); today only unit + e2e tests cover them.
- [ ] Dark mode; keyboard and screen-reader access on the canvas.
- [ ] Work down the ~87 pre-existing Biome warnings (mostly a11y hints).
