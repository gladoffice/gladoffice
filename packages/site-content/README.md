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
  `newMediaPath`, `slugOf`, `primaryField`; `unhidden`, a path that hides no other article in Hugo.
- `./project`: `projectAt(paths, path)`, the Astro or Hugo project a collection belongs to, and its article design.
- `./list`: `rowsOf`, `columnsOf`, `searchRows`, `sortRows`.
- `./places`: `placesOf(content)`, which field is the title, the text, the cover, the date; `isArticles`;
  `websiteOf(content, contents)`, the name and address of the website that holds the articles, and an entry's address.
- `./drafts`: `draftsOf(storage, repository, branch)`, what is typed and not saved yet; `isOutdated`.
  `removeOwn` leaves what another tab wrote, `remove` does not.
- `./given`: `withGiven(given, was, content)`, some values over those of a file at every depth; `NotChangeable`.
- `./preview`: `openPreview(content, path, media, safe)`, an entry as a page in the site's own article design;
  `pictureReader`, pictures as `data:` addresses.
- `./detect`: `findContent(content)`, what a website without `.pages.yml` holds, from the names of its files and at
  most 40 texts; `configText(proposal, chosen)`, the file for it.
- `./import`: `articleFrom(source, collection, config, { taken, now, fit })`, a file's Markdown as the values of an
  entry with its pictures and what was left out; `articlePath`, `articleText`, `overOld` (an entry that is replaced).
- `./word`: `wordFacts(bytes)`, what a Word file says of itself and what of it Markdown has no form for.
- `./data`: `isData`, `Data`.
- `./store`: `githubStore`, the repository at GitHub, on which `contentOf` works; `./desktop`: `desktopStore`,
  the same over the desktop app's main process.
- `./repository`: `openContent({ repository, branch, token, fetch })` with `config`, `load`, `read` and
  `save`; a file changed by another person meanwhile is a `ContentConflict`.

## Test

`bun run --filter @gladoffice/site-content test` and `bun run --filter @gladoffice/site-content typecheck`.
No test reaches GitHub: `packages/cloud-storage/tests/fake-github.ts` plays it.

## Rules

- No DOM, no log, and no storage or sanitiser of its own: the caller hands them in. The token goes to `api.github.com` alone.
- A new way to write a value is a proposal: `editData` returns only a text that reads back as the
  values that were asked for; `editToml` does the same for front matter in TOML.

## Spec

[docs/spec/site-content.md](../../docs/spec/site-content.md)
