<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-font

The Font viewer: TrueType, OpenType, WOFF and WOFF2 with their info, a sample and the glyphs
by Unicode block; Save As TTF (OTF for CFF outlines) and WOFF2. The app's own fonts, their
loader and the font picker are `@gladoffice/fonts`, not this package.

## Public API

- `.`: `mountEditor(container, context)`.
- `./sfnt`: our own sfnt reader (`name`, `head`, `maxp`, `cmap`, `fvar`) and writer.
- `./load`: any font file as an sfnt (WOFF and WOFF2 unwrapped).
- `./blocks`: the Unicode block table.

The CLI uses `./sfnt`, `./load` and `./blocks`.

## Layout

- `src/viewer.svelte.ts`, `src/FontView.svelte`: the viewer on the shared frame.
- `src/woff.ts`: WOFF 1.0 to sfnt (browser zlib).
- `src/woff2-write.ts`, `src/brotli.ts`: Save As WOFF2 with our own Brotli compressor,
  loaded only on that Save As.
- `src/reader.ts`: what the agent reads; `src/i18n.ts`, `src/locales/`: dictionaries.
- `tests/`: font, Brotli, viewer and reader tests (`woff2-encoder` is a dev-only reference).

## Tests

- `bun run --filter @gladoffice/viewer-font test` and `bun run --filter @gladoffice/viewer-font typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As TTF and WOFF2).

## Rules

- The WOFF2 decoder and writer load on use, never in the first open.
- Unicode block names stay in English (Unicode's own names).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Font, Budgets).
