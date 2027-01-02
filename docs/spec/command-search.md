<!-- SPDX-License-Identifier: Apache-2.0 -->

# Command search

Owner request, 2026-11-20, for Alpha: every editor can search its own commands and show
where a command lives. It never runs a command: it opens the menu, toolbar or ribbon that
holds it and points at it, so people learn where things are.

## The button

- The last button of the shared quick-access group (`packages/ui/src/QuickAccess.svelte`,
  shell.md › Quick access), after Redo: same size and look as Save, Undo and Redo (30 × 28
  px, a 16 px glyph in `--text-primary`, `--hover` on hover), tokens only.
- Its icon is GladOffice's own (`packages/ui/src/command-search/icon.ts`), drawn as lucide
  draws (24 × 24, stroke 2, round caps and joins, `currentColor`, no fill): a magnifier
  whose lens holds two short horizontal lines, the rows of a menu, so it reads as "search
  the menus", not as a plain web search or a terminal prompt (owner, 2026-11-20).
- Name and tooltip: **Search commands (key)**, the key in the platform's notation (Keys,
  below). The tooltip is a ScreenTip where the editor shows ScreenTips (Docs, Sheets, PDF),
  as for the other quick-access buttons.
- `aria-haspopup="dialog"` and `aria-expanded` while the popover is open.
- Editors with quick access and so with command search: Docs, Sheets, PDF, Design, Slides,
  Website & App, Video, Image, SVG Vector, Music, Audio, Code & Text. 3D has quick access
  but is off in Alpha (`FEATURE_3D`), so it has no search yet. The viewers (the e-book
  reader included) have a File menu but no quick access and no command menus to search, so
  they have no search.

## Keys

Owner decision 2026-11-20 with the coordinator's constraint on macOS:

- **Windows and Linux: Alt+Q**, as Office's Search ("Tell me") box. Only a plain Alt+Q
  opens it: `altKey`, no Ctrl, no ⌘, no Shift, `code === 'KeyQ'` (the physical key, so it
  works on every layout). AltGr is typing: on Windows it reports Ctrl+Alt (AltGr+Q is @ on
  German keyboards), on Linux the `AltGraph` modifier; either is left to the field.
  No browser on these systems uses Alt+Q (Firefox's menu access keys are F, E, V, S, B, T
  and H; Chrome and Edge use Alt+F and Alt+E), and no GladOffice editor or the desktop
  app binds it.
- **macOS: ⌃⌘U** (Control-Command-U), Office for Mac's own key for its Search box. The
  other candidates are taken: ⌥Q types a character on most layouts (œ on US and French),
  ⌘Q quits the browser, ⌃Q is Docs' Clear paragraph formatting (Word's Ctrl+Q), and ⌃⌥Q
  is VoiceOver's Quick Nav toggle (VO-Q). ⌃⌘U is used by no browser and no macOS command,
  and no editor binds it; a Control-Command chord types no character.
- During conversion the input method keeps the chord (`Composition keeps command search closed`).
- The key works wherever the focus is in the editor's document, a text field included,
  as it types nothing there. It is caught on `window` in the capture phase before any
  editor handler and goes no further. While the search is open, the key moves the focus
  back to its field. A hidden editor (another tab) never answers it, nor does an editor
  whose modal dialog has the focus (`dialog`, `aria-modal`), as in Office.
- The key is listed in every editor's Keyboard shortcuts list, in the platform's notation.

## The popover

- Opens below the button (the dropdown placement, `dropdownOf`), kept in the window, 360 px
  wide or the window less its margins. A search field (placeholder **Search commands**)
  takes the focus at once, so nothing typed is lost: until it has the focus (on a first open
  its code and strings load first), the letters typed after the key or the button press, and
  Backspace, are held back from the document and become the field's first text (review of
  2026-12-17; the key itself, held down until it repeats, types nothing); the results list is below it and fills
  when the editor's commands are read (an editor may draw a ribbon tab off screen to read it);
  until then the popover is `aria-busy`.
- Esc closes it and gives the button the focus back; a press outside closes it (the shared
  `installPopoverDismiss`).
- ↑ ↓ move through the results (wrapping), Home and End go to the first and last, the
  active row is scrolled into view; Enter acts on the active row; a click on any part of a
  row acts on it.
- Each row shows the command's **name**, its **path** ("Image › Image rotation"), and its
  **shortcut** at the end if it has one. A disabled command is dimmed and shows its reason
  if one is known. A command with no visible place shows "Shortcut: X" (shortcut only) or
  "In the right-click menu" (context menu only) as its path.
- A key that confirms or cancels an input method's conversion (Enter, Esc, the arrows while
  composing: `isComposing` or key code 229) is the input method's: it acts on no row and
  closes nothing.
- With an empty field the list shows the recently used results first, then the rest in the
  editor's order. No match shows **No results**.
- ARIA: the field is a `combobox` with `aria-controls` and `aria-activedescendant`; the list
  a `listbox` of `option`s. A visually hidden `role="status"` says the number of results
  ("3 results") or **No results** as they change. A row's Run button is `aria-hidden` (Shift+Enter
  reaches it from the field), so it is no part of the option's name.
- Code (owner, 2026-11-20): a first open carries only the button and its key handler; the
  popover, the matcher, the index, the generic adapter, Run and the English strings are ONE
  lazy chunk shared by every editor (`command-search`, `commandSearch` in
  `apps/web/config/shared-helpers.ts`), loaded on the first click or key; another language's
  strings and an editor's aliases are fetched for the one language and editor that need them,
  and each editor's small adapter loads on use too. The first-open caps grow only by what the
  button and key handler measure, plus a tiny margin. Its styles go
  into the document once from that chunk (`stylesOnce`), so it needs no stylesheet request.

## Acting on a result: show it, never run it

Acting on a row closes the popover and reveals the command where it lives, then
highlights it:

