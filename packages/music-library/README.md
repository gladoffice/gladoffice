<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/music-library

The music library: the served pieces (original and public-domain classical scores as
`.gladmusic`), the catalogue, facets, search and sort, composer names, the preview player
and the Svelte library view, plus the scripts that import and maintain the pieces. Score model
and synthesizer: `@gladoffice/music-core`; editor: `apps/music`. Scores are CC0 (`library/LICENSE-CONTENT`).

## Public API

- `.`: the catalogue types, facets, `search`, sort, `queryLibrary`, `LibraryFiles`,
  `musicLibraryBase`, `musicLibraryUrl`, `loadComposerNames`. `LibraryFiles.find(id)` is the one
  lookup of a piece id (the main catalogue, then the shards'); `catalog`, `search` and `names`
  take `{ shards: true }` for the main files joined with the shards'.
- `./view`: `MusicLibrary` (the Svelte view) and `PreviewPlayer`, loaded on first open.
- `./files`, `./preview`, `./composers`: file URLs, the preview player, composer names.
- `./sound/label-names`: the built-in sounds' names in a UI language (docs/spec/sound-effects.md, Names).

## Layout

- `library/`: what is served: `pieces/`, `catalog.json`, `search.json`, `i18n/`, `LICENSE-CONTENT`,
  and `video/` (the Video scores shard: its own `catalog.json`, `search.json`, `i18n/`; a piece
  whose meta says `"collection": "video-score"` is written there).
- `classical/`: per classical piece its meta and repair record. `composers/`: composer registry and names.
- `translations/<lang>.json`: translated piece names and descriptions (zh, fr, es, ja, ko).
- `scripts/`: import, classical, re-orchestration, re-balance, track names, translations, composers,
  and `recompose` (library pieces composed again: a folder of scores checked and imported).
  A schema 1 `.gladmusic` (an outside delivery) is converted by `tools/gladmusic-schema1.ts`.
- `REORCHESTRATION.md`, `REBALANCE.md`, `TRACK-NAMES.md`, `reports/`: records of those runs.
- `src/`: data, search, preview, the view; `tests/`: unit tests.

## Test

- `bun run --filter @gladoffice/music-library test` and `bun run --filter @gladoffice/music-library typecheck`
- Also `import`, `classical`, `reorchestrate`, `recompose`, `translations`, `composers`; E2E: `e2e/web/music-library.spec.ts`

## Rules

- Generated, do not edit by hand: `library/` (by `scripts/import.ts`, which keeps
  `LICENSE-CONTENT`), `translations/*.json` and `library/i18n/` (by `scripts/translations.ts apply`).
- A full import undoes the re-orchestration and re-balance: add new jobs with `import.ts --add`.
- Classical pieces come only from CC0 or public-domain sources and pass the gate of
  `scripts/classical.ts` (policy: docs/spec/music.md, Classical and public-domain imports).
- Translations are made by the translators, never by coding agents. Colours only from theme tokens.

Spec: [docs/spec/music-library.md](../../docs/spec/music-library.md).
