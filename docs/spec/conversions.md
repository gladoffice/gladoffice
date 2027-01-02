<!-- SPDX-License-Identifier: Apache-2.0 -->

# Conversions

Owner decision, 2026-11-11 (Alpha): **all common conversions must exist.** The audit of
that day (TODO.md, Alpha, "Conversion audit and gaps") found the gaps below. Each section
is one package of work with its acceptance criteria as test names.

## Audit (2026-11-11)

Every family of the TODO line, checked against the code (re-checked 2026-11-12, after the
sections below were merged). "Have" means it existed before this spec; a section number
is the gap that section filled.

| Family         | Conversions                                                                                                                                                                                                         | State                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Documents      | Word ↔ ODT, RTF, TXT, Markdown, HTML (Docs Save As); Word → PDF, HTML page, pictures (Docs Export); PDF → Word, Excel, PowerPoint, PNG, text; merge, split PDF                                                      | have                         |
|                | Word and Markdown → EPUB                                                                                                                                                                                            | 9                            |
|                | pictures → PDF: AVIF, TIFF, HEIC, PSD, JPEG orientation; `.txt` → Docs                                                                                                                                              | 8                            |
| Sheets         | xlsx ↔ CSV, TSV, ODS, XLS; → PDF                                                                                                                                                                                    | have                         |
|                | JSON ↔ table, → HTML                                                                                                                                                                                                | 6                            |
| Slides         | pptx → PDF, PNG, MP4 video, ODP, HTML                                                                                                                                                                               | have                         |
|                | all pages as one ZIP, handouts (Word), Design → PowerPoint and Word; paste a table                                                                                                                                  | 7                            |
|                | PDF → PowerPoint                                                                                                                                                                                                    | have (PDF Export)            |
| Pictures       | format to format (Image Save As), SVG → PNG (Open with Image)                                                                                                                                                       | have                         |
|                | Image size, quality, ICO and BMP out, GIF frames                                                                                                                                                                    | 3 (image-editor.md, Formats) |
|                | batch convert, resize, compress                                                                                                                                                                                     | 4                            |
| Audio, video   | sound: WAV, FLAC, MP3, M4A, Ogg/Opus and the project file `.gladaudio` (Audio Save As; a sound file becomes a project, as `.pptx` → `.glad`); video: WebM, MP4, GIF, a frame as PNG, the sound in Audio (Open with) | have (audio.md, viewers.md)  |
| E-books        | EPUB, MOBI, AZW3, FB2, FBZ, CBZ → EPUB, AZW3, PDF, DOCX (E-book viewer Save As)                                                                                                                                     | have (viewers.md, E-book)    |
| Data           | JSON ↔ YAML ↔ TOML, XML, CSV                                                                                                                                                                                        | 5                            |
| Subtitles      | SRT ↔ WebVTT                                                                                                                                                                                                        | 5                            |
| Text encodings | GBK, Big5, Shift-JIS, EUC-KR, UTF-16 → UTF-8 and back; CRLF ↔ LF                                                                                                                                                    | 1                            |
| Unknown files  | text in Code & Text, else magic bytes with the app, else the hex viewer                                                                                                                                             | 2                            |

## Rules

- **Keep it simple, keep it light.** Our own small code first; else the smallest
  permissive library (MIT, BSD, ISC, Apache-2.0, zlib; never GPL, LGPL, AGPL or MPL).
  The owner's exceptions are listed in [README.md](README.md) (decisions): an unmodified
  Mediabunny (MPL-2.0, 2026-11-12) for the video export, the Video viewer and Music's M4A,
  and the vendored MTX decoder.
  Each library is recorded like the existing ones (`tools/web-notices`, which lists it in
  the build's `licenses/THIRD-PARTY-NOTICES.txt`, and the Licences & credits page).
- **Everything loads on use.** A converter, a parser or an encoder loads only on the
  action that needs it (the Save As, the Export, the dialog). Nothing new enters the
  shell's initial JavaScript or any editor's first open; `tools/check-web-build.mjs` gets
  a check for each new lazy part (Budgets, below).
- No third-party requests; theme tokens only; buttons show a pointer cursor; every string
  has a key (new keys go into every dictionary with the English text until translated,
  `tools/i18n-untranslated.mjs`); no UI beyond what this spec lists.
- A conversion that cannot be made (invalid source, data that does not fit the target)
  writes no file and says why in the editor's own status or failure line, in the UI
  language.

## 1. Text encodings and line endings (Code & Text)

`packages/platform/src/text.ts` owns reading and writing plain text for every app. As
built, it is two modules (Budgets): `@gladoffice/platform/text` holds the names, labels
and `LEGACY_ENCODING_BY_LANG`, `decodeTextAs`, and a small `decodeText`, `encodeText` and
`isTextFile` for UTF-8 and UTF-16 with a BOM (binary refused as below); the shell needs
only that. `@gladoffice/platform/text-legacy` has the full `decodeText`, `encodeText` and
`isTextFile` described here, and `detectLegacyEncoding`. The code that can meet another
encoding loads it with a dynamic `import()` only when a file is not UTF-8 or UTF-16 with a
BOM, or a save is in a legacy encoding: Code & Text's mount and Save, Docs' Markdown, text
and HTML sessions, and the unknown-file text step. Sheets' CSV import
(`packages/xlsx-gateway/src/glad/csv-import.ts`) imports it statically: it is already
loaded only when a CSV is opened or imported, never in Sheets' first open. Outside the
unknown-file routing, the shell's own text checks (`kindForFile` for a textual MIME type,
Save As's own-extension rule) take UTF-8 and UTF-16 with a BOM only.

- `TextEncodingName` is `utf-8`, `utf-16le`, `utf-16be`, `gb18030`, `big5`, `shift_jis`,
  `euc-jp`, `euc-kr`, the Windows code pages 1250 to 1258 and 874, `iso-8859-2` or `koi8-r`.
  `TEXT_ENCODING_LABELS` is the one table of them: what the UI calls each (Western
  (Windows-1252), Cyrillic (Windows-1251); not translated) and the pickers' order
  (`every encoding offered reads and writes back the text of its languages`).
- `isDoubtful(decoded)` says that a legacy encoding found by `decodeText` is only a guess: more
  than a tenth of a Windows-1252 text's accented letters are foreign to every one Western
  language, or fewer than a fifth of the East Asian characters are frequent ones. Text in the
  encodings that are never detected comes out so. The Subtitle editor and the CLI's subtitle
  commands use it ([subtitles.md](subtitles.md), 5).
- `decodeText(bytes, preferred?)` tries, in order: a BOM; strict UTF-8; UTF-16 without a
  BOM (NUL bytes almost only at even or only at odd offsets, or, for Chinese, Japanese and
  Korean, which have few, over nine tenths of the first 64 KiB everyday characters in one byte
  order and an eighth with a byte that is not ASCII; and the text decodes); then
  binary is refused (a NUL anywhere, or more than a few C0 control bytes other than tab,
  LF, CR, FF and ESC); then the legacy encodings are scored on the first MiB and the best
  one decodes the whole file. The scoring is the one Sheets used for CSV, moved here
  (`detectLegacyEncoding`), and `preferred` (from the UI language: `zh` → GB18030,
  `zh-TW` → Big5, `ja` → Shift-JIS, `ko` → EUC-KR; `LEGACY_ENCODING_BY_LANG`) breaks
  ties. **The score** (2026-12-24; one rule in place of a list of cases) is how much of a
  reading is everyday text. An ASCII character, or a character the encoding's everyday rows
  hold, is worth the bytes it was written in; a rare one is worth nothing; a broken or control
  one costs ten. The everyday rows are where each standard put its common characters: the signs
  and the first level of ideographs, or the hangul syllables (`EVERYDAY_ROWS`). The bytes of
  one encoding's everyday text fall mostly outside another's rows, so GBK, Big5, Shift-JIS and
  EUC-KR are told apart by the bytes, with or without the UI language. Korean and Chinese share
  their rows: a frequent hangul syllable counts more, another a little less, than an ideograph.
  In Western text an accented letter or sign stands beside ASCII letters (Köln, d’onde,
  ¿Puedo), while the halves of a double-byte character stand beside each other: beside one
  letter it is worth its byte, inside a word half a byte more, alone half. UTF-16 comes last: any
  two ASCII letters are also one of its ideographs, and `&` or `'` beside a letter one of its
  dingbats, so it wins only over readings that are not text. A whole UTF-8 sequence hardly ever
  occurs by chance, so a UTF-8 file cut inside a character stays UTF-8. The other
  code pages are not guessed, only offered: a Central European, Cyrillic or Greek file opens as
  Western, which keeps every byte, sign and column, never as East Asian text, and _Reopen with
  encoding_ reads it. A text of two or three characters can still
  be read wrong. Sheets' CSV import calls the same function
  (`packages/xlsx-gateway/src/glad/csv-import.ts`); the scorer in the engine's own
  `gateway/csv-import.ts` is upstream's and nothing of ours calls it. As built: there is no
  cycle; the gateway imports `@gladoffice/platform/text-legacy` (a subpath with no browser-only
  code, so the CLI bundles it too) and `decodeCsvBuffer` is a thin wrapper that still
  decodes bytes the reader calls binary, with the best-scoring encoding.
- As built, "a few" control bytes is more than 8 and more than 0.1 % of the first MiB;
  text read as UTF-16 without a BOM may have none beyond that 0.1 %. The CLI's text
  commands edit UTF-8 only. CSV and TSV conversion, merge, read and diff use the workbook decoder
  (`reads and converts legacy CSV without rewriting its encoding`). Docs' Markdown, text and HTML sessions read legacy files through the same
  reader and write UTF-8 when the encoding cannot hold an edit.
  CLI imports use the same platform reader. HTML that is no valid UTF-8 is read by
  its meta charset (`HTML imports respect the declared charset without a BOM`).
- `decodeTextAs(bytes, encoding)` reads the bytes in a named encoding (never fatal). A reading
  in which some bytes are not valid in the encoding is `lossy`: each shows as U+FFFD, and a
  save of the edited text loses it. Code & Text (`invalidBytes`, in the status line), Docs'
  text formats (the `invalid-bytes` warning) and Sheets' CSV, TSV and JSON (`invalidBytes` of the
  opened workbook, in the opening notice) then say so at opening, and the first Save is a
  Save As (`onSaveAsFirst`; shell.md, A file that must not be saved over), so the original
  stays. No byte is mapped to a private character. The CLI's text commands refuse such a file;
  `convert`, `create` and `sheet read` of a CSV, which leave the file as it is, warn
  `invalid_bytes`.
- `encodeText(text, encoding, bom)` writes every encoding. The legacy ones go through a
  reverse table built once per encoding from `TextDecoder` (no encoder library); it
  returns `null` when the text has a character the encoding cannot hold. Of a character's two
  codes it writes the one the WHATWG encoder does, so other programs' files come back unchanged
  (GB18030's € is A2 E3, never 80; `every code an encoder of GBK, Big5, Shift-JIS or EUC-KR
writes comes back unchanged`). GB18030 also
  writes its four-byte forms: those of the BMP come into the same table, those above it
  (emoji) are computed, so every character the browser's GB18030 decoder reads fits in it (a
  few private-use code points the decoder maps elsewhere do not). EUC-JP writes the rarer
  characters it reads from three bytes (`EUC-JP writes every rarer character it reads from
three bytes`).
- Only `TextDecoder` and `TextEncoder`; no tables are shipped.

Code & Text (`apps/code`):

- **Find and Replace** take their text as typed: `\n` and `\t` mean a line end and a tab only with
  Regular expression on (`tests/chrome.test.ts`: `find and replace is literal unless it is a
regular expression`). A selection of several lines goes into Find as `one\ntwo` and is still found as
  those lines (`Find takes a selection of several lines, also when it opens again`).
- The status bar's encoding and line-ending labels become **pickers** (a button that
  opens a small menu, keyboard reachable, `aria-haspopup="menu"`).
- **Encoding picker.** Two groups: _Reopen with encoding_ (reads the file's bytes again
  in the chosen encoding; disabled once the text is edited or for a new file) and _Save
  with encoding_ (the encoding the next Save writes; Reopen with encoding keeps an encoding
  chosen there, and choosing the original back is a change like any other). The label shows the read encoding,
  and "GBK → UTF-8" when Save writes another one (the short name: the part before a
  parenthesis). The agent surface reports the file as read and, when it differs, the
  encoding Save writes.
- **Save writes UTF-8 by default**: a file read in a legacy encoding or in UTF-16 without
  a BOM saves as UTF-8 (no BOM) unless the user picks its original encoding under _Save
  with encoding_. UTF-8 and UTF-16 files with a BOM keep theirs. An unedited file whose
  save encoding was not changed still goes back byte for byte, and so does one whose edits were
  all undone (the tab stays unsaved until that Save; shell.md, Save state); the next edited Save
  is still in UTF-8.
- When the chosen save encoding cannot hold a character, Save is refused and writes nothing
  (coordinator decision, 2026-12-07: a file is never rewritten in another encoding unasked):
  the save fails with "Not saved: some characters do not exist in {encoding}. Choose another
  encoding under Save with encoding." (`notInEncoding`), the status line shows the same, and
  the tab stays unsaved. The recovery copy is in UTF-8 meanwhile (quality.md, Recovery copies)
  and names both encodings in its type
  (`text/plain;x-save-encoding=utf-8;x-chosen-encoding=windows-1252`): the restored tab keeps
  the chosen encoding, so its Save still writes that or nothing, and its first Save asks where
  (`saveAsFirst`), so the file is never rewritten in another encoding unasked.
- A capture written in an encoding other than UTF-8 (a recovery copy or a saved file) names
  it in its type (`text/plain;x-save-encoding=gb18030`); a tab restored from it after a
  reload reads it in that encoding and keeps it as the save encoding, so the next Save does
  not fall back to UTF-8. A file's own `charset` parameter is not such a choice. An unedited
  file reopened in an encoding other than the detected one names that encoding, so a
  reload reads it as the user chose (`an unedited file reopened in another encoding keeps
that reading after a reload`).
- **Line-ending picker**: LF or CRLF. The label shows what most of the file's line breaks
  are (CRLF when CRLF breaks are at least as many as bare LF ones; a file with neither is
  LF); choosing the other converts every line ending, counts as an edit (one undo step) and is
  what Save writes. A new file is LF. The editor splits lines on that one ending only (review
  2026-12-17):
  - a mixed file opens with every line break shown as one; an unedited file still saves
    byte for byte, and the first edit writes the label's ending throughout;
  - a lone CR (a progress-bar log, classic Mac text, a CR inside a quoted CSV field) is no
    line break: it stays in its line, drawn as a special character, and is written back
    unchanged after an edit elsewhere;
  - text typed, pasted, dropped or inserted by the agent takes the file's ending;
  - the Markdown outline counts the editor's own lines, so a heading goes to its line.

Acceptance (`packages/platform/tests/text.test.ts`):

- `GBK, Big5, Shift-JIS and EUC-KR text is detected and decoded`
- `Shift-JIS and EUC-KR text is told from GBK by its kana and hangul, without a hint`
- (`text-detection.test.ts`, a table of eight Western languages, Chinese in both scripts,
  Japanese, Korean, Czech, Polish, Russian and Greek; each as a line, a list, CSV, quoted CSV,
  code, SQL, HTML and long prose, at even and odd lengths, with every UI language) `… files
open as Western`, `… files open in their own encoding, whatever the UI language`, `… files
open as Western, never as East Asian text`, `small Western files with quotes and & keep their
encoding`, `a UTF-8 file cut inside a character stays UTF-8`
- `the preferred encoding breaks a tie between legacy encodings`
- `UTF-16 without a BOM is detected in both byte orders`, `long Chinese, Japanese and Korean
UTF-16 without a BOM is detected in both byte orders`, `binary that is even in length and holds
letters or Chinese is not read as UTF-16`
- `binary bytes are still refused`
- `a legacy encoding writes back the bytes it read`
- `a character the encoding cannot hold makes encodeText return null`
- `GB18030 writes the characters only its four-byte forms hold`

Acceptance (`apps/code/tests/encoding.test.ts`):

- `a GBK file opens readable and saves as UTF-8 by default`
- `Save with encoding keeps the original encoding on request`
- `a Save in an encoding that cannot hold a character is refused and writes nothing`
- `Reopen with encoding reads the bytes again and is disabled after an edit`
- `Reopen with encoding keeps a chosen save encoding`
- `an encoding chosen back to the original while a save writes is the next save's`
- `the line-ending picker converts CRLF to LF and back`
- `pasting LF text into a CRLF file inserts CRLF lines`
- `a file with one CRLF line among LF lines opens as LF lines`
- `a lone CR survives an edit elsewhere`
- `the outline goes to a heading's own line in a mixed file` (`apps/code/tests/chrome.test.ts`)
- `an unedited file is saved byte for byte`
- `a file whose edits were all undone is saved byte for byte`
- `a Save after undoing every edit leaves the next edited Save in UTF-8`
- `a line-ending change is one undo step`
- `random edits of … undo and redo to the same text and bytes` (`apps/code/tests/undo-walk.test.ts`)
- `a recovery copy keeps the chosen save encoding after a reload`
- `text the chosen encoding cannot hold is in a UTF-8 recovery copy, which keeps the choice`
- `a file's own charset parameter is not a save encoding the user chose`
- `a file with a byte that is not UTF-8 says so, and its first Save asks where`; in Docs `a text
file with a byte that is not UTF-8 says so, and its first Save asks where`
  (`apps/docs/tests/native-derived-document.test.ts`)

Acceptance (`apps/sheets/tests/csv-import.test.ts`, existing tests keep passing):
`CSV import detects legacy encodings through the platform's detector`.

E2E (`e2e/web/code-encoding.spec.ts`): `a Windows-1251 file is read with Reopen with encoding
and saved back in it`, `a GBK text file opens readable and the status bar
pickers change the encoding and the line endings`.

## 2. Unknown files

A file no editor or viewer claims is never just refused.

- **Sniffing** (`apps/web/src/unknown-file.ts`, the only module that decides; the shell
  calls it where `kindForFile` gave nothing). A table of magic bytes names the format:
  ZIP (and, by its first entries, DOCX, XLSX, PPTX, EPUB, ODT, ODS, ODP, JAR/APK, and a
  `.glad` by its stored `mimetype`, which opens in Design: test "a .glad package without a
  name or type opens in the design editor"; editors/design.md, The .glad file), PDF,
  PNG, JPEG, GIF, WebP, BMP, ICO, TIFF, PSD, HEIC/AVIF, MP4/MOV, WebM/MKV, MP3, WAV,
  FLAC, OGG, MIDI, 7z, RAR, gzip, TAR, TTF/OTF, WOFF, WOFF2, SQLite, ELF, PE (exe/dll),
  Mach-O, WASM, CFB (old Office), RTF, glTF binary (the whole GLB header: `glTF`, version 2,
  a total length that holds a chunk, and a first chunk of type `JSON`; the four bytes `glTF`
  alone name nothing, test "only a real GLB header names glTF binary; four bytes glTF alone
  do not"). `sniffFile(bytes)` returns
  `{ id, label, kind? }`: `label` is the format's own name (not translated), `kind` the
  editor or viewer that opens such a file, when one is registered on this build
  (`fileKind` of a canonical name such as `x.zip`; the module has no list of kinds of its
  own, so viewers that merge later are picked up without a change here). As built, the
  byte table itself is `sniffMagic` in `@gladoffice/platform/magic` (no kinds, no
  decompression), so the hex viewer names the type without importing the shell, and the
  image editor's decoder reads TIFF, PSD, GIF and HEIC from it too (`sniff` in
  `packages/image-editor/src/codec.ts`). An ISO file (`ftyp`) is AVIF when any of its brands
  (the major one and the compatible ones inside the `ftyp` box) is `avif` or `avis`, else
  HEIC when any is a HEIF brand (`heic`, `heix`, `hevc`, `hevx`, `heim`, `heis`, `mif1`,
  `msf1`), else named by its major brand (test "an ISO file is HEIC or AVIF by any of its
  brands, AVIF first");
  `routeFile(file)` applies the order below and is what Open, a drop, a recent file and
  the agent's `openBytes` and recent list call. As built (Budgets): `routeFile` is a few
  lines in `apps/web/src/route-file.ts`, async; it answers step 1 itself and loads
  `unknown-file.ts` (and with it the magic table) with a dynamic `import()` only for a file
  that step does not place. Home's recent tiles never read bytes beyond `kindForFile`: a
  file it does not place shows the hex tile.
- **Routing**, in this order:
  1. the extension or MIME type names a kind (`kindForFile`, unchanged);
  2. the magic bytes name a format an editor or viewer opens: the file opens there, and
     the shell says "{name} looks like a {format} file; opened with {app}";
  3. the content decodes as text (`decodeText`, section 1; the legacy reader loads only
     when the bytes are not UTF-8 or UTF-16 with a BOM): Code & Text, **whatever the
     extension** (the `binaryExtensions` and MIME guards no longer stop a file whose
     bytes are text);
  4. otherwise the **hex viewer**.
- **Hex viewer** (kind `hex`, `packages/viewer-hex`, on `@gladoffice/viewer-kit`; Apache-2.0,
  own code). Above the dump one notice line: "This format cannot be opened; shown
  as hex", the file size and the detected type ("Unknown" when the table has no match).
  When the user chose the hex viewer for the file (Open a file as hex, below) the line holds
  only the size and the type: the shell passes `EditorContext.chosen`, and the old sentence
  stays for the automatic fallback (owner decision, 2026-11-15). Not kept across a reload.
  The dump is the classic three columns (offset, 16 bytes in hex, the bytes as ASCII with
  `.` for the rest), monospace, **virtualised**: only the visible rows are in the DOM, so
  a 64 MiB file scrolls smoothly. Keyboard: the arrow keys, Page Up/Down and Home/End move
  the cursor, and the dump follows it.
  **Editing** (2026-12-31) overwrites bytes and never changes the file's length: a click or
  the keys choose a byte, framed in both columns with its offset and value at the end of the
  notice line, and two hex digits replace it and go on to the next. ⌘Z and ⇧⌘Z (Ctrl+Y) take
  one byte at a time. Only the changed bytes are kept beside the opened file
  (`src/edits.ts`), so typing in a large file copies nothing; a save and a recovery copy
  build the whole file. The kind has `editsFile` in the shell registry: unlike every other
  viewer its tab saves in place, keeps recovery copies and versions, takes the edit lock and
  is blocked while another window edits the file. Save As writes the same bytes under another
  name, in no other format. Not in it: inserting and deleting, typing in the ASCII column,
  search, and an edit by the AI or the CLI (a program changes bytes with its own tools).
  No Home card of its own and no New link (a blank hex file cannot be made). Since 2026-11-15 (owner decision) it is on the
  Other viewers/editors page like the other viewers, last, as **Hex editor** with "Open a file as hex" where
  the others list their extensions: choosing it asks for any file (no type filter) and opens
  each file picked in the hex viewer whatever its type, never routed elsewhere; Home's Other
  viewers card names it too (viewers.md, Shell). It is an `EditorKind` so tabs, recent files and
  recovery of open tabs work; its tile has its own colour (owner-delegated, 2026-11-12):
  base `#f0b7cf` with the lucide `binary` glyph in `#651537` (a dark glyph on a soft tile,
  like every viewer's), accent light `#c22869` (hover `#a01f56`), accent dark `#f0b7cf` (hover
  `#f6d3e2`); tokens `--kind-hex*`. Its File button and accents take its accent, as every
  viewer's do (shell.md, Kind colours).
- The old "cannot open this type of file" notice stays only for an empty file and for a
  file over the size limit (the shell has no size limit of its own today).
- An outside agent's `openBytes` (control path) opens what an editor or viewer reads,
  sniffed or text, and still answers `unsupported` for a file that would only be hex.

Acceptance (`apps/web/tests/unknown-file.test.ts`):

- `magic bytes name ZIP, EPUB, MP4, PDF, PNG and the other listed formats`
- `a ZIP holding an OOXML or EPUB part is named by what it holds`
- `a file with a wrong or missing extension opens in the editor its bytes name`
- `text opens in Code & Text whatever the extension`
- `anything else routes to the hex viewer`

Acceptance (`packages/viewer-hex/tests/hex.test.ts`):

- `rows show offset, hex bytes and ASCII`
- `only the visible rows are rendered for a large file`
- `the notice shows the size and the detected type`
- `the hex viewer offers no Save As formats`
- `a file the user chose to open as hex shows only its size and type`
- `an overwritten byte changes no other and leaves the file it opened alone`
- `undo and redo take one byte at a time, and typing ends the redo`
- `a character of the hex column names its byte`
- `the agent reads the edited bytes and the opened file's type`
- `digits typed overwrite the byte at the cursor, and undo takes them back`
- `a file open in another window takes no edit`

Shell (`apps/web/tests/workspace-viewers.test.ts`): `the hex viewer saves its edits into the
file and keeps a recovery copy`.

E2E (`e2e/web/unknown-file.spec.ts`): `a binary file with an unknown extension opens as
hex with the notice`, `hex digits typed overwrite the byte clicked, undo takes them back and
Save writes them`, `a text file with a binary extension opens in Code & Text`,
`a PNG named .dat opens in Image with a notice`.

## 3. Image: size, quality and more formats

Moved to [image-editor.md](image-editor.md) (Full image editor › Formats: Image size,
Quality, ICO and BMP out, GIF frames, Export frames), 2026-11-11: they are built with the
full image editor's format work, so that one hand changes `src/codec.ts`. Batch images
(below) is built after them and reuses the image editor's public exports.

## 4. Batch images

Built by the conversions line **after section 3 has landed**, in new files only: it reuses
the image editor's `decode`, format worker and encoders (ICO and BMP included) through
the package's public exports and adds no code to the editor's existing files beyond the
File menu hook.

**Batch convert…** in the Image app's File menu: a dialog over several chosen files. Outside
the editor, pictures are converted by the shell's Batch convert tool (section 10), which runs
the same `convertPictures` with the same options.

- Options: target format (PNG, JPEG, WebP, AVIF, TIFF, BMP, ICO, or "Keep"), quality
  (when the format has one), and resize: none, percent, or fit within width × height
  (never enlarges).
- Each file decodes through the editor's `decode`, resizes and encodes through the same
  encoders (the format workers); up to four files are processed at once (native-compute.md,
  Multi-core batch) with a progress line ("3 of 12", the files started) and Cancel. A file that cannot be read is listed with its reason and
  skipped.
- Output: one ZIP (`fflate`) named `images.zip`, handed to the shell's export (it picks
  the destination); a single file is exported as itself.

As built (2026-11-12), in `packages/image-editor/src/batch/`: `batch.ts` (the plan and
the run, with the codecs passed in: the editor's own from `@gladoffice/image-editor/codec`
in the app; `uniqueName`, `pictureReasons` and `batchOutput` shared with Batch convert,
section 10) and `BatchDialog.svelte`. `@gladoffice/image-editor/batch` is `batch.ts`, for
the shell's Batch convert runner; `open.ts` and `BatchModal.svelte` are deleted (2026-11-16).

- The dialog: Add images… (several at once; the picker accepts what the Image editor
  opens), the chosen files with a Remove button each, Format (Keep, PNG, JPEG, WebP, AVIF,
  TIFF, BMP, ICO; WebP only where the browser writes it), Quality 1–100 for JPEG, WebP and
  AVIF (starting at the editor's Save As values) and for Keep, Resize (None; Percent,
  1–400; Fit within width × height px), the progress line, Close, Convert, and Cancel while
  it runs. Each file's progress ("1 of 3") paints before that file is read (`nextPaint`
  after each progress report in `convertPictures`; owner rule, 2026-11-12). After a run the skipped files are listed with their reasons (the editor's own
  message for HEIC, JPEG XL and a RAW without preview; else "This file cannot be read as
  an image."); with nothing skipped the dialog closes once the file is exported.
- Keep writes each file in its own format when the editor writes it (by the decoded type,
  else the extension; its own extension is kept), else PNG; with a quality this is
  "compress only" (the quality applies to the JPEG, WebP and AVIF files). Output names take
  the new extension and are made unique (`a.webp`, `a-2.webp`). The ZIP is stored, not
  deflated. Cancel finishes the current file and exports nothing; closing the dialog
  cancels too.
- In the Image tab the dialog opens beside the canvas like Image size and hands the result
  to the shell's export. (Until 2026-11-16 the Other viewers page opened it in a modal as
  **Batch convert images**; that button is gone, replaced by the Batch convert card and
  page, section 10; `open.ts` and `BatchModal` are deleted with it, and
  `@gladoffice/image-editor/batch` is now `batch.ts`.) The dialog, `batch.ts` and `fflate` load on use
  (`pictureBatchErrors` in `tools/check-web-build.mjs`).

Acceptance (`packages/image-editor/tests/batch.test.ts`):

- `several pictures convert to the chosen format into one ZIP`
- `fit within never enlarges and keeps proportions`
- `an unreadable file is skipped and reported`
- `Cancel stops after the current file`

The dialog (`packages/image-editor/tests/batch-dialog.test.ts`): `the batch dialog lists
the chosen files and hands one ZIP to the export`, `WebP is not offered where the browser
cannot write it`, `the batch Convert shows each file's progress before that file is read`; the Other viewers page no longer has the tool (`apps/web/tests/components/viewers-page.test.ts`: `the
Other viewers page has no Batch convert button`).

E2E (`e2e/web/image-batch.spec.ts`): `Batch convert turns two PNG files into a ZIP of
WebP files` (PNG on WebKit, whose canvas does not write WebP).

## 5. Data and subtitle conversions (Code & Text Save As)

Code & Text gets `saveFormats()`: the file's own format, plus:

| Open file       | Save As offers            |
| --------------- | ------------------------- |
| `json`          | YAML, TOML, XML, CSV, TSV |
| `yaml`, `yml`   | JSON, TOML, XML, CSV, TSV |
| `toml`          | JSON, YAML, XML           |
| `xml`           | JSON, YAML                |
| `csv` (as text) | JSON, YAML, XML, TSV      |
| `tsv` (as text) | JSON, YAML, XML, CSV      |
| `srt`           | VTT                       |
| `vtt`           | SRT                       |

- `apps/code/src/convert/` holds the mapping (own code): `data.ts` (text → value →
  text), `xml.ts`, `csv.ts`; subtitles go through `@gladoffice/subtitles-core`
  (`convertText` of `/document`; [subtitles.md](subtitles.md)). `yaml` (ISC) and `smol-toml` (BSD-3-Clause)
  parse and write YAML and TOML; both load only when a conversion needs them. XML reads
  through `DOMParser` and writes through our own serializer.
- **Value rules.** JSON output is indented by two spaces. CSV out needs a list of records
  (an array of objects, or of arrays, or an object whose only list is one): the header
  is the union of the keys in first-seen order; nested values are written as JSON text.
  CSV in gives an array of objects keyed by the header row, with numbers, `true`, `false`
  and empty cells typed. A cell becomes a number only when the number writes back as the
  same text (`42`, `-0.5`); `980.00`, `1e3` and `007` stay text, so no digit a person wrote
  is lost (trial, 2026-12-11: `CSV numbers that would not write back the same stay text`). A
  header row naming a column twice is refused with the name, as one would overwrite the other
  in every object. An empty header cell (or none, in a row wider than the header) is no name:
  its column is left out of the objects, and refused with its number when it holds a value (two such columns would overwrite each other;
  2026-12-16, `a column with values but an empty header cell is refused; an empty one is left
out`). CSV ↔ TSV skips the value: the same rows of text cells with the
  other delimiter, so duplicate headers, big integers and a header-only file stay as they
  are (`CSV and TSV swap delimiters cell by cell, as text`). An empty file has no rows.
  A quoted empty field alone on the last line counts as a row even without a line ending
  (`CSV and TSV keep a final quoted empty record`, `swapping CSV and TSV leaves an empty file empty`).
  TOML out needs an object at
  the top; `null` is left out.
  A missing field stays blank
  (`CSV leaves missing constructor fields empty`). JSON and YAML exchange plain
  decimal integers without rounding (`JSON and YAML keep large integer IDs in both directions`).
- **XML mapping.** An element becomes an object: attributes as `@name`, text as `#text`,
  child elements by name, repeated names as arrays; an element with only text is its
  string. Character references protect carriage returns
  in text and tabs and line breaks in attributes (`XML keeps line breaks and tabs of attributes and carriage returns of text`).
  Only child elements count towards repetitions (`XML reads constructor as a child name`).
  The document is `{ rootName: … }`. To XML: an object with one key is the root
  element, anything else is wrapped in `<root>`; array items repeat the element (`item`
  inside an array at the top). Comments and processing instructions are not kept.
- **Subtitles.** SRT ↔ WebVTT: the header, cue numbers, `,` ↔ `.` in times, cue
  settings and `NOTE` blocks dropped towards SRT; text and basic tags (`<i>`, `<b>`,
  `<u>`) kept. As built: towards WebVTT the cue numbers are dropped too (they are
  optional there); towards SRT, cue identifiers, `STYLE` and `REGION` blocks go as well,
  times gain their hours, and character references (`&amp;`, `&lt;`, `&gt;`, `&nbsp;`,
  numeric ones) become characters; other tags (voices, classes, `<font>`) and `{\an8}`
  overrides are dropped both ways. Since 2026-11-18 (one subtitle module, audit D1) towards
  WebVTT `&`, `<` and `>` in the text are escaped (an SRT's bare `&` used to stay bare,
  which WebVTT does not allow), `&nbsp;` becomes a no-break space (it was a space), a cue
  whose end is not after its start is left out, and blank lines inside a cue go. The CLI's
  `convert` has the same two routes on the same functions (`srt→vtt`, `vtt→srt`): the same
  file gives the same bytes. So do the data conversions (Headless exports, Data).
- As built: the file's own format is first and stays the default (a `.yml` file keeps
  `.yml`); a file outside the table offers no Save As formats. Converted files are UTF-8
  without a BOM with LF line endings; CSV out uses commas. The status line reads "Not
  saved as {format}: {reason}"; the shell's save-failed message says the same.