- **Menu bar rows** (the SVG family's `MenuBar`, the File menu): the menu opens, any
  submenu on the way opens, the row takes the focus and is spotlit (The spotlight, below).
- **Toolbar buttons**: the button is scrolled into view; a button folded into a toolbar's
  More (…) menu opens that menu first and the row there is spotlit. The button takes the focus.
- **Ribbon controls** (Docs, Sheets, PDF): the ribbon switches to the tab that holds the
  control (a collapsed ribbon shows it), then the control takes the focus and is spotlit.
- **Artboard top bar and panels**: as toolbar buttons. The artboard lists what it draws now
  (the top bar, the context toolbar for what is selected, the side panel's tabs and an open
  panel, the page strip, the speaker notes, a video's timeline, the status bar), each control
  by its `data-command`; a closed menu, popover or side panel is found by its opener (the
  Slide show options button, Position, Line height & letter spacing, each panel tab), whose
  aliases name what it holds ("align left" finds Position). The Keyboard shortcuts list gives
  the shortcut-only commands and the page's or selection's right-click menu the context-only
  ones. `reveal` returns the control whose click runs the command.
- **Commands with no visible place**: a shortcut-only command shows a short note "Shortcut:
  X", a context-menu-only one "In the right-click menu"; nothing opens.
- A command whose place cannot be shown right now (its panel is closed by the document's
  state) shows "Not available here right now".

## Run (owner, 2026-11-20)

- A click anywhere on a row, or Enter, shows the command (above), as before.
- A row whose command Run can activate has a small **Run** button at its end (a 24 px icon
  button, lucide `play`, the toolbar buttons' look; every row keeps that column, so rows line
  up with or without it). Its name and tooltip: **Run command (Shift+Enter)**, the key in the
  platform's notation. Run, or Shift+Enter on the active row, closes the search, gives the
  focus back to where the person was working (a text selection, a shape), opens what holds
  the command as showing it does, and activates **the very control** `reveal(id)` returns
  (its `click()`, a menu row's own click): never a second path to the command, so the result
  is what a click does and is undone like any edit. Shift+Enter on a row without Run shows it.
- Run = exactly what clicking that control does. So a command whose control opens a dialog,
  panel or file picker has Run (Export…, Resize…, Keyboard shortcuts, Show layers): the
  dialog opens as a click would. **No Run** for: (a) a control whose value is chosen in place
  (a font or size list, a colour picker, a slider, a number or text field, a segmented value
  picker), which a click only focuses or opens; (b) a submenu parent, which has no action of
  its own; (c) a command disabled at that moment; (d) a destructive command whose control does
  not ask for confirmation. The adapter marks each command (`direct`); when unsure, no Run.
  The File menu's rows (but Open with, a submenu) and quick access's buttons have Run.
- Each adapter's `reveal` returns the activatable control itself, never a wrapper.
- Tests: `Run activates the shown control of a direct command, and Shift+Enter does too`,
  `Run is offered only where a click on the control acts and it is enabled; Shift+Enter
shows the others` (`packages/ui/tests/command-search.test.ts`); per editor `<editor>: the
commands Run can activate`, the exact list of its direct command ids for review; E2E: Run
  executes and Undo reverts it, Run is absent on a value-picker command, a click on the row
  outside Run shows it.

## Save as and export types (owner, 2026-11-25)

Every type an editor saves or exports to is findable, by the name the Save As dialog and the
Export dialog already show, so "word", "markdown" or "folder" finds its type.

- **Save as <type>.** One search entry per type of the editor's Save As list
  (`EditorHandle.saveFormats`; shell.md › Save as type), when the list has more than one type
  (the dialog is asked only then; one type is File › Save As…). The shell offers the list to
  the File menu with the rest of its offer (`FileMenuOffer.saveTypes`, `{ id, label, labelEn }`:
  the type's name as the dialog shows it, in the interface language and in English, so no
  editor and no search string holds a format name). An editor in a frame and one mounted in
  the page (Image, Audio, Music, Code) get the same offer, also when the editor names its types
  only after it mounts ("a page editor's Save As types reach the File menu offer once it has
  mounted"). The shared code (`sharedCommands`) makes
  the entries, right after File › Save As…: id `file-menu.saveAs.<type id>`, name **Save as
  {type}** ("Save as Word Document (.docx)", "Save as GladOffice Document Folder (.gladdoc)";
  the one new string, `saveAsType`), path File › Save As…, place `menu`, disabled as File ›
  Save As… is. The English name matches too, and so do the aliases of every editor's
  `aliases/formats/en.ts` (word, markdown, excel, powerpoint, gladdoc, gladsheet, glad,
  folder, pdf, …; English only), keyed by command id.
- **Show** (Enter, a click on the row): the File menu opens and the real Save As… row pulses,
  as for any File menu command; nothing opens beyond it.
- **Run** (the Run button, Shift+Enter) is the Save As… row's click, with the type. The search
  asks the shell for the same Save As the row asks for, naming the type
  (`gladoffice-save-as-request`, `detail: { format }`; an editor frame passes it on as the
  `save-as` command with `format`), and the shell opens **the same Save As dialog**, its
  "Save as type" list on that type instead of the file's own (`saveTab(tab, true, { preselect
})`; shell.md › Save as type). One path: nothing is saved until the person confirms the
  dialog and the file picker, an unknown type leaves the dialog on the file's own, and the
  File menu stays shut. This is the one extension of the Run rule: Run is the control's click,
  plus the type the entry names.
- **Export types.** Where an editor's export dialog takes a format (the artboard's Export
  dialog: PNG, JPG, PDF, Video, Animated GIF, HTML, SVG, Project file, PowerPoint, Handouts,
  Word, the developer formats), each format of the list the dialog shows for the open document
  (`exportTiles`, the dialog's own list) is an entry **Export as {format}** (the dialog's name
  for it; id `export.<format>`, the tile's `data-command`), path File › Export design (or
  video), place `panel`, while the dialog is closed. Showing it opens the Export dialog on
  that format (`ui.exportFormat`, read once as the dialog opens, as a pick of the tile) and
  pulses its tile; Run is the tile's click, which chooses the format (the person presses
  Export). While the dialog is open its tiles are read as drawn controls, so no entry is
  listed twice. SVG Vector's Export dialog does the same with its format tabs (owner, 2026-12-09:
  "optimized" finds Optimized SVG): each tab (`FORMATS`, `ExportDialog/formats.ts`, the dialog's
  own list) is an entry named as the tab, id `svg.export.<format>` (the tab's `data-command`),
  path File › Export…, place `panel`, disabled where the tab is (a video or GIF tab of a drawing
  with no animation), while the dialog is closed. Showing it opens the dialog on that tab
  (`editor.view.exportFormat`, read once as the dialog opens) and pulses the tab; Run is the
  tab's click. File › Export… and the Export button clear it, so they always open on the
  default tab, whatever tab a search left unread. Acceptance:
  `"optimized" finds the Export dialog's Optimized SVG tab: showing it opens the dialog on that tab`,
  `with the Export dialog open from File › Export…, a search lists each tab once, and the dialog
opens on its default tab even when a search left a tab unread`
  (`apps/svg/src/command-search.test.ts`). The artboard's other File rows (Export design or
  video, Connect a website…, Print…, Resize, Website settings…, Bulk create, Save as template) carry `command` ids (`file.export`,
  `file.print`, `file.resize`, `file.siteSettings`, `file.bulk`, `file.saveAsTemplate`) and
  are found as every File row is. The top bar's Connect a website button does the same as its File
  row, so only the row is listed (`Connect a website… is one entry, the File menu’s, though the top
bar has its button too`).

**The artboard editors' Ctrl/⌘K** (Design, Slides, Website & App, Video; owner, 2026-11-20):
their own command list is merged into this search. Ctrl/⌘K opens the same search as the
button (it activates the quick-access Search button), the old list's UI is gone, and its
commands are search entries through the artboard's adapter, its keywords as aliases. Their
Keyboard shortcuts list shows "Search commands" with both keys. Acceptance: `Ctrl/⌘K opens
the command search, as the button does (it was the Commands palette)`
(`packages/artboard/src/components/command-search.test.ts`).

The note is a small `role="status"` bubble under the button for about 3 s, drawn by the
search's own code in every editor (the editors' toast hosts differ).

