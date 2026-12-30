// SPDX-License-Identifier: Apache-2.0
// The Sheets Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): only
// keys Sheets really binds, each checked by tests/shortcut-rows.test.ts against the code
// that binds it. Keys are in Mac notation; the list shows them in the system's own names
// (`platformShortcuts`). ⌃ where macOS keeps ⌘ for itself (⌘H hides the app, ⌘` cycles its
// windows) and Sheets also takes Control, as Excel for Mac does. Loaded with the list, never
// in the first open.
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS } from '@gladoffice/ui/region-keys'
import type { SheetsKey } from '../i18n'
import type { en } from './locales/en'

export type ShortcutLabel = keyof typeof en
type Group =
  | 'scGroupFile'
  | 'scGroupEdit'
  | 'scGroupEntry'
  | 'scGroupMove'
  | 'scGroupFormat'
  | 'scGroupNumber'
  | 'scGroupRows'
  | 'scGroupFormulas'
  | 'scGroupInsert'
  | 'scGroupView'

interface SheetsShortcutRow {
  id: string
  group: Group
  /** a name of the list's own dictionary (`sc…`) or one Sheets already translates */
  label: ShortcutLabel | SheetsKey
  keys: readonly string[]
}

export const GROUPS: readonly Group[] = [
  'scGroupFile',
  'scGroupEdit',
  'scGroupEntry',
  'scGroupMove',
  'scGroupFormat',
  'scGroupNumber',
  'scGroupRows',
  'scGroupFormulas',
  'scGroupInsert',
  'scGroupView',
]

const ARROWS = '← ↑ → ↓'

/**
 * The rows. `inApp`: a GladOffice app hosts Sheets, which gets Ctrl+Page Down/Up (a browser
 * keeps them for its tabs, so a tab switches sheets with Alt+Page Down/Up). `mac`: the keys
 * Excel for Mac adds.
 */