- A source that does not parse, or data the target cannot hold, writes nothing and shows
  the parser's message with its line in the status line.
- **A lossy conversion writes a copy** (owner decision, 2026-11-13; shell.md, Save as
  type). Every target but one drops something the source holds (comments, `null`, value
  types, XML comments and processing instructions, cue numbers, settings and tags), so it
  is an export format (`SaveFormat.export`): the copy is written and the tab stays on its
  file, name, format, unsaved state and undo history. Only JSON to YAML, where YAML holds
  every JSON value, is no export format: it follows shell.md, Save as type (a copy too,
  unless the tab has no file of its own yet, which then reopens on the saved file). The file's
  own format is never an export format. Acceptance: `only JSON to YAML is a lossless
conversion; every other one writes a copy`.
- `.srt` and `.vtt` open in the Subtitle editor, or in Code & Text through Open with
  (subtitles.md, 9; viewers.md, More formats; this package adds the
  two extensions only when that one has not landed).

Acceptance (`apps/code/tests/convert.test.ts`):

- `JSON, YAML and TOML convert into each other and back`
- `XML maps attributes, text and repeated elements, and back`
- `a list of records becomes CSV with the union of keys, and CSV becomes typed records`
- `data that does not fit CSV or TOML is refused with a reason`
- `SRT becomes WebVTT and back`
- `Save As writes the matrix subtitles as the CLI convert does` (on
  `e2e/fixtures/conversion-matrix/matrix.srt` and `matrix.vtt`; the CLI matrix rows
  `srt→vtt` and `vtt→srt` expect the same text)
- `packages/subtitles-core/tests/cues.test.ts`: `with basic tags, <i>, <b> and <u> stay and
the text around them is escaped`, `SRT to WebVTT and back keep basic tags and write LF`
- `Save As offers the conversions of the open file's format`
- `only JSON to YAML is a lossless conversion; every other one writes a copy`
- `the YAML and TOML libraries load only on a conversion`

E2E (`e2e/web/code-convert.spec.ts`): `a JSON file saves as a YAML copy that opens as YAML`,
`an SRT file saves as VTT`, `a JSON file saved as CSV writes a copy and the tab keeps
its JSON`.

## 6. Sheets: JSON and HTML

- **Open JSON as a sheet.** `.json` gets Sheets as a second editor (Open with; Code &
  Text stays the default; no strip above the editor). An array of objects, an array of
  arrays, or an object with a `rows` list (or whose only list is one) becomes one sheet:
  the header row is the union of keys in first-seen order, nested values are JSON text,
  `true` and `false` become TRUE and FALSE. It goes through the existing CSV open path
  (`openCsv`), so types are read as for CSV, and the file keeps its identity: Save
  writes it back as JSON. A cell nobody edited keeps its original JSON value and type on
  that save (the string `"42"`, `"TRUE"`, a nested list, a `null` or `""` key): the tab hands
  the JSON it opened from to the writer, which writes a source value wherever the cell
  still holds what the open made of it (the same text shown, or the same number or
  boolean, compared cell by cell at the same row and column); an edited or emptied cell is
  written from the sheet. A number typed
  over a string `"42"` as 42 again keeps the string. Where rows or columns were deleted,
  inserted or sorted, a cell takes the source value its own column (known by its heading) had
  for what it holds: `"zip": "12345"` stays a string wherever its row goes, and a value typed
  like one the column already had is written as that one was. An empty cell that moved is
  `null` or `""` only when every empty cell of its column was.
  **Save never drops what the table does not show.** Only a list of records that comes back
  whole is saved in place (`jsonSavesWhole`, checked in the engine worker as the file opens).
  For any other file the first Save is a Save As (`onSaveAsFirst`; shell.md, A file that must
  not be saved over): records inside an object, a list of lists, a number with more digits than
  a double holds, a key given twice in one record, a heading a cell shows otherwise (blank, a
  carriage return, a number written another way), blank records at the end, more rows or columns
  than a sheet has, a column with two values that a cell holds alike (`"1.1"` and `"1.10"`,
  `1` and `"1"`: a moved row could not tell which it had). As the
  save dialog opens, a toast in the editor says why, for 10 s ("This file holds more than the sheet
  shows, so Save asks for a new file."; also for a CSV or TSV that a sheet cuts), not in a Save As
  or an AI's save. An outside agent's `document_save` of such a tab, whose bytes would go over
  the file, is refused and names `document_save_as` with `json`. A tab restored from its
  recovery copy, a workbook that no longer holds the JSON's own values, always saves elsewhere
  first (shell.md, Restore). Other JSON (an empty list, a list of plain values, an object
  with no or several lists) fails to open with "This JSON is not a table" (the tab's
  failure panel); Code & Text still opens it. `@gladoffice/sheets-core/json-table`
  (own code) holds both directions and loads only when a `.json` file opens in Sheets
  or a sheet saves as JSON; the CLI's `convert x.xlsx --to json` writes the same records
  (CLI matrix).
- **Save As JSON** (`saveFormat_json`, in every workbook's Save as type list, after its
  package format): the active sheet's used range as an array of objects keyed by the
  first row (a blank heading is named by its column letter, a repeated one numbered:
  `Name 2`; numbers and booleans typed (the text TRUE or FALSE, which is how a boolean arrives through
  the CSV path, counts as a boolean), a number under a date, time or elapsed-time format as
  the ISO text the CLI's CSV writes (Workbook to CSV values), other cells as displayed,
  empty cells left out),
  indented by two spaces, UTF-8 without a byte-order mark. Like CSV it keeps only the
  active sheet's values, so the CSV/TSV loss warning (Save as JSON? / Save as .xlsx)
  asks first. A workbook saved as JSON reopens on the saved file in Sheets (shell.md,
  Save as type); a recovery capture stays an xlsx.
- **Export HTML** (File › Export HTML…, and `html` in the workspace control's exports):
  one standalone page with a heading and a table per visible sheet (chart sheets left
  out; values as displayed, merged cells, basic cell formats, gridlines), laid out by
  `print-html.ts` over the used range; no scripts, no pictures, no external requests.
  It is an export, like PDF, not a Save As type: Sheets does not open HTML, so a Save As
  could not reopen the tab on it. A sheet over the print layout's 50,000 cells, hidden
  rows and columns not counted, is refused with a reason. The writer (`apps/sheets/src/renderer/table-export.ts`) loads
  on the export. `convert x.xlsx --to html` (CLI and MCP) writes the same page
  (`@gladoffice/sheets-core/workbook-html`, shared with the editor) from the visible
  sheets' values as displayed, the cells the CSV export writes; it has no grid layout in
  Node, so its tables have no merged cells or cell formats, and charts and pictures are
  left out as in the app. A right-to-left sheet has column A at the right, and each cell reads
  from its own first letter (`packages/cli/tests/xlsx-html.test.ts`: `the HTML of a right-to-left
sheet has column A at the right`). Hidden rows and columns stay out of the page, in the app and in
  the CLI, as on paper (spreadsheet.md, Hidden rows and columns on paper); CSV, TSV and JSON
  keep them.

Acceptance (`packages/sheets-core/tests/json-table.test.ts`, `apps/sheets/tests/html-export.test.ts`):

- `an array of objects opens as a sheet with a header row`
- `a rows object and an array of arrays open as a sheet`
- `JSON that is not a table is refused`
- `the active sheet saves as an array of typed objects`
- `a date or time cell saves as ISO text`
- `a JSON cell nobody edited saves its original value`
- `a JSON row or column that moved keeps the values nobody edited`
- `only a list of records that comes back whole is saved in place`; in
  `apps/sheets/tests/web-bridge.test.ts`: `a JSON file with more in it than its table is never
saved over unasked`; in `apps/web/tests/workspace-recovery.test.ts`: `a text file restored from
a workbook copy is never saved over unasked`; in the browser
  (`e2e/web/save-over-original.spec.ts`): `a JSON list opened in Sheets saves over its file`,
  `a JSON file with more in it than its table saves elsewhere and stays as it was`
- `a JSON text with a carriage return nobody edited keeps it`
- `the workbook exports one standalone HTML table per sheet`
- `the HTML export carries no script and no external address`
- `packages/cli/tests/conversion-matrix.test.ts › xlsx→html` (the visible sheets as
  tables, no script), `xlsx→html leaves hidden rows and columns out, and csv and json keep
them`; `packages/sheets-core/tests/workbook-html.test.ts › the page has a
heading and a table per sheet, every text escaped`

E2E (`e2e/web/sheets-json-html.spec.ts`): `a JSON list opens in Sheets through Open with
and saves back as JSON`, `JSON that is not a table does not open in Sheets`, `a workbook
exports as an HTML page`.

## 7. Slides and Design

- **Handouts (Word)** in the Slides Export dialog: one row per slide in a two-column
  table, the slide's thumbnail (PNG, 960 px wide) on the left and its notes on the right,
  the slide number above (a hidden slide stays out,
  [editors/design-slides-more.md](editors/design-slides-more.md), Hidden slides in exports);
  built with the existing DOCX writers (`markdown-docx` or
  `docx-engine`), loaded on the export.
- **All pages as one ZIP**: PNG and JPG export of more than one page gives one ZIP
  (`fflate`) of `<name>-01.png` …; a single page is still one picture.
- **Design → PowerPoint**: a design that is not a deck exports `.pptx` with one slide per
  page at the page's size in inches: a design px is 9525 EMU, a deck's 6350
  ([editors/design.md](editors/design.md), PDF and print page size).
- **Design → Word** in the Export dialog: phase 2 of
  [design-docx-export.md](design-docx-export.md) (the menu entry, loading the document's
  fonts first, progress per page).
- **Paste a table**: pasting HTML that holds a `<table>`, or tab-separated text of at
  least two columns and two rows, onto a slide or design page (no text being edited) adds
  a table element with that text, sized as Insert › Table sizes a new one, in one undo
  step; inside a text box the paste stays text. With text outside the table, or a second
  table, the clipboard pastes as its plain text, so nothing is dropped
  (`text around a table is not dropped: the clipboard pastes as its text`). As built: the HTML's table wins over
  the TSV and over the picture Excel also puts on the clipboard (one table, not two); the
  HTML is parsed into an inert document and only cell text (`<br>` and blocks as line
  breaks) and `colspan`/`rowspan` (as merged cells) are read. A merge stops at the end of
  its row group (`a pasted row span ends with its row group`). Inline `white-space: pre-wrap`
  keeps tabs and line breaks, and consecutive `<br>` elements keep blank lines
  (`pasted cells keep pre-wrapped text and consecutive breaks`). Of a longer table the first 500
  rows come in, and a toast says so (`a table longer than 500 rows says that its first 500 came
in`). Elements copied on the canvas
  mark the system clipboard (`application/x-gladoffice-elements`), so the editor's own
  copy wins over an older table there. `slides/paste-route.ts` decides synchronously;
  the parser `slides/paste-table.ts` loads on the paste that needs it.
- **Paste data** in the chart data dialog: a button that reads the clipboard's HTML
  table or TSV into the chart's data grid (first row series names, first column
  categories); also a paste into the grid itself does this. As built: the button uses
  `navigator.clipboard.read` (else `readText`); without permission it says to press
  Ctrl/⌘+V, whose paste event needs none. A grid smaller than two by two, or a clipboard
  with no table, leaves the data as it is and says "No table on the clipboard"; a single
  value pasted into a field stays in that field. Numbers, typed ones too, are read as the
  Region writes them (shell.md, Numbers in chart tables), a scatter chart's x values too;
  cells with a text that is no number are left empty and counted in a message. A scatter
  chart's row without an x keeps its values in the data sheet and is drawn nowhere: not on the
  canvas, in the .pptx or in any other export; when no row has a readable x, the points stand
  at 1 to n, as in Excel.

As built (2026-11-12):

- Handouts are written with `docx-engine`'s save path directly (a heading with the deck's
  name, then the table; each picture is a run of its cell), not through `markdown-docx`,
  whose tables cannot hold pictures. The slide's number ("Slide 3") and its picture are
  in the left cell, the picture three inches wide; the file is `<name>-handouts.docx`.
  Handouts are offered for decks only.
- The ZIP of all pages is `<name>-png.zip` (or `-jpg.zip`), its pictures stored, not
  deflated (they are compressed already); numbers are padded to at least two digits, more
  past 99 pages.
- A presentation has one slide size: Design → PowerPoint gives every slide the first
  page's size, and a page of another height is fitted to it with the layout-aware resize
  (`pptxDocument`, `packages/artboard/src/export/pptx-pages.ts`, which also scales a
  design's px to PowerPoint's). PowerPoint is offered
  for designs (not websites and apps) when the host can write it, as for decks.
- Word is offered for designs (not decks, websites and apps); see
  [design-docx-export.md](design-docx-export.md), Status.
- The editor control's `exportFormats` and `exportAs` (`packages/artboard/src/mount.ts`)
  add `zip` (every page as PNG), `handouts` (a deck), `pptx` (a deck or a design, when the
  host can write PowerPoint) and `docx` (a design).
- `fflate` already ships in the Slides and Design first open (procedural textures), so the
  ZIP adds no download; the handouts writer (`export/handouts.ts`) and the Word exporter
  (`export/docx.ts`, `pdf2docx`) load on their export.

Acceptance (`packages/artboard/src/export/handouts.test.ts`, `images.test.ts`,
`pptx-pages.test.ts`, `components/panels/panels.test.ts`,
`packages/artboard/src/slides/paste-table.test.ts`, `packages/artboard/src/chart/data.test.ts`):

- `handouts hold one table row per slide with its picture and notes`
- `several pages export as one ZIP of numbered pictures`
- `a design exports a PowerPoint file with one slide per page at the page size`
- `Design exports Word from the Export dialog after loading its fonts`
- `an HTML table and TSV text paste as a table element`
- `text pasted inside a text box stays text`
- `Paste data fills the chart grid from TSV and from an HTML table`
- `Paste data reads the numbers as the Region writes them`