### The spotlight (owner, 2026-11-26)

A thin outline on the control was easy to miss, and a File menu row showed nothing. Every
shown command is now spotlit, by one shared implementation (`spotlight`,
`packages/ui/src/spotlight.ts`, its styles put in once by `stylesOnce`) that every editor's
search uses for every kind of target: a ribbon or toolbar button, a File menu or other
dropdown row (the menu is opened first, then the row inside it is spotlit), a dialog's
control, and a side panel's contents.

- **Scrim with a cut-out:** a translucent dark scrim over the whole app, the shell's tab
  bar included (`--spotlight-scrim`, 45 % black, the same in the light and dark themes), with a rounded
  cut-out 4 px around the target. A field drawn by its label or button (a colour well) is
  spotlit on that label or button.
- **Ring:** a 2 px ring in `--spotlight-ring` (the brand blue in both themes; never the
  error red, and not a kind colour, which is red for Slides) around the cut-out, pulsing
  outwards twice.
- **Time:** about 2 s, then it fades out. It ends at once on any pointer down, key press,
  wheel or touch scroll, or window resize. The scrim takes no pointer events, so a click
  on the target works at once; the target keeps the keyboard focus.
- **Reduced motion:** no pulse and no fade: a steady ring and scrim for the same 2 s.
- **Follows the target:** its place is read every frame while it shows, so a layout shift
  (a menu placing itself, a panel opening, a smooth scroll) moves it with the target; a
  target that leaves the document ends it. While it shows, a target that stands still out of
  view is scrolled to again, as a slow page can drop the first, smooth scroll (`a shown control
whose scroll was dropped is scrolled to again while it is spotlit`).
- It is in the top layer (`popover="manual"`, shown after any open menu or dialog), so it
  is drawn over menus and dialogs; one spotlight at a time. An editor in a frame draws it in
  the outermost page of the same origin (the shell), its place offset by the frame's, so the
  tab bar is under the scrim too; a press, key, wheel or resize there ends it as one in the
  editor does.
- The target carries `data-spotlight` while it is spotlit (for tests). The E2E specs record
  the spotlight from the press that reveals the command on (`recordSpotlight`,
  `e2e/web/helpers/command-search.ts`) and check what it drew while it showed: a loaded
  machine's checks before it (in view, focused) can outlast its 2 s (2026-11-27).

### Narrow screens

On a phone or a narrow window the place of a command may be folded or scrolled: a ribbon or
toolbar group folded into its More (…) menu, the phone's ribbon drawer, the artboard's
phone panel sheet and its bottom tabs, a top bar that scrolls sideways, a panel that
scrolls. Showing a command opens whatever holds it (the More menu, the drawer, the sheet
on the right tab), scrolls it into view within every scrolling part around it, and then
spotlights it, as on a wide screen.

The artboard's status bar (owner, 2026-11-27): its view buttons (Slide Master, Outline view,
Reading View and Slide Sorter in a deck; Fly-through in a deck and on a website page) are one group
of the shared toolbar (`ToolbarOverflow`). On a phone (below 40rem) the group's row is only
as wide as its More (…) button, so every view folds into More at the bar's right end, its menu
opening upwards, each row with the button's name and command id; from 40rem the buttons show
as far as they fit, as on a tablet or beside open panels; the zoom group's last button never
leaves the window (`Slides on a tablet: the fits stay in the window, in German too`,
`e2e/web/status-zoom.spec.ts`). Command search finds them there: More opens and the row is spotlit. Test (phone,
390 × 844): `phone: Slides and Website & App: the status bar's views fold into More and the
search shows Slide Sorter and Fly-through there` (`e2e/web/command-search-spotlight.spec.ts`).

