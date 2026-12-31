<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Word documents (`docs`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `docs` (.docx, and .gladdoc, a Word document kept in git as text files: `convert report.docx --to gladdoc [--folder]`; merges are plain git, a conflict resolved in the `.gdt` lines, then `gladoffice gladdoc check`).

## Commands

- `gladoffice create --type docx --from <text.md | fragment.html> --out <path>`: New Word document from Markdown or a restricted-HTML fragment
- `gladoffice docs read <docx> [--range a-b] [--html] [--full | --max-chars n] [--comments] [--revisions] [--styles] [--header-footer] [--sections] [--fields] [--notes] [--texts]` / `gladoffice docs apply <docx> --ops <file> [--dry-run] [--track [--author name]]` / `gladoffice docs check <docx>`: Read blocks by index and stable `id` (Word's paragraph id: target `{"id": …}` survives edits that shift indexes; previews clipped to 200 characters, `--full` lifts it; plus comment threads, tracked changes, styles, header/footer text, page setup per section, fields with their cached results, footnotes/endnotes), then edit with ops (incl. `applyStyle`, `insertField`, `insertBookmark`, `updateFields`), restricted HTML, `insertImage` / `insertPicture` / `insertTextBox`, `insertChart` / `editChart`, `setHeaderFooter`, `setWatermark`, `defineStyle`, `setPageSetup` / `insertSectionBreak`, comments, `acceptChanges` / `rejectChanges` (`--track` records the batch's own edits as tracked changes), footnotes and endnotes, References (`addSource`, `insertCitation`, `insertBibliography`, `updateToc`, `markIndexEntry`, `insertIndex`); `check` lists fields without results, references to missing bookmarks, a stale TOC, missing images, empty charts or headings, level skips, bold or large body lines standing in for headings (`fake_heading`, with a fix op), and what else keeps the document from readers who hear it (`accessibility: true`: `missing_alt_text`, which `setAltText` settles, `table_header`, `low_contrast`, `link_text`, `no_language`, `no_title`), placeholder text, pending tracked changes and open comments; to translate a document, `--texts` lists every text with an id and its formats as marks `<1>…</1>`, and the op `writeTexts` (`texts`, `lang`) writes them back; `--password <pw>` opens an encrypted .docx, and apply keeps it encrypted

## Which command

| Task                           | Command path                                                                        | Not for                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| A Word document from text      | `create --type docx --from report.md \| fragment.html` → `docs check` → `docs read` | a real web page (not supported: `html→docx` needs the app) |
| Edit an existing Word document | `docs read` → `docs apply --ops` → `docs check` → `docs read`                       | reading its text (`convert --to md` or `docs read --full`) |

## Behaviour to know

- **Word (`docs`)**: every op name is camelCase (`insertContent`, `defineStyle`, `addComment`; the snake_case names stay accepted) and `nodeType` targets are `heading`, `paragraph`, `listItem`, `image` or `table`. Block indexes inside one batch are live — after `insertContent` adds two blocks, later indexes shift by two. A target that matches no block fails the whole batch (exit 1). `findReplace` works within one paragraph, table cells included. Tags outside the restricted set are stripped silently. `convert docx→md` writes GFM: formulas become `$…$`, images are dropped and counted in `detail.skipped`. `create --from x.md` embeds local images referenced by relative path; Mermaid and WaveDrom fences become pictures when Chrome, Chromium or Edge is installed (`CHROME_PATH`), else they stay code with the `diagrams_kept_as_code` warning. `insertImage` takes a local path (relative to the current directory, then to the ops file), a data: URL or an http(s) URL (png/jpg/gif) and appends unless `afterBlockIndex` is given; `setHeaderFooter` writes plain text with `{PAGE}` / `{NUMPAGES}` tokens; comment ids come from `docs read --comments`; revision ids (`r1`, `r2`, …) come from `docs read --revisions` and are positional, so read again after any edit before `acceptChanges` / `rejectChanges`. `insertField` computes SEQ numbers, REF text, DATE and MERGEFIELD locally; PAGE / NUMPAGES / AUTHOR-style results are placeholders Word recomputes on open (`docs check` reports them as info). Note ids for `editNote` / `deleteNote` come from `docs read --notes`. `defineStyle` patches only the fields given; `applyStyle` takes a paragraph style id from `docs read --styles`; lengths take `2.54cm` / `1in` / `72pt` / `96px` or points. Native tables take structure ops (`insertTableRow`, `deleteTableColumn`, `mergeTableCells`, `setTableCellFormat`, `setTableStyle`, …) targeted with `nodeType: "table"`.
- In Word, `setTableCell` edits a native cell by zero-based row and column, including a cell in a row inserted earlier in the batch.

## Reading a Word file

- docx: `gladoffice convert file.docx --to md --out file.md` for the whole text (images are dropped), or `gladoffice docs read file.docx --full --json` / `--html` for blocks with indexes.

## Before you say "done"

Three lines per artifact, every time:

| Artifact | 1. Check                                                                                                       | 2. Re-read                                                    | 3. Report        |
| -------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------- |
| Document | `docs check report.docx --json` → no `broken_ref`, `unresolved_placeholder`, `field_not_evaluated` you can fix | `docs read report.docx --json`: headings and order as planned | The `.docx` path |

## Example

Word from Markdown, then insert a paragraph after block 0:

```
gladoffice create --type docx --from report.md --out report.docx
echo '[{"op":"insertContent","afterBlockIndex":0,"html":"<p>Executive summary.</p>"}]' | gladoffice docs apply report.docx --ops -
```
