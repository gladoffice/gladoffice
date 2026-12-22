<!-- SPDX-License-Identifier: Apache-2.0 -->

# Automated UI consistency

`e2e/web/ui-consistency.spec.ts` checks, on every CI push (Chromium), what the owner found by
hand on 2026-11-17: a File button in the shell blue instead of its kind colour, a File button
that vanished on hover, Quick access in the wrong place, a focus frame on open, text too faint
to read. The rules it checks are in [`docs/spec/shell.md`](../spec/shell.md) (The File row,
Quick access, Shared editor File menu, Focus, Kind colours, UI consistency, Editor families);
this page lists what the spec asserts, as its test names.

## How it runs

- Every kind in `apps/web/src/shell-registry.ts`: each Home create card (`homeCardRegistry`,
  feature switches respected as in `helpers.ts`) and each viewer (`kindRegistry`, marked as
  a viewer) with a sample file from `e2e/fixtures`. A viewer without a sample fails the spec
  at load, so a new viewer cannot be left out.
- One page per kind, opened once and kept for that kind's tests (`<tile>` below is the card
  id, or the viewer's kind). The light scheme is measured first, then dark, at 1280 × 720,
  and last at 390 px wide; the tests run in that order so the page switches only twice.
- An in-page probe (`e2e/web/ui-consistency-helpers.ts`) measures each state in one call and
  follows an island editor into its frame. Colours are compared as computed sRGB; contrast
  is WCAG 2's ratio against the effective background (the element's and its ancestors'
  backgrounds composed until one is opaque; a picture or gradient behind the text makes it
  undecidable and the text is skipped). Document content (editable text, canvases, pages,
  a viewer's content) is not chrome and is not measured.
- A check that fails on `next` because a branch in flight fixes it is `test.fixme` with that
  branch named; one that fails for a bug nobody is fixing yet says "found by ui-consistency,
  not yet fixed". Known low-contrast chrome text is listed by kind in the spec
  (`knownLowContrast`) and reported as a fixme note on the test, so the rest of that kind's
  chrome stays checked; remove an entry once its fix lands.

## Acceptance

Per kind:

- `<tile>: opens with no console error`: no console error and no uncaught page error while
  the kind opens (a short, commented allow-list holds the browser's own noise, and, for
  one kind at a time, the Report-Only Trusted Types reports of a library sink that
  docs/spec/architecture.md, Trusted Types, leaves until step 4: Univer in Sheets,
  foliate-js in E-book).
- `<tile>: no native select, date, time or colour field in its chrome`: once open, the shell
  page and the editor show no visible `<select>` and no date, time or colour `<input>` outside
  document content (docs/spec/shell.md, Selects are our own; a file input stays native); the
  Save As test checks its dialog the same way.
- `<tile>: opens without a focus frame`: the focused element after opening shows no
  `:focus-visible` outline or shadow.
- `<tile>: the File button is the kind colour at rest and on hover (<scheme>)`, light and
  dark: its background is `--kind-<tile>-accent` at rest and `--kind-<tile>-accent-hover`
  under the pointer (Docs, Sheets and PDF, which have no kind token, keep their own fixed
  colours), and its label has 4.5:1 or more against it.
- `<tile>: quick access comes right after File` (editors; a viewer has no Quick access): in
  the File row, Quick access is the next part after File.
- `<tile>: the library button comes right after quick access` (Music, Image, SVG, Audio).
- `<tile>: the File menu has 8 px corners, even rows and an edge (<scheme>)`: the open menu's
  radius is 8 px, its rows are one height (within 1 px), and its border has 1.2:1 or more
  against the menu's background, so the edge shows in dark too. In light, an editor's menu
  also lists New first, then any New from X…, then New from template… (shell.md, Shared
  editor File menu).
- `<tile>: keyboard focus shows a ring in the kind colour`: File, focused from the keyboard,
  draws its ring in `--accent`, the kind colour.
- `<tile>: Save As's primary button is the kind colour`: where Save As asks for a type, the
  dialog's Save button is filled with the colour of the tab's tile (a video's, a website's,
  not Design's), and the dialog holds no native select. PDF, SVG, Code and Music write one
  format and save at once, and the unknown-file viewer writes none (`asksNoType` in the spec),
  so they have no such test; any other kind that shows no dialog fails.
- `<tile>: chrome text has 4.5:1 contrast (<scheme>)`: every visible, enabled button, link,
  menu item, tab, input and select in the editor's chrome has 4.5:1 or more (3:1 for large
  text: 24 px, or 18.66 px bold).
- `<tile>: nothing spills out of the toolbar at <width> px`, 1280 (light) and 390 (dark):
  the File row is wider than its box only where it scrolls sideways on purpose (Sheets' tabs
  on a phone), and no control of the chrome lies partly or wholly outside the viewport unless
  it is inside a horizontal scroller (a control parked far off screen, a closed menu's row,
  is not counted).
- `a format menu stays inside the viewport at phone width`: on Batch convert at 390 × 844,
  with a deck and a document, each "A format per type" menu and the "One format for all" menu
  keeps the 8 px margin on every side and no row is cut off (shell.md, Menus stay in the
  window).

## Click-through findings

`e2e/web/ui-consistency-clickthrough.nightly.spec.ts` holds the findings of the UI consistency
click-through, each on its own page (rules in shell.md, quality.md, viewers.md,
spreadsheet.md and pdf.md). They open long files (a 16,400-column CSV, a scanned PDF), so they
run in the release suites, not the push tier (owner decision 2026-11-17: the push tier stays within
25 minutes):

- `the <kind> File row's line is the border token or none in <theme>` (Audio, Docs, Sheets;
  light and dark): never `currentColor`.
- `the failure panel of a corrupt eml, ics and obj links in the accent colour in <theme>`.
- `a long editor toast wraps inside a phone-wide window`.
- `the active tab stays in view at phone width`.
- `Sheets names neither Univer nor "Manager named" in Name Manager and Advanced options`.
- `the scanned PDF bar wraps Recognize text below its message at phone width`.

## Open on next (2026-11-17)

Marked `test.fixme` until fixed:

- `feat/toolbar-family-svg`: Image puts its menus before Quick access; Image, SVG and Audio
  have no library button after Quick access yet.

`feat/ui-consistency-1` fixed the rest (Image's File colour, File's keyboard ring in the kind
colour, the Save As type dialog's Save button, PDF's dark File hover, the low-contrast chrome
text), so `knownLowContrast` is empty.