## The index and the adapters

- Each editor gives `QuickAccess` a `search` function returning its **adapter**
  (`CommandSearchSource`, `packages/ui/src/command-search/types.ts`), usually through a
  dynamic import so its code is on use too:
  - `editor`: the alias file's key (`docs`, `sheets`, `pdf`, `design`, `image`, …);
  - `commands()`: the commands, read **at open time from the editor's live command data**
    (its menu model, toolbar and ribbon definitions, shortcut list), never from a
    hand-written list, so a command that moves is found where it now is;
  - `reveal(id)`: opens what holds the command and returns its element, or null.
- Each command has a stable **command id**, the same string as its control's
  `data-command` attribute (or, where a control already has a stable attribute of its own,
  that attribute, which the adapter's `reveal` finds). The shared code adds the File menu's
  rows (from the File menu in the same row) and quick access's Save, Undo and Redo to every
  editor's list.
- A command is `{ id, name, nameEn, path, shortcut?, disabled?, reason?, place }`;
  `place` is `menu`, `toolbar`, `ribbon`, `panel`, `shortcut` or `context`.
- **The generic adapter** (owner, 2026-11-20: an editor's adapter is a few lines of data;
  logic two editors need is in the core): `domSource` (`packages/ui/src/command-search/dom.ts`)
  reads every shown control with a `data-command` in the editor's root, and those folded into
  a toolbar's More menu: the name is its `aria-label`, else its tooltip without the "(key)",
  else its text; the shortcut is that "(key)"; disabled is `:disabled` or `aria-disabled`; the
  path is the labels (`aria-label`, `aria-labelledby`) of the `toolbar`, `group`, `tabpanel`
  and `region` roles around it, outermost first; the place is `ribbon` inside a tab panel, else
  `toolbar`; Run is offered unless it is a value picker (an input, select, slider, spin button,
  combobox or listbox popup, or marked `data-picker`), a menu's or popover's button
  (`aria-haspopup` menu or true, which only opens what holds the commands, like a submenu
  parent) or listed in `noRun`; a ScreenTip's key line (`data-tip-kbd`) or a key at the end of a name or tooltip is the
  shortcut. The editor's menu bar models add their rows
  (menu rows first, so a command that is a row and a button is shown in its menu); English
  names come by key from the editor's dictionaries ([interface language, English] pairs). The
  editor gives only data: its root, its menu bars, its File menu's own items (whose submenu
  rows, File › Export ▸, are drawn only while open), its dictionaries, `noRun`, `skip`, and
  `more` with `reveal` for what is not drawn now (shortcut-only and right-click-only rows,
  another ribbon tab's controls). Where the generic rule lacks something, the markup is fixed
  (a `data-command`, a labelled group), not the adapter.
- **Parts not drawn now** (another ribbon tab, a closed menu of a ribbon button): read the
  same way by drawing them off screen for a moment (`drawnOffscreen`: an off-screen tab panel
  named after the tab, read by `domSource`, then unmounted), never from a list typed beside
  the markup. Docs draws a copy of its Ribbon on each tab with the Ribbon's live props
  (`drawOnly`: no key listeners or actions); Sheets draws each tab from its live `RIBBON`
  registry; PDF draws each tab component. Their command menus are opened in the copy and
  their rows read; menus whose rows are values stay closed. `idOf` names a row whose siblings
  share a `data-command` and differ by `data-value`.
- **A closed panel or popover** (Position, Line height; Music's panel tabs; Image's
  Transform): its opener is the command, made findable by what it holds through its aliases
  ("align left" finds Position), so its contents are not typed into the adapter.
- **Artboard side panels** (owner, 2026-11-26): the actions and settings of every side panel
  of the left rail (Design, Elements, Text, Uploads, Draw, Animate, Comments) are
  commands of their own, by their `data-command`, whether their panel is open or not. The
  open panel is read as drawn; a closed one's commands come from a small static list beside
  the panels (`panels/commands.ts`: command id, name key, panel, when it is drawn: the
  document's kind, nothing selected), so nothing is mounted to read them. An entry whose
  presence depends on a state the list does not follow (a catalogue loaded, a selection's
  effect, the Phosphor icon set) is marked `stateful`: showing it opens its panel, and when the
  panel does not draw it, the note "Not available here right now" shows. Its path is the
  panel's name. Showing one opens its panel (on a phone, its sheet on that tab), waits for the
  control, scrolls it into view and spotlights it; closed panels' entries have no Run. Library
  items are not commands: each template, picture, icon, line preset, font pairing, upload,
  layer row, comment, effect row, a design item's style option and a shade swatch. The shapes
  of Insert › Shapes and the WordArt looks are commands (as PowerPoint's Insert gallery
  items are): `panel.elements.shape.<id>`, named as the shape's tooltip, and
  `panel.text.wordart.<n>` ("WordArt 3"). `panels/commands.test.ts` fails when
  a `data-command` in a panel's markup is neither in the list nor a library item, or a listed
  id is drawn by no panel. The transition's and camera's None are value pickers (`data-picker`): no Run. Delete comment
  (owner, 2026-11-27) is each row's own button: the search shows the first row's, and as it
  deletes without asking it has no Run. The rail's Templates button is a command
  (`panel.tab.templates`) that opens the template library over the editor (editors/design.md,
  Template library in the editor; owner decision, 2026-12-05); the library's own controls
  (`data-command="library.*"`: Close and Delete template) are not listed. The Draw panel's pen widths are
  named "Thickness 4 px" (Thickness and {width} px, `penWidthName`).
- **Menu buttons' rows** (owner, 2026-11-23): a menu button whose menu's rows are the
  commands, not the button (a image editor rail group with more than one tool, the zoom
  group's Zoom in the image editor and SVG Vector) carries `aria-haspopup="menu"` and no
  `data-command`, so it is no command of its own; its rows carry the `data-command`s. The
  adapter lists the rows in `menuRows` (each button's selector and its rows, drawn only while
  the menu is open): every tool of the group (Rectangle select, Ellipse select, …) and Zoom in
  and Zoom out, with Run. Reveal opens the button's menu as the keyboard does (ArrowDown on
  the button, `revealOpenerRow`) unless it is open and returns the row; Run clicks it, which
  chooses the tool (it becomes the group's shown tool, Zoom's mode is set) and closes the
  menu. A group of one tool stays a command button of its own, with Run. E2E:
  `image: a rail group's tools and Zoom's modes are the commands, and Run leaves no menu
open` (`command-search-image.spec.ts`), `svg: Zoom's modes are the commands, and Run on
Zoom out leaves its menu closed` (`command-search-svg.spec.ts`).
- Lower-level helpers (`menuBarCommands`, `revealMenuBarRow`, `revealInToolbar`,
  `revealFileMenuRow`, `revealOpenerRow`) serve `domSource`; adapters use `domSource`, `drawnOffscreen`,
  `commandSelector`, `isShown` and `waitForElement` (`@gladoffice/ui/command-search`).

### Per editor (adapter size, Run, reveal kinds)

| Editor                               | Adapter (lines)              | Reads                                                                                                                                                                   | Reveal kinds                                                                                                                        |
| ------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Docs                                 | 247 + 9 (`ribbon-drawer.ts`) | shown tab; other tabs and their menus drawn off screen; File › Export; shortcut list                                                                                    | ribbon tab switch (collapsed ribbon expands), folded group, menu row; File submenu                                                  |
| Sheets                               | 229                          | shown tab; other tabs drawn off screen from `RIBBON`; command menus; shortcut list                                                                                      | ribbon tab switch, folded group, menu row (contextual Chart Design only while a chart is selected)                                  |
| PDF                                  | 216                          | shown tab, status bar, panels; other tabs drawn off screen; menu buttons' rows; page thumbnail and picture menus (their models); shortcut list                          | ribbon tab switch (Edit starts editing, as its tab does), folded group, menu row; right-click menu on the current page or a picture |
| Design, Slides, Website & App, Video | 218                          | top bar, toolbars, rail, status bar, open panel; closed side panels from their list; shortcut list; right-click model; Export dialog formats; a deck's PageUp, PageDown | toolbar button; side panel control (its panel or phone sheet opens); popover openers by alias; the Export dialog on a format        |
| Image                                | 128                          | Edit, Select, Image, Filter menus (submenus); rail, Layers, status bar; group tools, tool modes, New adjustment layer rows; key table                                   | menu and submenu row, tool flyout, tool options bar, New adjustment layer menu                                                      |
| SVG Vector                           | 52                           | Edit and View menus; tools, inspector, transport, zoom; shortcut list                                                                                                   | menu row, toolbar, inspector tab                                                                                                    |
| Music                                | 84                           | toolbar, palette, open panel tab, track controls; bar menu rows; File › Export; shortcut list                                                                           | toolbar, File submenu, bar menu (opened on the selected bar), panel tab by alias                                                    |
| Audio                                | 31                           | toolbar (More menu when folded), Edit and Effects menus, transport, track; shortcut list (`shortcut-rows.ts`)                                                           | toolbar (Keyboard shortcuts before Zoom out), More menu row, menu row                                                               |
| Code & Text                          | 39                           | toolbar, syntax menu, status pickers and Keyboard shortcuts; shortcut list (`shortcut-rows.ts`)                                                                         | toolbar, syntax menu row, status bar                                                                                                |

Closed 2026-11-25 (guard: `<editor>: every visible button has a command id`):

- **Music**: the bar menu (right-click, long press) is a model (`barMenuRows` in
  `BarMenu.svelte`, which also draws the menu; its keys in `bar-menu.ts`, so the menu itself
  loads after the first open); its rows carry `music.barMenu.<label key>` and are listed under Bars
  (those a drawn control has under the same name are that control's); showing one opens the
  menu on the selected bar (the adapter's `reveal` calls `barMenu.open()`), Run is the row's
  click but for Delete bar. The track's Mute, Solo and Track settings (and Move up and down,
  Duplicate and Delete in the open settings) carry `music.track.*`, repeated on every track:
  the first track's control is shown, and none has Run, as a click acts on that track only.
  The panel's phone toggle is `music.panelSheet`. Score content (chord symbols, bar numbers)
  and the track's name are allowed exceptions of the guard.
- **SVG Vector**: the mode switch (`svg.mode.design`, `svg.mode.animate`), the inspector's
  phone toggle, the Boolean buttons (the Edit menu rows' ids), the stroke and shadow toggles,
  the keyframe diamonds (`svg.keyframe.<property>`), the paint wells (`svg.paint.fill`,
  `stroke`, `shadow`, `background`; value pickers, no Run) and the Bones panel's Delete bone
  and Motion carry ids. The Layers panel's per-layer controls (name, hide, lock), the Bones
  panel's IK rows and the Swatches panel's swatch wells are rows of lists: allowed exceptions.
- **Image**: the phone's Layers toggle (`image.layers.toggle`).
- **Artboard**: a deck's PageUp and PageDown (the slide list's keys) are the shortcut-only
  commands `shortcut.Previous page` and `shortcut.Next page`; the Export dialog's formats and
  the File rows are above.

Closed 2026-12-07:

- **PDF**: the page thumbnail menu and the picture menu are one model each
  (`PAGES_MENU`, `IMAGE_MENU` in `apps/pdf/src/app/context-menus.ts`: command id, name key,
  when it is drawn, when it is disabled), which their `ActionMenu`s draw and the adapter lists:
  `pages-menu.*` under Pages, `image-menu.*` under Edit, place `panel`. Showing a row opens
  the menu as a right-click does, on its target: the Pages panel opens and the menu opens on
  the current page's thumbnail; the picture menu opens on the picture selected while editing
  (the Edit tab), as drawn. Its rows act on that picture alone, so nothing is guessed: not
  editing, with no picture selected, or with the selected one scrolled out of view, the note
  "Not available here right now" shows. Run is the row's click; Delete
  (pages) acts at once and has none. Test: `pdf: the page thumbnail menu and the picture menu
are commands, shown open on the current page and on a picture`
  (`apps/pdf/tests/app/command-search.test.ts`).
- **Artboard side panels**: the Design panel's items (`panel.design.item.<item>`, named as
  the item; Run opens or closes it), Show more, Light and Dark (`panel.design.scheme.<set>`),
  the scheme's colours (`panel.design.colour.<role>`, value pickers) and Use these colors;
  the Draw panel's pen colours (`panel.draw.color.<name>`); the shapes and the WordArt looks
  (above); Insert 3D model and From the model library; the motion policy's choices
  (`panel.animate.policy.<policy>`); an effect's starts (`panel.animate.trigger.<trigger>`,
  named as the panel names them, listed with something selected and only those the document's
  motion category offers, its template's category included: the top bar gives the adapter the
  template's category) and its sequence (`panel.animate.sequence.one`, `.paragraph`); the
  policy's, the starts', the sequence's and a parameter's choices are value pickers
  (`data-picker`): no Run; the motion pickers' search fields (`panel.animate.<effect|transition|camera>.Search`)
  and the effects', transitions' and camera moves' parameters
  (`panel.animate.<effect|transition|camera>.param.<key>`; a choice of up to three options is
  segmented and each option is a command, `….param.<key>.<value>`, in a group named as the
  parameter; a longer choice is a list, one command whose rows are values, as a font list). Parameters differ by effect, so they are listed only while drawn
  (the open Animate panel), as is the camera picker's search; the rest are in the closed
  panels' list too.

- **Code & Text and Audio** (owner decision 2026-12-07): each has a Keyboard shortcuts button
  and list like the other editors (editors.md › Keyboard shortcuts button), from its
  `shortcut-rows.ts`; its shortcut-only keys (Audio's Home, End, ← →, Esc; Code's text keys)
  are `shortcut.<id>` commands from that list.

Known gap (Alpha): the 3D picture group is not listed (3D is off).

## Search quality

- **Fields matched:** the name in the interface language, the English name, and the
  aliases in both languages.
- **Aliases** are keyed by command id in one file per editor,
  `packages/ui/src/command-search/aliases/<editor>/<lang>.ts` (English written by us; other
  languages translated, Translation process in i18n.md; zh-TW is generated from zh by
  `tools/zh-tw.mjs` and git-ignored), each value a comma-separated
  list: `'image.rotate': 'turn, angle, tilt'`. Only the open editor's English file and its
  interface language's file load.
- **Normalisation:** lower case, Unicode compatibility forms (full-width Latin), Latin,
  Greek, Cyrillic and Arabic diacritics dropped (accent-insensitive), punctuation as spaces,
  the trailing "…" dropped. Japanese voiced marks stay. Polish ł matches l and Hebrew
  vowel points are optional (`search finds Polish names without strokes and Hebrew names without points`).
- **Ranking:** below (Ranking). At most 50 rows show.

## Ranking

Owner decision, 2026-11-27: one simple, predictable ranking, the same in every editor, by one
shared implementation (`packages/i18n/src/search-rank.ts`, `@gladoffice/i18n/search-rank`, also used by
the fly-through's place search and, for its name tiers, by the template search: editors/design.md,
Templates › Names first; libraries.md, 10, Search order); no editor sorts its own results. Matching ignores case and diacritics (Normalisation
above), in the interface language plus the English names and aliases.

1. **Exact:** the command's name is the query; then one whose other text (its English name,
   an alias) is the query.
2. **Prefix:** the name starts with the query.
3. **Word starts:** every query word starts a word of the name, in any order. In another
   interface language, the English name starting with the query or with every query word
   comes next, still before 4, so "insert table" finds Insert Table in French among the first.
4. **All words:** every query word appears in the name, the English name, the aliases or the
   menu path; hits all in the name come before hits that need the other texts. The menu path
   counts only here and in 5, never as an exact match (1), so "select" ranks Select tool
   above the rows of a Select menu.
5. **Partial**, only when nothing matched 1–4: the commands matching some of the query
   words, more words first. There is no fuzzy letter-skipping.

Stop words (the, a, of, and… of the interface language and English) are not required words
in 3–5; a query of stop words alone still searches for them. A word typed with diacritics is a
stop word only as written (Vietnamese bảng "table" is no bằng, ô "cell" no ở); typed without
them, as folded. đ folds to d. Chinese, Japanese and Thai have no
spaces: a query matches inside the name (4). Ties: a command available now before a disabled
one, then the shorter name, then the editor's own menu and ribbon order. With an empty field
the recently used commands come first (the last eight per editor, kept in `localStorage`
where it is available), then the rest in the editor's order; a typed query is not boosted by
recent use.

Tests: `search-rank` tier tests (`packages/i18n/tests/search-rank.test.ts`), the command
index's (`packages/ui/tests/command-search-match.test.ts`), and in each editor family's own
command search test (Docs, Sheets, the artboard, SVG Vector, Music, Code & Text, Audio, PDF,
Image), over its live commands, a well-known command ranks first for its exact name
(`expectRanksFirst`, `packages/ui/tests/command-guard.ts`): Bold, Freeze Top Row, Export,
Snap, Metronome, Wrap lines, Reverb, Rotate Right 90°, Crop. Stop words leave out "as", which
names commands (Save as, Export as).

## Strings

All new strings are in lazy dictionaries, `packages/ui/src/command-search/locales/<lang>.ts`,
English as the source, loaded with the popover. The button's name in English ships with the
quick-access group; in another language the button loads its dictionary the first time it is
pointed at or focused, and its name and tooltip follow. Keys: `search`, `placeholder`,
`noResults`, `resultCount` ("{count} results", announced), `shortcut`, `contextMenu`,
`unavailable`, `quickAccess`, `results`, `runCommand`,
`saveAsType` ("Save as {format}"), `topBar` ("Top bar", the path of the shell's header
controls the assistant finds).
The aliases are translated with them (the TR12 package).

## The assistant asks where (owner design, 2026-12-05)

The in-app assistant (the shell's agent dock) and outside agents answer "where is X?" and
"how do I …?" from this index, and point at the control as acting on a row does. No second
index and no hand-written list: the same adapter (`commands()`, `reveal`), the shared File
menu and quick-access rows, the alias files and the ranking of `buildIndex` and `search`.

- **Two workspace tools** (agent-rpc.md, Workspace control): `find_control { query, tabId?,
limit? }` answers the ranked matches of the tab's index (id, name in the interface
  language, English name, path, shortcut, place, disabled and its reason), and `show_control
{ id, tabId? }` shows one: what holds it opens (a ribbon tab, a menu, a panel) and it is
  spotlit, exactly as Enter on its row does, with the same notes ("Shortcut: X", "In the
  right-click menu", "Not available here right now"). Neither ever runs a command: Run is not
  offered to an agent; the assistant explains the steps by the names shown, or does the work
  with the editor's own tools.
- **The shell may press one.** `showControl` takes `run: true` from the shell's own code: it presses the
  control where it lives instead of pointing at it, and answers `unavailable` while it is disabled. The
  shortcuts of the Tools page use it ([tools.md](tools.md), 2); `show_control` never passes it on.
- **Reaching the editor's index.** `QuickAccess` keeps its `search` provider, its interface
  language and the loader of the assistant's entry on the group it draws
  (`.gladoffice-quick-access`, `CommandSearchHost` in `command-search/types.ts`): a property,
  a few bytes in the quick-access code. The shell asks the tab's editor over the editor
  control RPC (`findControls`, `showControl`, agent-rpc.md); the editor endpoint finds the
  quick access drawn in the editor's root (the frame's document, or an in-page editor's
  container) and runs the entry it loads (`command-search/assistant.ts`, in the lazy
  `command-search` chunk with the checks of the requests: nothing in a first open). An editor
  with no quick access (a viewer) answers `unsupported`, which the shell words: "There is no
  controls index in this tab: its editor has no command search."
- **The shell's own controls.** Without a tab (a conversation on Home), and beside a tab's
  matches, the shell's controls are searched by the generic adapter (`domSource`) over the
  shell: the header's controls and Home. A header control's stable `id` (`ai-button`,
  `settings-button`, `theme-button`, `language-button`, `bar-open-button` (New tab "+"),
  `download-button`, …) is its command id, as the index rule allows (The index and the
  adapters); Home's create cards carry `data-command="home.new.<kind>"`. Their ids answer with
  the prefix `shell:` (`shell:ai-button`), which `show_control` takes back to the shell. The
  header's controls have the path **Top bar** (`topBar`, the search's dictionary), and the
  names' English forms come by key from the shell's dictionaries. The generic adapter reads
  them through its `byId` option (a selector of controls whose `id` is their command id).
  Where the bar is narrow (a phone) its buttons are hidden and their rows sit in the bar's
  **Menu**: the Language, Theme, AI, Download & storage and Settings rows carry their buttons' ids as
  `data-command`, so the same id is found there, with the path **Top bar › Menu**, and
  `show_control` opens the Menu and spotlights the row (`menuRows`; `on a phone the assistant
finds Settings in the bar Menu and shows its row`, `e2e/web/ai-assistant-where.spec.ts`).
- **The assistant's guide.** A short trusted paragraph (`ASSISTANT_GUIDE`,
  `apps/web/src/assistant-guide.ts`) passed as the session's system suffix: for "where" and
  "how do I" questions, call `find_control`, then `show_control` to point at it, and explain
  the steps by the names shown; or, when the user asks for the result, do it with the editor's
  tools.
