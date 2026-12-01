<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/gladdoc

The `.gladdoc` codec: a Word package as git-friendly text and back. One block per line (a
long paragraph one sentence per line), an 8-hex id at the left of each block, one file per
comment, note, style, list definition, picture and verbatim XML fragment, and no counters
or save times. A codec at the package boundary: docx bytes in, entries out, and back. It
reads and writes OOXML itself and calls no engine function. A core package (no browser
globals, no UI).

## API

Two exports: `.` (`src/index.ts`), and `./sniff` (`src/sniff.ts`: `isGladdocZip` and
`GLADDOC_MIMETYPE` only, without the codec, for recognising a file). Everything is
synchronous.

- `docxToGladdoc(docx, { previous?, wrap?, name? })`: the entries of a `.gladdoc`.
  `previous` is the document the file held before this save; the blocks that survive keep
  their ids and the list instances their symbols, so an edit changes only its lines.
- `gladdocToDocx(files)`: a valid docx; throws `GladdocError` on the first error
  `checkGladdoc` reports.
- `packGladdoc(files)` / `unpackGladdoc(zip)`: the ZIP form (stored `mimetype` first,
  sorted entries, dated 1980-01-01). `unpackGladdoc` caps entry count and sizes
  (`@gladoffice/zip-gate`'s limits).
- `isGladdocZip(bytes)`: the stored `mimetype`, read from the local header.
- `checkGladdoc(files)`: `GladdocIssue[]` (code, path, line, message, severity): the
  structure, then, when it is sound, the decoding itself, so a file that checks decodes.
  `hasNewerMinor(files)`: the file is of a newer `minor` than this reader's (it opens with
  unknown envelope fields ignored, and is read-only: a `newer-minor` warning).
- `gladdocSchema(id)` (`src/schema.ts`): the JSON Schema of `document.json`, from the tables
  of `src/fields.ts` (no imports, so the site build loads it), published by
  `apps/web/config/site-meta.ts`.
- `GladdocError` (`code`, `path`, `line`, `detail`); `GladdocFiles`, a
  `Map<string, Uint8Array>` by entry path, the same for both forms; `GLADDOC_MIMETYPE`;
  `GLADDOC_SCHEMA`, `GLADDOC_MINOR`.

## Layout

- `src/encode.ts`, `decode.ts`: the two directions; `load.ts` opens and normalises a docx.
- `src/symbolic.ts`: document-global integers to symbols and back; `reconcile.ts`: ids
  carried from the previous version.
- `src/blocks.ts` (paragraphs, tables, raw), `inline.ts` (runs, links, atoms, sentences),
  `gdt.ts` (block lines), `canon.ts` (the canonical form every block is verified against).
- `src/document.ts` (document.json, strict; a newer minor opens with unknown fields
  ignored), `fields.ts` (its tables and `GLADDOC_SCHEMA`, `GLADDOC_MINOR`), `schema.ts`,
  `check.ts`, `container.ts`, `opc.ts`
  (Word's id shapes and the capped ZIP reader with GladdocErrors), `xml.ts` (the XML reader
  with GladdocErrors), `known.ts`, `errors.ts`. The XML, ZIP, relationship, JSON and path
  helpers themselves are [`@gladoffice/gladformat`](../gladformat/README.md)'s.
- `tests/compare.ts`, `engine-model.ts`, `corpus.ts`: test helpers (part comparison after
  the declared normalisations, the Docs engine's model).
- `tools/word-corpus.ts`: the Word corpus sweep,
  `bun packages/gladdoc/tools/word-corpus.ts [corpus dir] [--all] [--limit N] [--out file]`
  (default `../fixtures-local/office-corpus` beside the main checkout; per feature flag of its
  `MANIFEST.tsv`).

## Test

`bun run --filter @gladoffice/gladdoc test` and `bun run --filter @gladoffice/gladdoc
typecheck`: every repo sample docx round-trips (parts and the Docs engine's model),
determinism, refusals, the minor rule, hand-written files (the namespaces a reader declares),
the two forms, a fuzz of the inline codec, the JSON Schema against the reader, the format
page's examples and tables. The git merge scenarios and the one-word edit through the real Docs
engine save are in `packages/cli/tests/gladdoc-merge.test.ts`.

## Rules

- The writer writes a block as text only when its text decodes back to the same canonical
  XML; anything else is verbatim (`raw/`). Never drop content.
- The same docx gives the same bytes: no clock, no random symbol without a previous
  version, fixed order.
- Untrusted input: every ZIP is read through the capped reader, and XML parsing fails
  with a `GladdocError`, never a hang.

## Spec

[docs/spec/gladdoc.md](../../docs/spec/gladdoc.md); the public reference is
[docs/format/gladdoc.md](../../docs/format/gladdoc.md).
