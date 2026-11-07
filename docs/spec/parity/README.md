<!-- SPDX-License-Identifier: Apache-2.0 -->

# Feature parity

GladOffice rebuilds the GenOffice user interface and those of the owner's PDF and design editors. This
directory is the one-time audit (2026-10-09) of every user-visible feature those
originals had, checked against the code on `next`, and its one re-check against `next` on
2026-10-14 (rows, tests and summaries updated; the remaining gaps are in `TODO.md`).

## Rules

The owner's 2026-10-10 decision supersedes the original audit's verification
requirements: preserve features, but dedicated tests for every row and deletion of
unused React code are not milestone gates. Run relevant regression tests for changes;
reserve full three-engine and 21-language matrices for milestones. Unfinished features
remain to-do, and any proposed removal needs a reason. See `TODO.md` and
`docs/HANDOVER.md` for the current scope and verification policy.

1. **The originals set the bar.** A feature they had stays, unless we judge it
   genuinely unnecessary. Then it is dropped _with the reason written in its row_
   (`drop?` rows are proposals; the owner can overrule any of them). On 2026-10-25 the owner approved every `drop?` row then listed (49 rows), so they now read `dropped` (`drop` in the Slides tables); the summary counts below predate that.
2. **Keep regression coverage.** The `Test` column names the unit test or end-to-end
   spec found during the audit; `none` records missing evidence, not a mandatory
   dedicated-test task. Actual fixes receive targeted regression tests.
3. **These tables are an audit, not a ledger.** Do not keep editing rows. Turn
   `missing` rows and `none` tests into work in `TODO.md` / `docs/HANDOVER.md`;
   once a row's feature and test exist, the test is the record.
4. **Before retiring a React editor**, check that its features remain available in
   the replacement. Docs may retain unused React sources after phase 6b. Slides
   retirement follows the replacement plan and owner approval in
   `docs/HANDOVER.md`; work on the compatibility bridge has stopped.

Status values: `present`, `better`, `missing` (an original had it; today it is gone,
broken or unreachable), `drop?` (proposed drop, reason given), `dropped` (Sheets:
`deleted`; removed by owner decision or on purpose, reason given), `desktop-only` (needed
the Electron app or a desktop tool; the row says whether a replacement is worth it).

## Tables

Counts after the 2026-10-14 re-check. Slides counts its new-editor column (Slides on the
artboard); its compat column is the 2026-10-09 history of the deleted compatibility mode.

| Area                         | File                                 | Rows | present | better | missing | drop? | dropped | desktop-only | present without test |
| ---------------------------- | ------------------------------------ | ---- | ------- | ------ | ------- | ----- | ------- | ------------ | -------------------- |
| Docs                         | [docs.md](docs.md)                   | 328  | 308     | 5      | 0       | 4     | 4       | 7            | 2                    |
| Sheets                       | [sheets.md](sheets.md)               | 201  | 189     | 1      | 0       | 3     | 8       | 0            | 13                   |
| Slides                       | [slides.md](slides.md)               | 217  | 199     | 7      | 3       | 6     | 2       | 0            | 35                   |
| PDF                          | [pdf.md](pdf.md)                     | 130  | 106     | 17     | 0       | 5     | 0       | 2            | 10                   |
| Markdown and HTML (replaced) | [markdown-html.md](markdown-html.md) | 71   | 52      | 5      | 3       | 11    | 0       | 0            | 7                    |
| Shell, Home and Design       | [shell-design.md](shell-design.md)   | 136  | 86      | 18     | 0       | 20    | 0       | 12           | 1                    |

The audit's 2026-10-09 counts were: Docs 8 missing, Sheets 0, Slides 4 (compat) and 139
`todo-8b`, PDF 28, Markdown and HTML 37, Shell, Home and Design 11. The Slides `todo-8b` rows
were done or dropped ([slides-replacement.md](slides-replacement.md)), and compatibility
mode was deleted on 2026-10-11.

## Fix first

Every regression the audit listed here is fixed, with tests: in Docs, Print and ⌘P, Export
HTML, Preferences, the Keyboard Shortcuts dialog and ⌘/, and the ⌘= / ⌘- / ⌘0 zoom chords
(`e2e/web/docs-commands.spec.ts`); in PDF, keyboard page navigation, the comments margin,
the heading outline, two-page view, night mode, last reading position, forms navigation and
the required-field check, the XFA warning, and reverse / scale / N-up / split
([pdf-parity-plan.md](../pdf-parity-plan.md)); and earlier, Ctrl/⌘K reaching each editor
first, resized design copies, the design File menu, front matter in the Markdown preview,
`.glad` in the PWA file handlers, offline prefetch of the design editor, the
persistent-storage request, and design exports going through the shell's platform.

The Markdown and HTML editors' features came back as planned: WYSIWYG Markdown in Docs
(opening and saving `.md`), math and diagrams in the Code & Text preview, Export to Word and
Print in the Code & Text File menu, visual web pages in Website & App, and AI in the shared dock.