- A shown control in a tab that is not in front brings that tab to the front first.

Tests: `the assistant finds a control by the command search's ranking, with its names, path
and place`, `the assistant shows a control as a row does: it is revealed and spotlit, and
nothing runs`, `the assistant hears the note of a shortcut-only, a context-only and an
unavailable command`, `a control that is asked to run is pressed once where it lives, and says when it
is not there`, `an editor without quick access has no controls index`
(`packages/ui/tests/command-search-assistant.test.ts`); `find_control and show_control reach
the tab's editor and the shell's controls`, `the assistant guide sends where and how questions
to find_control and show_control` (`apps/web/tests/control.test.ts`); `on a French Home the
assistant finds a create card by its English name` (`apps/web/tests/components/shell-controls.test.ts`:
a card's name is the formatted `createCardName`, so the shell's controls add each card's
name in both languages as a dictionary pair); `the generic adapter
reads a control whose stable id is its command id, and shows it`
(`packages/ui/tests/command-search-assistant.test.ts`); E2E `the
assistant shows where a control is and spotlights it` (`e2e/web/ai-assistant-where.spec.ts`).

## Acceptance (test names)

Unit and component tests:

- `matcher ranks exact, prefix, word prefix, substring, then fuzzy`
  (`packages/ui/tests/command-search-match.test.ts`)
