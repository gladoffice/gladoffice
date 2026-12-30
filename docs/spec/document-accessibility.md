<!-- SPDX-License-Identifier: Apache-2.0 -->

# Accessibility of the user's documents: Docs and PDF

**Design only, not built** (2026-12-30). The TODO line "Accessibility checker for user documents"
waits for the decision whether and which part to do. The interface's own accessibility is
[accessibility.md](accessibility.md). Exported websites and apps, Slides and Sheets are not in
this design.

## What is missing today

- Docs' PDF export draws each sheet as a picture under real text
  ([docs-pdf-export.md](docs-pdf-export.md)). The file has the document's language and bookmarks, but no
  tags: a screen reader gets words in drawing order, no headings, no lists, no tables, no alt text.
- The PDF editor reads no structure tree, and has no word on what a file lacks. A new form field
  goes to the end of `/Annots`, and that order is its Tab order.
- Docs shows a picture's alt text nowhere: Word's `wp:docPr/@descr` is kept through a save, but
  cannot be read or changed.

## Part A: Docs checker (first)

One core function, `checkAccessibility(doc)` in `@gladoffice/docs-core/accessibility`, DOM-free,
over the editor's document model. It returns findings `{ rule, at, text, fix? }`; `fix` is an op that
`apply_ops` already has or gets here, so a one-click fix is the same undoable edit an assistant makes.

| Rule            | Finding                                                           | Fix                                                               |
| --------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| `alt-text`      | a picture, shape or chart without alt text, not marked decorative | a text field, or Decorative (Word's `adec:decorative`)            |
| `heading-order` | a level is skipped (1 to 3), or an empty heading                  | the level that follows; an empty heading becomes a paragraph      |
| `fake-heading`  | a short paragraph, bold and larger as a whole, before body text   | Heading of the level its place gives                              |
| `table-header`  | a table of two rows or more without a repeated header row         | Repeat Header Rows on the first row                               |
| `contrast`      | text under 4.5:1 (3:1 from 18 pt, or 14 pt bold) on its shading   | none in one click: the colour is the author's; the row selects it |
| `link-text`     | a link whose text is its address or "here"                        | none: selects it                                                  |
| `language`      | the document names no language                                    | the language spell check uses                                     |
| `title`         | no title in Info                                                  | the first Heading 1                                               |

Reading order is not checked in Docs: a flowing document reads in its order, and only floating
objects can differ. They are read where they are anchored, as Word does.

**Where it shows.** Review › Check Accessibility opens the side panel that the other Review
checks use: findings by rule, a press selects the place, Fix where there is one. Nothing runs before the
command, no badge, no status bar text. The assistant gets `check_accessibility`, the CLI `docs check`
a section `accessibility`, both from the core function. `setAltText {target, text | decorative}` is the one
new op; it closes the gap named in [docs-shared-agent.md](docs-shared-agent.md).

Size: core 350 lines, op and docx write 120, panel 200, CLI and MCP 40, tests 400. About 20 texts.

## Part B: tagged PDF from Docs

`@gladoffice/pdf-text` learns tags, as Docs, the viewers and e-books write through it. The page
picture is one `/Artifact`; the text carries the structure.

- `readWords` notes for each word the nearest block (`Word.block`, an index); the caller gives the
  blocks as a flat list `{ role, parent, alt?, scope?, lang? }`, read from the laid-out page by Docs. Roles: `Document`,
  `H1` to `H6`, `P`, `L`/`LI`/`Lbl`/`LBody`, `Table`/`TR`/`TH`/`TD`, `Figure` with `/Alt`, `Link`, `Note`,
  `BlockQuote`, `Code`, `Caption`, `TOC`/`TOCI`. Headers, footers, page numbers and decorative pictures are artifacts.
- `drawWords` opens a marked content per run of words of one block (`/P <</MCID n>> BDC … EMC`), sorted by
  the document's order and not by where they lie. A block over two pages is one element with contents on both.
- `tags.ts` (new) writes `/StructTreeRoot`, `/ParentTree`, `/MarkInfo`, `/Lang`, `/ViewerPreferences
/DisplayDocTitle`, `/Tabs /S` on each page, and an `/OBJR` for each link annotation, which gets `/Contents`.
- The PDF/UA-1 mark (`pdfuaid:part` in XMP) is written only when nothing stands against it: a title, a
  language, all fonts embedded, every figure with alt text. Otherwise the file is tagged without the mark. The mark is a claim
  that no program can prove whole, so the interface says "Tagged PDF", never "PDF/UA compliant".

No option: every PDF export of Docs is tagged (Word's default too). Cost to measure first: 2 to 4 % of the
size of a text PDF, and time under 5 %. A page whose text stays in the picture (an emoji, a rotated text
box) gives that block `/ActualText`.

Size: pdf-text 350 lines, Docs' block list 200, tests 350. No interface text. Outside checks: veraPDF
(development only; GPL/MPL, never shipped) with its PDF/UA-1 profile on ten documents, `pdfinfo -struct-text`,
and one listening each with NVDA and VoiceOver by a person.

## Part C: PDF editor (last)

- **Report**, `pdf_accessibility_read` in the engine (`engine/pdfium/accessibility.ts`), shown in Document
  Properties as rows and given by `pdf read --with accessibility`: tagged or not, language, title and whether it is shown, pages with
  a picture and no text (offer OCR), figures without `/Alt`, fields without a tooltip (`/TU`), pages whose Tab order is not set.
- **Fixes that are certain**: language and title (they exist), a field's tooltip (exists), Tab order by rows
  or by structure: `/Tabs /R` or `/S` on the page, and new fields put into `/Annots` by their place (top to bottom,
  then in the page's reading direction). `/Alt` on an existing `Figure` element.
- **Not offered**: tagging an untagged PDF. Structure would have to be guessed from the drawing; the guesses that
  PDF to Word makes are good enough to edit from and not good enough to be sworn to in tags. The way there is Convert to Word, check, export.
- Every edit of a page's text keeps the tags of what it leaves (`scrub.ts` does this for deletions); text typed
  into a tagged page is in no element today and is left out of the reading order. That gap must be closed before C calls a file tagged.

Size: engine 250 lines, properties rows 60, field order 80, tests 250; the gap named last is a job of its own (about 300).

## Order and total

A, then B, then C: A is worth something alone, B makes A's fixes reach the PDF, C mostly reports. About 1,700
lines without tests and 1,250 of tests, for one agent three working blocks of A 2 h, B 3 h, C 2 h, each with one review.

Open for the decision: whether A alone is enough for Beta; whether tags may be written without an
option; who listens with the screen readers.
