<!-- SPDX-License-Identifier: Apache-2.0 -->

# Accessibility of the interface

GladOffice's own interface (the shell, Home and its pages, every editor's chrome, the viewers'
chrome, Settings, the AI panel and the dialogs) works with the keyboard alone and with a
screen reader, in both themes and every interface language (owner decision 2026-11-22: the
interface's own accessibility is Alpha work; checks of the user's documents, such as alt text
or reading order in an exported file, stay Beta, `TODO.md`).

Scope: chrome, not content. A document's text, a slide, a canvas, a PDF page, a picture or a
viewer's rendering is the user's content; its accessibility is the document checker's (Beta).
The controls around it are in scope, and so are the editors' keyboard paths into their content
(a canvas that takes the keys, the Docs page).

The target is WCAG 2.1 AA for the chrome. Colour contrast is measured by
`e2e/web/ui-consistency.spec.ts` in both themes on every push (docs/testing/ui-consistency.md),
and Lighthouse's accessibility score of 100 on Home and the first opens is a release check
(quality.md, Release checks).

## Keyboard

- **Reachable.** Every control is reachable with Tab and Shift+Tab, in reading order (top
  bar, then the editor's File row, toolbar or ribbon, panels, the document, the status bar).
  A row a pointer selects (a layer, a bookmark, a comment) is a focusable control or has
  a focusable control inside that does the same: SVG Vector's layer name, the PDF editor's
  bookmark title and comment text are buttons; Enter or Space selects (the bookmark goes to
  its page), F2 renames or edits, as a double click does. Acceptance: `a layer's name is a
button that selects it, says it is selected, and F2 renames it`
  (`apps/svg/src/components/LayersPanel/LayersPanel.test.ts`), `PDF Bookmarks from the
keyboard: the title is a button that goes to its page, F2 renames, the fold button is named`
  (`apps/pdf/tests/app/cov-pages-bookmarks.test.ts`), `PDF comments from the keyboard: the
comment is a button that selects it and F2 edits it` (`apps/pdf/tests/app/svelte-side-panels.test.ts`).
- **Hidden until hover is shown on focus.** Controls that appear on hover (a slide thumbnail's
  Duplicate, Hide and Delete) also appear while one of them has the keyboard focus.
- **No trap.** Tab never stays inside one region unless it is a modal dialog: from inside an
  editor's frame, Tab past its last control reaches the next part of the page, and Shift+Tab
  from its File button goes back to the shell. Some surfaces keep Tab for themselves as their
  desktop counterparts do (the Docs page types a tab character, a sheet moves to the next
  cell, the code editor indents; the 2026-11-22 Tab walks stayed there): **F6** (Ctrl+F6
  where the browser keeps F6; Shift+F6 the same, as there are two places) moves the focus from
  anywhere in the open editor to the open tab in the top bar, and from the top bar to the
  editor's File button, as Office's F6 moves between regions (`regionKeydown` and
  `focusTopBar` in `apps/web/src/skip-link.ts`; an editor frame sends it as the `leave-editor`
  command from `apps/web/src/editor-runtime.ts`). The code editor also lets Tab go after
  Escape (CodeMirror's own). Acceptance: `F6 in the editor goes to the open tab, F6 in the top
bar goes to the editor`, `leaves Alt+F6 and other keys alone; with no tab the logo takes the
focus` (`apps/web/tests/skip-link.test.ts`).
- **Escape.** Escape closes the open menu, popover or dialog, the innermost first, and the
  focus goes back to the control that opened it (shell.md, Menus; quality.md, Web platform,
  Modal dialogs). The artboard's toolbar popovers do too: `Escape inside the panel closes it and
gives the focus back to its trigger` (`packages/artboard/src/components/ui/Popover.test.ts`).
- **Composite widgets** follow their ARIA pattern: menus and menu bars move with the arrow keys
  (shell.md, Menus); a tab list moves with Right and Left (mirrored right to left, wrapping),
  Home and End, and Enter or Space picks the tab; only the picked tab is in the Tab order
  (`tabListKeydown`, `@gladoffice/ui/tab-keys`): the Docs and PDF ribbons, SVG Vector's
  inspector and Music's panel. A toolbar keeps plain Tab between its controls (an editor's
  toolbar has many groups, and Tab through it is what the owner tested). Acceptance:
  `arrows move the focus to the next and previous tab and wrap at the ends`, `Home and End go
to the ends; right-to-left mirrors the arrows` (`packages/ui/tests/tab-keys.test.ts`), `PDF
ribbon tabs take the arrow keys and Tab enters the tab list once`
  (`apps/pdf/tests/app/ribbon.test.ts`), `the panel tabs take the arrow keys and Tab enters the
tab list once` (`apps/svg/src/components/SidePanel/SidePanel.test.ts`, `apps/music/tests/editor.test.ts`).
- **Focus shows.** Every keyboard focus has a visible ring: `:focus-visible` with the shared
  outline (`packages/ui/src/tokens.css`, 2 px `--accent`, offset 2 px) or a component's own
  visible change; both themes; never `outline: none` without a replacement. A focus the shell
  hands over (opening a tab) shows none (shell.md, Focus).
- **Skip link.** The page's first Tab stop is a "Skip to editor" link (`skipToEditor`; on Home
  "Skip to content", `skipToContent`), hidden until focused, that moves the focus past the top
  bar to the open editor's File button, in its frame or in the page, or on Home to Home's
  content (`apps/web/src/skip-link.ts`). It is the one visible addition of this work; it
  appears only while focused. Acceptance: `focuses the File button of an editor mounted in the
page`, `focuses the File button inside the open editor's frame`, `on Home focuses Home's
content` (`apps/web/tests/skip-link.test.ts`).

## Names, roles and states

- Every control has an accessible name in the interface language: an icon-only button has an
  `aria-label` (or `title` plus `aria-label`) from an i18n key; a visible label is part of the
  accessible name (WCAG 2.5.3: the name starts with the visible text).
- Interactive controls do not nest: a tab holds no focusable button (its close icon is a
  pointer shortcut beside Delete and the tab menu, `aria-hidden`); a slide or page thumbnail's
  Duplicate, Hide and Delete sit beside the thumbnail's button, not inside it; a video scene's
  button sits beside its transition and length controls.
- Univer's own controls in Sheets that Univer leaves unnamed are named from the Sheets chrome,
  in the interface language, again whenever Univer remounts: the Name Box, its defined names
  list (a named button), Add sheet, the sheet tabs' Previous and Next sheets arrows, the sheet list (its menu ARIA on its button, not on the
  `<div>` around it), the gridlines toggle and the progress bar's Cancel
  (`apps/sheets/src/chrome/univer-names.ts`). Acceptance: `get names and roles, and the sheet
list menu ARIA moves to its button`, `names them again when Univer remounts or opens the
menu` (`apps/sheets/tests/univer-names.test.ts`).
- A value a button shows is in its name: the zoom percentage is "Zoom level 100%" (WCAG 2.5.3,
  Label in Name).
- Dialogs are `<dialog>` with an accessible name (`aria-labelledby` its heading, or
  `aria-label`); menus are `role="menu"` with `menuitem`, `menuitemcheckbox` or
  `menuitemradio` rows.
- Toggles expose their state: `aria-pressed` on toggle buttons, `aria-expanded` on disclosure
  and menu buttons, `aria-checked` on checkable menu rows and switches, `aria-selected` on tabs.
- Toasts and progress are live regions: the shared toast is `role="status"` (`alert` for an
  error); a long action's progress text is `role="status"` or `aria-live="polite"`.

## Automated scan (release check)

axe-core (MPL-2.0, a devDependency for this check only, never in the build; owner decision
2026-11-22) scans the interface: Home, Settings, Download & storage, the template library, the
Other viewers and Batch convert pages, every editor in `homeCardRegistry` (its shell and its
frame) with its File menu open, and every viewer with a sample file. WCAG 2.1 A and AA rules;
contrast is left to ui-consistency.spec.ts; document content (`[contenteditable="true"]`,
`canvas`, sandboxed frames) is excluded.

It is a manual release check, like Lighthouse (owner decision 2026-11-22): not on pushes, pull
requests, the nightly run or a deploy. Run it on an idle machine against a production preview:

```bash
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 GLADOFFICE_A11Y_REPORT=../tmp/a11y/axe.jsonl \
  flock ../tmp/e2e.lock bun run check:a11y
```

`e2e/a11y/` has its own Playwright config, so the E2E suites never pick it up. Acceptance (the
scan's test names): `Home has no axe violations`, `Settings has no axe violations`,
`Download & storage has no axe violations`, `the template library has no axe violations`,
`<page> page has no axe violations`, `<card> has no axe violations`,
`<card>: the File menu has no axe violations`, `<kind> viewer has no axe violations`.

## Keyboard regressions (E2E, push tier)

Specs in `e2e/web/` that join the E2E sets like any other: `e2e/web/a11y-keyboard.spec.ts` (2.5 minutes on Chromium, so `SLOW` in `e2e/web/ci-specs.ts`: the full tier runs it, the push tier leaves it out).
Acceptance:

- `the skip link is the first Tab stop and moves the focus into the open editor`
- `the skip link on Home moves the focus to Home's content`
- `the tab close icon is not a nested control and Delete closes the tab`
- `<card>: Shift+Tab leaves the editor, and F6 goes to the top bar and back` (no keyboard trap)
- `<card>: Escape closes the File menu and the focus returns to File`

The scan leaves out, by name, buttons whose letters are a picture of what they do (Bold's B,
Strikethrough's ab, Numbering's 1 2 3, Triplet's 3: WCAG 2.5.3's symbolic text), buttons that
show their current value as a select does (Sheets' font and number format boxes, SVG Vector's
paint buttons) and, until the owner
decides (Open questions), the label-in-name cases of Home's create cards, format bubbles and
template counts.

## Open questions (owner)

- Home's create cards are named by their action ("New document") while they show the editor's
  name and description ("Docs · Write documents, letters and reports"), the format bubbles by
  their action while they show extensions, and the template counts "See 1,234 Design
  templates" while they show "1,234 templates". WCAG 2.5.3 (Label in Name, level A) asks the
  name to contain the visible text, so speech-input users can say what they see. The Home
  music strip's pieces are named with the composer's full name ("… — Robert Schumann") while
  they show the short one ("Schumann"). Proposal:
  start each name with its visible text ("Docs, write documents, letters and reports: new
  document"; "1,234 templates: see the Design templates"), which changes strings in 21
  languages and the names many specs use.

## Screen reader spot checks (owner, before each release)

VoiceOver (macOS Safari) and NVDA (Windows Firefox or Chrome) cannot run on the Linux build
machine; they are a manual release check by the owner. The list is in
[quality.md](quality.md), Release checks, Screen readers.
