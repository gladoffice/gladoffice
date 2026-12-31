<!-- SPDX-License-Identifier: MIT -->

# @gladoffice/templates

The design template library: about 12,300 templates (`templates/<id>.json`) with their
categories, search data, translations, styles, looks, occasions and uses, the picture
library, and the validator, render and import tools. The document format and search engine
are `@gladoffice/artboard`; the visual-style catalogue is `@gladoffice/stylepick`.

## Public API

- `.`: `TEMPLATE_INDEX`, `templateLibrary`, `loadTemplate`, `loadCategory`, `loadSearchIndex`, `loadSearchResources`,
  `TEMPLATE_CATEGORIES`, `FEATURED`, `loadNames`, `loadLookNames`, `loadUseNames`, `pictureUrl`.
  `templateLibrary.index` is ranked by importance and coming occasions for today
  (`src/importance.ts`; template-semantics.md, Importance and the library's order);
  `TEMPLATE_INDEX` keeps the catalogue order. The site supplies the prebuilt index; a checkout searches its text.
- `./search-index`: the Node builder `buildSearchIndexFiles(srcDir, { categories })` produces gzipped category indexes for the template site.
- `./pictures`: file URLs (`pictureUrl`, `motionPreview`); `./picture-library`: the image library (on use); `./lexicon`: `expandQuery`, the one query expander over the search lexicon's shards (on first search; docs/spec/libraries.md, 9); `./detect-lang`.
- `./shards`: the one resolver of a template's file on the template site, `templateShardFile(id)`
  (`template/<xxx>.json`, one of a fixed 4,096; architecture.md, Templates, Template shards).

## Layout

The templates, their translations, the search lexicon, the picture records and the generated
catalogue are not in this repository: `bun run assets:fetch` brings them, and they are changed in
`gladoffice/assets` (AGENTS.md, Who does what).

- `templates/`: one JSON per template (the build packs them into the site's fixed shards). `styles/`, `looks/`, `motions/`, `occasions/`, `uses/`, `lexicon/`: vocabularies.
- `translations/<en|fr|zh|es|ja|ko>/`: template text translations (zh-TW generated).
- `assets/manifest.json`, `assets/library.json`: picture records. The pictures (`assets/img/`, `assets/src/`)
  are left out of sparse worktrees; `bun run assets:fetch` fetches the pinned ones (`tools/packs/`).
- `assets/motion/<id>.webp` and `<id>.mp4`: each video template's poster and 3-second hover clip
  (made by `node tools/motion-previews.mjs <id…> | --all`, not by template authors; packed like the pictures, group
  `motion`; the folder may be absent). `src/motion-previews.json` is that run's manifest (id →
  `{ t, source }`: poster time in ms, `plan` | `auto` | `checked`); the app never reads it.
  `motionPreview(meta)` gives the URLs (architecture.md, Templates, Motion previews).
- `src/`: the runtime, generated catalogue data (`index.json`, `catalog/`, `search/`, …) and tests.
- `scripts/`: validator, builders; `tools/`: render, audit, images, imports. `AUTHORING.md`, `IMAGES.md`,
  `TASTE.md`, `IMPORT.md`: how templates and pictures are made (read first).

## Test

- `bun run --filter @gladoffice/templates test` and `bun run --filter @gladoffice/templates typecheck`
- `bun run --filter @gladoffice/templates validate` (all templates); also `render`, `audit`, `lexicon`, `img:*`
- E2E: `e2e/web/template-*.spec.ts`, `picture-library.spec.ts`

## Rules

- Generated, never edited by hand: `src/index.json`, `src/catalog/`, `src/search/`, `src/counts.json`,
  `src/lexicon-shards.json`, `src/occasion-calendar.json`, `src/library/` and the libraries' browse order counts
  `apps/svg/library-usage.json` and `packages/music-core/src/sfx/usage.json` (docs/spec/libraries.md, 8)
  (`scripts/build-index.mjs`, run once at the end by the orchestrator),
  `assets/library.json` (`scripts/build-library.mjs`), `generated/` (`scripts/build-translations.mjs`).
- `importance` comes only from the scoring import (`tools/import-importance.mjs <file.tsv>`),
  never by hand.
- Template text is translated by the delegated translators, never by coding agents. Only CC0 or
  self-generated pictures go into the store (`IMAGES.md`).

Spec: [docs/spec/template-semantics.md](../../docs/spec/template-semantics.md); [docs/spec/architecture.md](../../docs/spec/architecture.md) (Templates).
