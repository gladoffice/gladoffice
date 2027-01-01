<!-- SPDX-License-Identifier: Apache-2.0 -->

# Font embedding on save

Owner decision, 2026-11-24 (**Alpha**, all of it): a document can carry the fonts it uses,
so it looks the same on a machine without them. Embedding is **off by default**; the user
turns it on and chooses which fonts, from a list of every font the document uses. Formats:
**docx** (and docm, dotx, dotm), **pptx**, **.gladdoc** (through docx) and **.glad**. The SVG
editor's Embed fonts export choice gets the same per-font list. Background: [fonts.md](fonts.md)
(Two groups, Rendering and saving, Exports); reading deck fonts:
[pptx-embedded-fonts.md](pptx-embedded-fonts.md).

## 1. The setting belongs to the document

As in Word (`w:embedTrueTypeFonts`, `w:saveSubsetFonts` in `word/settings.xml`) and
PowerPoint (`embedTrueTypeFonts`, `saveSubsetFonts` on `p:presentation`), the choice is stored
in the file, so it travels with it:

```ts
/** how much of each font goes in (section 3, How much of each font) */
type FontEmbedScope = 'font' | 'slices' | 'characters'
interface FontEmbedSetting {
  /** embed fonts when saving */
  embed: boolean
  /** Whole font, Used slices or Used characters; documents default to 'characters' */
  scope: FontEmbedScope
  /** the families chosen; null = the default choice (section 3) */
  families: string[] | null
}
```

- **docx**: `embed` is `w:embedTrueTypeFonts`, Used characters is `w:saveSubsetFonts` (Whole
  font and Used slices write it off), and the chosen families are the ones
  `word/fontTable.xml` carries `w:embed*` faces for. Office has only on and off, so Used
  slices is kept in GladOffice's own field, the document variable
  `<w:docVar w:name="GladOfficeFontScope" w:val="slices"/>` in `w:docVars` of
  `word/settings.xml` (schema order), written only for Used slices. Word keeps the
  variable and ignores it (it sees subsetting off: whole faces); GladOffice reads it back as
  Used slices. Without it, `w:saveSubsetFonts` on reopens as Used characters and off as
  Whole font.
- **pptx**: `embed` is `embedTrueTypeFonts="1"`, Used characters is `saveSubsetFonts="1"` on
  `p:presentation`, the families are those of `p:embeddedFontLst`. PowerPoint has no place
  for Used slices either: GladOffice keeps it in its own field, the custom document property
  `GladOfficeFontScope` = `slices` (`vt:lpwstr`) in `docProps/custom.xml` (the part, its
  relationship from `_rels/.rels` and its content type added when missing; other properties
  kept), written only for Used slices and removed otherwise. PowerPoint keeps the property
  and ignores it (it sees subsetting off: whole faces); GladOffice reads it back as Used
  slices. Without it, `saveSubsetFonts` on reopens as Used characters and off as Whole font.
  Both markers, the docx variable and the pptx property, are named `GladOfficeFontScope`.
- **.glad**: `document.json`'s `fonts.scope` (section 5; [docs/format/glad.md](../format/glad.md)).
- **.gladdoc**: the docx above, carried by the codec (section 5): its `word/settings.xml`,
  `GladOfficeFontScope` included, travels unchanged, so Used slices survives.

**Plain Save follows the stored setting without asking.** The Save As row and File › Document properties are the
only places the setting shows. An AI's save (agent-rpc.md, No editor dialog on an AI save)
also follows the stored setting.

A document opened without a setting (every file Word or PowerPoint wrote without embedding,
every new document) has `{ embed: false, scope: 'characters', families: null }`. Changing the
setting is a change to the document: it marks the document unsaved, like a page-size change,
and is not an undo step.

## 2. Where the choice appears

