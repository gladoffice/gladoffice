<!-- SPDX-License-Identifier: Apache-2.0 -->

# Feature parity

GladOffice rebuilds the GenOffice, gladoffice-pdf and artboard user interfaces. This
directory is the one-time audit (2026-10-09) of every user-visible feature those
originals had, checked against the code on `next`.

## Rules

1. **The originals set the bar.** A feature they had stays, unless we judge it
   genuinely unnecessary. Then it is dropped _with the reason written in its row_
   (`drop?` rows are proposals; the owner can overrule any of them).
2. **Every feature gets a test where a test is possible.** The `Test` column names
   the unit test or end-to-end spec that covers the row; `none` is a gap to fill.
   A fix or a rewrite of a feature lands with its test.
3. **These tables are an audit, not a ledger.** Do not keep editing rows. Turn
   `missing` rows and `none` tests into work in `TODO.md` / `docs/HANDOVER.md`;
   once a row's feature and test exist, the test is the record.
4. **Before retiring a React editor** (Docs phase 6b, Slides compatibility mode),
   walk its table: every `present` row must still be present in the new editor and
   covered by a test.

Status values: `present`, `better`, `missing` (an original had it; today it is gone,
broken or unreachable), `drop?` (proposed drop, reason given), `desktop-only` (needed
the Electron app or a desktop tool; the row says whether a replacement is worth it).

## Tables

| Area                         | File                                 | Rows | present | better | missing | drop? | desktop-only | present without test |
| ---------------------------- | ------------------------------------ | ---- | ------- | ------ | ------- | ----- | ------------ | -------------------- |
| Docs                         | [docs.md](docs.md)                   | 328  | 295     | 3      | 9       | 6     | 15           | 74                   |
| Sheets                       | [sheets.md](sheets.md)               | 201  | 184     | 1      | 0       | 6     | 10           | 38                   |
| Slides (compatibility mode)  | [slides.md](slides.md)               | 217  | 193     | 0      | 4       | 0     | 20           | 33                   |
| PDF                          | [pdf.md](pdf.md)                     | 130  | 77      | 17     | 28      | 5     | 3            | 17                   |
| Markdown and HTML (replaced) | [markdown-html.md](markdown-html.md) | 71   | 16      | 4      | 37      | 11    | 3            | 5                    |
| Shell, Home and Design       | [shell-design.md](shell-design.md)   | 136  | 72      | 18     | 11      | 18    | 17           | 24                   |

The Slides table has a second status column for the new artboard-based editor:
59 present, 7 better, 139 `todo-8b` (to build in phase 8b), 7 AI rows for phase 9b,
5 `drop?`. Compatibility mode can retire only when the `todo-8b` rows are done.

## Fix first

Regressions the audit found, where a feature existed and broke in the move:

- **Design:** "Create resized copies" is hidden (the island gives the editor no way to
  create a document); Ctrl/⌘+K opens the shell palette instead of the design command
  palette; the design editor has no shared File menu (Open, Save As); design exports
  bypass the platform save path (no picker, no Tauri dialog, no recent-files entry).
- **Docs:** Compare opens the chosen file in a new tab instead of comparing; Print
  (⌘P), Export HTML, Preferences and the Keyboard Shortcuts dialog (⌘/) exist but have
  no entry point in the browser; ⌘= / ⌘- / ⌘0 zoom the whole browser page.
- **PDF:** GenOffice-only features lost in the switch to gladoffice-pdf: keyboard page
  navigation, the comments margin, the outline built from headings, two-page view,
  night mode, last reading position, forms navigation and the required-field check,
  the XFA warning, and the page tools reverse / scale / N-up / split.
- **Slides compatibility mode:** the browser bridge never implemented 12 methods
  the editor calls (`copyElements`, `pasteElements`, `duplicateElements`,
  `copySlides`, `pasteSlide`, `editBackground`, `editImageFill`, `getMediaData`,
  `exportPdf`, `printSlides`, `presenterSync`, `presenterInk`), so element and slide
  copy/paste, Duplicate, Format Background, picture fills, media, PDF export, Print
  and probably Presenter View do not work in the browser today.
- **Offline:** `.oab` is missing from the PWA file handlers and the design editor is
  not prefetched for offline use; nothing asks for persistent storage.

Where the Markdown and HTML editors' features go: WYSIWYG Markdown → Docs opening and
saving `.md`; math and diagrams → the Code & Text preview; Export to Word and Print →
the Code & Text File menu; visual web pages → Web & App (phase 5); AI → phase 9b.
