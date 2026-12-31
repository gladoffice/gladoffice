<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/site-content

The content of a website in the user's repository, as its `.pages.yml` (the format of Pages CMS)
describes it: read, checked and written so that what was not changed stays byte for byte.

## Public API

- `./config`: `readConfig(text)` (collections, single files, groups, media, languages, and what was
  wrong), `contentsOf`, `mediaFor(config, field)`.
- `./entry`: `readEntry(text, content)` and `writeEntry(text, values, content)`; `newValues`,
  `withoutEmpty`; `dateFormat`, `readDate`, `writeDate`. A file that cannot be read is a `DataError`.
- `./rich-text`: `readRichText(markdown)` and `writeRichText(document, read)`; a block the editor
  cannot show is a `SOURCE` node with its Markdown.
- `./validate`: `problemsIn(fields, values, was, locales)`, `choicesOf`.
- `./files`: `entriesIn`, `newEntryPath`, `pathInLocale`, `localeOf`, `mediaAddress`, `mediaPath`,
  `newMediaPath`, `slugOf`, `primaryField`.
- `./list`: `rowsOf`, `columnsOf`, `searchRows`, `sortRows`.
- `./repository`: `openContent({ repository, branch, token, fetch })` with `config`, `load`, `read` and
  `save`; a file changed by another person meanwhile is a `ContentConflict`.

## Test

`bun run --filter @gladoffice/site-content test` and `bun run --filter @gladoffice/site-content typecheck`.
No test reaches GitHub: `packages/cloud-storage/tests/fake-github.ts` plays it.

## Rules

- No DOM, no storage, no log. The token goes to `api.github.com` alone.
- A new way to write a value is a proposal: `editData` returns only a text that reads back as the
  values that were asked for.

## Spec

[docs/spec/site-content.md](../../docs/spec/site-content.md)
