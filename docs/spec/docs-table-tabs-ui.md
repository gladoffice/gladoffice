<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs contextual Table Design and Table Layout

The two existing contextual table tabs render in Svelte through temporary thin
React adapters. Ribbon owns tab visibility, document identity, editing permission,
dropdown dismissal and table-dialog hosting. The new tabs use existing core table
commands and existing token classes; their dependency graph contains no React.

Table Design retains No Style, five portable presets and imported table styles
(except TableNormal), original preview fills/borders, six table-look toggles,
cell shading, all twelve border modes, all eight line styles, five line weights,
pen color, and the remembered border split-button action. Border pen preferences
survive switching contextual tabs. Content colors stay independent of chrome.

Each of the five presets is a table style: its fills follow the Table Style Options and the rows put
in later, as those of a style of the file do, and only its lines are written on the cells. The style
(`packages/docx-engine/src/glad/table-cards.ts`) is added to the file when a table is saved that names
it, unless the file defines a style of that id, which is used as it is. Tests
(`apps/docs/tests/table-style-place.test.ts`): `a preset follows the Table Style Options and new rows,
also in the saved file`, `a style of the file with a preset's id stays as it is`. The agent, the CLI
and MCP give a table a preset with `setTableStyle` by its style's id (`GladGrid`, `GladBlueHeader`,
`GladBlueBanded`, `GladGrayBanded`, `GladGreenHeader`) or name, as the document's own table styles
(`the agent's setTableStyle gives a table a card as the gallery does`). The page's style sheet leaves the bands to the cells and the header
row out where the table has it off (`apps/docs/tests/table-style.test.ts`: `the page shows no header
row and no bands of a style where the table has them off`).