export function sheetsShortcutRows(inApp: boolean, mac: boolean): SheetsShortcutRow[] {
  const row = (
    group: Group,
    id: string,
    label: ShortcutLabel | SheetsKey,
    keys: readonly string[],
  ): SheetsShortcutRow => ({ id, group, label, keys })
  const onMac = (keys: readonly string[]): readonly string[] => (mac ? keys : [])
  return [
    row('scGroupFile', 'open', 'scOpen', ['⌘O']),
    row('scGroupFile', 'save', 'scSave', ['⌘S']),
    row('scGroupFile', 'save-as', 'scSaveAs', ['⇧⌘S']),
    row('scGroupFile', 'print', 'appPrintCheck', ['⌘P']),

    row('scGroupEdit', 'undo', 'appUndo', ['⌘Z']),
    row('scGroupEdit', 'redo', 'appRedo', ['⌘Y', '⇧⌘Z']),
    row('scGroupEdit', 'cut', 'scCut', ['⌘X']),
    row('scGroupEdit', 'copy', 'scCopy', ['⌘C']),
    row('scGroupEdit', 'paste', 'appPaste', ['⌘V']),
    row('scGroupEdit', 'paste-values', 'scPasteValues', ['⇧⌘V']),
    row('scGroupEdit', 'fill-down', 'appFillDown', ['⌘D']),
    row('scGroupEdit', 'fill-right', 'scFillRight', ['⌘R']),
    row('scGroupEdit', 'clear', 'appClearContents', ['Delete', 'Backspace']),
    row('scGroupEdit', 'repeat', 'scRepeat', ['F4']),
    row('scGroupEdit', 'find', 'appFind', ['⌘F']),
    row('scGroupEdit', 'replace', 'dlgFrReplace', ['⌃H']),
    row('scGroupEdit', 'go-to', 'appGoTo', ['⌘G', 'F5']),
    row('scGroupEdit', 'flash-fill', 'appFlashFill', ['⌘E']),
    // the quick-access group's Search commands (docs/spec/command-search.md, Keys)
    row('scGroupEdit', 'command-search', 'scCommandSearch', [COMMAND_SEARCH_KEYS]),
    // F6: the shell's, between the top bar and the editor (docs/spec/accessibility.md, No trap)
    row('scGroupEdit', 'regions', 'scRegions', REGION_KEYS),
    // from the grid (renderer/univer-menu-keys.ts)
    row('scGroupEdit', 'open-menu', 'scOpenMenu', ['⇧F10']),
    row('scGroupView', 'sheet-tabs', 'appSheetTabs', ['⇧F6']),

    row('scGroupEntry', 'edit-cell', 'scEditCell', ['F2']),
    row('scGroupEntry', 'confirm-down', 'scConfirmDown', ['Enter']),
    row('scGroupEntry', 'confirm-right', 'scConfirmRight', ['Tab']),
    row('scGroupEntry', 'cancel', 'scCancelEntry', ['Esc']),
    row('scGroupEntry', 'fill-selection', 'scFillSelection', ['⌘Enter']),
    row('scGroupEntry', 'line-break', 'scLineBreak', ['⌥Enter']),
    row('scGroupEntry', 'absolute', 'scAbsolute', ['F4']),

    row('scGroupMove', 'move', 'scMoveCell', [ARROWS]),
    row('scGroupMove', 'move-edge', 'scMoveEdge', [`⌘ + ${ARROWS}`]),
    row('scGroupMove', 'extend', 'scExtend', [`⇧ + ${ARROWS}`]),
    row('scGroupMove', 'extend-edge', 'scExtendEdge', [`⇧⌘ + ${ARROWS}`]),
    row('scGroupMove', 'row-start', 'scRowStart', ['Home']),
    row('scGroupMove', 'first-cell', 'scFirstCell', ['⌘Home']),
    row('scGroupMove', 'last-cell', 'scLastCell', ['⌘End']),
    row('scGroupMove', 'select-all', 'scSelectAll', ['⌘A']),
    row('scGroupMove', 'select-column', 'scSelectColumn', ['⌃Space']),
    row('scGroupMove', 'select-row', 'scSelectRow', ['⇧Space']),
    row('scGroupMove', 'screen', 'scScreen', ['PageDown', 'PageUp']),

    row('scGroupFormat', 'bold', 'appBold', ['⌘B']),
    row('scGroupFormat', 'italic', 'appItalic', ['⌘I']),
    row('scGroupFormat', 'underline', 'appUnderline', ['⌘U']),
    row('scGroupFormat', 'strike', 'appStrikethrough', ['⌘5', '⇧⌘X']),
    row('scGroupFormat', 'format-cells', 'appFormatCells', ['⌘1']),
    row('scGroupFormat', 'font-bigger', 'scFontBigger', ['⇧⌘.']),
    row('scGroupFormat', 'font-smaller', 'scFontSmaller', ['⇧⌘,']),
    row('scGroupFormat', 'outline-border', 'scOutlineBorder', ['⇧⌘7', ...onMac(['⌥⌘0'])]),
    row('scGroupFormat', 'no-border', 'scNoBorder', ['⇧⌘-', ...onMac(['⌥⌘-'])]),

    row('scGroupNumber', 'general', 'dlgFcNumGeneral', ['⌃⇧`']),
    row('scGroupNumber', 'number', 'dlgFcNumNumber', ['⇧⌘1']),
    row('scGroupNumber', 'time', 'dlgFcNumTime', ['⇧⌘2']),
    row('scGroupNumber', 'date', 'dlgFcNumDate', ['⇧⌘3']),
    row('scGroupNumber', 'currency', 'dlgFcNumCurrency', ['⇧⌘4']),
    row('scGroupNumber', 'percent', 'dlgFcNumPercent', ['⇧⌘5']),
    row('scGroupNumber', 'scientific', 'dlgFcNumScientific', ['⇧⌘6']),

    row('scGroupRows', 'hide-rows', 'scHideRows', ['⌘9']),
    row('scGroupRows', 'unhide-rows', 'scUnhideRows', ['⇧⌘9']),
    row('scGroupRows', 'hide-columns', 'scHideColumns', ['⌘0']),
    row('scGroupRows', 'unhide-columns', 'scUnhideColumns', ['⇧⌘0']),
    row('scGroupRows', 'insert-cells', 'scInsertCells', ['⇧⌘=']),
    row('scGroupRows', 'delete-cells', 'scDeleteCells', ['⌘-']),
    row('scGroupRows', 'group-rows', 'scGroupRowsRow', ['⌥⇧→']),
    row('scGroupRows', 'ungroup-rows', 'scUngroupRowsRow', ['⌥⇧←']),
    row('scGroupRows', 'filter', 'scFilter', ['⇧⌘L', ...onMac(['⇧⌘F'])]),

    row('scGroupFormulas', 'autosum', 'appAutoSum', ['⌥=', ...onMac(['⇧⌘T'])]),
    row('scGroupFormulas', 'insert-function', 'appInsertFunction', ['⇧F3']),
    row('scGroupFormulas', 'name-manager', 'appNameManager', ['⌘F3']),
    row('scGroupFormulas', 'show-formulas', 'appShowFormulas', ['⌃`']),
    row('scGroupFormulas', 'calculate-now', 'appCalculateNow', ['F9']),
    row('scGroupFormulas', 'calculate-sheet', 'appCalculateSheet', ['⇧F9']),
    row('scGroupFormulas', 'trace-precedents', 'appTracePrecedents', ['⌘[']),
    row('scGroupFormulas', 'trace-dependents', 'appTraceDependents', ['⌘]']),
    row('scGroupFormulas', 'formula-bar', 'scFormulaBar', ['⇧⌘U']),

    row('scGroupInsert', 'link', 'appInsertLinkTitle', ['⌘K']),
    row('scGroupInsert', 'note', 'scNote', ['⇧F2']),
    row('scGroupInsert', 'insert-date', 'scDate', ['⌘;']),
    row('scGroupInsert', 'insert-time', 'scTime', ['⇧⌘;']),
    row('scGroupInsert', 'sheet', 'scSheet', ['⇧F11']),

    row('scGroupView', 'zoom-in', 'appZoomIn', ['⌘=']),
    row('scGroupView', 'zoom-reset', 'appResetZoom', ['⌥⌘1']),
    row('scGroupView', 'next-sheet', 'scNextSheet', [
      ...(inApp ? ['⌘PageDown', '⌘PageUp'] : ['⌥PageDown', '⌥PageUp']),
      ...onMac(['⌥→', '⌥←']),
    ]),
  ]
}