E2E (`e2e/web/slides-conversions.spec.ts`, as built: `slides-convert.spec.ts` already holds
the office converter's Slides tests): `a deck exports handouts as a Word file`, `a deck
exports all pages as a ZIP of PNG files`, `a design exports as PowerPoint`;
(`e2e/web/slides-paste.spec.ts`): `a table copied from a web page pastes as a table`.

## 8. PDF

- **Images → PDF** also takes AVIF, TIFF, HEIC/HEIF and PSD (Add files, Create PDF
  and Combine: `apps/pdf/src/app/add-files/model.ts` lists them, so the file picker, drop
  and the empty state follow). Such a picture is decoded by the image editor's `decode`
  (`packages/image-editor/src/codec.ts`: TIFF and PSD in its format worker, HEIC on the
  page, AVIF by the browser) into pixels, which `imagesToPdf` takes as they are
  (`apps/pdf/src/engine/convert/pictures.ts`, `pictureToImage`). The decoder loads with a
  dynamic `import()` only when such a file is added. HEIC needs the browser's HEVC
  decoder (image-editor.md, Formats); where there is none (Chromium and Firefox on Linux,
  for one), the file is not added and the failure line says so, in the image editor's
  words: "Couldn't add photo.heic. This browser cannot open HEIC images. …" (acceptance:
  `PDF add-files build says a HEIC needs a browser that decodes HEVC`,
  `apps/pdf/tests/app/add-files-build.test.ts`). As built, the package exports no
  `decode`, so the PDF editor imports `codec.ts` by its path; it moves to a public export
  once the image editor has one. Other pictures keep the browser's own path.
- **JPEG orientation**: a JPEG keeps its coded picture in the PDF, without its camera data
  (office-hidden-data.md, Pictures in PDF, HTML and SVG exports), and PDF viewers ignore EXIF, so
  `imagesToPdf` reads the EXIF Orientation tag (IFD0, 0x0112, either byte order;
  `jpegOrientation` in `@gladoffice/ooxml-repair/jpeg`; the turns are in
  `apps/pdf/src/engine/convert/orientation.ts`) and turns or mirrors the picture on its
  page, which takes the picture's seen size (sides swapped for 5 to 8). The SVG editor's PDF
  turns it too; a turned JPEG put on an existing page is coded again upright.
- **`.txt` → Open with Docs**: `.txt` joins the editor choices
  (`apps/web/src/file-kind.ts`, id `text`: Code & Text default, Docs second), since Docs
  already reads plain text (`apps/docs/src/web/text-format-adapter.ts`). Like HTML and
  SVG, it has File › Open with and Home's menu, not the strip above the editor.

- **Running headers in PDF → Office** (`packages/pdf2docx`, furniture pass): a top or bottom
  line counts as a running header only when it repeats at the same place on most pages
  (verbatim, or with the physical page number in it); a single page's first line never does.
  Word takes such a line as its page header (the number as a PAGE field in the line's own font,
  size and colour) and Excel as each
  sheet's print header (`&P`). PowerPoint has no header seat and a slide is its page, so
  every slide keeps its page's lines, running headers included (2026-11-19; before, they
  were removed from every slide and lost). A line leaves the page only when it is written in
  the header or footer; a third repeated line stays in the text of every page. The one
  exception is a line that is only a page number and counts with the pages. Where Word would
  count otherwise (numbering from 5, or i, ii, iii), the PAGE field gets that start and format when
  the same numbering holds on every page that has one, in one place, those are at least 80 % of the
  pages, and no other page number is in the header or footer (2026-12-30; test: `page numbers from another number,
or i, ii, iii, become a PAGE field that counts as they do`). Numbers that start anew, as 1, 2, 3 after
  i, ii, get a new section there with a start of its own (2026-12-31): each part has two numbered pages
  or more and the same text around the number, and pages without a number before a part's first one
  belong to it while its count allows. Otherwise the line is removed from Word's text; Excel keeps it
  in its cells (2026-12-22). In a tagged PDF such a line stays when the page's
  structure tree holds it: Word and others tag what belongs to the text, such as a table's years
  2022, 2023, 2024, and mark a page number as an artifact (2026-12-30; test: `a tagged number
that counts with the pages stays in the text`). Without tags the two look the same, and
  the line counts as a page number.
- **Links in PDF → Word** keep the annotated text clickable across lines, including inside
  table cells and text boxes. External links use the same allowed schemes as PDF extraction.
- **Tagged tables in PDF → Excel**: a borderless table with tagged cells uses their order in each row, so a header spanning a narrow gap cannot join two numeric columns.
  - `PDF to Excel separates tagged prices and totals and keeps multiword cells`
- **Tables without lines whose rows stand far apart** (`packages/pdf2docx/src/glad/spaced-rows.ts`,
  2026-12-31): three rows or more are one table up to a gap of 3.5 times their height when each has the
  same number of pieces, three or more, every column keeps one edge or its middle, and the pitch is
  even, except numbered entries whose last piece is a rising page number, which are a short contents
  list. Measured on the borderless-table detector's input from the 6,702 PDFs up to 1.5 MB of the test collection,
  with the PDFs' own table tags as the judge: tables found that are tables 625 → 627, tables found in
  text that is none 925 → 925, in PDFs without tags 229 → 232. A table with two pieces a row stays text. So does one whose
  narrow columns are read as one piece: splitting such pieces at the gaps their rows share gave one
  more right table and 11 wrong ones (listings of code, lines of repeated letters), so it was left out.
  - `rows far apart with the same columns and an even pitch are one table`
  - `rows far apart stay text when the pitch is uneven or the columns do not line up`
  - `a short contents list with its pages stays text`
  - `two pieces a row, or two such rows, are not enough`
- **Lists that look like tables without lines** (`packages/pdf2docx/src/glad/label-lists.ts`,
  2026-12-31): rows of a label and one text are a list, not a table of two columns. A label is a
  bullet (one sign, or the letter o), or a number, letter or roman numeral with its closing sign; 1.1
  counts beside such labels only. Any other label that ends in `.`, `)`, `]` or `|` ("Third.") counts
  when the next line above or below, at the list's own pitch, has one too with its text close by, which
  shows that a tab parts them. In Hebrew and Arabic text the labels stand on the right and only the
  first kind counts there.
  Each item is a paragraph of its own, in Word a list item where the label is one the converter
  numbers, else with its label as text; in Excel an item is one cell. Bare numbers with names (10 Ontario),
  numbers with values, bullets of different signs under one another (a legend), cells that the PDF tags
  as columns, and rows of more than two pieces stay a table. Measured as above: tables found in text
  that is none 925 → 204 (498 of the 721 gone are in nine test files of number formats), tables found that are tables
  627 → 619 (the eight are bulleted lists and check boxes inside a table's cells), in PDFs without
  tags 232 → 163, all of them lists; with labels on the right 204 → 202 and no other change. Not
  done: bulleted lists set side by side in columns, and text in columns so narrow that no other
  check knows it for prose. A rule for the latter (every column reads on from line to line) found 11
  wrong tables and no right one, but the text came out worse: beside a picture the lines run across
  both pieces, which the table keeps in order and two columns do not, and three columns under two
  wider ones ran into each other.
  - `bullets with their texts are list items, not a table of two columns`
  - `an item keeps the reference to its footnote`
  - `the letter o is a bullet in a list only`
  - `labels that are no Word list yet stay one paragraph each`
  - `labels on the right of Hebrew or Arabic text make a list`
  - `a label of any kind makes a list when the next line has one with its text close by`
  - `numbers, values and rows of more than two pieces stay a table`
  - `a legend of different signs stays a table`
  - `a value that is missing, or a caption above, does not make a list of a table`
  - `a list on a slide stays when a table of labels beside it is taken apart`
  - `lines far above a list are no items of it`
  - `labels drawn before their texts and a point lower keep their own texts`
  - `an item at the top of a page does not join the paragraph before it`
  - `a bullet between items of the level below stays a list item`
- **Running text in PDF → Excel**: a paragraph of more lines is one cell with those lines, and a
  column that no table sizes is as wide as its widest such paragraph
  (`a column of running text is as wide as its paragraphs`,
  `packages/pdf2docx/tests/glad/text-columns.test.ts`).
- **Links in PDF → Excel** (`packages/pdf2docx/src/glad/cell-links.ts`, 2026-12-25): a cell links to
  the site or page that its text links to; a page is cell A1 of the sheet that holds it. A cell
  holds one link in Excel, so the first is kept, and one longer than 2,079 characters is left out,
  as Excel calls such a file damaged. The converter's notes count the links left out.
- **Headings in PDF → Word**: a line that is bold as a whole and at least a tenth larger than
  the line beside it is a paragraph of its own. Where every paragraph is one line, all gaps are
  equally wide and do not tell where a paragraph ends
  (`packages/pdf2docx/tests/glad/heading-line.test.ts`).

Acceptance (`apps/pdf/tests/engine/convert.test.ts`, `apps/web/tests/file-kind.test.ts`,
`packages/pdf2docx/tests/glad/convert-pages.test.ts`):

- `AVIF, TIFF, HEIC and PSD pictures are decoded before they become PDF pages`
- `the picture decoder loads only for those formats`
- `a JPEG's EXIF orientation is applied when it becomes a PDF page`
- `a text file offers Docs under Open with`
- `a PDF page’s running header stays on its slide in PowerPoint`
- `Excel carries the running header as each sheet’s print header, page number as &P`
- `PDF to Word keeps partial and wrapped links in tables and text boxes`
  (`packages/pdf2docx/tests/glad/word-links.test.ts`)
- `PDF to Excel keeps links to sites and to pages, one to a cell, and counts those left out`
- `a two-page letterhead loses only the lines that became the header` and
  `only numbers that count with the pages are page numbers without a seat`
  (`packages/pdf2docx/tests/glad/furniture.test.ts`)

E2E (`e2e/web/pdf-images.spec.ts`): `a TIFF picture becomes a PDF page`.

## 9. Docs and Markdown → EPUB

As built (viewers.md, E-book › Docs and Markdown export to EPUB):

- **Docs**: File › Export › EPUB (.epub), after the two HTML formats
  (`exportEpub` in `apps/docs/src/renderer/file-export.ts`).
- **Code & Text**: File › Export as EPUB… for Markdown files only (`onExportEpub` in
  `apps/code/src/mount.svelte.ts`; the Markdown is made HTML by
  `@gladoffice/markdown-docx` first).

Docs' HTML is its HTML export's content with the notes at the end
([docs-export-lifecycle.md](docs-export-lifecycle.md), What an export leaves out); the CLI's Word →
EPUB writes equations as MathML, as its HTML does (`Word to EPUB writes its equations as MathML`).

Both hand the HTML to `@gladoffice/ebook/html-epub` (which writes through
`@gladoffice/ebook/epub-write`), loaded with a dynamic `import()` on that action. Heading 1
starts a chapter, and Heading 1 and 2 make the table of contents; pictures from `data:`
and `blob:` URLs are embedded (an unlinked first picture before any text is the cover), others are left out
with their alt text. A `data:` URL is decoded in place, never fetched: the app's CSP has no
`data:` in `connect-src`, so `fetch` refused every picture of a Docs EPUB until 2026-11-12
(the conversion matrix found 0 of 6 pictures of `06-images-inline.docx`). Pictures inline
in a line and in table cells are embedded like block pictures. The title is the one of a Word document's
Info; without one, from the File menu the file name without its extension, and
a conversion without a dialog (10.7, the CLI and MCP `convert`) takes the first heading's text, else the
file name (`firstHeading` in `@gladoffice/ebook/html-epub`; audit U19, 2026-11-18). The language is the
document's (that of Info, else Docs detects it from the text, falling back to the UI language); a Markdown
file's is the UI language.

What a book takes from a Word document beside its words (2026-12-30), decided once for Docs, its
assistant, the CLI and MCP by `documentBook` (`packages/docs-core/src/book-export.ts`):

- **Info**: title, authors (`dc:creator`) and language; no authors when Inspect
  Document removed the personal information.
- **Cover page**: one from Word's Cover Page gallery or from ours is a page of its own before the first
  chapter (`epub:type="titlepage"`), without the page break after it. Its first picture is the
  book's cover; a cover page that is only a picture is the cover alone.
- **Direction**: a right-to-left book turns its pages from the right
  (`page-progression-direction`). A document with most of its letters in vertical sections is a
  vertical book (`writing-mode: vertical-rl`), which turns that way too; one that mixes both is
  written in the way of most of its letters.
- **Styles** are the classes of one `style.css`, not `style` attributes, so that a reader's own
  settings win. No space above or below a block is over 96 px: a cover's title set far down its
  page would be alone on a phone's.
- **Notes**: a mark is a `noteref` and its text a `footnote`, which readers show in place.
- **What a book cannot hold** is named after the export (a notice in Docs, the warning
  `formatting_dropped` in the CLI and MCP): headers and footers, comments, hidden text, vertical
  text in a horizontal book, pictures that could not be read. There is no fixed layout.

One path makes the book (audit D15, 2026-11-18): `htmlToBook` takes the title (with
`headingTitle`, the first heading's text, else the given title) and `toc` (false: the
navigation lists only the chapters) for Docs, Code & Text and the CLI, and
`markdownToEpub(markdown, { title, language, headingTitle, toc, images })` in
`@gladoffice/ebook/html-epub` is the Markdown path Code & Text and the CLI share (`images`
lets the CLI embed pictures beside the file). The CLI's `convert` to EPUB (Markdown and
Word) has no UI language and no language option: the language is the one the text is
written in (`documentLanguage`, as Docs detects it), else `en`; until 2026-11-18 it was
always `en`.

Chapter markup (`packages/ebook/tests/html-epub.test.ts`)

- `EPUB preserves equations alone and beside text as MathML`
- `EPUB shows completed and open tasks before their labels`
- `EPUB links to headings in this chapter and the next`
- `styles are classes of one stylesheet, those of a drawing stay`
- `notes are marked as a reader shows them in place`
- `a cover page is a page of its own without the break after it; its picture is the cover`
- `a vertical or right-to-left book turns its pages from the right`
- `a picture that cannot be read is told`
- `a link to a heading that begins like a note is no note`

What a book takes from a Word document:

- `an EPUB has the authors and title of Info, the cover page apart, and a notice of what it lacks`
  (`apps/docs/tests/epub-export.test.ts`)
- `Word to EPUB takes the title and authors of Info, and says that headers are left out`,
  `a vertical Word document is a vertical book read from the right`,
  `a vertical section made longer decides the book`,
  `the authors are left out when Word removes personal information, a lost picture is told`,
  `a cover page of Word’s gallery is a page of its own, its picture the cover`
  (`packages/cli/tests/docx-epub.test.ts`)
- `the language of an EPUB is not that of its hidden text` (`apps/docs/tests/epub-export.test.ts`)
- `a book hangs a drawn list number at its width, and lays no vertical block on a page`
  (`apps/docs/tests/html-export.test.ts`)

Acceptance: `a document with headings saves as an EPUB with a table of contents`
(`apps/docs/tests/epub-export.test.ts`), `Markdown exports as EPUB`
(`apps/code/tests/chrome.test.ts`). The menu entries: `Docs File Export offers EPUB after
the HTML formats and dispatches it` (`apps/docs/tests/document-commands.test.ts`); the
module: `packages/ebook/tests/html-epub.test.ts`, with `keeps data: pictures where the
page may not fetch them (the app CSP has no data: in connect-src)`. E2E (`e2e/web/ebook.spec.ts`):
`a Docs document exports to EPUB`; (`e2e/web/docs-picture-exports.spec.ts`): `Docs Export
EPUB writes every picture of the document`.

## 10. Batch convert (every kind; owner, 2026-11-16, Alpha)

One tool converts many files of mixed types at once, through the same code as a manual
open and Save As or Export in each editor and viewer. It is a shell page, **Batch
convert**, at `#/convert` (shell.md, Batch convert page), reached from Home's Tools card ([tools.md](tools.md)). It
also converts a single file.

### 10.1 The capability table (`@gladoffice/platform/conversions`)

ONE shared, generated source says which kind opens which formats and which formats each
kind saves or exports to, plus the dedicated converters. The Batch convert page, its
runner, the CLI's batch summary and the Help site's conversion diagrams all read it;
nobody keeps a second copy.

- `packages/platform/src/conversions.json` is generated by `bun run gen:conversions`
  (`tools/gen-conversions.ts`) from the shell registry (`kindRegistry`,
  `apps/web/src/shell-registry.ts`; feature switches recorded per kind), the editors'
  Open with choices (`apps/web/src/file-kind.ts`) and each editor's and viewer's own
  Save As and Export lists. Each list lives in one pure module of its package that the
  editor's `saveFormats()`, `exportFormats()` or viewer `converters` are built from (for
  example `apps/docs/src/web/save-as.ts` `docsSaveFormats`, `apps/code/src/save-formats.ts`,
  `apps/sheets/src/web/sheets-converter.ts`, `apps/audio/src/formats.ts`,
  `packages/ebook/src/convert/index.ts`; where a list is still built inside a mount or an
  `open()`, it moves to such a module first and the mount uses it), so the editor and the
  table cannot drift. The option start values the Batch convert page shows (`settings`) come
  from the same modules, so the page loads no editor code for them (a static import of Audio's
  `formats.ts` split Audio's own chunks and broke its first-open budget, 2026-11-16). Runtime probes (WebP writing, WebCodecs AAC and Opus, the office
  converter's legacy formats) are recorded as a `needs` flag on the target, not decided
  at generation time.
- `packages/platform/src/conversions.ts` is the typed reader (data only, no browser
  global, `check:core-env`):

  ```ts
  type ConversionCategory = EditorKind | 'images' // `images` = image + svg via the picture batch
  interface ConversionTarget {
    /** the editor's SaveFormat id or export id ('docx', 'images', 'handouts', 'zip', …) */
    id: string
    /** the written file's extension, without the dot; what `?to=` and the target menus name */
    ext: string
    /** Save As (`save({ format })`), Export (`exportAs(format)`), a dedicated converter, or
     * `ui`: written only through an editor's own dialog, which nothing can drive */
    via: 'save' | 'export' | DedicatedId | 'ui'
    /** only for these source extensions (Code & Text's data formats, Slides' native pptm…) */
    from?: string[]
    /** only for this document kind of a .glad (deck, design, site, video) */
    docKind?: string[]
    /** a browser capability the target depends on, probed at run time */
    needs?: 'webp' | 'aac' | 'opus' | 'office-converter' | 'video-encoder'
    notice?: 'macros' | 'lossy' | 'converter'
    /** what its Save As asks for, with the editor's start values (the Image editor's
     *  QUALITY_START for JPEG, WebP and AVIF; Audio's BITRATES for MP3 and Ogg) */
    settings?: {
      quality?: { start: number }
      bitrate?: { choices: number[]; start: number }
    }
  }
  interface KindConversions {
    kind: EditorKind
    category: ConversionCategory
    feature?: FeatureSwitch
    opens: string[] // extensions, the registry's
    targets: ConversionTarget[] // Save As first, then Export, in the editor's order
  }
  type DedicatedId = 'picture-batch' | 'pictures-to-pdf' | 'outline-deck' | 'deck-turn'
  export const conversions: readonly KindConversions[]
  /** the formats several editors open, the default editor first (File › Open with) */
  export const openWith: { extensions: string[]; editors: EditorKind[] }[]
  /** the real targets for one source file name (its kind, then its Open with choices) */
  export function targetsFor(name: string): { kind: EditorKind; target: ConversionTarget }[]
  /** every target extension any opened format reaches, for "one format for all" and `?to=` */
  export function allTargetExtensions(): string[]
  export function categoryOf(name: string): ConversionCategory | undefined
  ```

- A format written only through a dialog no `EditorHandle` exposes is a target with `via:
'ui'`, so the Help site's diagrams show everything each kind writes; the batch skips it,
  and `targetsFor` gives one only where no kind writes that extension otherwise, after the
  others. Since 2026-11-17 every former dialog-only export has a headless entry and is an
  `export` target with an option group (10.7); only the PDF editor's Combine files is left. A per-source limit is a
  `from` (a comic has no DOCX, a font writes TTF or OTF by its outlines, xlsm and pptm
  themselves and their macro-free family as section 11 says, ppsx only itself). `targetsFor`, `allTargetExtensions` and `categoryOf` take the build's
  feature switches, or the switches given as a last argument (tests).
- The PDF editor's **Combine files** (Create PDF: a new PDF from pictures, office files,
  HTML and Markdown) is a `ui` target of the `pdf` kind whose `from` names those sources,
  files the PDF editor does not open as a tab (`apps/pdf/src/app/add-files/sources.ts`).
  `targetsFor` reaches a kind's targets only through what it opens, so the batch never
  sees it; the Help site counts it (help-site.md, Never disagrees with the app).
- Dedicated converters: `picture-batch` (section 4's `convertPictures`: PNG, JPEG, WebP,
  AVIF, TIFF, BMP, ICO from every picture the Image editor opens and from SVG), and
  `outline-deck` (a document as a presentation, section 12, or as a website or a video), `deck-turn`
  (a deck as a website or a video, a video as a deck, section 14; the target's `file` is the extension of what it
  writes, `glad`), and
  `pictures-to-pdf` (the PDF editor's Images → PDF, `imagesToPdf` behind its add-files
  decoding, section 8: one PDF per picture).
- Acceptance (`apps/web/tests/conversions-sync.test.ts`): `the conversion table matches the
shell registry` (every kind and opened extension, feature switches),
  `the conversion table matches every editor's Save As and Export lists` (generated again
  in the test and compared with the checked-in JSON), `every target extension has a Save as
type label`; (`packages/platform/tests/conversions.test.ts`): `targetsFor finds a file's
targets through its kind and its Open with choices`, `a Markdown file reaches PDF through
Docs`, `allTargetExtensions lists each extension once`.

### 10.2 The page

- **Add files…** (several at once; the picker accepts every extension the table opens, or
  only the `from` extensions of the route) and a drop on the page add files. Each file is
  listed with its name, its category's name (`label_<kind>`, "Images" for `images`), the
  target it will be written as, and a Remove button. A file no kind opens is listed as
  "Cannot be converted" and skipped. On a phone the category and the target stand under the
  name, and Remove at the end of both lines.
- **Convert to**, two ways (radio group):
  - **One format for all**: one menu of every target extension any listed file reaches
    (labelled like Save as type, `saveFormat_<id>`, with the extension). A file that
    cannot be written in it is marked "Cannot be converted to {format}" before the run and
    skipped in it.
  - **A format per type** (the default once files of two or more categories are listed):
    one menu per category present, each offering only that category's real targets for its
    listed files (documents → PDF, pictures → WebP, sound → MP3, sheets → CSV …). Each
    menu starts at its category's most useful common target, from a short preference
    order kept as data (`START_ORDER` in `apps/web/src/convert-plan.ts`): documents,
    presentations, designs, e-mail, scanned pages and drawings → PDF; sheets → XLSX (an
    XLSX list → PDF); pictures → PNG (a PNG list → JPG); sound and music → MP3; e-books →
    EPUB; PDF → DOCX; fonts → WOFF2; video → MP4. A preferred target is passed over when
    it is not a real target (an editor-dialog-only `ui` target) or every listed file of
    the category is already in it; with none left, the menu starts at its first real
    target that is not every file's own format.
- **Options**, only for chosen targets that have them, with the editors' own defaults:
  - pictures (picture batch): Quality for JPEG, WebP and AVIF (the Image editor's Save As
    start values) and Resize (None; Percent; Fit within width × height, never enlarges),
    as section 4;
  - pictures → PDF: Page size (Fit to image, A4, Letter) and Margin (mm, A4 and Letter
    only), the PDF editor's add-files defaults;
  - sound → MP3 or Ogg: Bitrate (Audio's `BITRATES` choices and default);
  - a former dialog export (video, GIF, page images, EPUB): the **Settings** expander (10.7);
  - everything else takes what a Save As with `agent: true` takes: the editor's last
    values or its defaults, asking nothing (agent-rpc.md, No editor dialog on an AI save).
    A Docs, Sheets or Slides PDF keeps each document's own page size (that editor's
    Export PDF); there is no page-size option for them.
- **Convert** runs pictures up to four at once and every file that opens in an editor one at
  a time (native-compute.md, Multi-core batch). The progress line says "{current} of {total}"
  (the files started) with the name of the document converting in a hidden editor while one does, else of the file that started last; each file's progress paints before that file is read
  (`nextPaint`; shell.md, Long actions). **Cancel** starts no other file, disposes a running
  hidden editor, lets running pictures finish and exports nothing. A file that cannot be read or converted is listed after the run with its reason
  (the editor's own message in the UI language, or "This file could not be opened",
  "{format} is not offered for this file", "The conversion took too long") and skipped. Of a file
  the shared engines cannot read, whose messages are English, the page says in the UI language "This file is
  damaged or is not in {format} format", or that it needs a newer GladOffice (`an engine's
English words for a damaged or newer file give way to the page's own`); the CLI's texts stay.
- **Output**: one ZIP `converted.zip` (fflate; already-compressed outputs stored, others
  deflated), handed to the shell's export (`exportFromEditor`); a single result is exported
  as itself. Names take the target's extension and are unique (`a.pdf`, `a-2.pdf`).
  Everything stays local: no upload, no request beyond the app's own lazy chunks.
- No UI beyond this list. Keyboard reachable in order, works from 320 px wide, follows the
  theme and the language live.

### 10.3 How a file is converted

`apps/web/src/convert/` (loaded with the page; `convertErrors` in
`tools/check-web-build.mjs`):

- The runner picks for each file the kind and target from `targetsFor` (its own kind first,
  then its Open with choices: Markdown → PDF goes through Docs).
- Pictures go to the picture batch (`@gladoffice/image-editor` batch module, the editor's
  own codecs), pictures → PDF to the PDF editor's Images → PDF. Nothing else has a
  dedicated path: no new converter code.
