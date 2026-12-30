<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladdoc` format (schema 1)

A `.gladdoc` file is a Word document kept in a form that git can diff and merge. It holds
exactly what the `.docx` holds: the text is written as lines of text where the format can
say it (one block per line, a long paragraph one sentence per line, a short id at the left
of each block), and everything else is kept as verbatim OOXML. Every independent thing (a
comment, a footnote, a style, a list definition, a picture, an XML fragment) is a file of
its own. The same entries are either a ZIP file or an unpacked folder.

**Status: compatible from Alpha on.** From Alpha on, changes are additive and compatible;
a file of a newer minor version opens read-only ([README.md](README.md), Status).

|                 |                                          |
| --------------- | ---------------------------------------- |
| Extension       | `.gladdoc` (a ZIP file, or a folder conventionally named `<name>.gladdoc`) |
| Media type      | `application/vnd.gladoffice.document+zip` (the `mimetype` entry) |
| Container       | ZIP, or a folder with the same entries |
| Version field   | `"schema": 1` and an optional `"minor"` in `document.json` (this version: schema 1, minor 0) |
| JSON Schema     | [gladoffice.com/schema/gladdoc.json](https://gladoffice.com/schema/gladdoc.json) (this version, pinned: [gladdoc-1.0.json](https://gladoffice.com/schema/gladdoc-1.0.json)) |
| Reader, writer  | `gladdocToDocx`, `docxToGladdoc` (`packages/gladdoc/src/decode.ts`, `encode.ts`) |
| The two forms   | `packGladdoc`, `unpackGladdoc`, `isGladdocZip` (`packages/gladdoc/src/container.ts`) |
| Checker         | `checkGladdoc` (`packages/gladdoc/src/check.ts`) |

The specification the code follows is [docs/spec/gladdoc.md](../spec/gladdoc.md). A
`.gladdoc` is not a second document model: it is the Word package in another shape. A
program that edits it can edit the text lines and leave the rest alone; a program that
only needs the document decodes it to a `.docx`.

## The package

| Entry                        | What it holds |
| ---------------------------- | ------------- |
| `mimetype`                   | the ASCII text `application/vnd.gladoffice.document+zip` |
| `document.json`              | the envelope (below) |
| `text/<part>.gdt`            | a body-like part as blocks: `text/document.gdt` is the body (`word/document.xml`), `text/header1.gdt` a header and so on |
| `comments/<id>.gdt`          | one comment |
| `footnotes/<id>.gdt`, `endnotes/<id>.gdt` | one note (the separators too) |
| `styles/<styleId>.xml`       | one style, as XML |
| `numbering/<symbol>.xml`     | one list definition (`a…`) or list instance (`n…`), as XML |
| `parts/<part>`               | every other part: the Word XML parts as pretty XML (`parts/word/styles.xml` holds the styles part without its styles, `parts/word/settings.xml`, `parts/word/theme/theme1.xml`, `parts/docProps/core.xml`, `parts/[Content_Types].xml`, …), parts the codec does not read verbatim |
| `raw/<16 hex>.xml`           | a fragment of OOXML the text does not model, named by the first 16 hex digits of the SHA-256 of its text |
| `media/<16 hex>.<ext>`       | a picture, an embedded workbook, a font: named by the first 16 hex digits of the SHA-256 of its bytes, stored once |
| `rels.txt`                   | the relationships no part refers to by id (below) |

A binary part keeps its name under `parts/` instead of `media/` when it has relationships
of its own or is a VBA project: a `.docm`'s macros stay `parts/word/vbaProject.bin` with
their relationships, and the macro-enabled content type stays in
`parts/[Content_Types].xml`, so the file decodes to the `.docm` again. Macros are never run.

There is no `kind` entry: a `.gladdoc` has one kind, and `mimetype` names it. A style's or a
list's file name is its id with every UTF-8 byte of a character other than `a`-`z`, `0`-`9`,
`-` and `.` written `_` and two hex digits, so `Heading1` is `styles/_481eading1.xml` and
never meets `heading1` on a file system that ignores case, and `С1` (Cyrillic) is
`styles/_d0_a11.xml`, never `B11`'s `styles/_4211.xml`. A reader reads a style from its
content, never its file name, so a file named otherwise (an earlier writer gave a character
past U+00FF its code point in hex) reads the same.

**The ZIP form.** `mimetype` is the first entry, stored (not compressed), with no extra
field and its sizes in its local header, as in EPUB, OpenDocument and `.glad`. The other
entries follow sorted by name. Every entry is dated 1980-01-01. Media in a compressed
format (PNG, JPEG, GIF, WebP, AVIF, an Office file, a ZIP, audio and video) are stored; the
rest is deflated. GladOffice reads at most 10 000 entries, 256 MiB an entry and 512 MiB in
all, and its writer refuses to write a ZIP past these limits (the save fails and the file
stays as it was) rather than one that would not reopen.

**The folder form.** The folder holds exactly the entries of the ZIP, `mimetype` included,
as files. Reading either gives the same entries. A writer writes only the files that
changed and removes the entries the new document no longer has; it never touches
dot-files such as `.git`.

**Text.** Every text entry is UTF-8 with LF line ends and no byte order mark (a reader
accepts CRLF). Entries under `media/` are bytes named by their hash whatever their extension
(a `.txt` attachment keeps its CRLF; one a checkout gave CRLF reads as its LF bytes when
those are the bytes its name says). A line ends only at LF: U+2028 and U+2029 in text are
characters of the line. The same document always gives the same bytes: nothing of the save (no time,
no counter) is stored. A folder that a checkout gave CRLF line ends (`core.autocrlf`, `text
eol=crlf`) is read as it is; a save that changes nothing does not write it again, and a text
file that does change keeps its CRLF, so the save shows the lines it changed and not every
line. To keep LF on every machine, see [Git](#git).

## document.json

Pretty JSON, two-space indent, one array element per line.

| Field        | Required | Meaning |
| ------------ | -------- | ------- |
| `format`     | yes | `"gladdoc"` |
| `schema`     | yes | `1`: the major version |
| `minor`      | no  | the additions within `schema` the file uses, a whole number (0 when absent); GladOffice writes `0`. A reader that has a lower minor still opens the file, read-only ([Versions and extensions](#versions-and-extensions)) |
| `name`       | no  | a label for people, set by a program that has one. GladOffice never takes it from the file or folder name (renaming a file or a folder changes no byte of it) and keeps what the file has |
| `info`       | no  | the document's metadata: the common metadata of every GladOffice format ([README.md](README.md), Common metadata), see [Info](#info) |
| `wrap`       | no  | `true` (the default) when the writer put a long paragraph one sentence per line; a reader accepts both |
| `parts`      | yes | the package parts the codec reads, and where each one is (below) |
| `relTypes`   | no  | short relationship names to their type URIs, for the names a reader does not know (`officeDocument`, `styles`, `numbering`, `settings`, `webSettings`, `fontTable`, `theme`, `comments`, `commentsExtended`, `commentsIds`, `commentsExtensible`, `footnotes`, `endnotes`, `header`, `footer`, `hyperlink`, `image`, `core-properties` and `extended-properties` are known) |
| `extensions` | no  | data of other programs, kept verbatim and never interpreted (reverse domain keys) |

An entry of `parts`:

| Field      | Required | Meaning |
| ---------- | -------- | ------- |
| `part`     | yes | the package part, such as `word/document.xml` |
| `kind`     | yes | `text` (blocks in one `.gdt`), `set` (one `.gdt` per comment or note), `xml` (one XML entry) or `derived` (rebuilt from the other parts) |
| `file`     | text, xml | the entry that holds it |
| `dir`      | set | the folder of its `.gdt` files |
| `entities` | no  | xml: the folder whose files are the part's styles or list definitions |
| `root`     | text, set, derived | `{"name": …, "attrs": [[name, value], …]}`: the root element with its namespace declarations, so a part a merge creates is still a valid XML part |
| `absent`   | no  | set: the part is not in the package while its folder is empty (so the first comment on two branches adds two files) |
| `rule`     | derived | `"commentsExtended"`: the comment threads and their resolved state, rebuilt from the comments' `parent` and `done` |

### Info

`info` holds the common metadata (`title`, `description`, `keywords`, `authors`, `license`,
`licenseText`, `source`, `language`; [README.md](README.md), Common metadata), its fields in
that order, each left out when empty. It holds no other field: Word's subject and category
stay in `parts/docProps/core.xml` and its company in `parts/docProps/app.xml`.

- **One place.** The writer lifts the metadata Word keeps in `docProps/core.xml` out of
  that part into `info`: `dc:title` (`title`), `dc:creator` (`authors`, the names joined with
  `"; "`), `cp:keywords` (`keywords`, joined with `"; "`), `dc:description` (`description`)
  and `dc:language` (the primary `language`). `parts/docProps/core.xml` keeps the rest. The
  reader writes them back into `core.xml`, before its other elements and in that order, and
  creates the part, with its relationship and content type, when the package has none.
- **Only what reads back the same.** An element is lifted when it is the field's only element,
  has no attributes and no child elements, is not empty, and `info` gives back exactly its
  text: a `dc:creator` of `Ann;Bob` (which would come back as `Ann; Bob`), keywords separated
  by commas, a language that is not a BCP 47 tag or a text over the field's limit stays in
  `core.xml`. Reading the Info (`readGladdocInfo(files)`) takes a field from `info` and, where
  `info` has none, from `core.xml`.
- **What Word cannot hold.** `license`, `licenseText`, `source`, the authors' roles and the
  further languages have no place in a `.docx`: the `.docx` the file decodes to leaves them
  out. Word holds lists as one string, so a save keeps the richer values of the version it
  saves over (`docxToGladdoc(docx, {previous})`) where Word's say the same: the roles when
  the names read the same in Word's one string (so an author `Doe;Jane` keeps its name and
  role), the keywords, the further languages when the primary one is the
  same, and `license`, `licenseText` and `source`. A value the `.docx` changed wins
  ([README.md](README.md), Common metadata, In other formats).
- **The Info as set.** The `info` option (`docxToGladdoc(docx, {info})`: the Info the
  editor's Document properties or a `setDocumentInfo` set) is the one writer of the Info: its
  fields go into `info` as they are, never through Word's strings (a keyword `Paris, France`
  stays one keyword), and `core.xml`'s elements of those fields are dropped (the reader writes
  them back); a field it does not give is lifted as above. A field it gives with the string
  `core.xml` already holds, or with the value that string reads as (keywords `a,b` for
  `["a", "b"]`), is not a change: it is lifted as above too, so a value Word holds
  its own way (a `dc:title` with `xml:lang`, a language `en_US`) stays in `core.xml`
  untouched when only another field changed. A field it changes must be valid common
  metadata: else the save is refused with its path (`Info: language[0] is not valid`). The
  app's save and the CLI's `docs apply` both write through it.
- **No times.** `info` has no created or modified time; `core.xml`'s created time stays where
  it is, and its modified time is not stored (normalisation 6).

## The text format `.gdt`

A `.gdt` file starts with directives, lines starting with `#`: `#gdt 1`, `#part
word/document.xml`, and in the body `#body` (the line after it starts the content of
`w:body`; blocks before it are other children of the root, rare). Empty lines are ignored.
Every other line is a block line or a continuation line:

```text
<indent><id> <kind>[ <attribute>…][ | <content>]
<indent>| <more content>
```

- **indent**: two spaces per level. A table's rows, a row's cells, a cell's paragraphs and
  a comment's or note's paragraphs are indented under their parent. Nothing else nests: a
  block indented under a paragraph, a heading or a `raw` block, or a block a table, row,
  cell or note cannot hold, is an error, never dropped.
- **id**: 8 lowercase hex digits below `80000000`, unique in the document. A paragraph's id
  is its `w14:paraId` when the document has one.
- **kind**: one of the kinds below.
- **attribute**: `key` or `key=value`; a value with a space, a double quote, a brace, a pipe
  or a backslash is double-quoted, with `\"` and `\\` inside.
- ` | ` starts the content (a paragraph's text); an empty paragraph has none. A
  **continuation line** `| …` at the paragraph's indent continues the content on a new
  line: the reader joins the lines, putting one space after a line that ends a sentence
  (`.`, `!`, `?` or `…`, then any closing quotes or brackets) and nothing after any other.

| Kind | Attributes | What it is |
| ---- | ---------- | ---------- |
| `p` | `s jc il ir fl hg sb sa ls lr kn kl pb num lvl x` | a paragraph |
| `h1` … `h9` | the same | a paragraph in the style named "heading 1" … "heading 9" |
| `tbl` | `s grid x` | a table; its children are rows |
| `row` | `x` | a table row; its children are cells |
| `cell` | `w span vm x` | a table cell; its children are blocks |
| `raw` | `x` | a block the text does not model: `raw/<x>.xml` holds it |
| `comment` | `xid author date initials type done parent` | a comment; its children are its paragraphs |
| `footnote` | the same | a footnote |
| `endnote` | the same | an endnote |

An attribute a kind does not have is refused; a comment's or a note's attribute with a
namespace prefix (such as `w16du:dateUtc`) is kept as it is.

| Attribute | Meaning |
| --------- | ------- |
| `s` | the paragraph or table style id |
| `jc` | alignment (`w:jc`) |
| `il ir fl hg` | indents in twips: left, right, first line, hanging |
| `sb sa ls lr` | spacing: before, after, line, line rule |
| `kn kl pb` | keep with next, keep lines together, page break before |
| `num lvl` | the list instance's symbol and the level |
| `grid` | the table's column widths in twips, comma separated (`-`: none) |
| `w span vm` | a cell's width in twips, its column span, its vertical merge (`restart`, or `cont` for a continued cell) |
| `x` | the rest of the properties (`w:pPr`, `w:tblPr`, the row's properties, `w:tcPr`) as verbatim XML in `raw/<x>.xml` |
| `xid` | the integer id a note separator keeps; on a comment, the integer id it keeps when no other comment has it |
| `author date initials type` | the comment's or note's own attributes |
| `done parent` | the comment is resolved; the id of the comment it answers |

### Inline content

A paragraph's content is plain text with these constructs:

| Syntax | Meaning |
| ------ | ------- |
| `\x` | the character `x`; `\t` a tab, `\n` a line break, `\` and a space a space at the end of a line |
| `**` and `*` | bold on or off, italic on or off |
| `{k k=v -k}` | change the run's formatting: set a key, set it to a value, remove it |
| `[text](target "tip")` | a hyperlink: `https://…`, `mailto:…` or `#bookmark`, with an optional tooltip; `\)` and `\ ` in a target |
| `⟦kind:arg⟧` | an atom (below) |

Escaped with a backslash: `\`, `*`, `{`, `[`, `]`, `⟦` and `⟧`.

| Run key | Meaning |
| ------- | ------- |
| `rs` | the character style (`rs=` with no value: none, where one is implied) |
| `font` | the Latin font |
| `fea` | the East Asian font |
| `fcs` | the complex-script font |
| `b` | bold (`{b}` is `b=1`) |
| `i` | italic |
| `u` | underline (`{u}` is `u=single`) |
| `s` | strikethrough |
| `va` | `superscript` or `subscript` |
| `color` | the text colour, hex |
| `sz` | the size in half points |
| `hl` | the highlight colour |
| `x` | the rest of the run properties as verbatim XML in `raw/<x>.xml` |

| Atom | Meaning |
| ---- | ------- |
| `x` | `⟦x:<16 hex>⟧`: a run or element the text does not model (a field, a picture, an equation, a tracked change, a content control, a symbol), verbatim in `raw/` |
| `bm` | `⟦bm:name⟧`: a bookmark starts |
| `/bm` | `⟦/bm:name⟧`: a bookmark ends |
| `cm` | `⟦cm:id⟧`: a comment's range starts (`id` is the comment's file name) |
| `/cm` | `⟦/cm:id⟧`: a comment's range ends |
| `cr` | `⟦cr:id⟧`: the comment's reference mark |
| `fn` | `⟦fn:id⟧`: a footnote reference |
| `en` | `⟦en:id⟧`: an endnote reference |
| `fnr` | `⟦fnr⟧`: a footnote's own number mark |
| `enr` | `⟦enr⟧`: an endnote's own number mark |
| `pg` | `⟦pg⟧`: a page break |

Formatting is a set of keys. Every line starts with none and the writer closes what is open
at its end, so a merge never leaks bold into the next sentence. A footnote reference or
number mark carries the `FootnoteReference` style, an endnote one `EndnoteReference`, and
link text `Hyperlink`, without saying so; `rs=` (empty) says it has none.

## Ids and symbols

The integers a Word package counts with are not stored: list instance and definition
numbers, comment, note and bookmark ids, relationship ids, drawing and revision ids. In
their place (a tracked move's range end, like a bookmark's end, names its start with
`w:name`, so the reader gives the pair one id):

- a **block id** (8 hex digits) for every block, taken from `w14:paraId` or derived from the
  content and position, so two people who import the same `.docx` get the same ids. A
  writer that saves over an earlier version keeps the ids of the blocks that survive
  (`docxToGladdoc(docx, {previous})`), and gives a new block an id that no block of the
  earlier version had;
- a **list symbol**: `a` and 7 hex digits for a list definition, `n` and 7 hex digits for a
  list instance. A new list gets a random symbol, so two branches that each create a list
  never share one;
- a **comment id**, derived from the comment's author and time; a **note id**, from its
  text. A writer that saves over an earlier version keeps the id of each note whose text
  that version had, and gives a new note a random id, so two branches that each add the
  same "Ibid." add two notes. A note whose text changed keeps its id when it is the only
  changed note between the same two unchanged ones, in the order the text refers to them
  (as an edit of one note is). The note separators keep their integer ids (`xid`), and so
  does a comment whose `xid` no other comment has;
- bookmarks by name, relationships by their short type and target (`@image:media/….png`,
  `@hyperlink!https://…`), media by hash.

The reader allocates the integers again, in the order Word uses.

**`rels.txt`** lists the relationships no part refers to, one per line, sorted:
`<owner part>` TAB `<short type>` TAB `<target>` and, for an external target, TAB `ext`.
The package's own relationships have an empty owner. A reader adds the main document's
relationship when there is none, the comments, footnotes and endnotes relationships when
those parts exist, and the relationship of every link in the text (`[text](https://…)`).

## Namespaces

The `root` of each part in `document.json` declares the namespace prefixes its markup uses.
A file written by hand may declare only `xmlns:w`: the reader declares, on the root, every
prefix the part's markup uses and nothing declares, with the URI Word writes for it. A link
in the text is one such case (it becomes `r:id`, so `r` is declared and the link gets its
relationship); a raw fragment that uses `w14:` or `wp:` is another. The prefixes it knows:

| Prefix | Namespace |
| ------ | --------- |
| `w` | `http://schemas.openxmlformats.org/wordprocessingml/2006/main` |
| `r` | `http://schemas.openxmlformats.org/officeDocument/2006/relationships` |
| `w14` | `http://schemas.microsoft.com/office/word/2010/wordml` |
| `w15` | `http://schemas.microsoft.com/office/word/2012/wordml` |
| `w16` | `http://schemas.microsoft.com/office/word/2018/wordml` |
| `w16cex` | `http://schemas.microsoft.com/office/word/2018/wordml/cex` |
| `w16cid` | `http://schemas.microsoft.com/office/word/2016/wordml/cid` |
| `w16du` | `http://schemas.microsoft.com/office/word/2023/wordml/word16du` |
| `w16sdtdh` | `http://schemas.microsoft.com/office/word/2020/wordml/sdtdatahash` |
| `w16se` | `http://schemas.microsoft.com/office/word/2015/wordml/symex` |
| `wp` | `http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing` |
| `wp14` | `http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing` |
| `wpc` | `http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas` |
| `wpg` | `http://schemas.microsoft.com/office/word/2010/wordprocessingGroup` |
| `wpi` | `http://schemas.microsoft.com/office/word/2010/wordprocessingInk` |
| `wps` | `http://schemas.microsoft.com/office/word/2010/wordprocessingShape` |
| `wne` | `http://schemas.microsoft.com/office/word/2006/wordml` |
| `a` | `http://schemas.openxmlformats.org/drawingml/2006/main` |
| `a14` | `http://schemas.microsoft.com/office/drawing/2010/main` |
| `pic` | `http://schemas.openxmlformats.org/drawingml/2006/picture` |
| `c` | `http://schemas.openxmlformats.org/drawingml/2006/chart` |
| `dgm` | `http://schemas.openxmlformats.org/drawingml/2006/diagram` |
| `m` | `http://schemas.openxmlformats.org/officeDocument/2006/math` |
| `mc` | `http://schemas.openxmlformats.org/markup-compatibility/2006` |
| `o` | `urn:schemas-microsoft-com:office:office` |
| `v` | `urn:schemas-microsoft-com:vml` |
| `w10` | `urn:schemas-microsoft-com:office:word` |

A prefix that is not in the table must be declared in the part's `root.attrs`. If it is not,
the file is refused, with the prefix named (`the prefix "foo" is used in word/document.xml
but no namespace is declared for it`), by `checkGladdoc` and by the decoder alike: a file
that checks decodes to a package Word opens.

## What round-trips

Everything in the package. Paragraph and run formatting, styles, lists, tables (merged and
nested), hyperlinks, bookmarks, comments with their threads and resolved state, footnotes,
endnotes, headers, footers and sections come back as they were; fields, pictures, drawings,
equations, charts, text boxes, content controls and tracked changes come back as the
verbatim XML they were. The writer writes a paragraph or table as text only after it has
read that text back and found the same XML; otherwise the block is `raw`. A part the codec
does not read (custom XML, an unknown part) is copied verbatim.

### The declared normalisations

These change the bytes, not the document:

1. `w:rsid*`, `w14:textId`, `w:proofErr`, `w:lastRenderedPageBreak` and the settings'
   `w:rsids` are dropped; `w14:paraId` is kept on paragraphs only.
2. Adjacent runs with equal formatting become one run; empty runs are dropped;
   `xml:space="preserve"` is written where a text starts or ends with a space. Spaces at
   either end of a `w:t` without `xml:space="preserve"` are dropped, as Word drops them.
3. The children of `w:pPr`, `w:rPr`, `w:tblPr` and `w:tcPr` are written in schema order;
   attribute order may change; `w:history` on a hyperlink is written `1`.
4. The integers above are allocated anew. Media are renamed `word/media/<hash>.<ext>`; an
   embedded workbook that two charts embed with the same bytes is stored once and written
   back as a copy for each chart (`<hash>-2.xlsx`, with the original's content type), so
   editing one chart's data never changes the other's. A picture under `word/media/` that no relationship names (a removed
   watermark the package kept) is not stored, as Word drops it on its next save.
5. A paragraph without a `w14:paraId` gets its block id as one when the part declares
   `w14`. Inside comments and notes, paragraph ids are derived from the container.
6. `docProps/core.xml`'s modified time, last-modified-by and revision, and
   `docProps/app.xml`'s statistics (pages, words, characters, lines, paragraphs, editing
   time) are not stored. Fields that show them (`NUMWORDS`, `SAVEDATE`) keep their cached
   text until Word updates fields.
7. `commentsExtended.xml` is rebuilt from the comments' `done` and `parent` (`w15:done` of
   `1`, `true` or `on` is done, written `1`); `w15:done="0"` is left out. In
   `parts/word/commentsIds.xml` each `w16cid:paraId` that named a comment's last paragraph
   names the comment by its id instead, and the reader writes the paragraph's id back (a
   value that names no comment stays as it is).
   Where `commentsIds.xml` and `commentsExtensible.xml` say no more than the true time of
   each comment, as Docs writes them (the durable id is the paragraph's id), the time is the
   comment's `w16du:dateUtc` and the two parts are left out; the reader makes them again. The
   comments' root names `w16du` in `mc:Ignorable`, for a reader that leaves the time there.
8. `[Content_Types].xml` is sorted; Defaults for media and Overrides for known parts are
   added where missing.
9. The XML declaration is rewritten, comments and processing instructions in XML parts are
   dropped, and `>` is escaped in attributes.
10. The elements of `docProps/core.xml` that `info` holds ([Info](#info)) are written before
    the part's other elements, in the order `dc:title`, `dc:creator`, `cp:keywords`,
    `dc:description`, `dc:language`, with the prefixes the part declares for their namespaces;
    a namespace the part does not declare gets its usual prefix (`dc`, `cp`), or the first of
    `dc1`, `dc2`… the part does not bind when that one stands for another namespace.

A `.gladdoc` is not byte-identical to the `.docx` it came from, so a digital signature does
not survive; encrypted documents cannot be read.

## A minimal file

`document.json`:

```json
{
  "format": "gladdoc",
  "schema": 1,
  "parts": [
    {
      "part": "word/document.xml",
      "kind": "text",
      "file": "text/document.gdt",
      "root": {"name": "w:document", "attrs": [["xmlns:w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main"]]}
    }
  ]
}
```

`text/document.gdt`:

```gdt
#gdt 1
#part word/document.xml
#body
00000001 p | Hello, **world**.
```

With `mimetype`, these are a whole `.gladdoc`: a one-paragraph document whose last word is
bold. The reader adds the package relationship, the content types and the namespace
declarations the text needs (a link in it declares `xmlns:r` and gets its relationship).

## A worked example

A report with a heading, a paragraph with a link and a footnote, a comment and a table.
`document.json` (the `root` attributes shortened to the namespaces the parts use):

```json
{
  "format": "gladdoc",
  "schema": 1,
  "minor": 0,
  "name": "Quarterly report",
  "info": {
    "title": "Quarterly report",
    "keywords": ["finance", "Q3"],
    "authors": [
      {"name": "Maria Lopez"},
      {"name": "Tom Berg", "role": "editor"}
    ],
    "license": "CC-BY-4.0",
    "language": ["en-GB", "de"]
  },
  "wrap": true,
  "parts": [
    {
      "part": "word/comments.xml",
      "kind": "set",
      "dir": "comments",
      "root": {"name": "w:comments", "attrs": [["xmlns:w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main"]]}
    },
    {
      "part": "word/document.xml",
      "kind": "text",
      "file": "text/document.gdt",
      "root": {"name": "w:document", "attrs": [["xmlns:w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main"], ["xmlns:r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships"]]}
    },
    {
      "part": "word/footnotes.xml",
      "kind": "set",
      "dir": "footnotes",
      "root": {"name": "w:footnotes", "attrs": [["xmlns:w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main"]]}
    }
  ],
  "extensions": {"com.example.review": {"round": 2}}
}
```

`text/document.gdt`:

```gdt
#gdt 1
#part word/document.xml
#body
1a2b3c4d h1 | Quarterly report
2b3c4d5e p jc=both | Revenue grew **12%** in the third quarter⟦fn:5cb6f2fd⟧, helped by {color=C00000}the new plant{-color}.
| Our standards follow [ISO/IEC 29500](https://www.iso.org/standard/71691.html "the OOXML standard").
| ⟦cm:48fb8ce5⟧Questions go to the finance team.⟦/cm:48fb8ce5⟧⟦cr:48fb8ce5⟧
2264163b tbl grid=4500,4500
  1488ee64 row
    47712f94 cell w=4500
      25c0deee p | **Site**
    4a5b6c7d cell w=4500
      26d1eeef p | **Output (kt)**
  1599ff75 row
    58823fa5 cell w=4500
      37e2ff00 p | Leeds
    5b6c7d8e cell w=4500
      38f30011 p jc=right | 41.5
```

`footnotes/5cb6f2fd.gdt`:

```gdt
#gdt 1
#part word/footnotes.xml
5cb6f2fd footnote
  6dc70304 p | ⟦fnr⟧ Unaudited figures.
```

`comments/48fb8ce5.gdt`:

```gdt
#gdt 1
#part word/comments.xml
48fb8ce5 comment author="Maria Lopez" date=2026-10-20T09:30:00Z initials=ML
  00000001 p | Can we give the exact percentage here?
```

- The heading is `h1`: the reader uses the style named "heading 1" (`Heading1` when the
  document has no styles part).
- The second paragraph is three lines, one sentence each; the reader joins them with a
  space after each full stop. A reviewer sees in `git diff` which sentence changed.
- The footnote reference carries the `FootnoteReference` style without saying so; the
  link text `Hyperlink`.
- The comment's file name is its id; `⟦cm:…⟧` and `⟦/cm:…⟧` mark the commented text.
- `info` is the report's metadata. Its `.docx` has the title, the authors `Maria
  Lopez; Tom Berg`, the keywords `finance; Q3` and the language `en-GB` in
  `docProps/core.xml`; the editor's role, the license and the second language stay here.
- `extensions` carries another program's data, kept and written back unchanged.

## Versions and extensions

`schema` is the major version and `minor` counts the additions within it. This version is
schema 1, minor 0; a file without `minor` is minor 0. The rule is the one all the formats
share ([README.md](README.md)):

- **A higher `schema`** is refused as a whole with the `newer_format` error of every format
  ("This document was made with a newer GladOffice (file schema N; this version reads 1).
  Update GladOffice to open it."; Docs shows the shell's newer-file notice), so a file is
  never opened with what the reader does not know dropped and then saved back without it. A change to the text grammar
  or to what a field means is a new `schema`.
- **The same `schema` and a higher `minor`** opens. The reader ignores the fields of
  `document.json` and of its `parts` entries that it does not know, and `checkGladdoc` says
  so with a `newer-minor` warning ("made by a newer GladOffice …"). The file is read-only
  until Save As: Docs shows the notice and its Save writes nothing over the file; Save As
  writes a copy at the reader's minor, without what the reader ignored; the command line
  refuses to write over it (`docs apply` without `--out`, `convert … --force`). A minor adds
  only fields to those two objects and new entries; the `.gdt` text and every other entry
  mean the same at every minor. A writer writes the lowest minor the file actually uses
  (README.md, Versions and extensions).
- **At the reader's own minor or lower**, a field of `document.json` or of an entry of
  `parts` that this version does not define is refused, with its path (`unknown field
  "parts[2].shade"`), and so is a key of `info` (`unknown field "info.colour"`). So are a block
  kind, an attribute, a run key or an atom the grammar does not have, with the file and line,
  at every minor.
- **At every minor**, a value of `info` the common metadata does not allow is refused with its
  path (`info.authors[0].role is not valid`); a newer minor may add keys to `info`, which a
  reader of a lower minor ignores.

The one place for other data is `extensions` in `document.json`: an object GladOffice keeps
verbatim, writes back when it saves and never reads.

The JSON Schema of `document.json`, [gladoffice.com/schema/gladdoc.json](https://gladoffice.com/schema/gladdoc.json),
is generated from the reader's own tables (`packages/gladdoc/src/schema.ts`). It describes
the fields of this version's minor: it rejects what the reader refuses, and a field a newer
minor added.

## Git

The desktop app can keep a folder's history in git by itself: there each save of a `.gladdoc`
is a version, its folder form kept as its files ([docs/spec/git-folder.md](../spec/git-folder.md)).

A `.gladdoc` folder merges with plain git, without a merge driver. Two edits in different
paragraphs, in different sentences of one paragraph that are not next to each other, in
different table cells; two inserted paragraphs or rows at different places; two new
pictures, comments, footnotes, styles or lists: all merge cleanly. Edits to neighbouring
lines and two insertions at the same place conflict, as git conflicts on any text. A file
with conflict markers is refused with the file and the line; resolve the conflict in the
`.gdt` lines, then check the file. After a merge two blocks may have the same id: the
reader gives the later one a new id and says so (a warning).

Nothing about the file depends on its name: `document.json` has no name taken from the file
or folder, so renaming a `.gladdoc` folder is a rename in git and nothing else.

Keep the text files LF on every machine with a `.gitattributes` in the repository
(`text=auto` leaves the pictures and any other binary alone):

```gitattributes
**/*.gladdoc/** text=auto eol=lf
**/*.gladdoc/media/** binary
```

The second line keeps git from changing the line ends of a medium that looks like text (a
`.txt` attachment), whose name is the hash of its bytes.

A reader accepts CRLF, and a save into a folder that has CRLF keeps it (see Text), but with
the attribute a checkout on Windows never changes the line ends in the first place.

## Validation

- **`checkGladdoc(files)`** returns every issue with its code, entry and line: the
  `mimetype`, document.json's fields and schema, conflict markers, the `.gdt` grammar,
  duplicate block ids (a warning), a `minor` newer than the reader's (`newer-minor`, a
  warning), missing `raw/` and `media/` entries, and media whose bytes do not match their
  names. When the structure is sound it decodes the file as well, so what only decoding
  finds (a namespace prefix nothing declares, a relationship type nobody defined) is an
  error here too: a file that checks decodes. `gladdocToDocx` refuses a file with an error.
  A reference to a comment, footnote or endnote that has no file (a merge kept the reference
  and removed the note) is a `dangling-ref` warning with the file and line that name it; the
  reader still writes the reference, as Word files with an orphan comment range have it.
  An entry the decoder never reads (a note put in the folder: anything but `mimetype`,
  `document.json`, `rels.txt`, the `parts/`, `media/` and `raw/` entries and each part's
  entry or folder) is an `unknown-entry` warning: GladOffice never reads it; a folder save
  keeps it in place, a ZIP save leaves it out. A file of a newer
  `schema` is not checked: `checkGladdoc` and `gladdocToDocx` throw the `newer_format` error
  every GladOffice format gives (README.md, Versions and extensions).
- **The command line.** `gladoffice gladdoc check <path>` runs the same check on a file or
  a folder; `gladoffice convert in.gladdoc out.docx` decodes it.
- **These examples.** The examples on this page are read by the real reader in
  `packages/gladdoc/tests/format-doc.test.ts`, and its tables are compared with the code,
  so they cannot drift from it.
