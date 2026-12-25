<!-- SPDX-License-Identifier: Apache-2.0 -->

# Phone dialogs

At 390 × 844, editor-owned dialogs fit inside the editor viewport, including the
height left by the shell. Fields and actions remain reachable by scrolling within
the dialog. Clipping a control is not a fix. Forms reflow on narrow screens;
document previews retain their aspect ratio. Large chart data tables may scroll
horizontally inside their own bounded region, while the title and actions stay put.

Docs Print stacks the preview above the range controls on phones. The preview has
enough space for a visible sheet and both page navigation buttons. Chart data cells
retain a usable editing width when categories are added. Table, page, reference,
formatting and preference dialogs retain all options, cancellation and undo.

PDF dialogs wrap action rows and reflow multi-column forms. File selectors, long
filenames, loaded digital identity names and signature canvases fit their available
width. Signing, page tools, decorations, printing, conversion and security retain
their existing operations.
The image crop, cutout and opacity cards constrain their grid to the viewport so
the preview, all four crop handles and both footer actions stay reachable.

Code & Text uses CodeMirror's Find/Replace and Go to Line panels. These fit the
source pane, including when a preview is open, and scroll vertically if needed.
Print opens the browser print UI; Word export uses the shell destination flow.
Neither has a separate editor-owned settings dialog. Native OS dialogs are outside
browser layout acceptance. On a phone (480 px wide or less) the Code toolbar (Find, Wrap
lines, Check spelling, Preview) takes a line of its own under File, Quick access, Outline
and the syntax menu, since that row has no room left for it beside Search commands.

Acceptance in the `narrow-*-dialogs.spec.ts` suites covers actual editing or
cancellation after checking dialog bounds, every enabled field/action and all tabs:

- `Docs phone chart data stays editable as categories grow`
- `Docs phone print keeps preview navigation and page ranges usable`
- `Docs phone insertion dialogs apply tables links bookmarks and equations`
- `Docs phone page and reference dialogs cancel without editing`
- `Docs phone table dialogs keep every tab and action reachable`
- `Docs phone formatting and preferences retain usable controls`
- `Docs phone numbering value applies and undoes a list restart`
- `Docs phone picture dialogs preserve images on cancellation`
- `Docs phone field note and protection prompts keep their actions reachable`
- `Docs phone password prompt rejects a wrong password and unlocks editing`
- `Docs phone Paste Special applies real clipboard text and undoes it`
- `Docs phone exports produce a readable PDF`
- `PDF phone dialogs keep page tools and export settings reachable`
- `PDF phone decoration dialogs apply and undo changes`
- `PDF phone security and signature dialogs remain operable`
- `PDF phone signing keeps a long loaded identity and its actions inside the dialog`
- `PDF phone creation comparison and measurement dialogs cancel cleanly`
- `PDF phone password prompts unlock and remove protection`
- `PDF phone link and redaction dialogs cancel without changing pages`
- `PDF phone image tools keep crop cutout and opacity controls reachable`
- `PDF phone XFA warnings preserve an edited draft on cancellation`
- `PDF phone open errors can be dismissed before opening a valid document`
- `Code phone Find and Replace changes text and returns to editing`
- `Code phone Go to Line moves the caret and closes`
- `Code phone Markdown export produces Word and print content`

The existing Docs phone list/formatting, navigation/Find and PDF mobile Find
suites cover their additional states.

Shell dialogs follow the same rules. Long filenames wrap in confirmations and
notices. The command palette supports touch dismissal and keeps its selected
command in view. Theme and language are header controls, not a separate settings
dialog. AI settings scroll through provider, custom endpoint and decision settings.
Template gallery filters and preview navigation remain usable, with the preview
and facts scrolling together on phones. Native file pickers are outside browser
layout acceptance; their launch, selected files and in-app prompts are covered.

Shell acceptance (`e2e/web/narrow-shell-dialogs.spec.ts`):

- `Shell phone palette and Install keep settings and dismissal reachable`
- `Shell phone AI settings apply and forget a custom provider`
- `Shell phone template gallery and preview keep filters pages and actions reachable`
- `Shell phone file picker notices and close confirmation handle long names`
- `Shell phone new designs and save formats remain usable`
- `Shell phone save continuation and clear history can be cancelled`

Sheets dialogs and floating panels fit the iframe's remaining height. Format Cells
categories, the Icons search/color row and grid, PivotTable fields, Select Data
series and Svelte panel tables reflow or scroll inside their own region. The Watch
Window keeps its header visible while its cell list scrolls. The Univer
conditional-formatting and validation panels keep their rule editors, range pickers
and actions reachable. Page setup is
in ribbon menus and Header & Footer; Print and PDF/CSV export use these settings
without a separate editor-owned dialog.

Slicers and timelines share one scrollable stack so neither covers the other's
filter and close controls.

A colour palette that does not fit at its button's side keeps to the window's edge. A
folded ribbon group's rows wrap inside its popover. Univer's notices keep to the window in
both directions.

Sheets acceptance (`e2e/web/narrow-sheets-dialogs.spec.ts`):

- `Sheets phone: the colour palettes stay in the window`
- `Sheets phone: every Editing button is in the window in Polish`
- `Sheets phone: the clipboard permission notice is in the window in Arabic`
- `Sheets phone Format Cells keeps every tab usable and applies a number format`
- `Sheets phone insertion dialogs cancel without changing the workbook`
- `Sheets phone data and formula dialogs keep their fields and actions reachable`
- `Sheets phone charts keep recommendations data and format controls usable`
- `Sheets phone tables pivots slicers and timelines remain operable`
- `Sheets phone Find and Replace and Watch Window act on the workbook`
- `Sheets phone conditional formatting and validation rules can be edited`
- `Sheets phone page setup print and exports retain real workbook content`
- `Sheets phone full workbook prompt can be cancelled before loading and filtering`

Slides, Design and Website & App share artboard dialogs. The custom-show editor keeps
its source, actions and ordered slide list reachable on phones. Chart data scrolls within its
own grid; modal headings and footers remain reachable. Resize, export, print,
template controls and layout pickers keep every option, including New slide with
layout in the horizontal phone filmstrip. Slide and Section Zoom stack previews on
phones so thumbnails stay within their own selectable cards. A native media picker is
checked by inserting a real clip. My Templates offers a visible delete action on
touch screens. Resize remains available through the File menu when its toolbar button
is hidden; command search, in quick access, stays on the File row. Applying a template and cancelling its replacement choices work on phones.

Artboard acceptance (`e2e/web/narrow-slides-dialogs.spec.ts` and
`e2e/web/narrow-design-dialogs.spec.ts`):

- `Slides phone table and chart dialogs insert and edit content`
- `Slides phone custom shows keep ordered slides and actions reachable`
- `Slides phone layouts apply and my templates save and delete`
- `Slides phone media picker inserts a real video`
- `Slides phone print and export keep every option reachable`
- `Slides phone equation header footer and zoom dialogs apply or cancel`
- `Design phone resize export and print remain operable`
- `Web phone resize export and print remain operable`
- `Design phone templates and command dialogs remain operable`
- `Web phone templates and command dialogs remain operable`
- `Design phone image cutout and bulk creation edit real content`