- `matcher ignores case and accents and matches CJK by substring`
- `matcher matches English names and aliases in both languages`
- `recently used results rank first among equals`
- `the popover lists results with name, path, shortcut and a dimmed disabled reason`
  (`packages/ui/tests/command-search.test.ts`; the File menu's rows and quick access are in
  the index too)
- `arrow keys move through results; Enter or a click anywhere on a row reveals it` (a
  submenu row, a toolbar button and a File menu row; nothing runs)
- `Escape and a press outside close the popover`
- `an Enter, arrow or Esc that confirms or cancels an input method conversion acts on nothing`
- `letters typed before the field takes the focus become its first text, never the document’s`
- `the number of results, or No results, is announced`
- `a menu path is never an exact match: a name that starts with the query ranks above a whole menu`
  (`packages/ui/tests/command-search-match.test.ts`)
- `acting on a shortcut-only or context-menu command shows a note and runs nothing`
- `menuBarCommands lists every row and submenu row with its path and names rows without a command`
- `Search commands is the last quick-access button with its name and key`
- `Alt+Q opens the search on Windows and Linux; AltGr+Q and Alt+Shift+Q do not` (nor from a
  modal dialog)
- `a hidden editor in another tab never answers the search shortcut`
- `Control-Command-U opens the search on macOS; Option-Q does not`
- `every shown command is spotlit: a scrim with a cut-out and a ring, over a File menu row too`
  (`packages/ui/tests/command-search.test.ts`)
