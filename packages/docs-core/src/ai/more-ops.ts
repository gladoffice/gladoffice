// SPDX-License-Identifier: Apache-2.0
/**
 * The field, list, tab-stop, row-height, cover-page and arrange ops' signatures, guide recipes, checks
 * and changes, loaded on use as one module (`docs-text`; more-op-catalog.ts lists their names
 * and keys from first open; docs/spec/docs-shared-agent.md, List numbering).
 */
import type { MoreOpRun } from './more-op-catalog'
import { LIST_OP_RUNS } from './list-ops'
import { TAB_OP_RUNS } from './tab-ops'
import { TABLE_ROW_OP_RUNS } from './table-row-ops'
import { COVER_PAGE_RUN, COVER_PAGE_SIGNATURE } from './cover-op'
import { ALT_TEXT_RUN, ALT_TEXT_SIGNATURE } from './alt-text-op'
import { ARRANGE_RUN, ARRANGE_SIGNATURE } from './arrange-op'
import { DELETE_BOOKMARK_RUN, DELETE_BOOKMARK_SIGNATURE } from './bookmark-delete-op'
import { FIND_REPLACE_RUN } from './find-replace-op'
import { FIELD_OP_RUNS, FIELD_OP_SIGNATURES } from './field-ops'

export { parseCharLine } from '../editor/char-line'
export { setDropCap } from '../editor/drop-cap'
export * as PICTURE_PLACE from '../editor/picture-place'
export { accessibilityReport } from './accessibility-tool'

export const MORE_OP_RUNS: Record<string, MoreOpRun> = {
  ...FIELD_OP_RUNS,
  ...LIST_OP_RUNS,
  ...TAB_OP_RUNS,
  ...TABLE_ROW_OP_RUNS,
  setCoverPage: COVER_PAGE_RUN,
  setAltText: ALT_TEXT_RUN,
  arrangeObject: ARRANGE_RUN,
  deleteBookmark: DELETE_BOOKMARK_RUN,
  findReplace: FIND_REPLACE_RUN,
}

const LEVEL_SIGNATURE =
  'format?: "decimal"|"upperRoman"|"lowerLetter"|"bullet"|… (the number style of the list level: any of the define dialogs\'), text?: "%1." (any level text; %1…%9 = level counters; a bullet\'s symbol), start?: n(count ≥0), indentLeft?, hanging?: twips(any)|"0.5in"'

export const MORE_OP_SIGNATURES: Record<string, string> = {
  ...FIELD_OP_SIGNATURES,
  setListLevel:
    '{ op: "setListLevel", target, level: n(0-8; 0 = top level, as docs read shows) }  // Change List Level: list items of the target move to that level; other blocks are left alone',
  defineList: `{ op: "defineList", target | headings: true, levels: [{ ${LEVEL_SIGNATURE} }] (1-9, level 0 first) }  // Define New Multilevel List / Number Format: a new list definition; the target paragraphs become its items (list items keep their level, paragraphs start at 0, headings are skipped); levels not given continue the last one's format one indent step deeper. headings: true (no target) numbers the headings instead (1, 1.1, 1.1.1): level n is linked to the heading n+1 style, so every heading of those levels is numbered, later ones too (Word's "Link level to style")`,
  editListLevel: `{ op: "editListLevel", target, level?: n(level 0-8), ${LEVEL_SIGNATURE} }  // Adjust List Indents / Define on an existing list: rewrites one level (default: the first targeted item's) of the first targeted list item's definition; every list sharing that definition changes, as in Word`,
  setNumberingValue:
    '{ op: "setNumberingValue", target, mode: "restart"|"continue", value?: n(count ≥0) }  // at the first targeted list item: restart = a new list from there starting at value (default 1); continue = join the list before it, a value then skips the count to it; later items of the same list follow',
  setTabStops:
    '{ op: "setTabStops", target, set?: [{ position, alignment?: "left"|"center"|"right"|"decimal"|"bar", leader?: "none"|"dot"|"hyphen"|"underscore"|"heavy"|"middleDot" }], remove?: [position], clearAll?: true }  // Format › Tabs: positions are twips or "3cm" from the text column\'s left edge; set adds a stop or changes the one at that position (absent fields kept); remove takes stops away; clearAll removes them all; runs clearAll, remove, set in that order',
  setTableRowHeight:
    '{ op: "setTableRowHeight", target, height: twips(any)|"1cm"|null, rule?: "atLeast"|"exact", rows?: { from, to: n(0-based) } }  // Table Properties › Row › Specify height on all rows or rows from-to, even across merges; null = automatic height; rule atLeast (default) grows with the text, exact clips it',
  deleteTableCells:
    '{ op: "deleteTableCells", target, range: { row, col, rowEnd?, colEnd?: n(0-based) }, shift: "left"|"up" }  // Delete Cells: the cells of the rectangle go; left = the cells to their right move left (the row ends short), up = the cells below move up (empty cells fill the bottom); only in a table without merged cells; whole rows and columns are deleteTableRow / deleteTableColumn',
  setTableProperties:
    '{ op: "setTableProperties", target, align?: "left"|"center"|"right", rightToLeft?: boolean, cellMargins?: { top?, right?, bottom?, left?: twips(≥0)|"0.2cm" }, allowRowBreak?: boolean }  // Table Properties › Table: the table\'s alignment on the page, its first column at the right and Options › default cell margins (sides not given keep theirs; Word\'s default is 0.19cm left and right); Row › Allow row to break across pages for every row. Column widths and AutoFit are setTableLayout, one row\'s height setTableRowHeight',
  setCoverPage: COVER_PAGE_SIGNATURE,
  setAltText: ALT_TEXT_SIGNATURE,
  arrangeObject: ARRANGE_SIGNATURE,
  deleteBookmark: DELETE_BOOKMARK_SIGNATURE,
}

/** the ops guide's recipes, after the setList one */
export const MORE_OP_RECIPES = [
  '- "Number blocks 4 to 6 as I. / A. / 1. with 5 and 6 under 4" → ops: [{"op":"defineList","target":{"blockIndexes":[4,5,6]},"levels":[{"format":"upperRoman"},{"format":"upperLetter"},{"format":"decimal"}]},{"op":"setListLevel","target":{"blockIndexes":[5,6]},"level":1}] — levels are 0-based (0 = top level); setListLevel alone changes the level of existing items',
  '- "Number the headings 1, 1.1, 1.1.1" → ops: [{"op":"defineList","headings":true,"levels":[{"format":"decimal","text":"%1"},{"format":"decimal","text":"%1.%2"},{"format":"decimal","text":"%1.%2.%3"}]}] — Heading 1-3 are numbered through their styles; never type numbers into the heading text',
  '- "Start this list at 5" → setNumberingValue {"mode":"restart","value":5} on its first item; "continue the numbering of the list above" → {"mode":"continue"}; a different number style, level text or indent for a level of an existing list → editListLevel (every list sharing that definition changes)',
  '- "A right tab with dot leaders at 15 cm" (contents lines, forms) → ops: [{"op":"setTabStops","target":{"blockIndexes":[8]},"set":[{"position":"15cm","alignment":"right","leader":"dot"}]}]',
  '- "Make the header row of the table 1 cm tall" → ops: [{"op":"setTableRowHeight","target":{"nodeType":"table","blockIndexes":[3]},"rows":{"from":0,"to":0},"height":"1cm"}]',
]