- **Save As.** For a format that embeds fonts (`SaveFormat.fonts`), the shell's Save As dialog
  shows a row **Embed fonts** (a switch, off by default, else the document's stored setting).
  When it is on, the font list (section 3) opens under it. The editor gives the list
  (`EditorHandle.fontEmbedding()`); the choice travels with the capture
  (`EditorSaveOptions.fonts`), and the editor stores it in the document before it encodes.
  The dialog shows for such a format even when it is the only one (a design's `.glad`), since
  the row is part of Save As. A cancelled dialog changes nothing. The row's line is there from
  the start and filled once its list has loaded (`the row has its place before its list has loaded, so Save does not move`).
- **File › Document properties…** in Docs, and in Design, Slides, Website & App and Video:
  a dialog with a **Fonts** section holding the same row and list, so the setting can be
  changed without Save As. OK stores it; Cancel changes nothing. The dialog's first section is
  **Info** ([document-info.md](document-info.md)).
- **SVG editor, Export › Static SVG or Animated SVG, Text: Embed fonts**: the same list and
  scope choice under the choice (section 7).
- **Design, Slides and Website & App, Export › SVG or HTML**: the scope choice alone
  (section 7).

One shared Svelte component draws the row and the list everywhere:
`FontEmbedList.svelte` in `@gladoffice/fonts` (beside `FontPicker.svelte`). Like the picker it
carries no translations: its English strings (`FONT_EMBED_STRINGS`) go through the host's
translate function. It, the status logic, the subsetter and the writers load on use, never in
the first open (Budgets, section 9).

## 3. The list

Each font family the saved file names, once, with its status. Generic CSS families, the
system emoji font and the math font are never listed. Rows, in this order of status:

| Status              | Which families                                                                                                                                                           | Selectable                         | Checked by default |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- | ------------------ |
| `hosted`            | GladOffice fonts (all open licences)                                                                                                                                     | yes                                | **yes**            |
| `stored`            | a family the opened file already embeds (its own bytes)                                                                                                                  | yes                                | **yes**            |
| `device`            | installed on this device and readable (Local Font Access granted, or the desktop app)                                                                                    | yes, whatever its licence bits say | **no**, marked `*` |
| `no-access`         | installed, but this Chromium browser has no font access yet                                                                                                              | after the user grants access       | no                 |
| `no-browser-access` | installed, but this browser cannot read installed fonts (Firefox, Safari)                                                                                                | no                                 | no                 |
| `metric-only`       | an Office family drawn with a metric-compatible face (Calibri, Cambria, Arial, Times New Roman, Courier New and their aliases, also Aptos, Verdana… drawn by a stand-in) | no                                 | no                 |
| `missing`           | none of the above                                                                                                                                                        | no                                 | no                 |

- **Device fonts are always selectable** and never checked by default (owner decision,
  2026-11-24): a `*` follows the name, and one footnote under the list explains every starred
  row: "* Probably not an open font. You are responsible for having the right to embed it."
  The OS/2 `fsType` bits do not block it. A font whose `fsType` says Restricted License may be
  refused by Word or PowerPoint, which then draw a substitute; one marked Preview & Print makes
  Office open the document read-only. These are consequences, not blockers: the footnote's
  details say so ("Some fonts allow embedding only for viewing, or not at all; Word and
  PowerPoint may then open the file read-only or not use the font.").
- **Office families we only have metric substitutes for stay names.** We have no Calibri
  bytes, and Carlito is never embedded under Calibri's name (nor any substitute under another
  family's name). The row is greyed with the reason "Drawn with a compatible font; not
  embedded". An Office family the device has installed is a `device` row instead.
- A greyed row says why ("Allow access to this device's fonts" as a button in Chromium,
  "This browser can't read installed fonts; use Chrome, Edge or the desktop app", "Not
  installed on this device"). Rows that cannot be embedded stay font names in the file.
- **How much of each font** (owner decision, 2026-11-27), a three-way choice under the list
  (it replaced the "Only the characters used" checkbox), the same in every editor
  (`FontScopeChoice.svelte` in `@gladoffice/fonts`, which `FontEmbedList` draws):
  - **Whole font** (`font`): every face whole. A GladOffice font: all its unicode-range
    slices merged into one face; a device font: the whole face.
  - **Used slices** (`slices`): of a GladOffice font, only the slices the text's characters
    fall in, each slice whole (Latin text in Lora carries the latin slice; one Chinese
    character carries the whole of its slice). A device font has no slices: its whole face.
  - **Used characters** (`characters`): each face cut to the characters the text uses, plus
    the space, with the HarfBuzz subsetter (`@gladoffice/pdf-text/subset`). Every other space
    character the text uses (no-break U+00A0, narrow no-break U+202F, ideographic U+3000, …)
    is one of its characters; only tabs and line breaks are not. A device font
    whose `fsType` forbids subsetting stays whole (section 4).

  The default is **Used characters** for documents (docx, docm, dotx, dotm, pptx, .gladdoc,
  .glad) and **Used slices** for the SVG and HTML exports (section 7). PDF exports have no
  choice: they always embed subsets (fonts.md, Exports).

- The default choice (`families: null`) is every `hosted` and `stored` family. Changing any
  checkbox stores the explicit list.
- Common Office and system fonts are not embedded by default: they are `metric-only`, or
  `device` (unchecked), so Word's "Do not embed common system fonts" holds without its own
  option.

The status logic is one module, `@gladoffice/fonts/embed` (section 4); the open-time
substitution notice (feat/font-substitution-notice) can reuse its `familyStatus`.

## 4. Faces and bytes (`@gladoffice/fonts/embed`)

```ts
type FaceStyle = 'regular' | 'bold' | 'italic' | 'boldItalic'
/** a family the file names and the characters it draws per style */
interface FontUse { family: string; text: Partial<Record<FaceStyle, string>> }
/** a face the opened file embeds: one single-face sfnt */
interface StoredFace { family: string; style: FaceStyle; bytes: Uint8Array }
type EmbedStatus = 'hosted' | 'stored' | 'device' | 'no-access' | 'no-browser-access' | 'metric-only' | 'missing'
interface EmbedFontRow { family: string; status: EmbedStatus; selectable: boolean; checked: boolean; star: boolean; styles: FaceStyle[] }
/** a face to write: one static, single-face TrueType or OpenType file */
interface EmbedFace { family: string; style: FaceStyle; bytes: Uint8Array; stored: boolean }

familyStatus(family, stored?): Promise<EmbedStatus>
fontEmbedRows(uses, stored): Promise<EmbedFontRow[]>
chosenFamilies(rows, setting): string[]
embedFaces(uses, stored, setting): Promise<{ faces: EmbedFace[]; kept: { family: string; reason: EmbedStatus | 'unreadable' }[] }>
```

- A style is a static face: regular 400, bold 700, upright or italic. A variable face is pinned
  to that instance (all axes; HarfBuzz instancing, as the PDF exports do). A family without an
  italic face writes no italic face (Word and PowerPoint slant the upright one); a family
  without a 700 face uses its nearest heavier weight for bold, and one without a heavier weight
  writes no bold face (Office emboldens the regular one). The text of a style without a face
  is cut into the face that draws it (bold italic into bold, then italic, then regular).
- **Scope** (section 3): Used characters cuts each face to the characters the document draws
  in that style (plus the space), with the existing HarfBuzz subsetter
  (`@gladoffice/pdf-text/subset`, loaded on use). Used slices keeps every character of each
  slice the text touches; Whole font keeps every character the face has.
- **GladOffice fonts** are hosted in unicode-range slices. When the characters span several
  slices (European text in latin and latin-ext; any Chinese text), the slices' pinned subsets
  are **merged into one face** (`mergeSlices`: glyf-outline faces cut from the same font; the
  first slice's tables, the others' glyphs appended with composite references renumbered, one
  cmap, hmtx and maxp; GSUB, GPOS and GDEF are those of the first slice, the one drawing the
  space, so kerning across slices is lost). A character a slice's unicode-range claims but its
  file lacks is taken from another slice that has it. Used slices merges the touched slices
  whole, Whole font every slice of the face.
- **Device fonts** come from `sfntBytes`'s sources: Local Font Access in Chromium and the
  desktop app (section 8). A face in a collection (`.ttc`) is cut out. Used
  slices and Whole font embed the whole face; bit 8 of `fsType` (no subsetting) makes the
  whole face embedded under Used characters too.
- **Stored faces** are written back with their own bytes, unchanged, so open → save → open
  keeps them byte for byte. They are cut again only when the text now uses a character the
  stored face lacks and a source (`hosted` or readable `device`) can give it; with no source
  the stored face stays as it is.
- A face that cannot be read (a network error, a file the subsetter refuses) is left out and
  reported in `kept` with `unreadable`. After Save or Save As, Docs, Design and Slides name
  the chosen families left out once per open document until that set changes (decision
  2026-12-26, in place of "no save ever reminds about fonts" of 2026-11-24). A recovery
  copy says nothing. An assistant's save and a copy in a format
  without embedded fonts say nothing. PowerPoint exports name them alongside other losses in the export notice.
  Acceptance: `Docs Save and Save As report the fonts left out of the file`,
  `a save names the fonts it could not embed, a recovery copy says nothing`,
  `a save names unembedded fonts only when the set changes`,
  `PowerPoint export names unembedded fonts alongside other losses`.
  On a metered connection a Slides or Design save made offline does
  not embed fonts it has not embedded before, as the subsetter is not fetched ahead there
  (shell.md, Idle preload of the main editors; decision 2026-12-25).
- **Faces Word and PowerPoint use** (the owner's check in Word 2024, 2026-12-05; Verification
  in Office below). Every face written fresh (not a stored face kept as it was) is cut and
  finished so:
  - **One character set per family.** Every face of a family holds the same characters:
    everything the document draws in that family, in any style, plus the space. Word decides
    per character whether the family has it from its Regular face, so a character only a bold
    or italic run uses fell back to another font (Cambria) although the run's own face had it.
  - **The Regular face is always written** with the family's other faces, when the family has
    a stored one or an upright face to cut, for the same reason; a stored Regular face that
    lacks a character of the family's text is cut again. A Regular face written only for this
    that cannot be cut (a failed download) is left out; the family's other faces are still
    written.
  - **Named and flagged as its slot.** The `name` table says the family the document names (ID
    1), the style (ID 2: Regular, Bold, Italic, Bold Italic), the full name (ID 4, family and
    style), the PostScript name (ID 6) and a unique ID (ID 3); typographic names (IDs 16, 17)
    and the names only `STAT` or `fvar` used (256 and up) are dropped. The PostScript name is
    the family's printable ASCII without spaces and PostScript delimiters, a hyphen and the
    style (`Lora-BoldItalic`); a family name with any other character (SimSun's Chinese name) takes, after its
    ASCII part (`Font` when it has none), the first eight hex digits of the SHA-256 of the
    family name in UTF-8 (`Font1A2B3C4D-Regular`), so distinct names do not share one; the family part is
    shortened so the name stays within 63 characters. OS/2 `fsSelection` (bits
    Italic, Bold, Regular) and `head.macStyle` (Bold, Italic) match the style. Before this, a
    bold face cut from a variable font kept the default instance's names (Lora's bold said
    Regular; Noto Sans SC said "Noto Sans SC Thin").
  - **Plain static tables.** No `STAT` and no variation tables; the `cmap` keeps only its
    Windows records ((3,1), and (3,10) when needed) when it has them, and the Unicode
    variation sequences record (0,5), which an ideographic variant (U+845B U+E0100) needs; nothing follows the last
    table (the PDF writer's padding for fontkit is not carried). A merged face's OS/2
    `ulUnicodeRange` and `ulCodePageRange` are the union of its slices' (before, the first
    slice's alone: a Chinese face said Basic Latin only). A single face keeps its vertical
    metrics (`vhea`, `vmtx`, `VORG`), which vertical text needs; a face merged from slices
    has none (they count the slices' glyphs).

  Word drew the faces of a family that met all of these (the complete Lora under a new name)
  and the Regular subset; it never drew the bold subset, even with its names fixed. Which of
  the remaining differences Word refuses is checked by the owner (Verification in Office).

- **Office cloud fonts** (owner decision, 2026-12-06). Word and PowerPoint (Microsoft 365,
  Office 2024) take a family in Office's cloud font catalogue (Lora is one) from the cloud
  service and ignore the embedded copy; with the download blocked they draw a substitute
  (Calibri). Office's copy is the same family, so the document normally looks as intended.
  GladOffice never renames a font to get around this, and nothing in the list, the dialogs or
  the CLI mentions it (a notice would need a catalogue list
  kept up to date). One sentence on the Help page Office files (Embedding fonts when you save)
  says it.
- **Word saving embedded East Asian fonts** (owner decision, 2026-12-09). When Word saves a
  docx again, it cuts every embedded East Asian face anew from the runs of its own style:
  the Regular keeps only the regular text's characters, the Bold only the bold text's. On
  reopening, bold East Asian text falls back to a system font from the first character the
  Regular lacks (Word checks East Asian runs against the Regular face). Word does the same
  with the fonts it embeds itself; neither `w:saveSubsetFonts` nor OS/2 `fsType` changes it,
  Latin families are kept whole, and PowerPoint is not affected (third check). The file
  GladOffice wrote is not changed by this. One sentence on the Help page Office files, next
  to the cloud fonts sentence, says it; nothing in the UI or the CLI does.

## 5. Writers and readers

- **docx** (`embedDocxFonts(docx, faces, setting)`, GladOffice code beside the Docs save; the
  upstream `docx-engine` stays unchanged except where marked):
  - each face is an obfuscated `word/fonts/font<N>.odttf` part (ECMA-376 Part 1, 17.8.1: a
    fresh GUID as `w:fontKey`, the first 32 bytes XORed with the key's 16 bytes in reverse
    order), with `w:embedRegular`, `w:embedBold`, `w:embedItalic` or `w:embedBoldItalic`
    (`r:id`, `w:fontKey`) in its `w:font` of `word/fontTable.xml` (a `w:font` is added for a
    family the table lacks), a relationship of type `…/relationships/font` in
    `word/_rels/fontTable.xml.rels`, and the `odttf` Default
    (`application/vnd.openxmlformats-officedocument.obfuscatedFont`) in `[Content_Types].xml`;
  - every embedded family's `w:font` carries `w:charset`. Word draws East Asian text with an
    embedded face only when the font table marks the font with an East Asian charset; without
    one it substitutes its default East Asian font (SimSun), while PowerPoint uses the same
    faces (Verification in Office, second check). Word uses an embedded face for a charset
    only when **that face's** OS/2 `ulCodePageRange1` declares the charset's code page, and
    checks each face of the family on its own: a Regular without it makes Word draw regular
    text with the Bold face, a Bold without it gives a synthetic bold, and with no face
    declaring it Word draws a system font (third check). `w:sig` does not count. Charsets
    and their code page bits:

    | `w:charset` | Code page            | `ulCodePageRange1` bit | Languages                            |
    | ----------- | -------------------- | ---------------------- | ------------------------------------ |
    | `86`        | GB2312 (936)         | 18                     | `zh`, `zh-CN`, `zh-SG`, `zh-Hans`    |
    | `88`        | Big5 (950)           | 20                     | `zh-TW`, `zh-HK`, `zh-MO`, `zh-Hant` |
    | `80`        | Shift-JIS (932)      | 17                     | `ja`                                 |
    | `81`        | Korean Wansung (949) | 19                     | `ko`                                 |
    | `00`        | Latin 1 (1252)       | 0                      | (Latin)                              |

    The other charsets are kept, never chosen for East Asian or Latin text: `EE` (1250, bit
    1), `CC` (1251, bit 2), `A1` (1253, bit 3), `A2` (1254, bit 4), `B1` (1255, bit 5), `B2`
    (1256, bit 6), `BA` (1257, bit 7), `A3` (1258, bit 8) and `DE` (874, bit 16).

    `82` (Johab) is never written: Word draws Korean text with Batang under it even when the
    face declares Johab (third check). A run's slots are resolved as the Docs engine resolves
    them (`themedRFonts` in `docx-engine`): a theme reference wins over the literal font
    beside it; an empty theme slot (`<a:ea typeface=""/>`) is the theme's `a:font` for the
    script of `w:themeFontLang w:eastAsia`, else that language's Word default (Yu Gothic and
    Yu Mincho for Japanese, Malgun Gothic for Korean), else DengXian, never the literal; and an
    ASCII or high ANSI slot that references an East Asian theme font (`minorEastAsia`) draws
    its characters in the same face. An empty complex-script slot is likewise the theme's
    font for the script of `w:themeFontLang w:bidi`, else Times New Roman; a `Hant` or `Hans`
    script subtag (`zh-Hant`, `zh-Hant-TW`) picks that script font. The value, from `declared`, the bits **every**
    embedded face of the family declares:
    1. a family the document draws East Asian text in (the characters of the runs whose East
       Asian slot, `w:eastAsia` through styles and theme, is the family) wants the charset of
       that text: by the runs' `w:lang w:eastAsia` (resolved like the fonts), else by the
       characters (kana Japanese, Hangul Korean), the charset drawing the most characters
       winning; with neither, `86`. The wanted charset is written when `declared` has its
       bit; otherwise the first East Asian charset `declared` has, in the order the wanted
       one prefers (itself, then `86`, `88`, `80`, `81`: a Traditional Chinese face without
       GB2312 in text tagged `zh-CN` gets `88`); otherwise the wanted charset, and its bit
       is set in every face (below). East Asian text needs an East Asian charset, but any
       of the four serves every East Asian language and the Latin text of the same family;
    2. a family the document draws only Latin text in gets `00`, and bit 0 is set in every
       face that lacks it;
    3. a family that draws text of another script (Greek, Cyrillic, Hebrew, Arabic, Thai, the
       Indic scripts, Adlam, Tifinagh: any character outside the East Asian slot that is not
       Latin, where Latin is U+0000 to U+036F, the Latin extensions, the punctuation, symbol,
       private use and variation selector blocks, the math letters and emoji) and no East
       Asian text keeps a charset its faces declare: the
       entry's own `w:charset` when `declared` has its bit, else `00` when it has bit 0, else
       the first other charset `declared` has (in the order above); with none of them, the
       entry's own charset, else `00`. No face changes (an Arabic face declaring only 1256
       keeps `B2`);
    4. a family the document draws no text in (a stored face kept) gets the first East Asian
       charset `declared` has, else the charset of rule 3, and no face changes.

    **Setting a bit.** The bit is set in OS/2 `ulCodePageRange1` (offset 78, OS/2 version 1
    and later) of every face of the family that lacks it, then the OS/2 table's checksum and
    `head.checkSumAdjustment` are written anew; Word accepts the face then (third check, A2).
    A face whose OS/2 has no code page field is left as it is. Every face of the family thus
    declares the written charset. A stored face that gains the bit is written again as a new
    part, like a changed face. Subsetting keeps the source's `ulCodePageRange1` and `2`
    (section 4, Plain static tables).

    An existing `w:charset` is replaced; `w:panose1` (from OS/2, unless all zero), `w:family`
    and `w:pitch` (from the PANOSE family kind, serif style and proportion) are added only
    when the entry lacks them, all in CT_Font order. `w:sig` is not written (the second check
    showed it is not needed);

    **One walk a save.** A Docs save or a CLI docx write that embeds walks the runs once
    (`docxFontScan`): the walk's characters choose the faces and its charsets go to
    `embedDocxFonts` (the CLI's writers take them as a fourth argument, which the pptx and
    .glad writers ignore); `embedDocxFonts` walks the runs itself only when called without them. Measured
    2026-12-10 on `02-chinese-long-docgrid.docx` repeated to a 3 MB `document.xml`, one
    family embedded, load ~60: the save's scan and write took 1.05–1.97 s with two walks,
    0.66–0.70 s with one;

  - `w:embedTrueTypeFonts` and `w:saveSubsetFonts` in `word/settings.xml` in schema order;
  - turning embedding off, or unchecking a family, removes its slots, relationships and parts;
  - a save whose setting and faces equal what the file holds, and whose embedded families
    already carry their charset, leaves every part byte-identical (the stored faces are
    written back as they were, under their own keys).
- **Docs reading.** Docs already draws a docx's embedded faces (`readEmbeddedFonts`,
  `adoptEmbeddedFonts`). They become the document's `stored` faces, and the setting is read
  from `settings.xml` and the font table.
- **.gladdoc** carries `word/fonts/*.odttf` as `media/` files and `fontTable.xml`,
  `settings.xml` and their relationships as parts, unchanged: a `.gladdoc` saved from a docx
  with embedded fonts exports a docx whose font parts and settings match.
- **pptx** (`embedPptxFonts(pptx, faces, setting)`): `p:embeddedFontLst` after
  `p:notesSz` (schema order) with one `p:embeddedFont` per family (`p:font typeface` and
  `r:id`s of `p:regular`, `p:bold`, `p:italic`, `p:boldItalic`), each face an uncompressed EOT
  container (version 0x00020001, no MTX, no XOR) in `ppt/fonts/font<N>.fntdata` with a
  relationship of type `…/relationships/font` from `ppt/presentation.xml` and the `fntdata`
  Default (`application/x-fontdata`); `embedTrueTypeFonts` and `saveSubsetFonts` on
  `p:presentation`. Slides reads them already (pptx-embedded-fonts.md); a deck opened from a
  pptx keeps its faces as `stored`. A deck its faces push past the limits a pptx is opened
  with (10,000 parts, 256 MiB a part, 512 MiB in all) is refused with the reason, never
  written: the save would not open again.
- **.glad**: each face is a `media/<16 hex>.ttf` (or `.otf`) file, named and checked like any
  media, listed in `document.json` as
  `"fonts": {"embed": true, "scope": "characters", "files": [{"family": "Lora", "style": "bold", "src": "media/….ttf"}]}`
  (written only when the setting says something; schema 6). On open
  each file is registered with `FontFace` under its family and style before the first paint of
  text in it (the deck-fonts path, `packages/artboard/src/fonts/deck-fonts.ts`); an embedded
  family wins over the app's own faces as a deck's does.
- **Read-only fonts.** None of these formats has a read-only mode GladOffice honours, and the
  owner's decision lets the user embed any device font; the footnote says what Office may do.

## 6. CLI and MCP

- `gladoffice convert … --embed-fonts [all|<family>,<family>…]`, `create` (docx, pptx) and the save paths of
  `docs apply`, `slides apply` and `design write` where they write docx, pptx, .gladdoc or
  .glad: `all` is the default choice (hosted and stored), a list names families. Without the
  flag the file's stored setting holds. The CLI has GladOffice fonts from the package's own
  files and no device fonts.
- `docs read`, `slides read` and `design read` (and their MCP tools) give a `fonts` field: each
  family with its `status` and whether it is embedded now, and the stored setting.

## 7. SVG and HTML exports

The Text choice **Embed fonts** (svg-editor.md, Text in exported SVGs) lists the drawing's
families with the same rows, rules and defaults (section 3): `hosted` checked, `device`
unchecked and starred, the rest greyed. An unchecked family stays a font name and is named
under the choice as today ("Kept as font names, …"). Under the list, **How much of each font**
(section 3) defaults to **Used slices**, the export's behaviour before the choice. Convert to
outlines and the raster exports keep carrying every family they can (Used slices). The choice
of families and of the scope is remembered per drawing for the session, not in the file.

Design, Slides and Website & App's **SVG** and **HTML** exports (the shared `collectFonts`,
fonts.md, Exports › HTML and SVG) show the same **How much of each font** choice in their
export options, default **Used slices**, remembered per document for the session:

- **Used slices**: the WOFF2 files of the faces the text needs whose unicode-range covers its
  characters, as before; a device font's whole face.
- **Whole font**: every slice of each face the text needs (each WOFF2 file, with its
  unicode-range); a device font's whole face.
- **Used characters**: each of those slices cut to the characters it draws (plus the space)
  with the HarfBuzz subsetter, its axes kept (no instancing), written as TrueType with the
  slice's unicode-range; a device font cut as before.

Docs' **File › Export › HTML** (single file or website folder) asks the same choice first, in an
**Export HTML** dialog (How much of each font, then Export), default **Used slices**, remembered
for the document this session (owner decision, 2026-11-28). Its fonts are the `@font-face` rules
the page draws (`pictureFonts` of `@gladoffice/fonts/picture`): Used slices the rules whose
unicode-range covers the text, Whole font every rule of each face drawn, Used characters each of
those rules' files cut to the characters it draws (plus the space) as TrueType. The workspace
control's and Batch convert's HTML export takes Used slices without the dialog. The video
project exports (HyperFrames, Remotion) carry Used slices with no choice.

## 8. Device font bytes

- **Chromium and Edge**: Local Font Access (`queryLocalFonts`, `FontData.blob()`), only after
  the user granted it from a click (fonts.md, Two groups).
- **The desktop app** is Chromium (Electron) and takes the same Local Font Access path on
  every system; its permission handler allows `local-fonts` for the app's own origin only
  ([desktop-electron.md](desktop-electron.md#commands)). The Tauri app's `font_file`
  command, which scanned the font folders because WebKitGTK has no Local Font Access, went
  with the page's native font reader in step 9 of that page's Migration.
- **Firefox and Safari**: device fonts stay names (`no-browser-access`).

## 9. Budgets

The list, the status logic, the subsetter, the slice merger and the writers load on use
(`onUseAfterOpen` chunks); none is in a first open. `node tools/check-web-build.mjs` passes
with the existing budgets.

## 10. Fonts that will be replaced (Beta)

Decision 2026-11-24 (Beta). When a document names a font that is not available here,
Save As and Export say so before the file is written, and name the face that stands in.

- **Which fonts.** A family is replaced when the list (section 3) gives it the status
  `missing` (not hosted, not stored in the file, not on the device), or `metric-only`
  without a metric-compatible face (Aptos, Verdana, Georgia…: a stand-in with a different
  look). Families drawn in a metric-compatible face (Calibri → Carlito…) keep their layout
  and are left out, as in the open-time notice (fonts.md, Font substitution notice). Installed
  fonts this browser cannot read (`no-access`, `no-browser-access`) draw themselves and are
  left out too, except from a Docs or Sheets PDF: that writer needs each font's bytes and
  draws one it cannot read in a similar face (fonts.md, Exports), so there they are replaced
  (`replacedFonts(rows, { unreadable: true })`); the artboard editors draw such a font into
  the page picture and keep it. One function answers it for every caller: `replacedFonts(rows)` in
  `@gladoffice/fonts/substitution` (pure, light enough for the shell), and
  `unavailableFonts(uses, stored, standIn?)` in `@gladoffice/fonts/embed`, which works out
  the rows first; each family once with the face that stands in (`face`; null when the
  browser picks it). `replacedFontsList` writes the list ("Foo Sans → Noto Serif, …").
- **The face that stands in.** An editor that knows its fallback names it on the row
  (`EmbedFontRow.standIn`): Docs its fallback chain's first available face, Sheets the face
  its cell alias table draws. Otherwise the line says "a similar font", as the open-time
  notice does.
- **Which formats.** Only formats whose writer draws the text or carries its font files, where
  a font missing here changes the file: PDF, pictures (PNG, JPEG, WebP, GIF, page images,
  handouts), SVG, video, HTML and EPUB (`drawsText(format)`). Documents that keep the font's
  name (docx, pptx, xlsx, odt, .glad, .gladdoc, Markdown, txt, CSV, code projects) ask
  nothing and read no font list (owner's coordinator, 2026-12-10).
- **It never blocks.** A check that fails (a font chunk that will not load, a probe that
  throws, an editor that sends a broken list) counts as "nothing replaced": the save or
  export goes on.
- **When it asks.** The user's Save As (after Save as type) and each editor's own
  Export, before anything is written: the shell's confirm dialog says "These fonts aren't
  available here and will be replaced: Foo Sans → a similar font, Bar Serif → Noto Serif."
  with **Continue** (writes) and **Cancel** (writes nothing, the document is unchanged).
  The shell asks for Save As from the editor's font list (`EditorHandle.fontEmbedding`, the
  `font-embedding` message), so every editor that gives the list is covered: Docs, Design,
  Slides, Website & App and Video; Sheets, whose list holds the families of the cells read
  (not every style the workbook carries) only for this question (a workbook embeds none; its
  formats show no Embed fonts row); and the PDF editor, whose list holds the families its new
  or restyled text asked for but could not embed (such a run draws in a standard PDF font;
  text the file already had keeps its embedded face). An editor's own Export asks through
  the platform's `dialogs.confirm`, which in a frame is the shell's own dialog: the artboard
  editors (go-on button Export), Docs (Export PDF, page images, HTML, EPUB), Sheets (Export
  PDF, Export HTML) and the PDF editor (Convert › To Images) with Continue (a second click in
  Docs while it is open joins the same question). The PDF editor's plain Save asks too, since
  that is how a PDF is usually written. Its Convert to Word, Excel, PowerPoint and text keep
  font names and ask nothing. Any other plain Save, a recovery copy, an AI's save or export
  and a Batch convert never ask.
- **Once per open document** (decision 2026-12-31). After Continue the question is not asked
  again for that document while no further font is replaced; a font not yet agreed to asks
  again, naming all of them. Cancel remembers nothing. The memory is the shell's, on the tab
  (`Tab.fontsAgreed`, through `replacedFontsAgreed`), shared by Save As, the PDF editor's Save
  and every editor's Export, which name the families in `ConfirmLabels.fonts`. It is stored
  nowhere: closing the document, or a Save As that reopens it on the written file, forgets it.
- **Agents.** Agents never get the question. The CLI's `convert` (and its MCP tool) gives a
  `fonts_replaced` warning ("fonts not available here, replaced: Foo Sans → a similar
  font"); the CLI has no device fonts, so every family that is not hosted or stored and has no
  metric-compatible face is listed. The workspace control's `document_export` and
  `document_save_as` (the in-app assistant and outside agents, agent-rpc.md) add
  `fontsReplaced: [{ family, face }]` to their result, from the same font list, read before
  the save (a Save As in another format reopens, so closes, the tab). The same format rule
  applies: a CLI convert to docx or txt gives no `fonts_replaced`.

## Acceptance

Fonts that will be replaced (section 10):

- `a missing family and a look-alike Office stand-in are replaced; metric-compatible and installed ones are not`
  (`packages/fonts/tests/embed.test.ts`)
- `unavailableFonts names the stand-in the editor gives, else none`
  (`packages/fonts/tests/embed.test.ts`)
- `Save As asks before writing when fonts will be replaced, and Cancel writes nothing`
  (`apps/web/tests/save-fonts-replaced.test.ts`)
- `Save As does not ask when every font is available, nor for a plain Save or an AI's save`
  (`apps/web/tests/save-fonts-replaced.test.ts`)
- `Save As to a format that keeps font names asks nothing and reads no font list`
  (`apps/web/tests/save-fonts-replaced.test.ts`)
- `a failing font check never stops the save` (`apps/web/tests/save-fonts-replaced.test.ts`)
- `Export asks before writing when fonts will be replaced` (artboard,
  `packages/artboard/src/fonts/replaced.test.ts`)
- `Export to a format that keeps font names asks nothing, and a failing check never stops it`
  (artboard, `packages/artboard/src/fonts/replaced.test.ts`)
- `Docs' Export names the fonts that will be replaced with the face its chain draws`
  (`apps/docs/tests/font-embedding.test.ts`; a PDF also names an installed font the browser
  will not hand over, HTML does not; a second click joins; a failing check exports)
- `Save As names the cell fonts that will be replaced with the face the alias table draws`
  (`apps/sheets/tests/font-report.test.ts`)
- `Sheets' Export PDF asks before writing when cell fonts will be replaced`
  (`apps/sheets/tests/font-report.test.ts`; Export HTML too; a failing check exports)
- `Sheets lists only the fonts its cells use, not every style the workbook carries`
  (`apps/sheets/tests/range-fonts.test.ts`)
- `the PDF editor names the families its new text could not embed, not the PDF’s own fonts`
  (`apps/pdf/tests/engine/replaced-fonts.test.ts`)
- `the PDF editor’s picture export asks when new text fell back, and a failing check exports`
  (`apps/pdf/tests/engine/replaced-fonts.test.ts`)
- `the PDF editor's plain Save asks once per set of replaced fonts`
  (`apps/web/tests/save-fonts-replaced.test.ts`)
- `Save As and an editor's Export share one answer per open document`
  (`apps/web/tests/save-fonts-replaced.test.ts`; Cancel remembers nothing, a new font asks
  again with all names, another tab asks for itself)
- `a frame's font question is answered at once after Continue`
  (`apps/web/tests/save-fonts-replaced.test.ts`)
- `a frame's question is the shell's dialog: the answer comes back, a closed frame says no`
  (`apps/web/tests/editor-file-bridge.test.ts`: the title and the Continue button reach the shell)
- `convert warns fonts_replaced with the families and their stand-ins`
  (`packages/cli/tests/font-embed.test.ts`; to HTML, not to txt)
- `an AI export or save as names the fonts that will be replaced, never asking`
  (`apps/web/tests/control.test.ts`; read before the save, a failing check still saves)
- E2E, Chromium (`e2e/web/font-replaced.spec.ts`): `Save As of a docx naming a missing font
asks first and Cancel keeps the file unwritten`, `Save As to a format that keeps font names
asks nothing`, `Docs' own Export PDF asks with Continue in the shell's dialog, once per open
document`, `a design's PDF export naming a missing font asks first`.

Core (`packages/fonts/tests/embed.test.ts`):

- `a GladOffice font is listed embeddable and checked by default`
- `a device font is selectable, unchecked and starred, whatever its fsType`
- `an Office family drawn by a metric-compatible face is listed but not embeddable`
- `Carlito is never embedded under the name Calibri`
- `a device font without access is greyed, with a grant action only where access can be asked`
- `Firefox and Safari list device fonts as unreadable`
- `generic families and the math font are not listed`
- `the default choice is the hosted and stored families`
- `faces are static instances at 400 and 700, upright and italic`
- `a subset face holds the document's characters and the space`
- `characters across several slices are merged into one face`
- `a face without subsetting keeps every character of its slices`
- `each scope embeds the expected characters of a Latin and Chinese sample` (Whole font:
  every slice; Used slices: the touched slices whole; Used characters: the text and the space)
- `a device face is whole under Whole font and Used slices`
- `a new document's setting is Used characters`
- `a stored face is written back unchanged unless the text needs a character it lacks`
- `an unreadable face is kept as a name and reported`

Faces Word and PowerPoint use (`packages/fonts/tests/embed-office.test.ts`):

- `every face of a family holds the same characters, and the regular face is always written`
- `each face is named and flagged as its style`
- `distinct family names outside ASCII get distinct PostScript names within 63 characters`
- `a single face keeps its vertical metrics`
- `a written face has no STAT or variation tables, only Windows cmap records and nothing after its last table`
- `a stored regular face is cut again for characters only a bold run uses`
- `a regular face that cannot be cut leaves the family's other faces written`
- `the cmap keeps the Unicode variation sequences record`
- `a merged face's Unicode and code page ranges cover its slices`

docx (`embedDocxFonts`; Docs tests):

- `embedded docx fonts are obfuscated odttf parts with font keys`
- `the font table, its relationships, content types and settings name each embedded face`
- `an embedded docx font de-obfuscates back to the face that was written`
- `turning embedding off removes the font parts, relationships and settings`
- `a docx saved with an unchanged setting keeps every part byte-identical`
- `Docs reads a docx's embedding setting and its embedded faces as stored`
- `each scope maps to saveSubsetFonts, and Used slices to the GladOfficeFontScope variable`
- `a docx reopens with the scope it was saved with`
- `the East Asian charset follows the runs' eastAsia language, else their kana or Hangul`
  (`docxFamilyCharsets`)
- `an East Asian theme font with an empty ea takes the script font of the theme language`
  (else the language's Word default, else DengXian, never the literal beside it)
- `a Latin slot that references an East Asian theme font draws its characters in that font`
- `theme fonts are read as the engine reads them, with both theme languages`
- `spaces other than U+0020 are characters the text draws` (`docxFontUses`)
- `a save's one scan gives the faces and the charsets, and the writer does not scan again`
  (`docxFontScan`)
- `a docx's one walk of the runs gives the faces' characters and the writer's charsets` (CLI)
- `East Asian text gets the wanted charset all faces declare, else another, else a bit to set`
  (`chooseCharset`; a Traditional Chinese face in `zh-CN` text gives `88`)
- `Latin-only text gets 00 and bit 0, no text the declared charset, and never 82`
- `text of another script keeps a charset its faces declare and sets no bit`
  (an Arabic family's `B2` survives a save)
- `a set code page bit leaves the face with valid table and file checksums`
  (`withCodePageBit`, `packages/fonts/tests`; the caller's bytes stay as they were)
- `each embedded font's fontTable entry carries the charset of its script, CJK over Latin`
- `every face of a family declares the written charset after the save`
- `an existing charset is replaced and PANOSE, family and pitch are added in CT_Font order`
- `a file embedded without a charset gains it on an otherwise unchanged save`
- `the written docx validates against the WordprocessingML schema` (xmllint, `tools/ooxml-validate`)

.gladdoc (`packages/gladdoc/tests`):

- `a docx with embedded fonts round-trips through gladdoc with its font parts and settings`
- `Used slices survives a round trip through gladdoc`

pptx (`embedPptxFonts`):

- `embedded pptx fonts are EOT fntdata parts in the embedded font list`
- `an embedded pptx font decodes back to the face that was written`
- `a deck its fonts push past the limits GladOffice opens is refused, not written`
- `the presentation names embedTrueTypeFonts and saveSubsetFonts`
- `each scope maps to saveSubsetFonts, and Used slices to the GladOfficeFontScope custom property`
- `a pptx reopens with the scope it was saved with`
- `a pptx saved with an unchanged setting keeps every part byte-identical`
- `the written pptx validates against the PresentationML schema`

.glad (`packages/artboard`):

- `a .glad with embedded fonts stores them as hashed media and lists them in fonts`
- `a .glad whose font setting says nothing writes no fonts`
- `a .glad with embedded fonts opens and registers each face before drawing`
- `fonts are read, a malformed face dropped, and another schema is refused`
- `a .glad keeps its font scope`

UI and shell:

- `Save As shows the Embed fonts row only for formats that embed fonts` (`apps/web/tests`)
- `the Save As font choice reaches the editor and is stored in the document`
- `an AI save follows the stored setting without a dialog`
- `Document properties changes the setting and marks the document unsaved` (Docs, artboard)
- `the font list draws statuses, the star footnote and the scope choice` (`FontEmbedList`)
- `the scope choice offers Whole font, Used slices and Used characters` (`FontScopeChoice`)
- `the SVG Embed fonts list leaves an unchecked family as a name`
- `the SVG export's scope defaults to Used slices and is remembered per drawing`
- `the Design SVG and HTML exports carry each scope` (`packages/artboard`, collectFonts:
  `collectFonts carries whole faces, used slices or used characters`)
- `Docs HTML export: each font scope inlines whole faces, used slices or used characters`
  (`packages/fonts/tests/picture.test.ts`)
- `Export HTML asks the font scope, Used slices first, and exports with the choice` (Docs)
- `a docx saves with each font scope` (E2E, Chromium)
- `an SVG exports its fonts with each scope` (E2E, Chromium)
- `a docx saved with embedded fonts reopens and draws with them` (E2E, Chromium;
  `e2e/web/docs-font-embed.spec.ts`): a docx that carries a font under a made-up name opens and
  draws with it; Save As lists it as stored and the hosted Outfit as hosted, and with both ticked the
  file holds the carried face as it was and Outfit cut to its characters; on a fresh page the saved
  file registers the carried face again, draws with it, and lists both families as stored

Desktop (`apps/desktop/electron/policy.test.ts`): `the app page asks on every route: its
origin or any URL of it, hash routes included` and `another origin, or a permission not on
the list, is refused` (`local-fonts` among them); the probe (`e2e/desktop/probe.spec.ts`)
records what `queryLocalFonts()` lists after a click.

CLI (`packages/cli/tests`):

- `convert --embed-fonts all writes the hosted fonts into the docx`
- `create --embed-fonts embeds the fonts of a new document and deck`
- `a docx run's East Asian font is embedded with its charset when its ascii font differs`
  (the CLI reads a docx's uses with Docs' own `docxFontUses`; the face holds the Chinese
  glyphs)
- `docs read lists the fonts with their embedding status`

## Verification in Office

Word and PowerPoint cannot run here. Structure is checked with `tools/ooxml-validate`
(xmllint) and our own reopen. The owner opens fixture packages in Word and PowerPoint 2024 on
Windows; Word's own PDF export shows which font program drew each run.

- **First check (2026-12-05, `go/font-embed`).** No repair prompt. Lora (a cloud font) came
  from Office's cloud, never from the file (section 4, Office cloud fonts). Renamed to a name
  outside the catalogue, Word drew the Regular subset; the Italic subset only for characters
  the Regular subset also had; the Bold subset never (Calibri Bold, and Cambria Bold for the
  characters the Regular subset lacked), even with its names and style bits fixed. Complete
  fonts under the new name worked in all three styles. Word opened the file in Compatibility
  Mode: a new docx had no `word/settings.xml` (docs-word-fidelity.md, section 17).
- **Second check (`font-embed-20261209`, waiting on the owner; the package is in
  `../archive/windows-checks/`, made from build 37's code).** Faces made as section 4 says,
  under a renamed family outside the catalogue, Latin and Chinese in Regular, Bold, Italic and
  Bold Italic, docx and pptx; and a set of docx files that each change one thing in the old
  bold subset, to name the difference Word refuses.
  Result: no repair prompt; Latin faces drawn in every style. Chinese in Word was drawn with
  SimSun until `<w:charset w:val="86"/>` was added to the font's entry (section 5); PowerPoint
  drew the same faces.
- **Third check (`font-embed-20261209-r3`, 2026-12-09).** Word with the charset
  rule of section 5: one docx each for Simplified Chinese, Traditional Chinese, Japanese and
  Korean under renamed families, regular and real-bold lines, a Latin line and a Calibri line,
  with a pptx each as the control.
  Result: all four languages drawn with the embedded Regular and real Bold in Word, no repair
  prompt. Follow-up tests on copies named the rule of section 5: Word uses a face for a
  charset only when that face's `ulCodePageRange1` declares its code page (checked per face;
  `w:sig` ignored), any East Asian charset serves East Asian and Latin text, `00` fails for
  East Asian text, Johab (`82`) fails for Korean; setting the bit in the face fixes a face
  that lacks it. Saving in Word breaks embedded East Asian bold (section 4, Word saving
  embedded East Asian fonts); PowerPoint ignores the charset.
- **Fourth check (`font-embed-20261209-r4`, waiting on the owner).** The charset chosen
  against the faces' bits: one family drawing Chinese, Latin and a mixed run (`86`), a
  Traditional Chinese face in `zh-CN` text (`88`), a CJK face without code page bits (bit
  set by GladOffice), Korean (`81`), and Japanese and Traditional Chinese mixed families;
  docx and pptx each, and Word's save-and-reopen to confirm the known limitation.