- `the spotlight draws a scrim with a cut-out and an accent ring around the target, and lets clicks through`,
  `the spotlight lasts about 2 s, then fades out`, `the spotlight ends at once on <event>`
  (pointer down, key, wheel, resize), `with reduced motion the spotlight is steady for the same
time and ends without a fade`, `the spotlight follows the target when the layout moves it, and
one spotlight shows at a time`, `the spotlight of a control in an editor frame covers the page
around the frame too, and a press there ends it` (`packages/ui/tests/spotlight.test.ts`)
- `pen widths are named by their thickness, and a row's Delete is listed without Run`
  (`packages/artboard/src/components/command-search.test.ts`)
- `the reset weighs nothing, so a shared component keeps its own look`
  (`packages/artboard/src/styles.test.ts`: the popover was drawn bare in the artboard
  editors, whose reset outweighed its classes)
- `a closed side panel's controls are listed from its list and showing one opens its panel`,
  `a panel that loads slowly while another is open is waited for`
  (`packages/artboard/src/components/command-search.test.ts`; the per-mode locate test shows
  every one of them) and `every data-command of the <panel> panel is in its list or is a
library item`, `every listed command is drawn by its panel’s markup`
  (`packages/artboard/src/components/panels/commands.test.ts`)
- `the generic adapter lists drawn controls and menu rows with their names, places and Run` and
  `the generic adapter reveals a menu row, a drawn control, and nothing for an unknown id`,
  `a menu button's rows are the commands: reveal opens its menu with ArrowDown and returns
the row` (`packages/ui/tests/command-search-dom.test.ts`); `image: a menu button is no
command; its rows are, and Run chooses one and closes the menu`
  (`packages/image-editor/tests/command-search.test.ts`); `Zoom is a menu button, no command;
Run on Zoom out chooses the Zoom tool zooming out and closes its menu`
  (`apps/svg/src/command-search.test.ts`)
