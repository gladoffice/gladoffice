<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs print and pagination preview UI

The pagination preview and print sheet use Svelte. The existing React exports
remain temporary mount adapters. Pagination, section geometry, document markup,
browser PDF routing, and the print stylesheet retain their existing behavior.
Printing and PDF export remain available for read-only documents when the host
permits export; opening or cancelling these surfaces never edits document content.

The preview snapshots the owning editor at zoom 1, restores its measurement
state, and uses the existing slicing engine. It preserves section paper sizes,
mirrored margins, column regions, repeated table headers, border art, watermarks,
floating objects, rich footnotes and endnotes, line numbers, comment/revision
balloons, and bounded clone pruning. Rich header/footer strips reuse the core DOM
renderer, including first/even variants, pending edits, page fields, tables, tabs,
floating textboxes, images and run formatting. Cloned sheets remain inert and
outside the accessibility tree. Dynamic page rules and DOM queries are scoped to
the owning preview, including multiple editors in one document.

The print sheet fits one cloned page, tracks stable source page counts, supports
All, Current and custom page ranges, disables invalid/empty ranges and duplicate
jobs, and marks only selected source sheets for the existing system-print route.
Cancellation keeps the user's range and current page. Success closes the sheet;
reported or thrown failures show the existing translated status. Print markers
are removed on completion and disposal. The sheets print at their own size: there
is no device-scale zoom, which made HiDPI screens print at twice the size. A pending
job cannot close or update a disposed dialog. The preview toolbar's Export PDF
runs the same export as File › Export PDF in every host (in the browser, the
real PDF of `docs-pdf-export.md`); Print stays on Ctrl/Cmd+P and File › Print. No
translations or document colors change.

Both surfaces follow all 21 languages live without replacing focused controls or
drafts. The print sheet traps focus and restores its opener; composition Escape
does not dismiss it. A stacked print sheet suppresses the preview's Escape. The
preview opens with focus on Close, so Enter or Space never starts an export.
Observers, timers and keyboard handlers are removed on unmount.

The compatibility adapter mounts the preview beside its placeholder, as a direct
`.app > .pagination-preview` child. The existing print/export stylesheet hides
other direct children, so a wrapper around the preview would suppress its pages.
The final Svelte editor must preserve this relationship. Its preview receives an
explicit `source` editor element; its print sheet receives `previewRoot` and
`print` callbacks. The temporary adapters resolve those within the owning `.app`,
so the current App and ribbon need no wiring changes. Preview-specific rules also
match the inert print-sheet clone without matching another editor's pages.

Footnote runs retain direct superscript formatting, including literal numbers
without a self-reference mark. Paragraphs use their resolved style/docDefaults
spacing (corpus 06: 8 pt after and 1.15 lines) in both DOM measurement and display.
The default footnote separator uses black document ink. A raised or lowered note run
(the note number) never lifts its line, as in body text, and a note line holding CJK
text takes the document's East Asian line factor when it is taller than the note
font's (Word takes the tallest font in the line): corpus 06 notes pitch 25.9 pt like
its body lines, not 28.1 pt. Splitting a note from its reference onto a continuation
page is not supported; corpus 06 page 1 therefore does not yet match Word's body
through paragraph 13 with only notes 1–12.

## Acceptance tests

- `renders corpus 06 literal footnote numbers as superscript`
- `measures and renders inherited footnote paragraph spacing`
- `passes inherited corpus footnote spacing from the opened document to page notes`
- `Docs preview renders inherited footnote spacing and superscript runs`
- `footnote separators use Word's default black ink`
- `a raised note number does not lift its note line`
- `a CJK note line takes the document East Asian line factor`
- `Docs Svelte print fits source pages and validates all current and custom ranges`
- `Docs Svelte print keeps cancelled drafts and cleans successful and failed jobs`
- `Docs Svelte print scopes pages and releases pending jobs on disposal`
- `Docs Svelte print preserves drafts and focus through all 21 languages`
- `Docs Svelte print traps focus and ignores composition Escape`
- `Docs Svelte preview snapshots its own editor and restores zoom and measurement state`
- `Docs Svelte preview preserves section geometry rich header variants and page fields`
- `Docs Svelte preview preserves mixed paper sizes section numbering and pending strips`
- `Docs Svelte preview restores an existing measurement state after a failed snapshot`
- `Docs Svelte preview preserves columns repeated headers notes watermarks and markup`
- `Docs Svelte preview keeps page clones and focus through all 21 languages`
- `Docs Svelte preview opens with focus on Close, not Export PDF`
- `Docs Svelte preview scopes dynamic rules and releases Escape listeners`
- `Docs native preview keeps printable pages as direct editor children across updates and disposal`
- Existing pagination clone, comment/revision, pinned-float, lead-leak, print range
  and print stylesheet regression suites retain their assertions.
- `Docs print browser preserves ranges and cancellation without changing content`
- `Docs preview browser keeps rich page content, exports a PDF and prints`
- `Docs print browser remains available in read-only mode`

Browser tests are authored with this change; the coordinating agent runs them
against the aggregate preview on port 4174.
