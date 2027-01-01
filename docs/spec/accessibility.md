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
  where the browser keeps F6) moves the focus from
  anywhere in the open editor to the open tab in the top bar, and from the top bar to the
  editor's File button, as Office's F6 moves between regions; with no editor open (Home)
  there is no second region, so the key is left to the browser (`regionKeydown` and
  `focusTopBar` in `apps/web/src/skip-link.ts`; an editor frame sends it as the `leave-editor`
  command from `apps/web/src/editor-runtime.ts`; the keys are `REGION_KEYS` and
  `isRegionKey` in `@gladoffice/ui/region-keys`). **Shift+F6** goes the other way round, past the
  status bar (2026-12-30): from anywhere in the editor to the first control of its status bar,
  where Tab moves on as usual, F6 goes back to where the focus was (Escape stays the editor's own:
  it deselects, or cancels a transform) and Shift+F6 goes on to the top bar; in Sheets' grid to the sheet tabs before that (editors/spreadsheet.md, Menus from the
  keyboard). The bar is the element marked `data-status-bar` (Docs, Sheets, PDF, the design
  editors, Image, Code & Text, Music, Subtitles); an editor without one goes to the top bar at
  once, as with F6. A row "Status bar" in the shortcuts lists shows the key; in Sheets the row
  of the sheet tabs has it. Acceptance: `goes to the first control that can take the focus, and
F6 there gives it back` (`packages/ui/tests/region-keys.test.ts`), `Shift+F6 in the editor goes to
its status bar first, and from there to the open tab or with F6 back` (`apps/web/tests/skip-link.test.ts`). During conversion the input method keeps F6 (`F6 stays with the input method`).
  Every editor's Keyboard shortcuts list
  (editors.md, Keyboard shortcuts button) has a row for it, "Move between the top bar and the
  editor", with the keys F6 and Ctrl+F6 (⌃F6 on a Mac) in the system's own names (quality.md,
  Shortcut display; owner request, 2026-11-22). The code editor also lets Tab go after
  Escape (CodeMirror's own). The app cannot see a key pressed in a frame of outside content (an
  HTML message, a notebook's HTML output, the Code & Text preview): the content origin's `show`
  page tells it of F6 alone (architecture.md, Outside content, Messages). Acceptance: `F6 told by a
page that runs no script of its content is pressed on its frame`
  (`packages/ui/tests/content-frame-ready.test.ts`), `every editor's shortcuts list has the F6 row`
  (`packages/ui/tests/region-keys.test.ts`, which also checks that `isRegionKey` takes every
  key the row shows), `F6 in the editor goes to the open tab, F6 in the top
bar goes to the editor`, `leaves Alt+F6 and other keys alone; with no tab the logo takes the
focus`, `on Home with no editor open F6 is left to the browser` (`apps/web/tests/skip-link.test.ts`).
- **Escape.** Escape closes the open menu, popover or dialog, the innermost first, and the
  focus goes back to the control that opened it (shell.md, Menus; quality.md, Web platform,
  Modal dialogs). The artboard's toolbar popovers do too: `Escape inside the panel closes it and
gives the focus back to its trigger` (`packages/artboard/src/components/ui/Popover.test.ts`).
  Docs' Find panel gives it back to the text (`Escape in the panel gives the focus back to the
text`, `apps/docs/tests/svelte-find.test.ts`), the PDF editor's Search to the page (`PDF Find says its
count and gives the focus to the page when it closes`, `apps/pdf/tests/app/pdf-find-mobile.test.ts`)
  and the design editors' Find bar to the canvas (`Escape gives the focus to the canvas, and the count
is said`, `packages/artboard/src/components/panels/bars.test.ts`). Version history and Inspect document, which the
  shell shows over an editor, hand it to the editor (`its close hands the focus back to the
editor of the tab it opened for`, `apps/web/tests/components/version-history-dialog.test.ts`,
  `hidden-data-dialog.test.ts`), and Sheets puts it on the grid. Sheets' font box takes it back
  (`Escape and a pick give the focus back to the font box`,
  `apps/sheets/tests/font-picker.test.ts`). In the ribbons of Docs and Sheets a choice from a
  menu then hands it on to the text or the grid, as Word and Excel do, so typing goes there at
  once; Escape leaves it on the button (`leaveClosedMenu`, `@gladoffice/ui/popover-dismiss`;
  `a choice from a ribbon menu gives the focus to the grid`,
  `apps/sheets/tests/keyboard-focus.test.ts`). The Code editor's encoding and
  line-ending menus move with the arrows and give it back to their button (`the status menus
move with the arrows and give the focus back to their button`,
  `apps/code/tests/encoding.test.ts`); Music's Transpose takes it and gives it back (`the
Transpose dialog takes the keyboard focus and Cancel gives it back to the button`,
  `apps/music/tests/ui2.test.ts`). A control that goes away or gets disabled by its own press
  never drops it on the page's body: `PDF Home › Edit from the keyboard hands the focus to the
Edit tab it opens` (`apps/pdf/tests/app/ribbon.test.ts`), `PDF Forms buttons keep the keyboard
focus after their work` (`apps/pdf/tests/app/form-fill-host.test.ts`), `Escape out of a text
gives the canvas the focus` (Design and Slides, the text box still selected, the canvas named by
  the status bar's "Page 2 / 15";
  `packages/artboard/src/components/canvas/habits-text.test.ts`), and the image editor's
  Add mask, off once the layer has its mask, hands it to the next button
  (`packages/image-editor/tests/frame2.test.ts`). A control that is drawn anew or folded away
  under the focus keeps it too, or hands it to what replaced it, unless the user has put it
  elsewhere since (`@gladoffice/ui/keep-focus`): a ribbon group folded or unfolded to fit
  (`stays on a folded group, and goes into the group once it unfolds`,
  `apps/sheets/tests/ribbon-fold.test.ts`; `PDF ribbon keeps the focus on a folded group when a
command changes the document`, `apps/pdf/tests/app/ribbon.test.ts`), a toolbar's More menu (`the
focus goes to More with the group it is in, and back into the row once More goes`,
  `packages/ui/tests/toolbar-overflow.test.ts`), a list row's Move up and Move down (`Move down
and Move up keep the focus on the step they move`,
  `packages/artboard/src/components/panels/AnimatePanel-actions.test.ts`; `Move track down keeps
the focus on the button of the track it moved`, `apps/music/tests/panel-controls.test.ts`), the
  PDF field properties during a rename (`renaming a field keeps the next property field, its
focus and what is typed in it`, `apps/pdf/tests/app/cov-forms-fields.test.ts`), and SVG Vector's
  Apply under a kept element's markup (`Apply keeps the focus once the markup of a kept element is
stored, and undo brings the old text back`,
  `apps/svg/src/components/PropertiesPanel/PropertiesPanel.edits.test.ts`). Sheets' Watch Window takes the focus as it
  opens and gives it back on Escape or its close button, to the ribbon button or, when a folded
  group took that away, to the grid (`the Watch Window takes the focus, and Escape or its close
button gives it back`, `apps/sheets/tests/keyboard-focus.test.ts`). In the content manager
  (`apps/web/tests/components/content-keyboard.test.ts`): `Close and Escape give the focus back to the
picture whose details they close`, `an item of a list keeps the focus while it moves, and hands it on
when it is removed`. In Code & Text's project folder (`apps/code/tests/project-panel.test.ts`): `the
project panel is worked with the keys, and the focus stays in it`, `Enter opens the first project file
when Tab went to it`. In the layers of a made sound: `removing a layer leaves the focus in the panel,
and the layers are groups in no list` (`apps/audio/tests/sound-layers.test.ts`). In the library
  dialog: `Escape closes the dialog before it leaves the page, so the browser gives the focus back`
  (`apps/web/tests/components/library-dialog.test.ts`).
- **A press never loses the focus.** A control that its own press removes, moves or turns off
  (Undo at the last step, the last page's Next page, a deleted bookmark, Clear part, a Home
  section's Move down) hands the keyboard focus to the next control left, else the one before;
  one that only moved keeps it. `keepFocus` (`@gladoffice/ui/keep-focus`) does this for
  every viewer (`ViewerTab`) and the 3D editor, which takes the
  focus itself, for its keys (scene3d.md, Viewport), except from a control of an open dialog.
  In SVG Vector's Layers and Bones lists and Audio's label strip a deleted row gives it to the
  same control of the row after, else the one before, else the canvas or the editor, a mouse's
  focus too: their keys work only inside the editor; a deleted keyframe gives it to the timeline.
  Every side panel of Design, Slides, Website & App and Video does it (a deleted comment, upload or
  animation), as do their rail of slides or pages, Music's panel (a deleted track) and the Image
  editor's layers column. Delete on a row of the Layers panel gives the focus to the row that takes
  its place (`a deleted comment hands the keyboard focus to the next one, the last to what follows the list`,
  `Delete on a layer hands the focus to the row that takes its place`,
  `packages/artboard/src/components/panels/panel-effects.test.ts`; `Delete on a thumbnail hands the
focus to the next slide, and keeps it in the rail`, `rail.test.ts` beside it; `Delete track hands the
keyboard focus to the next track`, `apps/music/tests/panel-controls.test.ts`; `Delete layer, turned
off once one layer is left, hands the keyboard focus on`,
  `packages/image-editor/tests/toolbar.test.ts`).
  Only the keyboard's focus is handed on: after a mouse press a later Space must run nothing, and
  Enter or Space still held never presses the control that was handed the focus (`a key still held
does not press the control that was handed the focus`, `packages/ui/tests/keep-focus.test.ts`).
  A field that a dialog turns off while it works waits on the dialog itself, not on Cancel, and
  what is turned on again gets the focus back unless the user has gone on since; Close is never
  handed the focus; an editor whose frame has lost the focus takes nothing back from the shell
  (the same test file).
  Every dialog of the shared modal contract does it (`keeps the focus of a control its own press
turns off, until it closes`, `packages/ui/tests/modal.test.ts`), and so do SVG Vector's Export, the
  Remove background and Upscale dialogs, Settings, the update question and Music's popovers, of
  which Record melody also takes the focus and gives it back (`Record melody takes the keyboard
focus, keeps it when Stop goes away and gives it back`, `apps/music/tests/hum-front.svelte.test.ts`).
  Tab out of a menu that closes on it stays the browser's.
  The PDF editor takes no input while an operation changes the document, so `takeTurn`
  (`apps/pdf/src/app/document/turns.ts`) gives the focus back at its end: to the control that asked,
  else, in a side panel, to the next control left, the one before, or the page (after a mouse press
  the page at once), where a key still held presses nothing. Enter and Escape in a bookmark's name, a comment and a reply go back to the title,
  the comment or its Reply button; Escape gives up what was typed (`PDF comments keep the keyboard focus
after Escape, a reply and a deletion`, `apps/pdf/tests/app/svelte-side-panels.test.ts`; `PDF Bookmarks
from the keyboard: …`, `cov-pages-bookmarks.test.ts` beside it).
  The Undo and Redo buttons beside File give it to the next of the group still on, else the one
  before, else File; Save gives it to File, so a second Enter never undoes, and Enter held on
  any of them presses once (`packages/ui/tests/quick-access-focus.svelte.test.ts`).
  Acceptance: `a control that its own press turns off or removes hands the focus to the next
one, else the one before`, `a control that its own press moves keeps the focus`, `a modal
dialog keeps the focus of its own controls, and home takes the rest`, `a removed list row hands the focus to the same control of the next row, else of the one
before, else home` (`packages/ui/tests/keep-focus.test.ts`), `Delete on a row keeps the keys: the
focus goes to the next row, after the last to the canvas`
  (`apps/svg/src/components/LayersPanel/LayersPanel.edits.test.ts`), `Delete on a keyframe gives
the focus to the timeline` (`apps/svg/src/components/Timeline/Timeline.bones.test.ts`), `Delete on a label keeps the
keys: the focus goes to the next label, after the last to the editor`
  (`apps/audio/tests/labels.test.ts`). In the 3D editor's outliner the renamed row and
  the row a context menu was for get the focus back (`Rename from the menu and F2 rename the
row; Escape keeps the name`, `apps/scene3d/tests/editor-commands.test.ts`).
- **Modal dialogs keep Tab.** What says `aria-modal="true"` wraps Tab at its first and last
  control, a hand-made overlay too (`wrapTab`, `@gladoffice/ui/dialog-tab`; hidden controls and
  a group's unpicked radios are no edge). Acceptance: `every modal dialog keeps Tab inside`
  (`packages/ui/tests/ui-consistency.test.ts`, over every component), `controls Tab does not
stop on are no edge: hidden ones and the unpicked radios`
  (`packages/ui/tests/dialog-tab.test.ts`), `Tab stays in the dialog and its close gives the
focus back to the opener` (`apps/svg/src/components/ExportDialog/ExportDialog.test.ts`).
- **A long list is one Tab stop.** Sheets' Insert Function lists several hundred functions between the
  search and the formula: the arrows, Home and End move through them (`ListboxGrid`,
  `@gladoffice/ui/svelte/listbox-grid`), Enter or Space picks (`the function list of Insert Function is one
Tab stop that takes the arrow keys`, `apps/sheets/tests/keyboard-focus.test.ts`).
  Docs' Styles pane and the results list of Find do the same (`{@attach optionList}`,
  `@gladoffice/ui/tab-keys`; the stop is the option with the focus, else the selected one):
  `optionList gives a list the arrow keys and one Tab stop, the option with the focus`
  (`packages/ui/tests/tab-keys.test.ts`), `the Styles pane list is one Tab stop that takes the arrow
keys` (`apps/docs/tests/svelte-styles.test.ts`), `the results of Find are one Tab stop that takes the
arrow keys` (`apps/docs/tests/svelte-find.test.ts`).
- **Folded lines of the diff view** (Code & Text, Compare) are buttons in the Tab order: Enter or
  Space shows the lines and puts the caret at the first of them (`Enter on a fold of unchanged
lines shows them and moves the caret there`, `a click on a fold leaves the focus in the pane, so
Escape still closes it`, `apps/code/tests/diff.test.ts`).
- **Export dialog of the design editors.** Export turns off and gives way to the progress and
  Cancel, then comes back; a focus that was on one of them goes to the footer around them, so the
  next Tab is on the control now there and Enter still held presses nothing. A check box there
  and in Resize is hidden under its drawn box, which shows the ring. Acceptance: `the keyboard focus stays in the
footer while a video is made and after Cancel`
  (`packages/artboard/src/components/dialogs/ExportDialog.test.ts`).
- **Composite widgets** follow their ARIA pattern: menus and menu bars move with the arrow keys
  (shell.md, Menus), Docs' two paste menus with the shared `menuRowsKey` (`the Paste menu opens with
an arrow key, moves with the arrows and gives the focus back`,
  `apps/docs/tests/svelte-clipboard.test.ts`; `the Paste Options menu opens with an arrow key and the
arrows reach its check box`, `svelte-paste-options.test.ts` beside it); a tab list moves with Right and Left (mirrored right to left, wrapping),
  Home and End, and Enter or Space picks the tab; only the picked tab is in the Tab order
  (`{@attach tabList}` does it all, `tabListKeydown` the keys alone, `@gladoffice/ui/tab-keys`):
  every ribbon, panel and dialog with tabs (`every tab list has a name and moves with the arrow keys`,
  `packages/ui/tests/a11y-markup.test.ts`; `tabList gives a tab list the arrow keys and one Tab
stop, the picked tab`, `packages/ui/tests/tab-keys.test.ts`). In the Slide Sorter Space chooses the
  slide, with Shift and Ctrl as a click does, and Enter opens it. A toolbar keeps plain Tab between its controls (an editor's
  toolbar has many groups, and Tab through it is what the owner tested). Acceptance:
  `arrows move the focus to the next and previous tab and wrap at the ends`, `Home and End go
to the ends; right-to-left mirrors the arrows` (`packages/ui/tests/tab-keys.test.ts`), `PDF
ribbon tabs take the arrow keys and Tab enters the tab list once`
  (`apps/pdf/tests/app/ribbon.test.ts`), `Sheets ribbon tabs …`
  and `the Sheets ribbon's tab list keeps its name whatever tab is chosen`
  (`apps/sheets/tests/keyboard-focus.test.ts`), `the panel tabs take the arrow keys and Tab enters the
tab list once` (`apps/svg/src/components/SidePanel/SidePanel.test.ts`, `apps/music/tests/editor.test.ts`).
- **What only scrolls is a Tab stop.** A viewer's scrolling text with no control in it (a plain
  text message, a notebook, the Font viewer's Info) takes the focus, with a name, so the arrow
  and Page keys scroll it. The page of an HTML message or a notebook's HTML output that scrolls is a
  Tab stop in its frame (`a page that scrolls is a Tab stop, and one that fits its frame is
not`, `apps/web/tests/usercontent.test.ts`), with a ring drawn by that page, as the app's CSS
  cannot see a focus inside it (`bodyDocument`, `packages/viewer-email/src/sanitize.ts`). Firefox gives the focus to the
  document itself, which shows no ring, and the keys scroll it: the content page adds no Tab stop there,
  as one on the root of a page without links keeps Shift+Tab in it (`Firefox makes the page a Tab stop
itself`, the same file as above). Leaving a video's full screen puts the focus back on its Full screen
  button.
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
  `aria-label` (or `title` plus `aria-label`) from an i18n key.
- **Label in name** (WCAG 2.5.3, owner decision 2026-11-22): a control that shows text has an
  accessible name that starts with that text, so a speech-input user can say what they see; a
  longer name only adds to it. Home's create cards are "<name>: <action>" ("Document: New
  Doc", `createCardName`), with localized punctuation in Chinese and Japanese; the description
  they show is their accessible description (`aria-describedby`): it lies beside the link, over
  the room the card keeps for it, because a speech-input user and axe read a link's text,
  `aria-hidden` or not, so the card's text is the title it shows. The same holds for a video
  scene's button: its number and thumbnail lie under it, not in it. The format bubbles
  start with the extensions they show (".pdf .html .png … .docx … (saves and exports): New Doc",
  `formatsSavesExportsLabel`, `formatsOpensLabel`); the template counts
  with the count ("1,234 templates: see the Design templates", `seeEditorTemplates`); the
  Home music strip's pieces with the title and the short composer name they show, the full
  name after it when it differs ("Für Elise, WoO 59, Beethoven (Ludwig van Beethoven)"), with a
  space between the title and the composer in the link's text (axe, in Lighthouse, joins text
  nodes as they are, so "WoO 59Beethoven" would be one word the name lacks); an
  editor's library button with its label ("Library: Open a piece from the music library",
  `LibraryButton`, whose tooltip stays the longer text). A template card on Home and in the
  gallery says its whole caption, title first, then the category, page and author line, with
  commas where the caption has its dots ("Spring Sale, Poster, 3 pages, Opus 4.8 xhigh";
  decision 2026-12-21): the caption is the link's text, and axe (in Lighthouse) and speech
  input read it all; its live render is `inert` and not part of it. A number a control shows is a value, and the
  name says what it is before it: the zoom percentage "100%" is "Zoom level 100%", a bar,
  voice or scene number "Bar 3" (WCAG's Understanding: the visible text need only be in the
  name; owner, 2026-11-23). Buttons whose letters are a picture (Bold's B, Font color's A) are symbolic text, not
  a label. Acceptance (`e2e/web/label-in-name.spec.ts`, 1.1 minutes on Chromium, so `SLOW`
  in `e2e/web/ci-specs.ts`: the full tier runs it; the check in
  `e2e/web/label-in-name-helpers.ts`, which the release scan shares): `Home: each control's
accessible name starts with its visible text`, `<card>: each control's accessible name starts
with its visible text` (the top bar and the editor's first-open chrome for every card in
  `homeCardRegistry`). The component test `a card's accessible name contains its visible text
in order, the title first` (`packages/artboard/src/gallery/TemplateCard.test.ts`) covers the
  template card. The Home component test `Home create card names start with the title
and use Chinese and Japanese punctuation` covers the localized names.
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
- The shared Dropdown (Sheets' dialogs and panels) is a `combobox` named "<label>: <chosen
  value>" (the label is the text the dialog shows for it, if any; `the dropdowns of Insert Function,
Sort and PivotTable say what they are for`, `apps/sheets/tests/keyboard-focus.test.ts`);
  the focus stays on it and `aria-activedescendant` names the row the arrows are on.
  The font size box's caret opens its list with Up or Down, on the chosen row, and the arrows,
  Home and End move through it; Escape and a pick give the focus back to the caret.
  Acceptance: `the React trigger is a combobox named "label: value"`, `the Svelte trigger is a
combobox named "label: value"` (`packages/ui/tests/dropdown-a11y.test.ts`), `the caret opens the
list on the chosen row and the arrows move through it`
  (`apps/sheets/tests/editable-menu-select.test.ts`).
- A ScreenTip is a manual popover, so it shows above a modal dialog too. Acceptance: `shows in
the top layer, above a modal dialog` (`packages/ui/tests/screentip-a11y.test.ts`).
- Dialogs are `<dialog>` with an accessible name (`aria-labelledby` its heading, or
  `aria-label`); menus are `role="menu"` with `menuitem`, `menuitemcheckbox` or
  `menuitemradio` rows.
- Toggles expose their state: `aria-pressed` on toggle buttons, `aria-expanded` on disclosure
  and menu buttons, `aria-checked` on checkable menu rows and switches, `aria-selected` on tabs,
  `aria-current` on the slide, page or comment shown (`a button drawn as the chosen one says that
it is`, `packages/ui/tests/a11y-markup.test.ts`, over every component).
- A tooltip describes a control, it does not name it (`a tooltip is not the only name of a field`,
  the same file), nor does a placeholder, which goes as the user types; progress bars and dialogs have a
  name too (`every field, progress bar and dialog has a name; a placeholder is none`, the same file).
  A picture in Uploads, whose file name is not kept, is "Image" and its place in the list (`Remove upload
takes the upload out of the panel and out of storage`,
  `packages/artboard/src/components/panels/panel-effects.test.ts`).
- Toasts and progress are live regions: the shared toast is `role="status"` (`alert` for an
  error); a long action's progress text is `role="status"` or `aria-live="polite"`. A dialog's error
  is an `alert`; the preview of an equation, which changes with each key, is a `status` (`an error
message is announced, or has an id for its field to name it by`, the same file).
- A live region is in the page before its words: one that is added with its text is often not
  read. It says the stages (begun, done, failed), never each percent or file. Acceptance:
  `the desktop app publishes a website, and the document keeps its place`
  (`packages/artboard/src/components/dialogs/PublishSiteDialog.test.ts`), `the code is shown large with
Copy and the way to GitHub, then who is signed in` (`packages/ui/tests/sign-in.svelte.test.ts`),
  `the step the article is at is marked and said, and not the whole panel again`
  (`apps/web/tests/components/content-publishing.test.ts`), `a search that finds nothing says so`
  (`content-keyboard.test.ts` beside it), `a microphone that goes away keeps what was recorded`
  (`packages/artboard/src/components/show/talk.test.ts`), `Cancel stops the request and answers
nothing` (`packages/ai-web/tests/picture-dialog.test.ts`), `a download is a progress bar that is not
read at every percent, its end is said and its failure is an alert`
  (`packages/cutout/tests/larger-model.test.ts`), `a screen reader hears where a download begins and
where it ends, not each file` (`apps/web/tests/components/offline-settings.test.ts`). Words that the
  region repeats from the page are `aria-hidden` there, so that they are found once.
- A question is described by its text, not only named by its title (`a choice dialog is described by
its message`, `packages/artboard/src/components/OverlayHost.test.ts`).
- A point on a curve says its place and its value, for the arrows change either: `1.2 s, -3 dB`
  (`the keyboard adds, moves and removes points`, `packages/ui/tests/curve-lane.test.ts`).
- Colour is never alone: a word that is spoken, and a shape (`a finding says whether it is an error
or a warning, and Fix says what it fixes`, `packages/artboard/src/components/panels/CheckPanel.test.ts`).

## Automated scan (release check)

axe-core (MPL-2.0, a devDependency for this check only, never in the build; owner decision
2026-11-22) scans the interface: Home, Settings, Download & storage, the template library, the
Other viewers and Batch convert pages, every editor in `homeCardRegistry` (its shell and its
frame) with its File menu open, every viewer with a sample file, and the panels and dialogs that
only show after a click: the image editor's Looks, Auto Enhance, Brush settings and brush preset
picker, the popovers of a design's code element and map controls, SVG Vector's Code mode and the Video viewer's
Save As GIF dialog. WCAG 2.1 A and AA rules;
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
`<card>: the File menu has no axe violations`, `<card> with a sample has no axe violations` (a
file or a catalogue template each), `<kind> viewer has no axe violations`,
`the image editor's Looks and Auto Enhance dialogs have no axe violations`,
`the image editor's brush settings and preset picker have no axe violations`,
`a design's code element and map controls have no axe violations`,
`SVG Vector's Code mode has no axe violations`,
`the Video viewer's Save As GIF dialog has no axe violations`.

`parts.spec.ts`, run by the same command, opens panels, dialogs and tools one by one and checks each
on its own: axe-core, contrast in both themes, a name and a visible focus at every Tab stop, every
stop within reach at 200 % zoom (half the window), and that Escape closes a dialog and leaves the
focus on a control. Its test names say what they open. The accessibility tree of each goes to
`<report>-aria.jsonl`.

## The sites

The style site, the Help site, the developer docs and the small pages of the main site (About,
Privacy, Licences & credits, the connector page, the 404 page) are held to WCAG 2.2 AA, in light
and dark. What a page of any of them does:

- its first Tab stop is a skip link to the content, in the page's language;
- small text on a style page takes `--s-text` or `--s-muted`, 4.5:1 on the style's ground and
  surface; the style's own primary and accent colours are sure of 3:1 only and serve large text,
  lines and shapes. `tests/contrast.test.ts` computes this for every style in both schemes;
- a search is a combobox whose options are the links; what it shows and what it announces come
  from one value: nothing before its index is here, then the count or "no results". The arrow
  keys keep the chosen result in view;
- paging a filtered style list, which changes in place, moves the focus to the new page's first
  style (the unfiltered list's pager loads a new page, which starts at its top);
- a result or a filled button keeps its ground under the pointer: a mix of the text's colour
  into the ground takes contrast from the small text on it;
- a table or code block that scrolls sideways is a Tab stop, so that the arrow keys scroll it;
- a link to another site says that it opens in a new tab (site-pages.md).

`bun run check:a11y-sites` (`e2e/a11y/sites.spec.ts`, its config serves the builds) reads one page
of every type, listed in one table there; a new page type is one line in it. The release suite
runs it: the job `sites` on the style site, Help and docs, the job `a11y` on the small pages of the
web build. Template previews are documents and are left out. Acceptance (test names):

- `<site>, <type>, <language>: no axe violations`: axe-core with WCAG 2.2 A and AA and its best
  practices, contrast and target size included, at 1280 and 390 px, light and dark, and with the
  menus, searches and filters open; in Arabic, Japanese and German (the docs are in English
  only) at 1280 px light and 390 px dark;
- `<site>, <type>: Tab reaches the end, and every stop shows`: every stop has a name, is in
  view, shows its focus and is 24 px at least unless it is in a line of text;
- `<site>, <type>: nothing is cut or scrolls sideways at 320 px` (400 % zoom).

## Keyboard regressions (E2E, push tier)

Specs in `e2e/web/` that join the E2E sets like any other: `e2e/web/a11y-keyboard.spec.ts` (2.5 minutes on Chromium, so `SLOW` in `e2e/web/ci-specs.ts`: the full tier runs it, the push tier leaves it out).
Acceptance:

- `the skip link is the first Tab stop and moves the focus into the open editor`
- `the skip link on Home moves the focus to Home's content`
- `the tab close icon is not a nested control and Delete closes the tab`
- `<card>: Shift+Tab leaves the editor, and F6 goes to the top bar and back` (no keyboard trap)
- `<card>: Escape closes the File menu and the focus returns to File`
- `docs: Escape in Version history gives the focus back to the editor`, and `sheets: …` (the
  shell's dialogs close onto the editor; the grid takes the focus)
- `a ScreenTip shows above a modal dialog`
- `SVG Export: Tab goes from the close button to Download, past the preview`
- `a toast's Undo works while a modal dialog is open`
- `Sheets: the ribbon tabs take the arrow keys, and the Watch Window takes the focus and gives
it back`
- `Sheets: a dialog's tabs take the arrow keys, and Delete in Name Manager keeps the focus in the
dialog`
- `Sheets: the Gridlines button of the sheet bar shows the focus ring`
- `e-book: Tab goes through the page to Next page and on, and Escape in the side panel gives the
focus back to its button`
- `a viewer's Next page hands the focus on at the last page`
- `Email: Tab goes into an HTML message and out of it, the keys scroll it, and F6 leaves it`
- `Code & Text: the diff view opens the lines it folds from the keyboard, and Escape goes back to
the text`
- `Export video: every option shows its focus, and the focus stays in the dialog while the video
is made`
- `Resize design: the check box shows its focus`
- `Home: a section's Move button keeps the focus`

The scan leaves out, by name, buttons whose letters are a picture of what they do (Bold's B,
Strikethrough's ab, Numbering's 1 2 3, Triplet's 3, the image editor's Layer style fx: WCAG
2.5.3's symbolic text), buttons that show their current value as a select does (Sheets' font
and number format boxes, SVG Vector's paint buttons, and every combobox). Home's create cards, format bubbles, template counts and music pieces are
scanned like the rest since the owner's Label in name decision (Names, roles and states).

## Home targets and contrast (E2E, full tier)

Lighthouse judges Home with two axe rules the release scan leaves out: target size (WCAG
2.5.8) and colour contrast. Every Home control is at least 24 by 24 px: the template counts
and the format bubbles keep their look with `min-block-size: 24px`. A template card's live
preview is a picture of the template, not text of the interface: it is `inert`, so neither
the keyboard, a screen reader nor axe treats its text as the card's (the card's name is its
`aria-label`: its caption, Names, roles and states › Label in name), and a template's own colours never fail Home's contrast. Acceptance
(`e2e/web/home-layout.spec.ts`, `SLOW` in `e2e/web/ci-specs.ts`; Lighthouse's desktop and
mobile viewports): `Home targets are
at least 24 px and its text keeps its contrast, <desktop|mobile>, <light|dark>`.

## Screen reader spot checks (owner, before each release)

VoiceOver (macOS Safari) and NVDA (Windows Firefox or Chrome) cannot run on the Linux build
machine; they are a manual release check by the owner. The list is in
[quality.md](quality.md), Release checks, Screen readers.
