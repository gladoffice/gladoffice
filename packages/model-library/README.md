<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/model-library

The CC0 model library of the 3D editor: the catalogue of models (Kenney and Poly Haven
packs), their sources and licences, search, translated names and tags, the sample scene
list, and the URLs of the model files and thumbnails. DOM-free, no dependencies. It does
not read or render models: that is `@gladoffice/scene3d-core`.

## Public API

- `.`: `loadCatalogue(lang?)` (lazy, its own chunk), `search`, `normalize`, `localise`,
  `loadTranslations`, `modelUrl`, `thumbUrl`, `modelFilesBase`, `searchForAgent`,
  `searchCatalogueForAgent`, `MODEL_CATEGORIES` and the catalogue types.
- `./scenes`: `loadScenes(lang?)`, `searchScenes(scenes, query, positions?)`,
  `SCENE_CATEGORIES` (the sample scenes of New from template).
- `search` and `searchScenes` take a query's lexicon `positions` (from
  `@gladoffice/platform/search-lexicon`), whose hits follow the words' own
  (docs/spec/libraries.md, 9); `rankEntries` is the ranking both use.

## Layout

- `catalogue.json`, `scenes.json`: the catalogue and the sample scene list; `SOURCES.md`,
  `licences/`: per-pack source and licence text.
- `translations/<lang>.json`: names and tags in 19 languages; `pending.json` lists unfinished ones.
- `files/` (git-ignored): the GLBs and thumbnails, brought by `bun run assets:fetch`.
- `src/`: catalogue types, search, translations, file URLs, scenes. `tests/`: unit tests.

## Test

- `bun run --filter @gladoffice/model-library test` and `bun run --filter @gladoffice/model-library typecheck`

The import, thumbnail and translation tools are in `tools/model-library/` (their tests run in
`bun run test:web:unit`). E2E: the 3D specs `e2e/web/scene3d*.spec.ts`.

## Rules

- Generated, do not edit by hand: `catalogue.json` and `SOURCES.md` (`tools/model-library/import.mjs`),
  `translations/*.json` (`tools/model-library/translate.mjs`, run by the lead), `translations/zh-TW.json`
  (`tools/zh-tw.mjs`, git-ignored).
- Only CC0 models; every model records its source.
- Behind `FEATURE_3D` (off in Alpha): no `import()` of this package is reachable from the first open.

Spec: [docs/spec/scene3d.md](../../docs/spec/scene3d.md) (Model library; Feature switch).
