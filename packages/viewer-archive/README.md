<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-archive

The Archive viewer: zip, 7z, tar, gz and tgz listed as a tree; entries open in their editor
or are extracted; Save As ZIP. It does not read Office files as documents (the editors
and their engines do).

## Public API

- `.`: `mountEditor(container, context)`.
- `./archive`: an archive as a list of entries; each format's reader loads only when a
  file of that format opens (DOM-free).
- `./extract`: Extract and Save As ZIP, into a picked folder or as a download, with
  sanitized paths.

The CLI uses `./archive` and `./extract`.

## Layout

- `src/viewer.svelte.ts`, `src/ArchiveView.svelte`, `src/tree.ts`: the tree view.
- `src/zip.ts` (fflate), `src/tar.ts`, `src/gzip.ts` (browser `DecompressionStream`).
- `src/sevenzip.ts`, `src/lzma.ts`: our own 7z reader with LZMA/LZMA2, BCJ and Delta,
  loaded only when a `.7z` opens.
- `src/reader.ts`: what the agent reads and saves (an entry, or all as one zip); `src/i18n.ts`, `src/locales/`: dictionaries.
- `tests/`: unit tests; `tests/fixtures/make-7z.sh` wrote the 7z fixtures beside it.

## Tests

- `bun run --filter @gladoffice/viewer-archive test` and `bun run --filter @gladoffice/viewer-archive typecheck`
- E2E: `e2e/web/archive.spec.ts`, `e2e/web/viewers.spec.ts`.

## Rules

- Extracted paths never land outside the chosen folder.
- The 7z decoder stays out of the first open (viewers.md, Budgets).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Archive, Budgets).
