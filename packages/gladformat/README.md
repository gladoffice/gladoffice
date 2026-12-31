<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/gladformat

The package plumbing the git-friendly formats share: [`.gladdoc`](../gladdoc/README.md) and
[`.gladsheet`](../gladsheet/README.md) ([docs/spec/gladsheet.md](../../docs/spec/gladsheet.md),
Package). Apache-2.0, a core package (no browser globals, no UI). One copy of each helper: a format
imports it from here and never keeps its own. `.glad`, `.gladimage`, `.gladaudio`, `.gladsound` and
`.gladmusic` share its version rule and common metadata.

## API (`@gladoffice/gladformat`)

- XML: `parseXml(src, where?, onError?)`, `parseFragment`, `serializeXml`, `prettyXml`,
  `XML_DECL` and the node helpers (`el`, `tx`, `attr`, `setAttr`, `delAttr`, `kidsEl`, `textOf`,
  `onlyAttrs`, `walk`). `onError` throws the format's own error (`XmlFail`).
- ZIP: `readZip(bytes, fail)` (capped with `@gladoffice/zip-gate`'s limits, for untrusted
  input), `writeZip(entries, stored)` (entries dated 1980-01-01, in the given order),
  `packForm(files, mimetype)` (the ZIP form: a stored `mimetype` first, the rest sorted, media
  in compressed formats stored).
- OPC: `relsPathOf`, `ownerOfRels`, `resolveTarget`, `relativeTarget`, `parseRels`,
  `buildRels`, `shortOf`.
- Text: `enc`, `dec`, `sha256`, `stableJson`, `safePath`, `isObj`, `CONFLICT_LINE`,
  `conflictLines(files, isText)`, `MEDIA_ENTRY`, `mediaName(data, ext)`, `badMedia(files)`,
  `lfEntries(files, isText)` (the text entries with CRLF line ends read as LF).
- Version (also `@gladoffice/gladformat/version`, used by `music-core` for `.gladmusic`):
  `readVersion(envelope, mine, fail)`, the forward-compatibility rule the formats
  share (`"schema"` is the major and an optional `"minor"` counts additions: a higher major is
  refused with `NewerFormatError` of `@gladoffice/platform/newer-format`, naming
  `mine.format`, which the shell words in the user's language; a higher minor opens with unknown envelope fields ignored and the file read-only,
  an unknown field at the reader's own minor stays an error) and `newerMinorNotice`
  (docs/spec/gladdoc.md, one forward-compatibility rule).
- Curves (`@gladoffice/gladformat/curve`): a value over time, for a track's volume and pan in Music
  and Audio.
- Dublin Core (`@gladoffice/gladformat/metadata-dc`): `dublinCoreMarkup(meta)`, the common
  metadata as the `<metadata>` RDF `cc:Work` an SVG carries (the form Inkscape reads), and
  `readDublinCore(root)`, the same read back from a parsed SVG root as data, with a plain
  `<title>`/`<desc>` as fallbacks (docs/spec/svg-editor.md, File format, Info). The SVG
  editor's exports write it; its tests (`apps/svg/src/io/svg-info.test.ts`) cover it.
- The Info op (`@gladoffice/gladformat/metadata-op`): every domain's `setDocumentInfo`
  catalog entry, check and patch. Its check alone, `infoOpError`, is also
  `@gladoffice/gladformat/metadata-op-check`, for an editor whose first open checks ops and
  carries no catalog text (Audio's).

## Tests

`bunx vitest run` in this folder (`tests/gladformat.test.ts`); the formats' own suites
exercise it end to end.
