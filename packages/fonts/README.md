<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/fonts

One font system for every editor: GladOffice fonts (catalogue, hosted files, loader), device
fonts, script fallback, font bytes for PDF writers, and the shared `FontPicker`. PDF writing is
`@gladoffice/pdf-text`; the Node converter's installed-font metrics are `@gladoffice/font-metrics`.

## API

Exports `.`, `./device`, `./urls`, `./fallback`, `./metric-compatible`, `./width`, `./picture`,
`./woff2`, `./embed`, `./identify`, `./shaping`, `./FontPicker.svelte`, `./FontEmbedList.svelte`, `./FontScopeChoice.svelte`,
`./hosted/manifest.json`:

- `ensureFont(family, weight?, text?)`: loads only the faces and unicode-range shards needed.
- `fontFileUrl(slug, file)` (`./urls`): the one place a hosted file becomes a URL.
- `sfntBytes(family, weight, text)`: subset sfnt bytes for PDF export; also `FONT_CATALOG`,
  `searchFonts`, `fallbackFamilies`, `metricCompatible`.
- `deviceFaceFile(family, bold, italic)` (`./device-faces`, loaded with the code that embeds;
  `./device` stays light for first opens) reads an installed face through Local Font Access
  once granted, never prompting.
- `./embed` (font embedding on save; loaded on use, not re-exported from `.`): `familyStatus`,
  `fontEmbedRows`, `chosenFamilies`, `embedFaces` and the slice merger `mergeSlices`, with the
  shared types of `@gladoffice/platform/font-embed`.
- `./identify` (loaded on use): `identifyFont(picture, words, options)`, the served fonts nearest to a
  line of recognized text, and `placeText`, where that text goes in one of them.
- `./drawn-width`: the width, in percent, a family draws at a stretch within its `wdth` axis
  (plain JavaScript, also for the template validator).
- `./shaping`: how a text of several scripts is cut and its slices ordered for a shaper; shared with
  the CLI's text.
- `FontPicker.svelte`: hosts translate its English strings (`FONT_PICKER_STRINGS`).
- `FontEmbedList.svelte`: the Embed fonts switch and per-font list (docs/spec/font-embedding.md,
  2 and 3) for Save As, Document properties and the SVG export; props `embedding`
  (`FontEmbedState`), `onChange(setting)`, `t`, `switchRow`, `scopeOption`; hosts translate
  `FONT_EMBED_STRINGS`. Loaded on use only.
- `FontScopeChoice.svelte`: How much of each font (Whole font, Used slices, Used characters;
  font-embedding.md, 3 and 7), drawn by `FontEmbedList` and by the Design SVG and HTML export
  options; props `scope`, `onChange(scope)`, `t`, `disabled`. Loaded on use only.

## Layout

- `src/`: catalogue, loader, device fonts, fallback (`scripts.mjs`, plain JS shared with Node).
- `hosted/`: font files, `manifest.json`, per-family `faces.json`; pinned in `packs.json`, fetched
  by `bun run assets:fetch`, written by `packages/templates/tools/fonts/fetch.mjs` and `slice.py`;
  never hand-edit.
- `src/identify/font-shapes.bin` (in git): written by `bun tools/font-shapes/make.ts` (repository root)
  after a change of the fonts.
- `tools/`: `slice.py` (pinned non-Google families, `*.json` recipes); `woff2.mjs` (`packages/ui/src/fonts`).

## Test

`bun run --filter @gladoffice/fonts test` and `bun run --filter @gladoffice/fonts typecheck`
(svelte-check); E2E `e2e/web/font-site.spec.ts`.

## Rules

- Fonts only from our own origin or font site, never bundled; heavy parts load on first use.
- Theme tokens only in the picker's CSS (`packages/ui/src/tokens.css`).

## Spec

[docs/spec/fonts.md](../../docs/spec/fonts.md) (Identify a font), [docs/spec/font-embedding.md](../../docs/spec/font-embedding.md), [docs/spec/architecture.md](../../docs/spec/architecture.md) (Fonts site).