- Every other file opens in its own editor or viewer in a **hidden host**, the same one
  `convertOfficeToPdf` uses (shell.md, Office files to PDF), generalised in
  `apps/web/src/hidden-editor.ts` and used by both: an island kind in an `editor.html`
  frame, a page kind in a container in the shell page, each laid out at 1280 × 900,
  transparent, inert, `aria-hidden`, behind everything, initialized like a tab (light
  theme, the UI language, no AI, a new agent session id) but talking only to the runner:
  no tab, no recent file, no recovery copy, no notice. A frame's editor is told that it only
  converts (`EditorContext.conversion`; Docs then leaves out what an HTML page hides,
  docs-format-entry.md). A page kind gets a platform whose
  `dialogs` record an alert as the file's note and answer a confirm with its default (OK),
  and whose `files`, `settings` and `autosave` write nothing (settings are still read).
  API: `openHidden(file, kind, { lang, signal?, pageEditor?, mountTimeoutMs?, idleMs? })` →
  `{ save(format, settings?), exportAs(format, onProgress?), saveFormats(), exportFormats(),
notes, dispose() }`; a failure is a `HiddenEditorError` (`timeout`, or `failed` with the
  editor's own message), an abort an `AbortError`; `dispose()` settles once the frame or
  container is gone. An island's Save As goes as the `serialize` message with `agent: true`
  and `settings`; exports go through the workspace control's `exportAs` for both.
- Batch PDF → PNG draws every page at 150 dpi, one bitmap at a time, with page
  progress and Cancel. One page gives `<stem>.png`, several give `<stem>-png.zip`
  with `<stem>-01.png` onwards as for decks. A visible editor still exports the
  current page for `png`. Acceptance in `apps/pdf/tests/app/pdf-export-actions.test.ts`:
  `Batch PNG exports three PDF pages in order with page progress`,
  `Batch PNG exports one PDF page as a PNG`. In `apps/web/tests/hidden-editor.test.ts`:
  `Cancel after page two stops the PDF PNG export without a file`.
- The runner (`apps/web/src/convert/runner.ts`): `convertFiles(jobs, { signal, progress,
settings })` → `{ files, skipped, notes, canceled }`, each job a `File` and its chosen
  `{ kind, target }`; `convertedOutput(files)` → the one file or `converted.zip`
  (`batchOutput` of the picture batch, with its `uniqueName`). Its outputs carry the
  editor's notes (alerts, `notices`); `notes` (`noteList(files)`) is every note text once,
  in the order first given, with how many times it was given. Once the output is ready and
  the run was not canceled (Cancel while the zip is prepared shows Canceled and no notes) the
  page lists them under the Skipped list, with the same markup and look, under the heading
  "Notes" (`convertNotes`): each text once, and "×n" after it when it was given more than
  once (sound saved as Opus, no H.264 so the video was saved as WebM, fallback fonts; owner
  decision, 2026-12-04; `apps/web/tests/convert-runner.test.ts`:
  `the files' notes reach the page once each, with how many times they were given`;
  `apps/web/tests/components/convert-page.test.ts`:
  `Cancel while the zip is prepared exports nothing and shows no notes`). A target an editor writes only through its own dialog
  (`via: 'ui'`) or does not offer is skipped as "{format} is not offered for this file". An
  export is asked for at once, without checking the export list first (the host asks again
  while the editor is not ready or busy; `unsupported` means not offered); a Save As is
  checked against the editor's Save As list only once that list has come.
- Pictures → PDF runs in the shell page: `@gladoffice/pdf/picture-pdf` (`pictureToPdf`, the
  PDF editor's Add files decoding and `imagesToPdf`; PDFium's WebAssembly from the build's
  own file, as the Image editor's PDF pages), loaded on use.
- **SVG → PDF as vectors** (decision 2026-12-30): `@gladoffice/svg/io/batch-pdf` (`svgToPdf`),
  the SVG Vector editor's own reader and PDF writer without an editor, text as outlines, with
  the same Page size and Margin. Vectors are written only when the page looks as the drawing
  does (`exact`, svg-editor.md, PDF). A drawing with anything else (an effect, a mask, a
  transparent gradient, a see-through group of several layers, a font the export does not
  carry, something the import changed or does not read: CSS geometry, letters placed one by one,
  a stylesheet on gradient stops) goes in as the picture the file itself draws, through the Image
  editor's decoder, and the file's note says so. The CLI and MCP `convert` keep the same rule
  and `--page-size`; the picture needs the local browser, and without one the vectors stay
  with a `pdf_export` warning for each thing they leave out. `svg export --format pdf` always
  writes vectors. Acceptance: `an SVG goes into the PDF as vectors, or as a picture with a note
where they would differ` (`convert-runner.test.ts`), `svgToPdf gives no page for a drawing the
import changed` (svg `pdf-export.test.ts`), `convert svg→pdf holds a picture where vectors would
look different, and says so` and `convert svg→pdf fits the vectors on paper` (cli
  `svg-export-media.test.ts`).
- Once the editor has mounted, the runner calls `save({ format, agent: true, settings })`
  for a `save` target or the workspace control's `exportAs(format)` for an `export`
  target, waiting while the editor answers that it is not ready or busy (as
  `convertOfficeToPdf`). The result is the same bytes as that editor's manual Save As or
  Export with the same values.
- After each file the host is disposed and removed (`dispose`, then the frame or container
  is removed) before the next file starts; only one host exists at a time (pictures run
  beside it, native-compute.md, Multi-core batch). A file gets 3
  minutes to open and 2 minutes without progress to convert; then it is skipped with "The
  conversion took too long". A PDF that needs a password or is damaged is skipped at once with
  that reason (for a password "Password required", the title of the editor's own prompt; pdf `mount.test.ts`:
  `a conversion hears at once why a PDF cannot be opened: a password, or damage`).
- Headless fixes this needs (each in its editor's spec): Sheets' Save As CSV, TSV and JSON
  loss dialog asks nothing for `agent: true`; Audio's Save As MP3 and Ogg takes
  `settings.bitrate`; Slides and Design exports through the workspace control never open
  the missing-fonts choice: they export with fallback fonts and say so in the result's
  notices. `EditorSaveOptions.settings` (`@gladoffice/platform` types): `{ quality?: number;
bitrate?: number }`, the values a Save As dialog would ask for.
- Memory: the E2E records the JS heap (Chromium `performance.memory`) before the batch and
  after each file; after the last file the hidden frames and containers are gone and the
  heap is back within 50 MB of where it started (measured values in TODO.md).

### 10.4 Route

`#/convert` opens the page in Home's place, like `#/viewers`. `#/convert?to=<ext>` starts
in **One format for all** with that target; `&from=<ext>[,<ext>…]` limits Add files to
those extensions. `to` and `from` are lower-cased, a leading dot is dropped, `to` takes another name of a
target as that target (`jpeg` is `jpg`, `tiff` is `tif`, `htm` is `html`, `midi` is `mid`,
`markdown` is `md`), and an unknown value is ignored. Until a file is listed the target is named for the types of
`from`: WebP for pictures is WebP Image, not the Animated WebP of a presentation. The same query on the address's search (`/?to=pdf#/convert`, as
a host redirect may leave it) is read the same way and then removed from the address.
`&quality=<1 to 100>`, in the hash only, is how Compress pictures opens the page (tools.md, 2; decision
2027-01-01): with a target that has a quality, the page says that it makes pictures smaller (`convertCompress`),
Quality starts there, and the options of that target show before a file is listed. What is set then stays for the files.
The main site redirects the exact path `/convert` to `/#/convert` with its query, never
`/convert/*`, where the converter's files live; the Help site's conversion pages are at
`/help/conversions` (shell.md, Batch convert page).

### 10.5 Acceptance

- Unit (`apps/web/tests/convert-plan.test.ts`): `each type starts at its most useful common
target`.
- Unit (`apps/web/tests/convert-runner.test.ts`): `files convert one at a time with "3 of 20"
progress`, `a file no kind opens is skipped with its reason`, `Cancel stops after the
current file and exports nothing`, `a single result is exported as itself and several as
converted.zip`, `output names are unique`, `each file's hidden host is removed before
the next one opens`, `a Save As target calls save with agent and the chosen settings`,
  `an Export target calls exportAs`, `pictures go to the picture batch with quality and
resize`.
- Unit (`apps/web/tests/hidden-editor.test.ts`): `a page kind mounts out of sight and its
dialogs are recorded, not shown`, `an island kind mounts in a hidden frame and talks only
to its caller`; `convertOfficeToPdf` keeps its tests (`office-pdf.test.ts`).
- Component (`apps/web/tests/components/convert-page.test.ts`): `one format for all marks
the files that cannot be written in it`, `a format per type offers only each category's
real targets`, `options show only for chosen targets that have them`, `the route's to and
from preselect the target and the accepted types`, `a target is named for the asked types before a file is there`, `Compress pictures says so and shows quality and size
before a file is there`, `a link without a quality says nothing of compressing and shows no options yet`;
  (`apps/web/tests/convert-route.test.ts`) `the convert route takes another name of a target as that target`, `the convert
route takes a quality from 1 to 100 and no other`.
- Editors: `Save As CSV with agent asks nothing` (Sheets), `Save As MP3 takes the given
bitrate` (Audio), `an export through the workspace control never asks about missing
fonts` (artboard).
- E2E (`e2e/web/batch-convert.spec.ts`): `Batch convert turns a DOCX, an XLSX, a PNG and an
MP3 into one ZIP and reports a skipped file` (DOCX → PDF, XLSX → CSV, PNG → WebP, or PNG
  where the browser does not write WebP, MP3 → WAV; a `.bin` file is listed as skipped with
  its reason; selectors are the page's data attributes), `the largest tile of Tools opens
Batch convert at #/convert`, `#/convert?to=pdf preselects PDF for all`.

### 10.6 Budgets

The page, the runner, the hidden host, the capability table and `fflate` load when the page
opens; nothing enters the shell's initial JavaScript or any editor's first open
(`convertErrors` in `tools/check-web-build.mjs`; `fflate` only stays out of the initial shell,
since Design, Slides, PDF and Music already zip in their first open). Each editor loads only
when a file needs it, and is released after it. No budget is raised. Acceptance
(`tools/tests/check-web-build-lazy.test.mjs`): `Batch convert loads with its page, never in
the shell or a first open`.

### 10.7 Dialog exports in the batch (owner, 2026-11-17, Alpha)

The formats an editor wrote only through its own dialog are batchable: each such dialog
export has a **headless entry**, the editor's `exportAs(format, { onProgress, settings })`
(the workspace control's export, `EditorHandle.exportAs`), which runs the dialog's own code
path with no dialog, takes an options object and uses sensible defaults for what it is not
given. The dialog and the headless entry call the same functions; nothing is forked. Each of
these formats is in the editor's `exportFormats()` list (its pure module), so the table lists
it as `via: 'export'` and the AI's export and the workspace control reach it too.

| Kind                      | Export ids (ext)                                                                                                                                                                                                             | Headless entry runs                                                                                                                                                                                                                                                                                    | Options                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Docs                      | `epub`                                                                                                                                                                                                                       | File › Export › EPUB (`exportEpub`): a table of contents from the headings, the first heading as the title                                                                                                                                                                                             | `epub`                                           |
| Docs                      | `pdf`                                                                                                                                                                                                                        | File › Export PDF (`exportPdf`): bookmarks from the headings (docs-pdf-export.md, Bookmarks)                                                                                                                                                                                                           | `pdf`                                            |
| Slides, Design (artboard) | `jpeg` (zip), `svg` (zip), `html`, `mp4`, `webm`, `gif`, `apng` (`.apng`), `webp`, `hyperframes` (zip), Video documents and decks also `remotion` (zip), websites and apps also `astro` and `hugo` (zip); Slides also `glad` | the Export dialog's JPG (every page, one zip), SVG (every page, one zip), HTML (its single file, or its folder as a zip where the dialog writes a folder), Video (MP4 or WebM), Animated GIF and its APNG and WebP, HyperFrames (HTML), Remotion project, Astro project, Hugo project and Project file | `images` (JPG), `video`, `gif` (GIF, APNG, WebP) |
| PDF                       | `jpeg` (zip)                                                                                                                                                                                                                 | Convert › To Images › JPEG: every page, one zip                                                                                                                                                                                                                                                        | `images`                                         |
| Code & Text               | `docx` (Markdown, HTML), `epub` (Markdown)                                                                                                                                                                                   | Export to Word and Export to EPUB                                                                                                                                                                                                                                                                      | `epub`                                           |
| SVG Vector                | `lottie` (`.json`), `dotlottie` (`.lottie`), `mp4`, `webm`, `gif`, `apng` (`.apng`), `animated-webp` (`.webp`; `webp` is the picture batch's still frame)                                                                    | the Export dialog's Lottie, dotLottie, Video, Animated GIF, Animated PNG (APNG) and Animated WebP                                                                                                                                                                                                      | `video`, `gif` (GIF, APNG, WebP)                 |

- A target names its option group as `options` in the table (`ConversionTarget.options`);
  the groups, their choices and their start values are one pure module,
  `@gladoffice/platform/export-settings` (`EXPORT_OPTIONS`, `exportSettingsFor`), which the
  editors' headless entries and the Batch convert page both read:
  - `video`: Resolution 720p or **1080p** (the output height; the document's aspect is kept,
    so a 16:9 page is 1920 × 1080), Frame rate **30** or 60 fps, Quality medium, **high** (the
    app's own export) or very high; seconds per page, sound and captions as the dialog's own
    defaults;
  - `gif`: Width 360, 480 or **720** px, Frame rate 10 or **15** fps;
  - `images`: Quality 1–100 (start **92**), Scale 1×, **2×** or 3× (1× = the page's own size in
    CSS px, a PDF page at 72 dpi);
  - `epub`: Table of contents **on** or off.
  - `pdf` (Docs): Bookmarks from headings **on** or off.
    A value that is not one of the choices (or outside 1–100) takes the start value.
  - `video` and `gif` also take seconds per page, `perPage` 1–60 (start **5**, the dialog's).
  - Outside the groups, for an agent's export only (AI parity, 2026-12-09):
    - `pages`, a page range of a design or deck (`1-3, 5`, print.ts `exportPages`), for the
      formats whose dialog offers Current page or All pages: PDF, PNG (the first page of it),
      the pictures ZIP, SVG, Word, video and the animated pictures. They are indexes into the
      whole document, so a slide number keeps its page's number. A range that is no range of
      the document is refused, as is one with only hidden slides that names none by its own
      number (design-slides-more.md, Hidden slides in exports), and so is `pages` for any other format and for a Video
      document's video (always all its scenes, as in the dialog: its sound and captions run
      on the whole video's clock).
    - `transparent`, a design's PNG (one page or the ZIP) as the dialog's Transparent
      background: without the page's fill, background picture and fly-through backdrop.
    - `marks`, a design's PDF with bleed, crop marks and fold marks, the dialog's Bleed and crop
      marks ([leaflets.md](leaflets.md), Print PDF); the CLI's `--marks`, the MCP's `marks`.
    - `text`, an SVG drawing's Optimized SVG with its fonts embedded (`embed`), as outlines
      (`outline`) or with font names only (`names`, the default), the dialog's Text. Text no
      GladOffice font draws keeps its font name, and the answer names those fonts (the
      dialog's notice; the CLI's warning `fonts_not_embedded`).

    The CLI's `convert` takes them as `--pages`, `--transparent`, `--seconds-per-page` and
    `--text` (also `svg export --text`), the MCP `convert` as `pages`, `transparent`,
    `seconds_per_page` and `text`, the workspace's `document_export` as its options; its
    answer carries the export's `notices` (the dialog's notice) when there are any. Tests:
    `an agent exports some pages, a transparent PNG and its own seconds per page` (artboard
    `mount-exports.test.ts`), `an export's page range is indexes into the whole document, and
refuses what is not one` (`print.test.ts`), `a transparent picture leaves out the page
fill, its picture and its fly-through` (`dialog-exports.test.ts`), `convert glad→pdf
takes --pages and glad→png --transparent`, `convert refuses a page range or seconds per
page it cannot use` (cli `design-exports.test.ts`), `svg export --text gives the
Optimized SVG's text as outlines or with its fonts embedded` (cli `svg-export.test.ts`),
    `a headless Optimized SVG takes the dialog's Text choice` (svg `mount-export.test.ts`).
- A Markdown or HTML file reaches Word (and Markdown EPUB) through its own kind first, Code &
  Text's Export to Word and to EPUB (10.3's order), no longer through Docs' Save As.
- The headless EPUB (Docs, Code & Text, and the CLI and MCP `convert` from Markdown and Word)
  takes its title from the first heading, else the file name; the menus keep the file name
  (`packages/cli/tests/viewers.test.ts`: `convert md→epub titles the book with the first
heading, else the file name`). Table of contents off leaves the book's
  navigation listing only its chapters (an EPUB always has one).
- The headless video's Resolution is the output height and the GIF's Width the output width
  (the dialog's size number is the frame's short side); seconds per page (5 unless given),
  sound and captions take the dialog's defaults.
- **Animated pictures and developer bundles of a design** (parity, 2026-11-18). The Export
  dialog's Animated GIF also writes APNG and animated WebP, and its developer formats are
  HyperFrames (HTML), the Remotion project (a Video document's or a deck's) and the Astro and Hugo projects (a
  website's or app's only; editors/website-app.md, Export); the artboard's
  `exportFormats` lists them where the dialog shows them (`apng`, `webp`, `hyperframes` where
  the document plays as video, `remotion` for a Video document or a deck, `astro` and `hugo` for a website or an
  app; a PowerPoint file in the batch is listed as a deck, so it reaches `remotion` too) and `exportAs` runs the
  dialog's own functions, loaded on use: `exportVideo` with `format: 'apng' | 'webp'` and the
  `gif` group's width and frame rate (as Animated GIF, never sound), `exportHyperFrames(doc, {
uiLang })`, `exportRemotion(doc)` and `projectExport` (dialog-exports.ts), with the dialog's
  file names (`<name>.apng` for an APNG, the table's `ext`, as SVG's; `<name>.webp`, `<name>-hyperframes.zip`,
  `<name>-remotion.zip`, `<name>-astro.zip`, `<name>-hugo.zip`) and its notices (fonts
  not embedded, motion kept at its end state or left out) as the export's `notices`. In the
  table an APNG's `ext` is `apng` (`png` names the still page), an animated WebP `needs`
  `webp`, and a bundle's `ext` is its id, so the batch names it `<stem>-hyperframes.zip` and
  `<stem>-remotion.zip` `<stem>-astro.zip` and `<stem>-hugo.zip` as the dialog does, and the target carries `file: 'zip'` (the
  extension really written), so the formats maps (10.8, the Help site) show a bundle as
  `.zip`, never `.hyperframes`; their menu labels are `saveFormat_apng`,
  `saveFormat_<kind>_webp` (Animated WebP), `saveFormat_hyperframes`, `saveFormat_remotion`,
  `saveFormat_astro` and `saveFormat_hugo`. Acceptance (`packages/artboard/src/mount-exports.test.ts`): `lists
the dialog exports per kind`, `the artboard exports APNG, animated WebP, HyperFrames and
Remotion without its dialog`, `the artboard exports a website as an Astro project without its
dialog`; (`apps/web/tests/convert-map-data.test.ts`): `the map shows
only written file extensions, an APNG with the pictures`;
  (`apps/web/tests/conversions-sync.test.ts`): the existing
  table and label tests; (`apps/web/tests/convert-plan.test.ts`): `a design reaches APNG,
animated WebP and HyperFrames, a Video document and a deck also Remotion`.
- **Several pictures from one file.** A page-image target (`jpeg` of Slides, Design and PDF;
  `svg` of Slides and Design) writes every page or slide as its own picture, all in one zip
  per source file (`deck-1.jpg`, `deck-2.jpg` …), even for one page. An HTML export that the
  dialog writes as a folder comes as a zip of that folder. The table keeps the target's own
  `ext` (`jpg`, `svg`, `html`: what `?to=` and the menus name); when the written file is a zip
  (`EditorCapture.mimeType` `application/zip`) the runner names it `<stem>-<ext>.zip`
  (`deck-jpg.zip`), unique as usual. A target whose own file is a zip (`zip`, and `lottie`:
  a dotLottie is saved as `application/zip`) keeps its own name (`loader.lottie`; acceptance
  `a dotLottie keeps its own .lottie name`).
- **Images → PDF.** Pictures already go to PDF through the dedicated `pictures-to-pdf` (the
  PDF editor's Images → PDF: one PDF per picture, page size from the picture, margin 0, the
  page's Page size and Margin options, 10.2). The PDF editor's Combine files (`via: 'ui'`,
  `from` its Add files sources) stays the one dialog-only target: the batch reaches every one
  of its sources' PDFs through their own kinds (Docs, Sheets, Slides, Code & Text → Docs,
  pictures → `pictures-to-pdf`), one PDF per file; combining files into one PDF is the PDF
  editor's job.
- **Settings** on the Batch convert page: one expander, below Options, collapsed by default,
  shown only when a chosen target has an option group. Open, it shows one group per chosen
  group (Video, Animated GIF, Page images, EPUB, PDF), each option prefilled with its start value,
  built from `packages/ui` pieces (the segmented control or select, the number input, the
  switch), every string keyed, theme tokens only, `cursor: pointer` on every control. The
  chosen values go to every file of that group in the run. Nothing else is added.
- **Progress and memory.** A long export reports its progress (frames or pages); the page
  shows it under "{current} of {total}" as the file's percent. Cancel aborts the running
  export (the host is disposed at once) and exports nothing. The host is released after
  every file, as before (10.3); a video file at a time.
- **No video encoder.** A `video` target (`needs: 'video-encoder'`) in a browser without
  WebCodecs' `VideoEncoder` (some Firefox and WebKit builds) is skipped before its editor
  opens, with "This browser cannot write video". GIF needs no encoder.
- **CLI and MCP.** `gladoffice convert` already runs Markdown → DOCX and Markdown → EPUB
  (and DOCX → EPUB) headlessly, so Code & Text's targets need nothing new. The targets that
  draw pages or encode video run the app's own exports in the CLI's local Chrome (Headless
  exports); a target no route writes yet is a reasoned gap of the headless parity guard
  (agent-editors.md, Headless parity), and the CLI's refusal names `detail.supported` and
  `guide export` (the former app-only refusal table is gone, 2026-12-06).

Acceptance:

- Unit (`packages/platform/tests/export-settings.test.ts`): `each option group has start
values among its choices`, `exportSettingsFor keeps given choices and replaces the rest`.
- Unit (`apps/web/tests/conversions-sync.test.ts`): the existing sync tests, and `only the
PDF editor's Combine files is still a dialog-only target`, `every dialog export names its
option group`.
- Unit (`apps/web/tests/convert-runner.test.ts`): `an Export target passes the chosen
settings and reports the export's progress`, `a video target is skipped where the browser
has no video encoder`, `a page-image zip keeps its .zip name`.
- Unit (`apps/web/tests/hidden-editor.test.ts`): `exportAs passes settings to the editor`.
- Component (`apps/web/tests/components/convert-page.test.ts`): `Settings is collapsed and
shows only for targets with options`, `Settings starts at each group's defaults and passes
the chosen values to the run`.
- Editors (each test in the editor's package): `the artboard exports every page as JPEG in
one zip without its dialog`, `the artboard exports SVG, HTML, video, GIF and a project file
without its dialog`, `a headless video export uses the given resolution and frame rate`
  (artboard); `the SVG editor exports Lottie, dotLottie, video and GIF without its dialog`
  (svg); `Docs exports EPUB without its dialog, with a table of contents and the first heading
as title` (docs); `Code & Text exports Word and EPUB without a dialog` (code); `the PDF
editor exports every page as JPEG in one zip without its dialog` (pdf).
- E2E (`e2e/web/batch-convert-dialog-exports.spec.ts`, Chromium): one file per new target
  through Batch convert (`Batch convert writes <kind> to <format>`), and `Batch convert's
Settings shows the defaults of the chosen targets`.

### 10.8 "Which formats are supported?" map (owner, 2026-11-17, Alpha)

The Batch convert page shows what converts to what with the Help site's conversion map
(help-site.md, Conversion diagrams), the same code, not a copy:

- **Shared parts.** The format categories (which category a format is in, their order, other
  spellings: `canonical`, `categoryOf`, `ALIASES`) and the map's boxes (`mapGroups(pairs)`:
  every format a pair starts or ends at, once, in its category's box, in category order) are
  `@gladoffice/platform/format-categories`; the Help site's icon module and model import
  them. Choosing a format (the chosen chip `is-src`, its targets `is-to`, `aria-pressed`,
  `data-sel` on the map, the arrows, none on a narrow screen, choosing again clears) is
  `@gladoffice/ui/convert-map-core` (`mountConvertMap`), plain JavaScript with no imports: the
  Help site's one map script is that file with its `export`s dropped followed by its own
  part (links, lists, Escape), and the page imports it as a module. The page's options
  (two-way heads, a minimum length, routed arrows per box) are off on the Help site, so
  its maps stay as they were, and its script never carries the router.
- **Categories** (owner, 2026-11-17): the Office macro and template variants sit with their
  family (`dotm` Documents; `xltm`, `xlam` Spreadsheets; `potm`, `ppsm` Presentations);
  camera RAW (`dng`, `cr2`, `cr3`, `nef`, `arw`, `orf`, `rw2`, `raf`), `jxl` and `tga` are
  Pictures (no group of their own), and so is an animated PNG (`apng`, beside `gif` and
  `webp`); Visio drawings (`vsd`, `vsdx`) and Publisher (`pub`) are
  Vector and design; Lottie (`lottie`) is Video; `fbz` is E-books; `glad` stays in Vector and
  design, subtitles (`srt`, `vtt`, `ass`, `ssa`, `sbv`, `ttml`, `lrc`) in Text. A new format goes at the end of its category's
  list (the Help icons' shade order).
- **Collapsed by default.** At the top of the page, under the heading, one `<details>` line
  "Which formats are supported?" (`convertMapToggle`). The map's code (the component, the
  categories, the core and the router) loads only when it is first opened (a lazy chunk of
  its own, in no first open and not with the page).
- **Boxes.** One box per category with one small chip per format (`.{ext}`), the formats from
  the conversion table: every format a kind opens and what `targetsFor` gives it (no `ui`
  target, never the format itself; other spellings merged by `canonical`). Documents,
  Spreadsheets, Presentations, PDF and Pictures show; the other categories sit behind a
  nested `<details>` "More categories" (`convertMapMore`), closed. Category names are the
  page's own keys (`convertMapCat_<category>`). Box headings have the page's background.
- **Choosing.** A chip that converts to something is a button (`aria-pressed`). Choosing it
  (click, Enter or Space; Tab moves between chips) highlights its targets with a border and
  dims the rest. A polite live line says "DOCX converts to: PDF, ODT, …"
  (`convertMapTargets`). A format with no target of its own is a disabled button, enabled
  while it is a highlighted target or chosen. Choosing it again, Escape or a click on the map's
  empty space clears the choice.
- **Every chip stays clickable** (owner, 2026-11-18). Nothing lies over a highlighted target
  (the arrows take no pointer events). Before any file is listed there is no converter target
  to set, so a click (or Enter or Space) on a highlighted target chooses it like any other
  format: its own targets light up instead, and a folded "More categories" opens to show it.
  A target that converts to nothing itself is chosen alone and stays clickable, so choosing it
  again clears.
- **Arrows, one per target box** (owner, 2026-11-17): one arrow from the chosen chip to the
  nearest edge of each category box that holds at least one target; the target chips inside
  keep their border. The chosen format's own box gets no arrow. An arrow is two-way (a head
  at both ends) when a target in that box converts back to the chosen format. Arrows run
  through the gutters between boxes and the map's margin wherever they can and never cross
  another box's chips, a box heading or "More categories" (`@gladoffice/ui/convert-map-route`,
  `routeToBoxes`: a cheapest path on a 4 px grid, the gutters cheapest, another box's inside
  dearer, chips and labels walls, each turn a penalty; straight runs with rounded corners).
  Where no route exists, a short straight arrow of the minimum length ends at the box's
  nearest edge. An arrow shorter than 48 px along its route (the core's `minLength`; a
  shorter one is little more than its head) is not drawn: that box's highlighted chips say it
  alone.
- **Folded categories.** When a target sits in the closed "More categories", choosing opens
  it so every target shows, and a reset (choosing again, Escape, a click on empty space)
  closes it again; "More categories" opened by hand stays open.
- **Tied to the converter.** Once files are listed, the map shows only their formats and
  those formats' targets (each file's own real targets), every box at once (no "More
  categories"). A highlighted target (then named "Convert to PDF", `convertMapSetTarget`):
  clicking it sets the converter's target, in "One format for all" that format, in "A format
  per type" that format for the chosen format's category, when that menu offers it.
- **Phone width** (600 px and narrower): no arrows; once a format is chosen a "Converts to"
  list (`convertMapConvertsTo`) opens under the boxes with the targets as buttons that act
  as their chips do: set the converter once files are listed, choose the format before.
- **Chinese.** The Presentations category takes the glossary's term for the file
  (i18n.md). The Traditional Chinese label is generated from `convertMapCat_presentation`.
- Light and dark, theme tokens only, right to left, `cursor: pointer` on every chip and
  summary. No UI beyond this list.

Acceptance:

- Unit (`packages/platform/tests/format-categories.test.ts`): `categoryOf maps other
spellings to their format's category` (with the placements above), `mapGroups puts each
format once in its category's box in category order`.
- Unit (`packages/ui/tests/convert-map-core.test.ts`): `choosing a format marks it and its
targets and choosing it again clears`, `an arrow goes to each target in another box and a
two-way target gets a head at both ends`, `a target that is not visible gets no arrow` (one
  in the closed "More categories"), `a target too close for a readable arrow gets no arrow`,
  `a narrow screen draws no arrows`, `a click the host picks does not choose`.
- Unit (`packages/ui/tests/convert-map-route.test.ts`): `one arrow goes to each target box
but the chosen one, around the chips between`, `a route shorter than the minimum length is
not drawn`.
- Unit (`apps/web/tests/convert-map-data.test.ts`): `the map's pairs are the table's real
targets with other spellings merged`, `listed files limit the map to their formats and
targets`.
- Component (`apps/web/tests/components/convert-page.test.ts`): `the formats map is
collapsed and loads only when opened`, `clicking a highlighted target sets the converter's
target in either mode`, `with no files listed, a highlighted target is chosen like any other
format`, `choosing a format opens the folded categories that hold its
targets until reset`.
- Unit (`apps/styles-site/tests/help.test.ts`): the existing map tests, and `the map
script is the shared core followed by the Help part`.
- Unit (`tools/tests/zh-tw.test.mjs`): `a presentation and a slide get Taiwan's two words`
  checks `convertMapCat_presentation` takes the glossary's word for a presentation.
- E2E (`e2e/web/batch-convert-map.spec.ts`, Chromium): `the formats map expands and a format
lights its targets`, `choosing a format opens More categories for its targets and reset
folds it again` (one arrow per target box, each at least 48 px long, none across another
  box's chips), `with no files, a highlighted target is chosen by click or Enter`, `a target
click sets the converter's target`, `the map shows only the added
files' formats`, `on a phone the map lists the targets instead of arrows`; the Help
  site's map E2E (`e2e/styles-site/help.spec.ts`) passes unchanged, and its page list is
  unchanged by the category moves.

### 10.9 Recipes (decision 2026-12-30)

A recipe is a saved list of steps that Batch convert, the CLI and the MCP `convert` tool run on
many files. It is plain data, `{ "version": 1, "name": …, "steps": [{ "step": …, "options": {…} }] }`:
no scripts, expressions, branches or loops. `@gladoffice/platform/recipes` is the one module that
knows the steps, checks a recipe, writes it as a file or a link and says what a file becomes; the
page, the CLI and MCP only call it.

| Step              | Takes                   | Options (start value)                                                                                                                                                                                                                       | What runs                                                                                                          |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pdf-ocr`         | PDF                     | `languages` (`["eng"]`, up to 3)                                                                                                                                                                                                            | `pdf_ocr`, pages without text only                                                                                 |
| `pdf-compress`    | PDF                     | `quality` high, medium (start) or low                                                                                                                                                                                                       | `pdf_compress`                                                                                                     |
| `pdf-watermark`   | PDF                     | `mark`, `text`, `color`, `logo` and `position` as for pictures (start `center`; `tile` is 12 marks a page); `size` of a text 4–144 pt (48); `scale` of a logo, its width in % of the page's (30); `angle` (45); `opacity` % (25)            | `pdf_watermark_add` on every page, made smaller where it would leave the page                                      |
| `pdf-clean`       | PDF                     | none                                                                                                                                                                                                                                        | `cleanPdf`                                                                                                         |
| `image-resize`    | pictures                | `mode` percent or fit; `percent` 1–400 (50); `width` × `height` px (1920 × 1080), fit never enlarges                                                                                                                                        | the `imageSize` op                                                                                                 |
| `image-watermark` | pictures                | `mark` text or logo; `text` and `color`, or `logo` (a PNG, JPEG or WebP as a data URL, at most 300 KB); `position` nine points or `tile`; `size` % (30: the mark's longer side of the picture's shorter one); `angle` (0); `opacity` % (50) | the `text`, `insertPicture`, `transform`, `setLayer` and `move` ops                                                |
| `image-compress`  | pictures                | `quality` 1–100 (80)                                                                                                                                                                                                                        | the quality JPEG, WebP or AVIF is written with                                                                     |
| `image-clean`     | pictures                | none                                                                                                                                                                                                                                        | written without the file's EXIF, XMP and comments; the pixels are not written anew when no other step changes them |
| `office-clean`    | Word, Excel, PowerPoint | none                                                                                                                                                                                                                                        | `removeHiddenData` with its defaults: properties, authors' names, picture metadata                                 |
| `office-replace`  | Word, Excel, PowerPoint | `find` (1–200 characters); `replace` (up to 200, may be empty); `case` match (start) or ignore                                                                                                                                              | `replaceOfficeText` (`packages/docs-core/src/office-replace.ts`)                                                   |
| `office-compress` | Word, Excel, PowerPoint | `size`, the longest side in px (1920); `quality` 1–100 (80)                                                                                                                                                                                 | `image-resize` (fit) and `image-compress` on each JPEG and PNG in the file                                         |
| `word-watermark`  | Word                    | `mark`, `text`, `color`, `logo` as for pictures; of a text `layout` diagonal (start) or horizontal and `opacity` % (50)                                                                                                                     | Word's own watermark, on every page                                                                                |
| `export`          | any                     | `to`, a target of the conversion table; the last step only                                                                                                                                                                                  | the picture's writer, else the file's own converter                                                                |

- **Angles** are degrees counter-clockwise, in both watermarks.
- **One kind.** PDF, picture and Office steps do not mix in a recipe: no file would fit both. A
  recipe of `export` alone takes any file; one with `word-watermark` takes Word files only.
- **Checked whole.** Unknown steps, fields and values, a missing version, more than 20 steps, a
  name over 100 characters and a file over 1 MB are refused with what is wrong; a newer
  version says that a newer GladOffice made it. A left-out option has its start value. An option its
  mode does not use is dropped. A watermark without its text or logo opens for editing but does not
  run.
- **Opened once, written once.** PDF steps run in one op batch on the open document
  (`apps/pdf/src/headless/recipe.ts`; only `pdf-clean`, which writes the file anew, divides
  it). A picture is one open document (`packages/image-editor/src/batch/recipe.ts`), written once in its final format:
  its own, PNG where that is not written (HEIC, camera RAW), or the exported picture format. `export` to another kind of file
  gives the result to that file's converter; a picture goes there as a PNG, or a JPEG when the recipe has `image-compress`.
- **A PDF watermark's logo is not compressed**: it sits in a form, whose pictures `pdf-compress` leaves.
- **Files that do not fit** are named with their reason, as 10.3's skipped files: another kind,
  no such target, an animated picture (a step would keep one frame), `image-compress` where the written format has
  no quality.
- **No loss for nothing.** A picture no step changes keeps its bytes, and `image-compress` never
  gives a larger file than it was given. What else the written format cannot keep (a TIFF's other
  pages, a PSD's effects) is said in the notes. A TIFF to clean is always written anew.
- **The watermark is a layer**: a text stays a text layer; a logo is a picture layer; `tile` is
  one picture layer of the turned mark repeated in staggered rows. `.gladimage` and PSD keep it, other formats show it burnt in.
- **The page.** "Use a recipe" is the third choice under Convert to. Its part loads when chosen: the saved recipes, the name, the steps (add, remove, Move up,
  Move down, their options), Save, Delete, Save as file, Open file, Copy link. Saved recipes are in this browser's
  storage (`gladoffice.convert.recipes`; the desktop app's own), and go with a settings
  export. A storage that refuses says so. Its words are a dictionary of their own
  (`apps/web/src/convert/recipe-locales/`), fetched with it and switched live; a language has a file
  once it is translated.
- **Links** are `#/convert?recipe=<base64url>`: the recipe is in the fragment, which no
  browser sends to a server (a `recipe` in the address's search is not read). A logo is left
  out, which the page says; the reader chooses one. A recipe from a file or link only fills the
  form, with a line saying where it came from. It runs when Convert is pressed, and is saved when Save is.
- **Cancel** ends as 10.3 says; it also stops text recognition at once. Pages that could not be
  read are named (`pages_not_read`).
- **CLI and MCP.** `gladoffice convert <files> --recipe <file> --out <folder>` (MCP
  `recipe`); each output's format comes from the recipe, so `--to` is refused with it. Neither an input nor the recipe is ever written over. Without files,
  `--recipe <file>` checks the recipe and prints its steps.
- **Office files** (docx, xlsx, pptx, their templates, shows and macro-enabled types) keep their type.
  Every step works on the package (`packages/docs-core/src/office-recipe.ts`), with no editor
  open, so the parts it does not change stay as they are. The four steps are those people run on many
  files at once and that the package allows without a layout: clean before sending, a changed name
  or address, files too large to mail, DRAFT on every page; `export` was there already. Size
  budget: 480 lines without tests.
  - `office-replace` replaces what stands in one paragraph or cell, over its runs, with the format
    of the first letter found: text, tables, text boxes, notes, comments, headers, chart titles,
    diagrams, slide masters. It leaves what is computed or bound: formulas, numbers and dates,
    chart data, fields other than a link's words and a table of contents, locked and data-bound
    controls, deleted text, a table's column names (formulas name them), link addresses, sheet
    names, properties, alternative text and an Excel comment that mentions somebody (the mention
    names its place in the text), with its thread's copy for older Excel. The notes say how many places still show the text, and
    when it was not found; then the bytes are the file's own. Excel recalculates on opening.
  - `office-compress` takes a new picture only when it is smaller, and the new file likewise. It
    knows PNG and JPEG by their first bytes. It leaves pictures under 50 KB, JPEGs that Exif turns
    (Office shows them unturned), other formats, and pictures laid as tiles, whose pixels are their
    size on the page.
  - `word-watermark` replaces the file's own watermark. A logo is washed out and fits the margins, as
    Word's. Excel and PowerPoint have no watermark.
  - A digital signature ends with any change, and the notes say so. A file with a password is
    refused on the page (convert it alone in the editor); the CLI takes `--password` and keeps it.
- **Left out**: header and footer text (a document has up to three of each per section, and a
  deck's stand in its masters: replacing them would lose the user's); steps after an export.

Acceptance:

- Unit (`packages/platform/tests/recipes.test.ts`): the round trip through file and link, and what
  a damaged, oversized, newer or unknown recipe is refused with.
- MCP (`packages/cli/tests/mcp.test.ts`): `the convert tool runs a recipe, and alone it says its steps`.
- Unit (`apps/pdf/tests/engine/headless-recipe.test.ts`, `packages/image-editor/tests/batch-recipe.test.ts`):
  each step in its core; the watermark is a layer at its place and a tile covers the picture in one;
  `a PDF watermark takes a logo, stands at its place and tiles the page`.
- Unit (`apps/web/tests/convert-recipe.test.ts`): `a recipe names the files it does not take, and
runs the others`, `the export at the end converts what the steps made, not the user's file`,
  `Cancel keeps the finished files whole and nothing of the running one`; component
  (`apps/web/tests/components/convert-recipe-part.test.ts`): `steps are added, moved and removed,
and an export stays last`, `a link's recipe is shown as from outside, and a damaged one is
refused`.
- Unit (`packages/docs-core/tests/office-recipe.test.ts`): `a text is replaced over its runs and
keeps the first one's format`, `what is computed or bound stays and is counted`, `a workbook's texts
change, its column names and numbers do not`, `a text that is not there leaves the bytes`, `large
pictures are made smaller, turned, tiled and small ones stay`, `a Word file gets a watermark in place
of its own`, `a signature that goes is said`.
- CLI (`packages/cli/tests/convert-recipe.test.ts`): `Office files are cleaned, replaced in and
marked, and keep their type and password`, `two steps run on ten files`, `the watermark is
a layer in .gladimage and burnt in for PNG`, `a scan is read, marked, cleaned and exported as
text`, `a file that does not fit is skipped with its reason`, `a recipe without files prints its
steps, and a wrong one says what is wrong`; the size budget (`mcp.test.ts`).
- E2E (`e2e/web/batch-recipe.spec.ts`, Chromium): `a recipe is built, saved, run on two pictures and
opened from its link`.

## 11. Macro-enabled Office files (coordinator decision, 2026-11-25)

One rule for `.docm` and `.dotm` (Docs), `.xlsm` and `.xltm` (Sheets; an `.xltm` opens as a
new `.xlsm`), `.pptm`, `.ppsm` and `.potm` (Slides; a `.ppsm` or `.potm` opens as a new
`.pptm`, on Batch convert too, its macros kept, as an `.xltm` opens; one with no VBA project
opens as a `.pptx` or `.xlsx`), the CLI and MCP:

- **Macros never run.** The VBA project (`vbaProject.bin`, its signature and data parts) is
  data: nothing reads, runs or changes it.
- **The same type keeps them.** Save, a Save As in the file's own macro-enabled type, and
  `docs apply`, `sheet apply` and `slides apply` keep the VBA project with its relationships
  and content types.
- **A type without macros drops them and says so.** Save As or convert to any other type
  (docx, dotx, xlsx, pptx, `.glad`, txt, md, html, csv, tsv, json, doc, odt, rtf, xls, ods,
  ppt, odp, PDF) writes no VBA part, and an Office package takes its family's plain main
  content type. Every Office package loses them through one helper, `dropMacros` in
  `@gladoffice/ooxml-repair` (`hasMacros`, `@gladoffice/ooxml-repair/has-macros`, tells
  whether a package holds a VBA project without the repair code). By default `dropMacros`
  keeps a template's plain template type, while `{ asDocument: true }` gives it the
  document or workbook content type. Save as type shows the `macros` notice ("Macros are
  not saved in this format.") before saving: as the type's own
  notice for docx, dotx, xlsx and pptx, and beside the type's lossy or converter notice for
  the others (`SaveFormat.macros`, [shell.md](shell.md), Save as type). A Save As from a
  `.pptm` lists `.pptx`; from an `.xlsm`, `.xlsx`; Docs lists the four Word families always.
  Slides' Export › Project file (.glad) of a deck with macros shows the same line in the
  Export dialog. The CLI's result says `detail.macros_removed: true` with the warning
  `macros_removed`, on every route that drops them.
- **`.gladdoc` and `.gladsheet` keep them.** The VBA project is kept as a raw part and the
  main content type with it, so the package the file decodes to is the macro-enabled one
  again: a `.gladdoc` made from a `.docm` saves back to `.docm` with its macros, a
  `.gladsheet` from an `.xlsm` to `.xlsm`, and Save As lists both the macro-enabled type and
  the macro-free one, with the notice ([gladdoc.md](gladdoc.md), Macros;
  [gladsheet.md](gladsheet.md), Macros).
- **CLI routes.** A `.docm`, `.dotm`, `.xlsm`, `.xltm` or `.pptm` converts to its family's
  `docx`, `xlsx` or `pptx` and to every target of that file (`allRoutes` in
  `packages/cli/src/commands/convert.ts`). A `.dotm` or `.xltm` converts as the new document
  Office makes from the template, so the main part of a `.docx` or `.xlsx` takes the document
  or workbook content type. The CLI drops macros before converting, except when writing
  `gladdoc` or `gladsheet`, which keep them. A `.gladdoc` that holds macros converts to
  `docm` with them and to `docx` (and the docx targets) without them. A `.gladsheet`
  converts to `xlsm` and `xlsx` in the same way. A `.gladdoc` or `.gladsheet`
  without macros is refused as `docm` or `xlsm`. A `.ppsm` or `.potm` converts as a `.pptm`
  does: to `pptx` (the deck the show or template holds) and to that file's targets. A `.dotx`, `.xltx` or `.potx` converts in the same way
  (CLI parity SX3, 2026-12-06): to its family's `docx`, `xlsx` or `pptx`, the new document
  Office makes from the template (as the app opens a `.potx` or `.xltx`, architecture.md,
  File formats), and to that file's targets; `dropMacros` with `asDocument` gives a plain
  template its document, workbook or deck content type too. Into `.gladdoc` and `.gladsheet`
  a template is the document too, its macros kept (`templateAsDocument`: a `.dotm` holds a
  `.docm`), so the package never decodes back to a template. Both read `[Content_Types].xml`
  by local name, so a prefixed `ct:Override` counts. The other way (2026-12-24), a `.docx`
  converts to `dotx` and a `.docm` to `dotm` with its macros (`documentAsTemplate`: only the
  main part's content type changes, as Docs' Save as type writes them; a main part typed only by
  the Default for `.xml` takes an Override of its own); `dotx` is a target of
  the docx, so a `.docm` or `.gladdoc` reaches it too, without macros. A `.potm` or
  `.ppsm` converts to `pptm`, its macros kept. Acceptance
  (`packages/cli/tests/macros.test.ts`): `convert docx to dotx and docm to dotm types the
document as the template, its macros kept`.
- **A legacy file with macros** (office-convert review, 2026-12-17). An `.xls`, `.doc` or
  `.ppt` keeps its VBA project in the compound file (a `_VBA_PROJECT` stream in an `.xls` or
  `.doc`; in a `.ppt`, a VBAInfoAtom whose `fHasMacros` is 1). The converter's OOXML filters
  write no VBA project, so the editors never hold it, and saving the file over itself would
  drop it without a word. The same holds for an `.odt`, `.ods` or `.odp` with a Basic module
  or a script (2026-12-23): a file under `Basic/` or `Scripts/` other than the library lists
  (`script-lc.xml`, `script-lb.xml`, `parcel-descriptor.xml`), as LibreOffice writes empty
  libraries into some files. `hasLegacyMacros` (`@gladoffice/platform/compound-file`, kept out of the magic-byte table so it adds nothing to an editor's first open) reads the
  original bytes as Sheets, Docs or Slides opens the file. When it finds macros, the
  editor calls `onSaveAsFirst()`, so the first Save is a Save As and the original stays as it
  was, and every Save as type shows the macros caution (`withMacrosCaution`), the file's own
  type too. That first plain Save shows the Save as type dialog with the caution, then the
  picker; an AI's save shows only the picker. The CLI's `convert` of an `.xls` or `.ods` with
  macros says `macros_removed` (no command writes over an `.ods`).
- **A signed file** (2026-12-24). An edit ends the digital signature of a Word, Excel or
  PowerPoint package, and Office calls one kept over changed content broken. So the repair, the
  last step of every such save, leaves the signature out ([architecture.md](architecture.md),
  Office compatibility on save), and the shell, in one place for Docs, Sheets and Slides
  (`saveTab`), looks for a signature in the tab's file (`hasSignature`,
  `@gladoffice/ooxml-repair/has-signature`): the first Save of an edited one shows Save as type
  with "Editing this file ends its digital signature.", then the picker, and the original stays
  as it was unless the user picks it. A signed OpenDocument file
  (`META-INF/documentsignatures.xml`) is one too. A file protected with a password hides its
  signature from the shell, so its editor tells once the password is given
  (`EditorContext.onSigned`), and its recovery copy, which holds no signature, says so for a
  tab restored from it (`OfficeFile.signedInside`). A signed file nobody edited is written as its own bytes,
  its signature kept; saved as another type it is a new file without one. An AI's save shows
  only the picker, and an AI edit in a git folder makes no version before the user's own Save
  has written the file. A tab reopened on other bytes of a signed file (its hidden data removed,
  an earlier version restored) asks too, as its Save would replace the signed one. The CLI and
  MCP write the file without the signature and give the warning `signature_removed`.

Acceptance: `the first Save of an edited signed file says its signature ends and asks where`,
`the first Save of an edited protected file whose package is signed says so, once`,
`a signed file nobody edited is saved as its own bytes, its signature kept`
(`apps/web/tests/workspace-save-as.test.ts`), `a protected file whose package is signed tells the
shell` (`apps/docs/tests/protected-file.test.ts`), `an OpenDocument file is signed when it holds
document signatures` (`packages/ooxml-repair/tests/signature.test.ts`), `an edited signed file says that editing ends its
signature` (`apps/web/tests/components/save-format-labels.test.ts`); `an edited signed deck says its
signature ends, saves elsewhere without it and stays as it was`
(`e2e/web/save-over-original.spec.ts`); `a signed document saved as another Word type keeps nothing
of its signature` (`apps/docs/tests/docs-save-as.test.ts`); `a signed file reopened on other
bytes, its hidden data removed or an earlier version, still says so`
(`apps/web/tests/workspace-save-as.test.ts`); `an AI edit of a signed file makes no version, and
opens no save picker, until the user saved it` (`apps/web/tests/workspace-git-folder.test.ts`);
`a protected file whose package is signed still says so when its recovery copy is restored`
(`apps/web/tests/workspace-save-as.test.ts`);
`an edit of a signed file warns that its signature is removed, one of an unsigned file does not`
(`packages/cli/tests/macros.test.ts`).

Acceptance: `hasLegacyMacros finds the VBA project of an xls, a doc and a ppt`, `a legacy
file without macros has none`, `hasLegacyMacros finds a Basic module and a script of an
OpenDocument file`, `an OpenDocument file without a module, or with an empty library only, has
none` (`packages/platform/tests/legacy-macros.test.ts`); `a first Save whose own type drops
the macros says so before it asks where; an AI's save does not`
(`apps/web/tests/workspace-save-as.test.ts`); `convert ods to xlsx says a Basic macro is not
kept, and nothing without one` (`packages/cli/tests/macros.test.ts`); `a legacy
file with macros never saves over itself without the macros caution`
(`apps/sheets/tests/gladsheet-bridge.test.ts`, `apps/docs/tests/docs-save-as.test.ts`,
`packages/artboard/src/mount.test.ts`); `an xls with macros says on its own type that the
macros are not saved` (`e2e/web/sheets-converter.spec.ts`). Slides checks what
the converter writes, as Docs and Sheets do: `a converter answer that is not the chosen
format is never saved` (`packages/artboard/src/mount.test.ts`).

Acceptance: `dropMacros removes the VBA project from an xlsm and a docm`, `dropMacros leaves a
package without macros as it is`, `dropMacros gives a macro-enabled package without a VBA
project its plain content type`, `dropMacros with asDocument gives a template its document
content type and leaves the default alone`, `dropMacros with asDocument makes a dotx, xltx
or potx the document Office makes from it`, `dropMacros reads a prefixed ct:Override as an
Override`, `dropMacros with asDocument makes a ppsx, ppsm or potm a pptx`; `a .ppsm or .potm opens as a new
.pptm, its macros kept` (`apps/web/tests/templates.test.ts`), `templateAsDocument makes a dotm a docm, its VBA project kept`
(`packages/ooxml-repair/tests/macros.test.ts`); `a format
list keeps the macros caution` (`apps/web/tests/save-intent.test.ts`); `Docs save formats
add the macros caution to the converter and text types of a document with macros`
(`apps/docs/tests/docs-save-as.test.ts`); `a workbook with macros adds the macros caution to
the text and converter types` (`apps/sheets/tests/gladsheet-bridge.test.ts`); `a pptm lists
pptm and pptx, pptx with the macros notice` (`packages/artboard/src/export/formats.test.ts`),
`Save As pptx from a pptm writes no VBA project and pptm keeps it`
(`packages/artboard/src/mount.test.ts`), `Export › Project file of a deck with macros says
they are not saved` (`packages/artboard/src/components/panels/panels.test.ts`); `a type that
also drops the macros shows the macros caution after its own`
(`apps/web/tests/components/save-format-labels.test.ts`); `a docm
round-trips through .gladdoc with its VBA project and its macro-enabled type`
(`packages/gladdoc/tests/macros.test.ts`); CLI (`packages/cli/tests/macros.test.ts`): `convert
docm to docx, md and html drops the macros with a warning, gladdoc keeps them`, `a gladdoc
with macros converts to docm with them and to docx without them`, `convert xlsm to xlsx and
csv drops the macros with a warning`, `convert dotm to docx, md and html drops the macros
with a warning and writes a document, gladdoc keeps them`, `convert xltm to xlsx and csv
drops the macros with a warning and writes a workbook, gladsheet keeps them`,
`convert pptm to pptx and glad drops the macros with a warning`, `convert ppsm and potm to
pptx and glad drops the macros with a warning, pptm keeps them`, `convert dotx, xltx and potx
to the document Office makes from them`,
`docs apply, sheet apply and slides apply keep the VBA project of a macro file`.

## 12. A document as a presentation (decision 2026-12-31)

A document's headings and lists become the slides of a `.glad` presentation, without AI, in
Batch convert, the CLI and MCP. One core, `packages/artboard/src/agent/outline-content.ts`:
`outlineContent(markdown, name)` gives the pages as content by role (ai.md, Content first), so
the layout, the templates and the splitting of long pages are those of `write_content`. Every
source comes as its Markdown: a Markdown file as it is, any other as Docs saves it.

- **Title slide**: the only top heading, else the file's name; a short opening text (200
  characters) is its subtitle.
- **A heading is a slide**; a subheading is a slide with its parent's heading as the eyebrow.
  Two to six subheadings with only a short text each are cards on their parent's slide. A
  heading with nothing under it is a section slide.
- **Lists are bullets**, nested entries after their own, seven a slide; more go on over slides of
  the same title. **Text** up to 320 characters stands as written; a longer one shows the first
  sentence of each paragraph as bullets, and the whole text is in the speaker notes. A
  bullet of more than 320 characters, or a card of more than 200, shows its start and has the whole
  in the notes, and long bullets go on over more slides. Code goes to the notes. A **quotation** is a quote slide. A **table** of up to four labelled figures is a
  stats slide, any other a card a row, six a slide.
- **At most 60 slides**: with more, the deepest headings fold into bullets on their parent's
  slide, their text in the notes, one level after another. A document whose main headings alone
  are too many, or without text, is refused with that reason.
- **Pictures are left out**, and the result says so (page note; `pictures_dropped`).
- **Batch convert** offers "GladOffice Design (.glad)" for every document except plain text. The slides are plain; a
  template chosen in the editor then keeps their text (template-semantics.md, Keeping content).
- **CLI and MCP**: `convert plan.docx --to glad [--template <id|file.json>]` (`template`), from
  Markdown and Word (`.gladdoc` and Word's templates too). The result's detail is
  `design write`'s: `slides`, `added`, `unplaced`.
- **Slides for a phone** (2026-12-31): `--width 1080 --height 1920` (MCP `width`, `height`), also
  `--to video`, makes the plain slides portrait (template-semantics.md, Portrait decks). Without
  them they are 1920 × 1080. Any other size is refused, and so are the two with `--template`,
  which has a size of its own, or `--to site`. Batch convert has no choice for it.

Acceptance: `packages/artboard/src/agent/outline-content.test.ts` (each rule above);
`packages/cli/tests/outline-size.test.ts` (Slides for a phone); `a
document becomes a presentation through its Markdown` (`apps/web/tests/convert-runner.test.ts`);
`a document reaches a presentation by its headings, plain text does not`
(`packages/platform/tests/conversions.test.ts`); the matrix rows `md→glad`, `docx→glad`.

## 13. A table as chart slides (decision 2026-12-31)

A table's numbers become a `.glad` presentation of charts, without AI, in Batch convert, the CLI
and MCP. One core, `tableDeck(rows, name)` (`packages/artboard/src/agent/table-deck.ts`): the
file's name on a title slide, then a chart a slide, titled with its columns' names. The first
row names the columns; a workbook gives its active sheet (`--sheet` on the command line).

- **Labels**: the first column when it holds years, dates (also with the Chinese and Japanese signs for year, month and day) or quarters, else the first column
  that is not numbers (a row key only when no other has a different text in every row); without one, the row numbers. A column counts as numbers when four of
  five filled cells are: with thousands and decimal marks of either kind, a currency sign, a
  percent sign or accounting brackets. Columns named as row keys (Id, No., #, Code…) are left out.
  A currency sign goes after the column's name, "Price (€)", when all its values have it.
- **Which columns share a chart**: neighbours in the same unit, filled in the same rows, whose largest values are at most
  5 times apart, up to four.
- **The type**: rows in time are a line; one column of two to six shares that add up to 100 % (or
  1. a doughnut; other tables columns, and with more than 12 rows the 10 largest as bars, with
     "10 / 48" under the title. A last row that adds up the others in every
     column of numbers is left out. A record of more than 1,000 rows shows the newest 1,000, and
     says so in the same way.
- A table without a column of numbers is refused with that reason. There is no `--template`:
  templates have no place for a chart of any size yet.

Acceptance: `packages/artboard/src/agent/table-deck.test.ts` (each rule above); `a sheet becomes
chart slides, a CSV as it is, a workbook through its CSV` (`apps/web/tests/convert-runner.test.ts`);
`a table reaches a presentation by its columns of numbers`
(`packages/platform/tests/conversions.test.ts`); the matrix rows `csv→glad`, `xlsx→glad`.

## 14. A deck or an outline as a website or a video (decision 2026-12-31)

A presentation (a `.glad` deck or a PowerPoint file) and a document with headings become a `.glad`
website or video to edit further, without AI, in Batch convert ("Website Design (.glad)", "Video
Design (.glad)"), the CLI and MCP. One core, `deckTurn(deck, to, notes)`
(`packages/artboard/src/agent/deck-turn.ts`). An outline is first the deck of section 12. The files are
`<name>-site.glad` and `<name>-video.glad`. Hidden slides stay out (unless all are hidden), and speaker notes too unless
`--notes` (MCP `notes`) asks for them.

**Website** (`site/deck-read.ts` reads a slide, `site/deck-site.ts` lays it out): one page, a section a
slide, never the slides under one another.

- **What a slide says**: its texts by role (title, line above it, subtitle, the rest), pictures,
  charts, tables and drawings. Page numbers, running headers and footers, corner logos, decoration, tiled
  textures, entrances and masters stay out. A picture over the whole slide is the section's
  background, under a veil the words can be read on.
- **Its layout** follows the slide's: columns, cards, a picture beside its words. A list drawn
  as rows of numbers, headings and texts is read entry by entry; steps above and below
  a line stand on one side of it. On a phone columns stand under one another in that order, and a table or a drawing
  too wide to read scrolls sideways in its own frame; the page never does.
- **The look** is the deck's: its fonts, colours and each slide's background; the sizes are a
  website's, by role. A colour too weak on its new ground takes the deck's own that reads best.
- **Navigation** from the slide titles, the first few that fit, under a menu button on a phone. Slides that go on
  under one title are one entry. A link to a slide goes to its section; a text whose words lead to one slide is
  a link as a whole, an agenda has a link a line, and other words that lead to several are plain text.
- From a document the **whole text** is on the page: nothing is shortened, split over
  slides or moved to the notes.

**Video** (`video/deck-video.ts`): video.md, Presentations as videos.

**The way back**, a video `.glad` as a presentation (`video/video-deck.ts`; "Presentation Design
(.glad)", `--to deck`, `<name>-deck.glad`): video.md, Videos as presentations.

Known limits: a slide whose parts overlap freely is read from top to bottom; music, recordings and the video's own
sound are not carried to a website; an outline in a template (`--template`) is as good as the slides
that template has for it.

Acceptance: `packages/artboard/src/site/deck-site.test.ts`, `packages/artboard/src/video/deck-video.test.ts`
(each rule above); `apps/web/tests/convert-runner.test.ts`; `packages/platform/tests/conversions.test.ts`;
the matrix rows to `site` and `video` from `glad`, `pptx`, `pptm`, `ppsx`, `potx`, `md` and `docx`.

## CLI matrix

`packages/cli/tests/conversion-matrix.test.ts` runs every route of `gladoffice convert`
(`packages/cli/src/commands/convert.ts`, `ROUTES`, aliases included, and the headless
exports' tables below) on the files in
`e2e/fixtures/conversion-matrix/` and checks the output without the CLI's own readers (zip
and XML parse, EPUB layout, MOBI header, CSV rows, archive entries, the music file back as
`.gladmusic` with all its bars). Markdown and Word → EPUB embed a picture that is a file
beside the source (as Markdown → Word does) by handing it to the EPUB writer as a `data:`
URL; a picture that cannot be read (missing, remote, outside the allowed roots) is left out
with its alt text and a `pictures_dropped` warning naming it, in the Word file too. A file
is found by either Unicode form of its name (a folder copied from a Mac). Word → HTML and EPUB keep a
picture that shares its paragraph with text (a picture and its caption, as LibreOffice and
Word write them) in its place, with its Alt Text; Word → Markdown, which has no picture form,
counts it in `skipped.images` and warns `images_dropped`, as for a picture of its own; a picture's link stays, on its Alt Text (td-cli,
2026-11-18). A route the CLI refuses names
the command that makes it in its suggestion: HTML → Word is `create --type docx --from`,
Word → PNG pages is `render` (any dedicated command, Export front door below); other PDF
targets point to the app. Since 2026-12-06 (CLI parity, P6, P7, P14, C1) the PDF editor's
converters and Code & Text's data Save As are routes too (Headless exports, PDF editor and
Data below); their rows run on `matrix.txt`, `matrix.json`, `matrix.yaml`, `matrix.toml`,
`matrix-data.xml`, `matrix.tsv`, the viewers' pictures and a TGA written by the test. Since
2026-12-09 (parity recount) Word → TXT writes Docs' Save As › Plain text
(`@gladoffice/docs-core/plain-text`, warning `formatting_dropped` when something was lost: run
marks, tables, pictures, a paragraph style other than Normal, or a paragraph's alignment,
indents, spacing, shading or page break before; `plain text warns when only paragraph alignment
or a heading style is lost`, `packages/docs-core/tests/plain-text.test.ts`). A paragraph the editor keeps as it is (one with a
text box or shape, a caption, a form line) writes its visible text, each box on a line of its own;
a note mark is `[1]`, and the notes follow the text (`plain text writes the text of a text box,
shape, caption or form line, and the notes`; cli `docx-html.test.ts`: `Word to text keeps
paragraphs with text boxes, captions, form lines and notes`, `Word to text leaves out a table
deleted with Track Changes`), and
a workbook → TSV and JSON write Sheets' Save As of the active sheet (or `--sheet`): TSV with a
byte-order mark like CSV, JSON as section 6's records. The
viewers' other Save As (V3 to V5, 2026-12-06: EML and MSG → PDF, ICS and VCF → XLSX, IPYNB →
PDF, fonts → TTF, OTF, WOFF2) run on `viewers/mail.eml`, `matrix.msg`, `matrix.ics`,
`matrix.vcf`, `matrix.ipynb`, `viewers/matrix.otf`, the repository's Carlito and the WOFF,
WOFF2, TTC and OTC the test writes from it; `.gladmusic` → `.midi` (M3) is the MIDI
writer's under the other spelling. `.gladmusic` → WAV, MP3, FLAC, PDF, SVG and PNG are routes since
2026-11-18 (Export front door). An encrypted PDF converted without `--password` answers
`missing_argument` with the suggestion to pass it, and a wrong one `invalid_argument`, as
`pdf read` does (`convert of an encrypted PDF asks for the password as pdf read does`,
`packages/cli/tests/pdf-read.test.ts`).

Acceptance: `every ROUTES pair has a row`, one test per route named `<from>→<to>`, `a
refused route names the command that makes it`; `convert md→epub embeds a picture beside
the Markdown file and warns about one it cannot read`, `convert md→epub writes the language
of the text, else English` (`packages/cli/tests/viewers.test.ts`);
`keeps a picture that shares its paragraph with text in HTML and EPUB, and says Markdown drops
it` (`packages/cli/tests/docx.test.ts`). The subtitle rows run on
`matrix.srt` and `matrix.vtt` and expect the text Code & Text's Save As writes (section 5).
The `--to` help lists the routes with sources of the same targets together
(`csv/xls/xlsb/ods→xlsx`).

For XLS, XLSB and ODS, `convert` warns with `legacy_sheet_loss` only for detected
omissions. XLS pictures and ODS headers and footers already transfer. Acceptance:
`convert names only the workbook features lost in the copy`.

### CSV to a workbook in the CLI (parity audit, 2026-11-18)

`gladoffice convert data.csv --to xlsx` writes the workbook Sheets opens a CSV as, with the
app's code: the text decoded as the app decodes it (`decodeCsvBuffer`), then the
spreadsheet engine's `open_csv` (`packages/xlsx-wasm`, the CLI runs it in-process) on the
blank one-sheet package (`blankXlsxBuffer`), in English (`en`, the CLI's locale throughout),
with no short date format, as `apps/sheets/src/web/bridge.ts` opens it; the CLI's Office
repair is the last step, as the app's save. The CLI's own TypeScript conversion
(`csvToXlsxBuffer`) is no longer used. On the comparison set (numbers with exponents, signs
and leading zeros, long IDs, quotes, a BOM, a `sep=` line, comma decimals, CRLF inside
quotes, prose with semicolons) both wrote the same cells. Two differences the user sees,
where the app's behaviour is now the CLI's: an empty CSV becomes an empty sheet (it was
refused with "The CSV file has no data rows"), and rows past row 1,048,576 or columns past
XFD are left out with a `csv_truncated` warning (they were refused), which `sheet read` of a CSV
gives too. A field over 32,767
characters, the most a cell holds, is cut there with a `cell_text_cut` warning. The other way,
`convert book.xlsx --to csv` quotes its fields as Sheets' Export does (one writer,
`csvField`; spreadsheet.md, CSV delimiter), so a text with a semicolon reopens in its column.

**Workbook to CSV, TSV and JSON values in the CLI (trial, 2026-12-11).** A CSV is data for the
next program, so the CLI writes each cell's value, not its picture: a number plainly (`82000`,
`-0.25`, no group separator, currency or percent sign; the region's decimal comma only with a
`--region` whose CSV is split by semicolons), a date or date-time as ISO 8601 (`2027-01-31`,
`2027-01-31T09:30:00`, by the cell's format: a date format with no time part gives the date
alone), a time as `hh:mm:ss`, an elapsed time (`[h]:mm`, `[mm]:ss`, `[ss]`) as a duration
`36:00:00` that keeps its whole days, a computed number with the grid's 15 significant digits
(`0.3`, not `0.30000000000000004`), a whole number in full, as the workbook stores it
(`4111111111111111`, an id from a database export; the grid shows it with 15 digits),
TRUE and FALSE, an error as its text, and text as it is. Times and date-times keep fractional
seconds rounded to milliseconds without trailing zeros (`keeps milliseconds without rounding noise in CSV and TSV`).
`--formatted` writes the text
the grid shows instead, the app's Save As CSV byte for byte (spreadsheet.md, Formats and
output). Only one sheet goes into a file, as in Excel and the app: the active sheet, or
`--sheet`; a workbook with more sheets gives the warning `other_sheets_not_exported`, naming
them, with the command for each (`--sheet <name>`), never a silent drop. The MCP `convert`
tool takes `sheet` and `formatted` the same way. Tests (`packages/cli/tests/xlsx-csv-values.test.ts`):
`convert xlsx→csv writes raw numbers and ISO dates, and --formatted the shown text`,
`convert xlsx→csv names the sheets it left out`; `packages/sheets-core/tests/display-text.test.ts`:
`writes a whole number of 16 digits in full, never rounded to 15`.

`gladoffice create --type xlsx --from data.csv` starts from the same workbook and then
writes only what the command adds on top of a plain open, as cell edits: an ISO date or
date-time becomes a date with a `yyyy-mm-dd` format and a cell starting with `=` a formula.
The day numbers are Excel's, which counts a 29 February 1900 (1900-02-28 is 59, 1900-03-01 is
61); Excel shows `####` for a date before 1900-01-01, so it stays text (`gives the day numbers
Excel shows for early 1900 and none before`, `xlsx.test.ts`).
Numbers are the open's: `--decimal auto|point|comma` is `convert`'s choice, read by the engine
(`comma`: `1.234,5` is 1234.5, and a dot number such as `3.5` stays text); the older `,` and `.`
are refused with the new names. The rows split as the open splits them (its delimiter rules, the prose guard
included: a single-column note whose lines hold semicolons stays one column, where `create`
used to split it). The sheet is named after the file as before (`sheetNameFromStem`).

In a `.json` table (MCP `create_xlsx` `data`) text stays text, a date too, as the author chose the
type of every cell: a date is the cell `{ "date": "2026-01-15" }`, with an optional time
(`2026-01-15 09:30`), written with the same formats as a CSV's. An earlier date than 1900-01-01
and any other object are refused with the cell (`create --type xlsx writes a { "date" } cell as a date and refuses any other object`,
`xlsx.test.ts`). The sheets guide says how `sheet apply` writes one: its day number and a number format.

Acceptance (`packages/cli/tests/csv-open.test.ts`): `convert csv→xlsx writes the cells Sheets
opens from the CSV`, `convert csv→xlsx writes an empty CSV as an empty sheet`, `create
--from csv splits the rows as Sheets opens them and adds its dates and formulas`; the
existing `types ISO dates, honours sep= and --decimal, and --header freezes and filters`
(`xlsx.test.ts`, now with `--decimal comma`).

### Headless exports (owner, 2026-11-18, Alpha)

`convert` (and the MCP `convert`) also writes finished work with the app's own exporters,
run where the app runs them. Each area keeps its routes in
`packages/cli/src/exports/<area>-routes.ts` (data only) and its producer in
`exports/<area>.ts` (loaded on first use); `convert` lists them with its in-process routes
and dispatches to them first. The areas are designs and decks (`design-routes.ts`), Word and
Excel (`office-routes.ts`), SVG drawings (`svg-routes.ts`), pictures (`image-routes.ts`), the
PDF editor's converters (`pdf-routes.ts`), Code & Text's data conversions (`data-routes.ts`) and the Video viewer's GIF (`video-routes.ts`); the sound and score
routes (`audio-routes.ts`, `music-routes.ts`) run in Node with the dedicated commands' code
(Export front door below):

| Route                                                                                                 | Writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Options                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.glad`, `.pptx` → `pdf`                                                                              | the Export dialog's PDF: one PDF page per page, the page picture with its uncovered text as real, selectable text in the faces it uses; links stay clickable. Text in a family with no bytes stays in the picture and warns `fonts_in_picture` naming the families                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `--scale 1\|2\|3` (picture density, × 144 dpi; default 2)                                                                                                                                                               |
| `.glad`, `.pptx` → `png`, `jpg`                                                                       | the dialog's page pictures (`pagesZip`): one file per page. One page: the output file itself (default `<stem>.png`). Several: `<stem>-NN.<ext>` (NN 1-based, as the dialog's ZIP numbers them) beside it. An `--out` folder (existing, or ending in `/`) is the batch's: the pictures go into it, like `render`; a new `--out` without a picture extension is made a folder                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `--scale 1\|2\|3` (default 2); `jpg`: `--quality 1-100` (default 92)                                                                                                                                                    |
| `.pptx`, `.pptm`, `.ppsx`, `.potx` → `glad`                                                           | the deck as Slides' Project file, in Node (Designs and decks below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                                                         |
| `.glad` → `pptx`                                                                                      | the dialog's PowerPoint export (a deck's or a design's pages, one slide size); `detail.skipped` counts what the file leaves out (pptx-mapping.md, Lossy on export) and the `elements_skipped` warning and `detail.lost` name each by slide (1-based) and kind; animation effects PowerPoint plays as another or not at all are named in an `animations_changed` warning, not counted; charts of an imported deck that get a new Excel workbook of their values are counted in a `chart_workbooks_replaced` warning; a lock, a font weight other than regular and bold, a font width or axis it cannot come near and an embed, which PowerPoint does not have, are named in a `settings_left_out` warning. A website, app or video refuses with `unsupported` (the app offers PowerPoint only for decks and designs)                                                                                     |                                                                                                                                                                                                                         |
| `.glad`, `.pptx` → `html`                                                                             | the dialog's HTML export (`htmlExport`): a website or app as its **website folder in a zip** (the pages with their `<title>`, `lang` and viewport `<meta>`, `css/` with the `@media` rules of the pages' breakpoints and auto layout, `js/site.js` with the scripts that recompute calculated results and play forms and motion, `fonts/` with the fonts' licences; the app's export writes no description or Open Graph tags, and a page laid out at a fixed size scales by CSS container units, not `@media`), written as `<stem>-html.zip` when the output is the default `<stem>.html`; a deck, design or video as **one self-contained HTML file**                                                                                                                                                                                                                                                 | `--html-format folder\|single` (default as the dialog: website and app folder, the rest single); `--exact` (pages with auto layout export fixed)                                                                        |
| `.glad`, `.pptx` → `hyperframes` (a `.glad`'s alias `zip`)                                            | the HyperFrames **video composition** (section video.md 5 and 6): `index.html` sized to the page with timed clips and `media/`, for HyperFrames' renderer. It is not a website: no `@media`, no scripts. Written as `<stem>-hyperframes.zip` when the output is the default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                                                         |
| `.glad`, `.pptx` → `handouts`                                                                         | Slides' Handouts (Word) (`exportHandouts`, 7. Slides and Design): a row per slide, its number and picture beside its speaker notes; a deck only (a `.glad` of another kind refuses with `unsupported`). Written as `<stem>-handouts.docx` when the output is the default (2026-12-06, SL2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                                                         |
| `.glad` → `astro`, `hugo`                                                                             | the dialog's Astro or Hugo project (`projectExport`, editors/website-app.md, Export) of a website or app (another kind refuses with `unsupported`), written as `<stem>-astro.zip` or `<stem>-hugo.zip` when the output is the default; fonts it cannot carry warn `fonts_not_embedded` (2026-12-06, AB13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                                                         |
| `.glad`, `.pptx`, `.pptm`, `.ppsx`, `.potx` → `remotion`                                              | the dialog's Remotion project (`exportRemotion`, video.md 13) of a video or a deck (another kind refuses with `unsupported`), written as `<stem>-remotion.zip` when the output is the default; what it leaves out is `detail.lossy`, fonts it cannot carry warn `fonts_not_embedded` (Beta, 2026-12-10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |                                                                                                                                                                                                                         |
| `.pptx` → `zip`                                                                                       | the slides as PNG pictures in one zip (`pagesZip`), as Slides' Export › ZIP (2026-12-06, SL1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `--scale 1\|2\|3` (default 2)                                                                                                                                                                                           |
| `.glad`, `.pptx` → `svg`                                                                              | the dialog's SVG export (`svgExport`): one page as the `.svg`; several as `<stem>-svg.zip` with one SVG per page (warns `svg_pages_zip` when `--out` named an `.svg`). Fonts the SVG cannot carry warn `fonts_not_embedded` (AB2, SL1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                                                         |
| `.glad`, `.pptx` → `docx`                                                                             | the dialog's Word export (`exportDocx`, design-docx-export.md): each page read into editable paragraphs, panels, rules and pictures, pixel art pre-scaled; a design or a deck (a website, app or video refuses with `unsupported`); `detail.notes` are the conversion's own (pages shipped as pictures) (AB1, SL1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |                                                                                                                                                                                                                         |
| `.glad`, `.pptx` → `mp4`, `webm`, `gif`, `apng`, `webp`                                               | the app's video export (`exportVideo`, as the dialog's `motionExport`) with the dialog's start values: a video with its sound and burned-in captions, an animated picture (the dialog's Animated GIF, no sound); the browser's other container when it cannot write the one asked (`video_fallback`), an output like the one asked (an existing file there is kept without `--force`, `output_exists`). `detail` gives `width`, `height`, `fps`, `frames`, `duration_ms` and, for a video, the codecs (video.md, 6; AB3, SL1). `webp` of a design that does not move (`designMoves`: one page, no animation, no media, no camera move or fly-through, not a video) is a still WebP of the page as `png` draws it, at its size (`--scale`, `--transparent`, `--quality`, `--lossless`; `detail.animated: false`; 2026-12-11, `only a design that moves is an animated WebP`). No progress line per frame | `--fps` (1-60; video 30, animated pictures 15), `--resolution <px\|page>` (the short side; video 1080, animated pictures 720 wide), `--quality medium\|high\|very-high` (video), `--no-sound`, `--no-captions`, `--srt` |
| `.docx`, `.xlsx` → `pdf`                                                                              | the Docs or Sheets editor's Export PDF (the Docs pagination, the Sheets print layout); `detail.pages` and `detail.pageSizes` (Word and Excel to PDF below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                                                         |
| `.docx` → `zip`                                                                                       | Docs' Export Pages as Images (2026-12-24): a PNG per page of that PDF at 192 dpi, `<stem>-01.png` on, always in a zip; drawn by PDFium, the app's by PDF.js (`Word pages as pictures are a PNG a page under the app's names`, `convert docx→zip writes a picture of every page`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `.svg` → `pdf`, `png`                                                                                 | the SVG Vector editor's vector PDF (run in Node, no browser), or the drawing as a picture in it where vectors would look different (10.3; `pdf_export` says so), or its PNG frame, of the drawing at one moment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `--time <ms>` (default 0); `pdf`: `--page-size`                                                                                                                                                                         |
| `.svg` → `gif`, `mp4`, `webm`, `zip`                                                                  | the drawing's animation through the editor's media exporters; `zip` is the PNG frame sequence as the Export dialog's ZIP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `--fps` (1-120, default the drawing's), `--resolution <px\|page>` (output height)                                                                                                                                       |
| `.mp4`, `.webm`, `.mov`, `.m4v` → `gif`                                                               | the Video viewer's Save As GIF (`video-gif.ts`: frames by seeking a `<video>`, gifenc) in the local browser; `detail` gives `width`, `height`, `fps`, `frames`, `start`, `end` (viewers.md, Video › CLI and MCP)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `--width <px>` (16-720, default 480, never scaled up), `--fps` (1-24, default 15), `--start`, `--end` (seconds)                                                                                                         |
| `.svg` → `lottie`                                                                                     | the editor's dotLottie (`.lottie`) export, no browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                                                         |
| `.svg` → `svg`                                                                                        | the editor's Optimized SVG (SVGO, no browser; svg-editor.md, Optimized SVG): a plain SVG without the editor's model                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `--svgo <json\|file>` (the Export dialog's option names)                                                                                                                                                                |
| pictures (`.png`, `.jpg`, `.webp`, `.gif`, `.psd`, `.gladimage`, `.tif`, `.tga`, `.bmp`) → each other | the image editor's codecs and Save As options (image-editor.md, AI, CLI and MCP); JPEG, lossy WebP and BMP input need a local browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `--quality 1-100` (JPEG, lossy WebP; default 90), `--lossless`, `--colors`, `--dither`                                                                                                                                  |

One quality option (lead decision, 2026-11-18): every JPEG and lossy WebP target takes the
shared `--quality 1-100` (MCP `quality`); the default follows the format's own dialog: pages
of a `.glad` or `.pptx` as `jpg` 92 (the Export dialog), picture conversions 90 (Save As). An
`mp4` takes `--quality medium|high|very-high`. There is no `--jpeg-quality`.

How they run. A route that needs a DOM runs the app's code on a page of a local Chrome,
Chromium or Edge: the CLI's design page (`src/design-page.ts`, bundled by `design-page.mjs`:
designs, decks and the SVG editor's media exports) or an editor's page (`src/office-page.ts`,
bundled per editor by `office-page.mjs`: Docs and Sheets). Nothing is re-implemented in the
CLI. The page opens at the secure address the CLI answers itself (`DiagramBrowser.launch`
with `secure`, `packages/cli/src/formats/diagrams.ts`), so it has a secure context and
fetches nothing from the network: the CLI answers only the local files the route gives the
page (`files`, read by `localFile`, never outside their folder, also not through a symlink
whose real path leaves the folder's real path: `a symlink inside the folder that points
outside it is not read; a symlinked folder still is`); any other address is
refused. `packages/cli/src/formats/headless-export.ts` runs the export:
`runPageExport(browser, call, opts)` calls the page's export function on a page already
open, passes its progress on, fails an export with no progress for 120 s
(`conversion_failed`; only that window decides: a page slow to answer the progress question,
a frame holding it under a heavy blur on a loaded machine, is waited for within it; until
2026-11-21 a progress answer later than 10 s failed the export as "the browser did not
answer", `tests/headless-export.test.ts`: `a page answering after more than 10 s still
completes`, `an export without progress for the stall window fails`) and reads the file back in 4 MB chunks; `headlessExport(path, ctx,
fn, args, opts)` opens the design page with the document and its fonts first and closes it
after. Without a browser a route that needs one answers `unavailable` (`detail.needs: "browser"`, exit 4; agent-connector.md, Results and errors) naming Chrome,
Chromium or Edge (and `CHROME_PATH` in `detail.install_hint`); `.svg` → `pdf` and `lottie` need none.

#### Designs and decks (`exports/design-routes.ts`)

A `.glad` design and a `.pptx` deck (opened through the Slides import, as `render` opens
it) are exported by the Export dialog's own functions (`packages/artboard/src/export/`:
`exportPdf`, `pagesZip`, `htmlExport`, the PowerPoint writer of `export/pptx-file.ts`, the
HyperFrames writer) through `headlessExport`. The design page is given three kinds of local
file: the GladOffice fonts (`/hosted/<family>/<file>` from `packages/fonts/hosted` or
`GLADOFFICE_FONTS_DIR`), so the PDF embeds real text and the website carries its fonts as
the app's do, the font subsetter (`harfbuzz-subset.wasm`, copied beside the published
bundle), and the website runtimes the HTML export writes into `js/` (`/runtimes/<name>.js`:
the fly-through runtimes, fly-through.md 5, and the 3D model viewer, scene3d-embed.md; built
from the same entries as the app's, `dist/site-runtimes/` in the package, bundled in memory
in a checkout). The page's bundle names each one where the app's build has a `?worker&url`
import; an address the CLI does not answer fails the export.

**A deck as a project file** (2026-11-18, parity audit). `.pptx`, `.pptm`, `.ppsx` and
`.potx` → `glad` writes what Slides' Export › Project file (`exportAs('glad')` of a deck
opened from PowerPoint) writes, in Node with no browser: the deck through the same Slides
import (`importPptx`, named after the file), the same decoration inference the editor runs
on opening (`fillDeco`), and the same writer (`writeGlad`: the .glad package,
[editors/design.md](editors/design.md) › The .glad file). Two steps of the app's import
need a browser and are not run: a WMF, EMF or TIFF picture is not turned into a PNG, so it
stays an empty picture (as in the app when that step fails), and the deck's embedded fonts
are not decoded (they are never part of the .glad). Such pictures warn
`pictures_not_converted` with their count (the import report's `picture.metafile` and
`fill.picture` items) and suggest opening the deck in the GladOffice app and saving it as a
project file there; `detail` gives `pages` and `kind` (`deck`).

Acceptance (`packages/cli/tests/design-glad.test.ts`): `convert pptx→glad writes the deck the
Slides import makes, with its decorations inferred`, `convert pptm, ppsx and potx→glad open
as a pptx`, `convert pptx→glad warns about a metafile picture it cannot convert`; a row per
route in `conversion-matrix.test.ts`.

Decision (2026-11-18): the website is `html`, as in the Export dialog and Batch convert, and
a site's default is the folder the dialog writes, so the zip it makes is named as the
dialog names it (`<name>-html.zip`); `zip` keeps meaning the HyperFrames composition it has
meant since 2026-11-13, now also reachable as `hyperframes` (the dialog's id), and the `--to` help, the route
table's notes and its result's `detail.format` say it is a video composition. A site's colour
schemes are the document's own (`colorScheme`); the app's design service, which can derive
a second scheme when a document records none, is not in the CLI. Every route reports the
families it drew in `detail.fonts` (as `render`) and warns `font_missing` the same way.

Acceptance (`packages/cli/tests/design-exports.test.ts`, skipped without a local browser):
`convert glad→pdf writes the app's PDF with a page per page and real text`, `convert
pptx→pdf writes a page per slide`, `convert glad→png writes one file for one page`,
`convert pptx→png and glad→jpg write numbered pages into a folder`, `convert glad→jpg takes
--quality`, `convert glad→pptx writes a slide per page`, `convert glad→pptx refuses a
website`, `convert glad→html writes the website folder with @media, the computed-result
script, its title and language`, `convert glad→html --html-format single writes one file`,
`convert glad→hyperframes is the video composition and zip stays its alias`, `convert
glad→handouts and pptx→handouts write Slides' handouts in Word`, `convert glad→astro writes a
website as an Astro project`, `convert glad→hugo writes a website as a Hugo project`, `convert refuses handouts of a design and an Astro project of a
deck`, `the MCP convert tool exports a design to PDF and PNG`, `every design export without a
browser names Chrome`; (`conversion-matrix.test.ts`) a row per route, which checks the file on its own
terms: an SVG parses, a zip has a picture per slide, a WebM's EBML header, a GIF's, APNG's
and animated WebP's frames, a DOCX's parts parse and hold the text (2026-12-06).

A deck's `zip` (2026-12-06, parity audit SL1): a `.pptx` → `zip` is the slide pictures,
Slides' Export › ZIP; a `.glad` → `zip` stays the HyperFrames alias above; `guide export` and
`export <file>` say per source what a `zip` holds (coordinator decision, 2026-12-06). A `.pptm`
and a `.potx` convert as their `.pptx` (section 11; a `.potx` → `zip` is the slide pictures
too); the `.ppsx` form exports only its project file for Alpha, a deck's other targets
starting from its `.pptx` (a reasoned gap: the guard checks a kind from its first form,
`.pptx`). `export <file> --to <format>` with an option only the dedicated command takes runs
that command (`export pitch.potx --to png --page 0` is `render`).

A video's captions (2026-12-06, parity audit AB16): `.glad` → `srt` and `vtt` write the
captions as Captions › Export subtitles does (`captionsFile` of
`@gladoffice/artboard/video/subtitles`, cues without text left out), in Node with no
browser; `detail.cues` counts them. A design without captions is refused
(`target_not_found`) and nothing is written; `--srt` beside an MP4 stays. Acceptance (CLI
matrix): the rows `glad→srt` and `glad→vtt`, and `a refused route names the command that
makes it` (a design without captions).

#### Word and Excel to PDF (`exports/office-routes.ts`; agent Alpha pack, 2026-11-18)

`gladoffice convert report.docx --to pdf` and `convert book.xlsx --to pdf` (and the MCP
`convert` tool) write the PDF the app's Export PDF writes, with the app's own code: the file
opens in its editor (Docs or Sheets, `mountEditor` of `apps/docs/src/web` or
`apps/sheets/src/web`) on a page of the CLI's local Chrome, Chromium or Edge, and that
editor's `exportAs('pdf')` (the agent RPC export behind File › Export PDF and the app's
Batch convert, shell.md, Office files to PDF) makes the bytes. Docs: the pagination
preview's pages and its PDF writer (docs-pdf-export.md); Sheets: the print layout and its
pages (`print-pages.ts`). Nothing is re-implemented in the CLI.

- The routes are `docx → pdf`, `docx → zip` (its pages as pictures) and `xlsx → pdf` (`packages/cli/src/exports/office-routes.ts`,
  producer `exports/office.ts`, loaded on first use). The page modules (`src/office-page.ts`
  with each editor's mount, bundled by `office-page.mjs` as one ES module per editor,
  `office-page-docs.js` and `office-page-sheets.js`, split into chunks both editors share
  and chunks an editor imports only when it needs them, all in `dist/office-files/` with
  the files they fetch) are loaded only by these routes and `render`; the CLI's entry chunk
  does not change. The page imports its editor's module from the CLI (`/asset/<name>`);
  a chunk no file needs is never read.
- The pages stay small (agent Alpha pack, 2026-11-18: about 20 MB in `dist/office-files/`,
  against 36 MB as single scripts) while running the editors' own code:
  - English only: the other interface languages' dictionaries and Univer's hyphenation
    patterns for other languages (English is built in) are empty modules.
  - No pdf.js: Docs uses it only for page pictures (Export images); the CLI rasterizes the
    PDF with PDFium (`render`). An import of it on the page fails.
  - No Markdown parse worker: Markdown paste and files never run in an export, and
    `markdown-docx`'s jobs run on the page when the worker cannot load.
  - No Docs parse worker, which holds the Word engine a second time: the page parses the
    document itself.
  - One copy of each metric-compatible face (Carlito, Liberation Sans, Serif and Mono,
    Caladea): the WOFF2 ships, and when the PDF writer asks for the `.ttf` the CLI unpacks
    the WOFF2 into it (`@gladoffice/fonts/woff2`, once per process).
  - The glyphless face that sizes CJK lines (docs-layout-fields.md, East Asian line boxes)
    ships too: without it the CLI's CJK lines had other heights than the app's.
  - Files `dist/` already ships beside the bundle (the xlsx engine's WebAssembly, PDFium,
    the font subsetter) are not copied again.
  - No image editor, cut-out dialog or library searches (2026-12-24, 1.9 MB with their
    workers, brushes and papers): Docs and Sheets import them only when a person picks Edit
    picture or Remove background, or an agent searches the picture and SVG libraries, and the
    page has neither. An import of one on the page fails with the module's name. A document's
    pictures are read and drawn without them.
  - Lazy parts of the editors (KaTeX for equations, three.js for 3D pictures' posters) stay
    separate chunks, read only for a document that needs them. The ribbon stays: it is part of
    the editor's mount the export runs.
- The CLI answers the page's requests from disk: the input file, the editor's own files
  (workers, WebAssembly, the metric-compatible TrueType faces the PDF embeds, the
  subsetter) and the GladOffice fonts (`/fonts/<family>/<file>` from
  `packages/fonts/hosted`, or `GLADOFFICE_FONTS_DIR`). The editor runs in English with
  the light theme, at 1280 × 900 px (`viewport`), with a platform that writes nothing (no
  settings, recovery copy or file); an alert the editor shows comes back as an
  `editor_notice` warning, from `convert` and from `render`, which said nothing of it until
  2026-12-25 (`packages/cli/tests/render-markup.test.ts`: `render passes on what the editor
said of an office file, from the command line and over MCP`).
- **The editor runs behind (2026-12-12).** The page mounts the editor as a tab behind another
  (`EditorContext.front` false, never brought to the front; shell.md, Background tabs rest),
  so Sheets' grid draws nothing: the PDF comes from the print layout, never from the grid's
  canvas, and Univer redrawing the hidden grid after each change while the workbook opened
  was the export's biggest CPU item. While the editor answers that it is still opening
  (`stale`) the page asks again every 50 ms (it was 500 ms; no editor event says the workbook
  is open, and an ask that finds it still opening costs next to nothing); a `busy` answer is
  still asked again after 500 ms. The PDF is the same, once conditional formats are settled
  (below). Tests (`packages/cli/tests/office-page-run.test.ts`): `the office page opens the
editor behind, so its grid draws nothing`, `an editor still opening is asked again within
100 ms`.
- A `.docx` takes `--markup all|none` (MCP `markup`; default `all`, Review › All Markup:
  comments and deletions as balloons, insertions marked; `none`, No Markup: the final text
  without the comment pane; docs-pdf-export.md, Markup).
- The editor's progress (pages) is the export's progress. `detail` gives `pages`,
  `pageSizes` (distinct sizes in points, rounded) and `via: "browser"`.
- An editor that cannot open the file or export it answers `conversion_failed` with the
  editor's message.
- A workbook goes to the Sheets editor with the engine's value in every formula the file
  stores without one (`withEngineValues`, `packages/cli/src/formats/xlsx-formulas.ts`),
  in memory only, so a workbook saved without formula values (spreadsheet.md, Formula
  results in the saved file; every `sheet apply` that changes values) prints
  and renders its results; a stored value is kept, and a workbook with array formulas, one
  the engine cannot load or one the save cannot rewrite goes as it is (build-26 coordinator
  decision, 2026-12-05). A formula the engine cannot compute, one `IFERROR` hides too, and
  every formula that rests on it stay without a value, never with a wrong one (2026-12-24).
  Test (`packages/cli/tests/office-export.test.ts`):
  `a workbook saved without formula values goes to the editor with the engine values`,
  `a formula the engine cannot compute, and what rests on it, prints without a value`.
- **Which sheets (trial, 2026-12-11).** A workbook's PDF holds every visible sheet in tab
  order, each laid out by its own page setup, as Excel's Print › Entire workbook does;
  `--sheet <name>` (MCP `sheet`) prints that sheet alone, a hidden one too. A name the
  workbook does not have answers `sheet_not_found` with the sheet list (`detail.sheets`), as `--sheet` does for CSV. The page asks the
  editor for one sheet at a time (`exportAs('pdf', { settings: { sheet } })`, which makes
  that sheet the active one first) and the CLI joins the PDFs in order (pdf-lib), keeping the
  first part's document properties (title, author, subject, keywords, creator, producer,
  dates, language) as the PDF of one sheet has them (`joinPdfs`,
  `@gladoffice/pdf-text`; test `packages/pdf-text/tests/join.test.ts`: `the
joined PDF of several sheets keeps the editor's document properties`); `detail.sheets`
  names what was printed. Chart sheets are left out of the default, as the CSV and HTML
  exports leave them. Of several sheets, one the editor cannot lay out (an empty one, one
  it does not have) is left out with an `editor_notice` warning naming it, never failing
  the rest; a single sheet that cannot be laid out fails as before. The user's own active
  sheet is the active one again after each export. A workbook still finishing its open can
  make the file's active sheet active again while the export waits for the formulas, so the
  asked sheet is made active again after each wait, before the layout (2026-12-12: with the
  50 ms retry the first ask came early enough that `--sheet Notes` printed Sales). Tests
  (`office-export.test.ts`): `an Excel PDF holds every visible sheet in order, and --sheet
one`; (`apps/sheets/tests/control-hooks.test.ts`): `a PDF of a named sheet prints it though
the opening makes another sheet active meanwhile`.
  The app does the same where no user has chosen a sheet: Combine files, Pages > Insert and
  Batch convert ask the hidden editor for the whole workbook (`settings.workbook`), which
  prints the visible sheets (chart sheets too, as Excel does), leaves out empty ones and
  names the hidden ones in a notice, which Batch convert lists. A sheet that cannot be laid
  out for another reason fails the file with that reason. File > Export PDF stays the active
  sheet. Tests: `a PDF of the whole workbook holds its visible sheets in order and names the
hidden ones` (`control-hooks.test.ts`), `a hidden workbook's PDF is of all its visible
sheets, for Combine and Batch convert alike` (`apps/web/tests/hidden-editor.test.ts`).
- **Formula results are settled before the layout (trial, 2026-12-11).** The editor computes
  formulas in the background as the workbook loads, so an export that read the grid at once
  printed some results and left others blank, depending on the machine's load. The agent
  export (`exportAs`) now, after the full load and in Automatic calculation, recalculates the
  workbook and waits until the results are applied, then lays the sheet out; in Manual
  calculation it prints what the grid shows, as Excel does. The wait follows the engine's own
  events, never a timer (`calculateNowApplied`, `calc-settle.ts`): Univer creates its
  calculation trigger only at its Rendered stage, which a headless page reaches after the
  workbook is open, so the export first waits for that stage (a Calculate Now asked earlier
  went nowhere); then it asks for the recalculation and waits for the end of a forced
  calculation that started after the request, whose results are in the cells by then. A
  calculation that is stopped and restarted is waited for to its end. (Univer's
  `onCalculationResultApplied` is not used: it ends as "nothing to compute" when no
  calculation starts within half a second, and under load the start, behind a 100 ms
  debounce, came later, so the PDF printed the formula cells blank.) It
  recalculates once per open workbook, and later waits for an edit's own calculation (a PDF of several sheets once, and RAND or NOW in the
  open app change once at most) and waits at most 30 seconds: then it prints what the grid
  has and says so (`notices` of `exportAs`, an `editor_notice` warning in the CLI). Until
  that recalculation has applied its results, a later sheet or export waits for the same one
  (again at most 30 seconds, again with the notice) and starts no other. A workbook without
  a formula is neither recalculated nor waited for. Tests
  (`office-export.test.ts`): `an Excel PDF exported twice prints the same formula results`;
  (`apps/sheets/tests/control-hooks.test.ts`): `a PDF of a named sheet makes it the active
one and recalculates before the layout`, `a PDF of a workbook without formulas prints at
once, with no recalculation to wait for`, `a PDF whose formulas do not settle in 30 seconds
prints what there is and says so`; (`apps/sheets/tests/calc-options.test.ts`): `Calculate Now
applied waits for the Rendered stage before it asks`, `Calculate Now applied ends with the forced
calculation, not one that ran before it or was stopped`.
- **Conditional formats are settled too (2026-12-12).** A conditional format whose condition the
  formula engine computes (b3.xlsx's `cellIs` rule on Income!F2:F10 is one) formats no cell
  until the result is in: its calculate unit (Univer's `BaseCalculateUnit`) takes the result at
  a cell's read, and while it has none it is `preComputing` and the cell reads unformatted. The
  grid's drawing used to make those reads long before the export; an editor behind draws
  nothing (The editor runs behind, above), so the print layout read first, and one run in five
  printed b3.xlsx's Income!F2:F10 without its fill. The recalculation's new values invalidate
  the rules under them in a batch Univer applies 100 ms later (`markRuleDirty`'s
  `bufferTime(100)`; nothing tells that a batch is waiting), and the reset units ask the
  engine again. So after the formulas the agent export waits 120 ms, a timer due after that
  batch, then reads
  the first cell of each rule on the sheet until no rule is `preComputing`, reading again after
  each change of a computing rule's state (Univer also resets a unit without a result, after a
  rule change), at most 5 seconds in all, then lays the sheet out (`cf-settle.ts`). Tests
  (`apps/sheets/tests/cf-settle.test.ts`): `an agent PDF waits for a conditional format the
formula engine is computing`, `a sheet with no conditional formats, or no plugin, is ready at
once`, `a conditional format that never finishes computing holds the PDF 5 seconds at most`, `an
agent PDF waits for the invalidations of the recalculation's results`;
  (`packages/cli/tests/office-export.test.ts`): `an Excel PDF prints the fill of a conditional
format, though the grid behind never drew`.
- **Page pictures from the layout's markup (trial, 2026-12-12).** Measured in the CLI, the
  recalculation took under a second per workbook; most of an Excel PDF's time was the page
  pictures: modern-screenshot read every element's computed style (a table cell, a chart's
  SVG node) for each page, 1–4 s a page under load. Sheets' Export PDF now draws each page
  from the print frame's own markup and stylesheets (`@gladoffice/pdf-text/page-svg`, as the
  Docs PDF does, docs-pdf-export.md, Pages), with the text read as PDF text hidden in that
  copy, not on the laid-out page: about 10 ms a page instead, the pages the same picture
  (a three-sheet budget with a chart: 42 s before, about 20 s after, under load 16).
- **Charts on the page (trial, 2026-12-11).** A page break, down or across, that would cut a
  floating chart or picture moves to before it when the visual fits on one page (Excel splits
  it; a chart read in halves is no use), so it prints whole; a visual larger than a page is
  still cut. Fit to page counts its pages down with the same moved breaks (each area's
  floating visuals go into the count, `print-scale.ts`), so a fitted sheet prints on the pages
  it was fitted to (`apps/sheets/tests/print-scale.test.ts`: `fit to page counts the page a
kept chart adds`). The legend keeps its swatches and the gap between entries in the PDF: the print
  copies the legend's layout rules with the chart (`print-visuals.ts`), and its text reads
  `Planned Actual`, not `PlannedActual`. Tests (`apps/sheets/tests/print-pages.test.ts`):
  `a page break moves before a chart that fits on one page`, `a chart larger than a page is
still cut`. A new chart (`addChart`, the in-app agent's too) is 448 px wide (seven default
  columns) whatever the widths of the columns under it, as Excel's new chart has one size
  (second trial, 2026-12-11): it spanned seven columns, 770 px over 110 px columns, wider
  than a portrait page, so the rule above could not keep it whole. Test
  (`packages/xlsx-gateway/tests/chart-visual-size.test.ts`): `a new chart is as wide over wide
columns as over default ones`. The printed range covers a visual up to the last column
  it draws on: an anchor that ends where a column starts names that column, which holds
  nothing of it, and counted it printed as a blank page across (the budget's last page). Test
  (`apps/sheets/tests/print-pages.test.ts`): `columns with nothing to print make no page`.
- `render report.docx` and `render book.xlsx` make that PDF in memory and rasterize its
  pages with PDFium as for a PDF (agent-editors.md, Render); `render report.docx` takes
  `--markup all|none` (MCP `markup`) as `convert` does.
- Markdown, HTML and text reach PDF by the PDF editor's layout (PDF editor below); other
  sources that reach PDF in the app (OpenDocument, legacy Office) stay refused by the CLI;
  the refusal names the routes that write PDF.

Acceptance (`packages/cli/tests/office-export.test.ts`; each skips without a local
browser): `convert docx→pdf writes the Docs editor's PDF with its pages and text`,
`convert xlsx→pdf writes the Sheets editor's PDF with its page size and cells`,
`render draws a Word and an Excel file through their PDF`, `the MCP convert tool writes
a PDF from a Word file`; without a browser: `docx→pdf without a browser answers
unavailable, needing a browser, naming Chrome`. (`packages/cli/tests/office-page.test.ts`, no browser): `office pages are one ES
module per editor importing shared chunks`, `office pages leave out pdf.js, other languages'
hyphenation, the Markdown worker and the .gladdoc and .gladsheet codecs` (the CLI decodes a `.gladdoc` to docx and a `.gladsheet` to xlsx before the page opens it), `the Sheets engine worker on the office page is the engine without its save tasks` (the page opens an xlsx and exports its PDF: the CSV open, the save plan and the Office compatibility repair that Sheets runs in its engine worker are modules that refuse there; the hash and the part-name repair the opening asks for, `part-case-task.ts`, stay), `office pages parse the document without a worker`, `office pages leave out the Docs .docx save worker and save serialization` (the
page never saves a .docx; were a build asked for, its fetch of the worker fails and the build
runs on the page, as with the Markdown worker; the save's serialization, `doc-bytes.ts`, is a
module that refuses there), `office pages leave out the image editor, the cut-out dialog and
the library searches`, `office pages ship each metric-compatible face once, as WOFF2`, `office pages load the glyphless face that sizes CJK lines`, `a TrueType face the PDF asks for is unpacked from its WOFF2`, `office pages stay
within 22.5 MB` (21 MB until 2026-11-25; owner decision: +13 KB from Document properties
Info (doc-info read/write), which the page may need for PDF metadata; stubbing risks
silently dropping Info; npm download size impact negligible. 22.1 MB since 2026-12-06, owner
decision: the md/html/txt → pdf layout page, about 570 KB. 22.5 MB since 2026-12-15: the
brush engine; measured 20.6 MB since 2026-12-24, without the image editor. Further growth must first find
savings, not another raise).

##### Word and Excel pages without a browser (design only, 2026-12-30)

What holds today: `convert --to pdf` and `render` of a `.docx` or `.xlsx` work offline and
without the app, but need a Chrome, Chromium or Edge on the computer; without one they answer
`unavailable` with the way to install it. What is missing is only a computer with no browser,
such as a small container. Three ways, none built:

| Way                                                                              | What it takes                                                                                                                                                                 | Size for the user                                           | Same pages as the app                                                       | Work (agent time, estimated) |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------- |
| A. `gladoffice setup --browser` fetches Chrome's headless shell once, when asked | a pinned version and checksum per system, a folder the browser search also looks in, removal                                                                                  | 262 to 282 MB unpacked on Linux; nothing in the npm package | yes, the same code                                                          | about half a day             |
| B. The CLI lays pages out itself in Node                                         | line breaking, tables, floats, notes and shaping with the bundled fonts for Word; cell text, charts and drawings for Excel; both today measured from the browser's own layout | a few MB more                                               | no: a second layout engine, which would differ from the app at every change | weeks, and then for ever     |
| C. LibreOffice when it is installed                                              | a call and a time limit                                                                                                                                                       | nothing                                                     | no: another program's pages, which `render` would show as ours              | an hour                      |

**Choice: A, when somebody asks for it; not B or C.** `render` is how an agent checks its own
work, so pages that differ from the app's are worse than a clear refusal. A is a download, which
AGENTS.md allows the CLI today only for a picture the user named: it needs a decision first. It
would never run by itself, only by that command, and the shell also needs system libraries that
a bare container may lack (the error then names them). Until then a container image adds
Chromium from its own packages and sets `CHROME_PATH`.

#### SVG drawings (`exports/svg-routes.ts`; agent Alpha pack, 2026-11-18)

Each `.svg` route runs `gladoffice svg export` with the same options (svg-editor.md,
Samples, (f), where the formats, sizes, fallbacks and refusals are specified): the vector PDF,
Lottie JSON and dotLottie in Node, the PNG and WebP frame in the local browser, and GIF, MP4,
WebM and the frame ZIP by the editor's exporters on the design page through
`runPageExport`. The MCP has no `svg_export` tool: `convert` is the one export door and
takes `svg export`'s options (decision in svg-editor.md). Acceptance: svg-editor.md, Samples, (f), and a row per route in
`conversion-matrix.test.ts`.

#### PDF editor (`exports/pdf-routes.ts`; CLI parity P6, P7, P14, 2026-12-06)

The PDF editor's own converters, through its engine (`@gladoffice/pdf/headless`, with the
PDFium the CLI configures, and `@gladoffice/pdf/html-pdf`):

- `.md`, `.markdown`, `.html`, `.htm`, `.txt` → `pdf`: Add files' layout (`layoutHtml`, then
  `htmlToPdf`: sanitised HTML drawn in a sandboxed frame, cut into pages, each page a
  picture) on A4 with a 36 pt margin, the app's start values. It runs on a page of a local
  browser (`src/pdf-page.ts`, bundled by `office-page.mjs` as `office-page-pdf.js`; PDFium's
  WebAssembly at `/asset/pdfium.wasm`), through `pagePdf` of `exports/office.ts`, as Word and
  Excel to PDF run. Markdown goes through marked, as Add files does; plain text, which Add
  files does not take, is its lines in a monospace block. The text is part of the page
  picture, as in the app. Without a browser: `unavailable`. The page module (about
  570 KB: html2canvas, DOMPurify, marked and PDFium's script) counts in the office pages'
  budget, raised for it from 21.5 to 22.1 MB (owner decision, 2026-12-06; `office pages stay
within 22.5 MB`, `office-page.test.ts`).
- pictures (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.psd`, `.gladimage`, `.tif`, `.tiff`, `.tga`, `.bmp`)
  → `pdf`: Images → PDF (`imagesToPdf`) with Batch convert's start values (one page the size
  of the picture). A JPEG is not coded again (EXIF orientation applied), and only one PDFium
  does not embed goes in as pixels; the other pictures are read as `convert` reads them
  (formats/image-file.ts: WebP and BMP in a local browser). One picture makes one PDF;
  several make one PDF each (`--out <folder>`).
- `.pdf` → `png`, `jpg`: Convert › To Images (`renderPages`) at `--scale` × 72 dpi (1, 2 or
  3; default 2, Batch convert's), a file per page named as the design routes name them
  (`exports/page-pictures.ts`); `jpg` takes `--quality` (default 92) and is encoded by the
  browser's encoder in a local browser, as the app's. `zip`: every page as a PNG at 150 dpi in
  one zip (`<stem>-N.png`), the app's `images` export. `txt`: Convert › To Text
  (`documentText`): every page's text, pages split by a form feed line. `--password` opens an
  encrypted PDF; a missing or wrong one answers as `pdf read` does.

**What a PDF conversion loses** (trial, 2026-12-11). `convert` of a PDF says in the envelope's
`warnings` (not only in `detail`) what the target does not keep, so `status: ok` never hides
it. To `docx`, `pptx` and `xlsx`: the converter's own notes (a scanned page exported as a
picture, repeated headers merged) as `conversion_note`; the annotations, which the converter
drops, as `annotations_dropped` with the count by type (`3 annotations are not kept: 1
Highlight, 1 FreeText, 1 Stamp`; links and form widgets are not counted); form fields, whose
values become plain text without their field names, as `form_fields_flattened` with the
count. The app says the number of annotations in the notice that names pages kept as pictures (`PDF to Office says how many comments and marks the new file does not have`). One rule for every target, in the app, the CLI and MCP: what a field shows on its page is
page text (`shownText`): a text field's value as its number, date or special format shows it, read-only or not,
the chosen labels of a drop-down or list, ☒ ☐ for a check box and ◉ ○ for a radio button; a
hidden field and a password show nothing. The Office converter reads text fields, check boxes
and radio buttons itself, so `withShownFields` hands it a copy whose drop-downs and lists are
text fields and whose hidden fields are gone; of the boxes and buttons it leaves out those over an
inch both ways, which cover a picture or a part of the page
(`packages/pdf2docx/tests/glad/large-ticks.test.ts`: `a check box larger than its text keeps its
answer in Word, Excel and PowerPoint`). `txt` puts each value beside the words of its
line, after those on its left or else before those on its right, and one without words on its
line at the page's end. Tests (`apps/pdf/tests/engine/convert-form-values.test.ts`): `To Text
writes what a filled form shows beside its labels`, `Word, Excel and PowerPoint hold the chosen
values of drop-downs and lists, and no hidden one`; (`pdf-read.test.ts`): `a PDF conversion
keeps a dropdown's choice as text, to Word and to text`. To
`txt`: pages that still have no text layer after OCR (only pictures, also inside a form
XObject: a scan, as `pdf read` calls it; `a scan placed inside a form XObject also warns that
it has no text layer`; `convert` recognizes such pages first, pdf-agent.md, OCR without the
app) as `no_text_layer`, naming the pages (`guide pdf ocr`). The counts come from `pdfConversionLosses` of `@gladoffice/pdf/headless` (the
engine's `readAnnotations` and `allFields`). Acceptance: `a PDF conversion warns about the
annotations and form fields it drops` and `a scanned PDF to text warns that its pages have no
text layer` (`packages/cli/tests/pdf-read.test.ts`).

Acceptance (`packages/cli/tests/conversion-matrix.test.ts`): a row per route (the laid-out
PDF has its pages and ink on its first page; a picture's PDF has one page; the page pictures
are PNG or JPEG files of the page's size; the text has both pages), and `a refused route
names the command that makes it`. `apps/pdf/tests/app/html.test.ts`: `plain text is laid out
as its lines, escaped`.

#### Data (`exports/data-routes.ts`; CLI parity C1, 2026-12-06)

JSON, YAML (`.yaml`, `.yml`), TOML, XML, CSV and TSV convert into each other as Code &
Text's Save As offers (section 5; its table, `codeSaveFormats` of
`@gladoffice/code/save-formats`), by its functions (`convertText` of `@gladoffice/code/convert`;
XML through jsdom's DOMParser): the same file gives the same bytes. A source that does not
parse answers `invalid_file`, data the target cannot hold `conversion_failed`, with the
reason the app's status line gives (`convertReason`, in English), and nothing is written.
TSV is written as CSV is, tab-separated, a cell holding a tab quoted (2026-12-06: the app's
Save As offers TSV too). Acceptance (`conversion-matrix.test.ts`): a row per
route (the output parses with its own parser and holds the records), `data round trips
through convert as through Code & Text's Save As`.

### Tracked changes in Word → Markdown and HTML (2026-11-18)

Markdown and HTML have one view of the text, so a Word document with pending tracked
changes exports as the current view with every change accepted: inserted text is kept,
deleted text is dropped, in body paragraphs and in table cells alike (a cell with
1,450 → 1,470 exports as "1,470", never "1,4701,450"). The command line
(`packages/cli/src/formats/docx-html.ts` through the shared restricted-HTML serializer
`packages/docs-core/src/ai/protocol/serialize.ts`) and the app (the Save As Markdown
writer skips `del`-marked text; the HTML export skips `.doc-del`) give the same view.
Exporting the markup itself (`<ins>`/`<del>`) is not offered; accept or reject the
changes first to choose another view.

Acceptance: `exports a tracked change in a table cell as the accepted text, never both
texts` (`packages/cli/tests/docx-export-revisions.test.ts`).

### Batch convert in the CLI and MCP (owner, 2026-11-16)

`gladoffice convert` takes several inputs: paths and globs (`*`, `**`, `?`, expanded by the
CLI itself so they work on every shell), `--to <ext>` for all, or `--to <category>=<ext>`
once per category (the categories of `@gladoffice/platform/conversions`, section 10.1, such
as `docs=pdf`, `sheets=csv`, `music=mid`; a comma list in one `--to` works too), and `--out
<dir>` (required with more than one input; created when missing). Each input is converted by
the single-file route above (`ROUTES`), several at once in worker threads with the result
in input order (native-compute.md, Multi-core batch); an input with no route to its target
is skipped with the refusal's code, message and suggestion. The result lists `converted` (input and
output paths), `files` (every file written, a route's page pictures each, so an HTTP client gets
a link to each: `detail.file_urls`) and `skipped` (`{ input, code, message, suggestion? }`, the error envelope's words), and the exit code is 0 when at least one file
converted, else the exit code of the first refusal's code. One input without `--out` or with a file `--out`
behaves as before. Output names are unique in the batch (`a.pdf`, `a-2.pdf`), and an input of
the batch in the out folder counts as taken, so even with `--force` no output replaces an input
(`convert a.docx a.pdf --to docs=pdf --out .` writes `a-2.pdf`; a PDF's page pictures beside an input `a-01.png` are `a-2-01.png`, …). Any other output that would land on an input, by name or through a link, is refused. The MCP `convert` tool takes `files` (an array of paths and globs) in
place of `file` when there are several, `to` as above and `out` as the folder; its schema
stays within the MCP budget (`packages/cli/tests/mcp.test.ts`), trimming descriptions where
needed. `--recipe <file>` (MCP `recipe`) runs a recipe in place of `--to` (section 10.9).

Acceptance (`packages/cli/tests/convert-batch.test.ts`): `convert takes several paths and
globs into an out folder`, `--to per category picks each file's target`, `a file with no
route is skipped with its reason and the others convert`, `an output never replaces an input of
the batch`, `one input keeps the single-file
behaviour`; (`packages/cli/tests/mcp.test.ts`) `the convert tool converts a batch` and the
existing size budget.

### Export front door (agent Alpha pack, 2026-11-18)

The PowerPoint-to-PDF route reports whether the output has selectable text.
For Office families the CLI uses the app's metric-compatible substitutes from the
Word and Excel export files (`slide PDFs get the Office substitutes from the shipped WOFF2 files`).
`detail.fonts.missing` and the warning name the substitute for each missing family
(`slide PDF reports Calibri in Carlito and Arial in Liberation Sans`).
Upright labels in a slide's editable charts are selectable when the renderer can embed
their font (`a slide chart label is searchable in the PDF and absent from the picture`,
`packages/pdf-text/tests/text-style.test.ts`).
`detail.text_layer: false` identifies picture-only exports, and
`detail.text_in_picture` lists the fonts whose unavailable font data kept
their text in the picture. `text_layer: true` says that some text is selectable, not all:
the warning `text_in_picture` (a design, a deck, a Word file or a workbook to PDF) names the texts that show on a page and are in its picture only, where
search and copy do not find them: a workbook chart's words, table cells in a font the renderer has no
file of, turned text, a line with letters no embedded face has (Arabic, Hebrew, Hindi or Thai
in a Word file), the words of an SVG picture (an imported deck's 3-D or stacked line chart is
one). `pictureTexts` (`@gladoffice/pdf-text`) reads them off the laid-out page, so
nothing is listed by kind; a text wholly under another shape is named too. What the text of any
page of the PDF has as well is left out (`notInTextLayer`; the CLI checks the joined PDF and workspace
control checks the text drawn across all exported sheets, `absentFrom`): a chart's names are often
in the cells beside it, and search finds them there, whatever their case. A label must match whole words in scripts that separate words with spaces.
Only a PDF export reads the joined workbook's text for this check. The texts are given
once each, the first five, words before numbers (`pictureTextSample`). A workbook's PDF says it too.
The app's own Export PDF in Docs, Sheets and Slides says the same after "Exported", in one text for
all three (`pictureNotice`, `textInPdfPicture` in `@gladoffice/ui/open-errors`). The file is saved
first; where the words of the language take over 3 s the notice comes in English, and where they
cannot be loaded there is none. Acceptance: `a label inside another word is still missing`,
`leaves out what the text of any page has too`,
`a text the PDF has in its text too is not absent, whatever its case and spaces`, `the notice comes in
English when the words of the language do not come` (`packages/pdf-text/tests`),
`render draws every sheet without reading the joined PDF's text` (`packages/cli/tests/render-workbook.test.ts`), `the words of a chart
that another sheet's cells have are not named as missing` (`packages/cli/tests/office-export.test.ts`),
`a PDF is saved before the words for its notice are asked for, and without them too`
(`packages/artboard/src/components/dialogs/ExportDialog.test.ts`),
`Export PDF says which words are in the page picture only` (`apps/docs/tests/docs-pdf-export.test.ts`,
`apps/sheets/tests/ribbon-layout-page-setup.test.ts`), `a PDF says which words are in the page picture
only` (`packages/artboard/src/components/dialogs/ExportDialog.test.ts`), `the texts of every sheet in
its page pictures only come back too` (`packages/cli/tests/office-page-run.test.ts`),
`lists the words that show and are in the page picture only`, `lists the words of an SVG
picture that shows` (`packages/pdf-text/tests/undrawn.test.ts`), `names the texts search does
not find, each once, the first five`, `names words before the numbers of an axis`
(`packages/cli/tests/text-in-picture.test.ts`). The PNG guide records the exact size and output name
for a single 1080 × 1080 page at scale 1. Acceptance
(`packages/cli/tests/export-front.test.ts`): `discloses raster slide PDFs and exact single-page PNG output`.

One place where an agent asks "what can this file become, and how": `gladoffice export
<file> [--to <format>] [--out <path>]` and the MCP tool `export`. Everything it says is built
from tables, never from a second list: the in-process routes (`ROUTES`), every area's headless
export routes (`EXPORT_AREAS` in `packages/cli/src/exports/routes.ts`, so routes merged later
show up by themselves) and the table of dedicated commands (`exports/dedicated.ts`: `render`
for page PNGs, `music render`, `audio render`, `svg export`, each with its sources, targets,
MCP tool and the options it passes through).

- **Listing.** Without `--to`, `detail.formats` is an array with one entry per target format
  of that file's extension: `{ format, command, tool, run }` (`command` the CLI command that
  makes it, `tool` the MCP tool, `run` a command line to copy), plus `also` when a dedicated
  command makes it too and `note` for a dedicated command's output (render: a folder of PNGs).
  A `convert` route is listed as `convert`; a dedicated command is listed for the formats no
  route makes. A file nothing exports answers `unsupported` with `gladoffice guide export`
  as the next step.
- **Running.** With `--to`, it runs `convert` when a route makes the format, else the
  dedicated command with `--out` defaulting to beside the file (render: the folder
  `<stem>-pages`), with the options passed through. It is a thin dispatcher: the command's
  own result comes back. A format nothing makes is refused with `detail.supported` (the
  formats of that file).
- **Audio and music routes.** `convert` writes sound files and scores with the code of the
  dedicated commands: `wav`/`flac` → `wav`, `flac`, `mp3`, `m4a` through `audio render`
  (`exports/audio-routes.ts`, `--bits`, `--bitrate`), `gladmusic` → `wav`, `mp3`, `m4a`,
  `flac`, `pdf`, `svg`, `png` through `music render` (`exports/music-routes.ts`, `--bits`, `--start`,
  `--end`, `--no-accompaniment`). An option of the other area is refused, not ignored. The
  sources the audio area reads are `AUDIO_SOURCES`, the formats the CLI decodes: WAV and FLAC
  in Node (`formats/audio.ts`), MP3, M4A, AAC, Ogg and Opus, and the sound of an MP4 or WebM
  video (CLI parity A2, 2026-12-06), by the Audio editor's decoder in the local browser (`formats/audio-decode.ts`; without one, `unavailable` with `detail.needs: "browser"`, naming WAV and
  FLAC); a new decoder adds its extension there and the routes follow.
- **Video routes** (2026-12-15). `mp4`, `webm`, `mov`, `m4v` → `gif` is the Video viewer's
  Save As GIF (`@gladoffice/viewer-video/video-gif`) on the CLI's design page in the local
  browser (`exports/video-routes.ts`, `exports/video.ts`; viewers.md, Video › CLI and
  MCP), with `--width` (16–720 px, default 480, never scaled up), `--fps` (1–24, default
  15), `--start` and `--end` (seconds; the part, clamped to the video). A video's WebM and
  MP4 stay in the app.
- **Refusals.** `convert`'s refusal gives `detail.supported` as an array of the targets of that
  source extension (empty when none), and its suggestion names the dedicated command when
  one makes the target (`pdf` → `png`: `render`).
- **Batch status.** A batch `convert` that skipped some files and converted others answers
  `status: "partial"` (exit 0), as a best-effort apply does.
- **Guide.** `gladoffice guide export` (MCP `guide("export")` and the resource
  `gladoffice://guide/export`) prints the table "source → targets → command" from the same
  tables, the areas' notes, and the categories `convert --to <category>=<format>` takes with
  the extensions in each (`@gladoffice/platform/conversions`). `gladoffice guide` names it in
  its domain list and `convert --help` points to it.
- **MCP budget.** The `export` tool fits the MCP size budget (`packages/cli/tests/mcp.test.ts`)
  because the MCP `convert` tool's `to` no longer lists every route: it points to `export`
  and `guide("export")`, which list them per file and in full, so a route added later costs
  the tool list nothing (2026-11-18: 78,042 bytes with the 3D switch off, 82,611 on).

Acceptance (`packages/cli/tests/export-front.test.ts`): `export lists a file's formats with
the command that makes each`, `the listing reflects an export area added later`, `export
--to runs convert or the dedicated command`, `convert writes MP3 from WAV through audio
render`, `convert writes WAV from an MP3 the CLI renders, decoded in the browser` (skipped
without a browser), `convert and export write a video's sound as a sound file` (skipped
without a browser), `convert writes a PDF score from gladmusic through music render`, `convert refuses
an option of the other area`, `a refusal lists the source's targets as an array and names
the dedicated command`, `a batch with skipped files is partial`, `guide export lists every
route and the categories`, `the MCP export tool lists and converts`.

## Budgets

`tools/check-web-build.mjs` checks that none of these is in the initial shell or in an
editor's first open: `yaml`, `smol-toml`, `apps/code/src/convert/`, `gifuct-js`, the
picture batch dialog, `packages/viewer-hex`, the handouts writer, the JSON and HTML
writers of Sheets, and the picture decoder inside the PDF editor, and the Batch convert page with its runner, hidden host and
capability table (`convertErrors`).
`unknownFileErrors` adds the magic-byte table (`packages/platform/src/magic.ts`), the
legacy text reader (`packages/platform/src/text-legacy.ts`), the unknown-file routing
(`apps/web/src/unknown-file.ts`) and the HyperFrames check that shares its chunk
(`apps/web/src/hyperframes.ts`, for an opened `.html` or `.zip` only): none of them is in the initial shell or any editor's or
viewer's first open, except the magic table in the hex viewer's, which names a file's type
with it. Code & Text loads the legacy reader only for a file that is not UTF-8 or UTF-16
with a BOM, Docs only for such a file, Sheets only with its CSV import.
`FIRST_OPEN_MS` gets `hex` at its modelled first-open time plus 3 % (quality.md, Budgets, First-open time).