- `every alias key is a command id and the alias files have no empty entries`
  (`packages/ui/tests/command-search-aliases.test.ts`)
- `a Save as type entry is made for each type the shell offers, with its names, path and
aliases`, `a type is listed only when the shell offers it: none for an editor with one
type`, `showing a Save as type entry opens File › Save As and Run asks the shell for that
type` (`packages/ui/tests/command-search.test.ts`); `the shell offers the Save As types of
an editor that writes more than one` (`apps/web/tests/workspace-file-menu.test.ts`); `Save
As starts its type list on the type a search entry asked for`
  (`apps/web/tests/workspace-save-as.test.ts`); `the artboard lists the Export dialog's
formats and showing one opens the dialog on it`, `the File menu's rows carry their command
ids, so the search finds them` (`packages/artboard/src/components/command-search.test.ts`)
- `commandlessControls lists the shown named buttons and menu items without a command id`
  (`packages/ui/tests/command-search-dom.test.ts`)
- **The guard**, per editor (`<editor>: every visible button has a command id`, in each
  editor's command search test): every shown button, `role="button"` and menu item with a
  name in the editor's root has a `data-command` or sits inside a control that has one, or is
  in the test's allowlist (`GuardException`s: a selector and the reason it is no command, one
  per exception: a row of a list, a value picker's arrow, a menu button whose rows are the
  commands). A button added without an id fails it (`commandlessControls`,
  `@gladoffice/ui/command-search`; the File menu's and menu bars' openers and the search's own
  popover are never counted).
- Per editor (`<editor>: every searchable command can be located in the UI`, in each
  editor's tests): every command of the adapter has a non-empty id and name and a path;
  ids are unique; `reveal(id)` returns a connected element carrying that command id; every
  alias key of the editor is one of its command ids. A command added without a locatable
  id fails it.
- `every editor with quick access passes command search` (`packages/ui/tests/quick-access.test.ts`,
  reads the sources that draw `QuickAccess`).

End to end (`e2e/web/command-search-<editor>.spec.ts`, one file per editor; the artboard's
four modes in `command-search-artboard.spec.ts`; run in the final run): `<editor>: search, Enter and the target is
highlighted` for each editor: open with the button and with the key,
type a query, press Enter, the target is visible, focused and carries the highlight, and
nothing ran (the document is unchanged). The artboard's four modes check this in
`<editor>: search highlights the target, Run duplicates a page and Undo restores it`, which
then runs Duplicate page and takes it back in the same visit. Spotlight and narrow screens
(`e2e/web/command-search-spotlight.spec.ts`):

- `the popover looks the same in Docs and Design` (padding, border, field and row metrics)
- `Docs search spotlights Save As and opens the selected format` (a File menu row spotlit
  inside its open menu; Enter and Shift+Enter on the Save as types)
- `<editor>: a closed side panel's control is found, its panel opens and it is spotlit` (Design)
- `phone: <editor>: a folded command is opened, scrolled into view and spotlit` at 390 × 844
  and `tablet: …` at 820 × 1180 (Docs ribbon, Design side panel and top bar)