Table Layout retains Select Cell/Column/Row/Table, screen-only gridlines, Properties,
Delete Cells/Columns/Rows/Table, four insertion directions and Insert Cells,
Merge Cells, Split Cells and Split Table, row height and column width with exact
twips/unit parsing, all three AutoFit modes, row/column distribution, all nine
alignments, three text directions, cell margins and repeating header rows.
A new row or column looks like the one beside it, as in Word, whether the ribbon, the context menu,
the dialog, the agent or Tab in the last cell adds it: each new cell takes its neighbour's own fill,
lines and margins and is written in its alignment, spacing and font (`write in the neighbour row's
alignment, size and bold, and a new column in its column's`, `apps/docs/tests/table-ops-wave.test.ts`),
a row also takes the height and the splitting, and a wider table still fits the text column. That
font is the one of the neighbour's first text that shows, else the one its empty line keeps for
typing. `insertRows` and `insertColumns` (`packages/docs-core/src/editor/table-grid.ts`) do it for all of
them (`the agent's are the same: what it writes in them, the row height, the text width`;
`apps/docs/tests/svelte-table-tabs.test.ts`: `a new row or column has the fill and lines of the one
beside it`).
A merge starting in a leading grid gap creates a Word cell across the selected columns.
Its text survives saving and reopening, including through `mergeTableCells`
(`packages/docs-core/tests/table-properties-op.test.ts`: `merging across a leading grid gap keeps the text after reopening`).
Split Table leaves the lower table the upper one's lines, or none where it has none, also in the
file (`apps/docs/tests/table-ops-wave.test.ts`: `leaves %s on the lower table too`).
A table that floats at a side or an edge by keyword (`w:tblpXSpec`, `w:tblpYSpec`) keeps that place
in the file when it is split, copied or pasted (`leaves the lower table floating at the right where
the upper one does`); a place set by hand replaces it,
and a change of the distance alone leaves it (`a changed distance keeps the place by keyword, a changed
position replaces it`, `apps/docs/tests/table-properties.test.ts`).
In Table Properties, Next Row and Next Column move past the selected span
(`Table Properties moves past a merged selection before splitting at the caret`).
Table Properties › Table has one checkbox under the alignment, "Columns from right to left"
(`w:bidiVisual`, Word's Table direction): the first column stands at the right. The cells keep
their order in the document and their text's own direction
(`apps/docs/tests/svelte-table-dialogs.test.ts`: `Table Properties reverses the columns, and Undo turns them back`).
Whole-table node selections act on all cells. Dialogs keep the exact selection
and return focus to a stable launcher. Gridlines and selection are navigation;
all document changes require current editing permission.

The look a table style gives a cell (its fill, lines, bold, colour and the side of its text) goes by
the cell's place: header row, first and last column, last row, bands. The reader works it out when a
file opens, and one transaction hook does so again, with the same function (`styledCell`), after
every edit that lays a table out anew: rows or columns added, deleted or moved, cells merged or
split, the table split, another style, a style option, a change accepted or rejected, by hand or by
the agent (`packages/docs-core/src/editor/extensions/table-look.ts`). It belongs to the edit's own
Undo step, is no tracked change, and writes nothing: the saved file is the one a save without it
gives, and shows the same when opened again. Typing only compares the table's rows with those before.
Tests (`apps/docs/tests/table-style-place.test.ts`): `a table %s looks after %s as it does reopened`
(also right to left, with merged cells, a nested table, `w:cnfStyle` in the file),
`one Undo takes back a new row and the looks that moved with it, one Redo brings both again`,
`typing in a styled table, and a new row in a plain one, change no look`,
`with Track Changes on, the looks are no change of their own`,
`with Track Changes on, Reject All puts a split table back whole`.
The cell margins of a style's part go by the place too: they are the style's (`styleCellMar`), never
saved as a cell's own; margins set by hand are the cell's own on every side, as in Word (`margins set
by hand stay when the style gives none any more, also where they equal its own`; `a new row beside the header saves no margin of the style, and the cells their
own`). A new table made from one with its own number of rows per band saves that number (`both tables of
a split table keep their own rows per band`), and so does a copy pasted into the same document
(`apps/docs/tests/own-copy-paste.test.ts`: `a copied table keeps its own rows per band after saving`).
Pasted into another document a table comes without its table style, and so without that number.
Two things of a style stay as they were until the file is opened again: the paragraph spacing of one
of its parts, and the height of a row with a height of its own whose
lines change.

The move handle at a table's top-left corner selects the whole table as a node
(Select Table does the same). That selection highlights every cell exactly like
a dragged cell selection, in both themes, and keeps its node behaviour: copy and
drag take the table, Delete removes it, formatting commands act on all cells.

Menus and focused size fields capture one main editor, document key, document
and exact table/cell selection. A changed target, active textbox, destroyed editor,
read-only state or replaced document rejects a late command. The same document
node under a different document key is still a replaced document. Each write is
an isolated undo step; navigation and opening a dialog create no history entry.
Row height permits Auto, column width ignores nonpositive values, and both respect
the current section bounds. Unit/language changes preserve focused drafts and all
21 languages update labels without remounting controls. Keyboard menus keep local
Escape restoration and arrow/Home/End movement.

Browser acceptance opens a retained control's closed responsive group through
its visible, `aria-controls`-linked launcher before interacting with that control.
At desktop widths this includes Row Height in Cell Size and Repeat Header Rows
in Data. The shared ribbon helper also serves table-dialog acceptance, checks
expanded/visible state, and uses ordinary clicks and field input. It does not
bypass clipped controls. Structure counts, independent Undo/Redo and exact
saved-DOCX dimensions, header flags, shading and borders remain required.

Acceptance criteria (test names):

- `Table ribbon commands normalize a selected table and isolate undo`
- `clicking the table handle highlights every cell`
- `Table ribbon commands reject changed documents, selections, permission and lifecycle`
- `Table ribbon dimensions clamp selected rows and columns without changing other cells`
- `Svelte Table Design retains styles, look toggles and previews`
- `Svelte Table Design retains shading and every border pen option`
- `Svelte Table Layout retains structure, selection and dialog commands`
- `Svelte Table Layout retains sizing, AutoFit, distribution and cell formatting`
- `Svelte table tabs reject stale menus and focused dimension drafts`
- `Svelte table tabs preserve focus, drafts and labels in all 21 languages`
- `Svelte table navigation remains available read-only and restores menu focus`
- `Svelte table border preferences survive remount and dialogs preserve whole-table selection`
- `Svelte table dimension resets preserve the next input focus`
- `Svelte table menus retain their target when the same raw document key is reassigned`
- `Svelte table palette inputs retain native keyboard handling`
- `Docs Table Design saves selected-cell shading and borders`
- `Docs Table Layout saves structure and restores dimensions with undo`

Glyphs retain the geometry from the existing Apache-2.0 Docs `icons.tsx` and
`table-icons.tsx`. No additional icons, translations or engine changes are needed.

## Transitional integration

`TableDesignTab` and `TableLayoutTab` in `renderer/components/TableTabs.tsx` take
the main `editor`, `canEdit`, stable `documentKey` and existing controlled
`dropdown`/`setDropdown`. Design also takes `styles`. Layout takes
`sectionContentWidthPx`, `maxRowHeightTwips`, `tableGridlines`,
`onToggleTableGridlines` and `onTableDialog(kind, tab?, returnFocus?)`. No React
format snapshot is required. The dialog callback receives an already-normalized
cell selection and a stable launcher element. Dialog hosting supplies current
editing permission and document identity through the dialog's own guard props.

Ribbon's old table tab JSX, `BORDER_STYLE_OPTIONS`, `TABLE_BORDER_ITEMS`,
`TABLE_SELECT_ITEMS`, `CELL_ALIGN_GRID`, `CELL_TEXT_DIRECTIONS`, `TABLE_PRESETS`,
`runTableCommand`, border pen state, `applyCellBorders`, `applyRowHeight`,
`applyColumnWidth`, `activeCellInfo`, `tableAttrs`, `tableHeader`, `tableLook` and
AutoFit derived state can be deleted by the integrating owner. Core table operation
imports and the `table-icons` import then belong to the new modules. Keep
`sectionContentWidthPx`, `pxToTwips`, `twipsToPx`, `IconShading` and `IconBorderAll`
while Picture/Shape/Home still use them. `TablePropertiesTab` remains part of the
callback type and can come from the pure `table-dialog-values` module. Shared
React icon exports stay until their other consumers migrate.
