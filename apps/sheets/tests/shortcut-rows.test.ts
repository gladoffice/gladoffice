// SPDX-License-Identifier: Apache-2.0
/**
 * The Keyboard shortcuts list lists only keys Sheets really binds (docs/spec/editors.md,
 * Keyboard shortcuts button): every row has its evidence here, checked against the code
 * that binds the key: Sheets' own key tables, the shell's keys, or Univer's shortcut
 * registrations in the installed packages.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isCommandSearchKey } from '@gladoffice/ui/command-search/button'
import { isRegionKey } from '@gladoffice/ui/region-keys'
import { isClearSelectionHotkey } from '../src/renderer/clear-selection-keyboard'
import { resolveGlobalShortcut, type GlobalShortcutGuards } from '../src/renderer/global-shortcuts'
import { formatShortcutCommand } from '../src/renderer/excel-format-shortcuts'
import { GROUPS, sheetsShortcutRows } from '../src/chrome/shortcuts/rows'
import { en } from '../src/chrome/shortcuts/locales/en'
import { englishStrings } from '../src/renderer/i18n/strings'

const read = (path: string) => readFileSync(path, 'utf8')
/** an installed Univer package's ES build */
const univer = (name: string) =>
  read(resolve(__dirname, '../../../node_modules/@univerjs', name, 'lib/es/index.js'))
const excelShortcuts = read(resolve(__dirname, '../src/renderer/excel-shortcuts.ts'))
const shellKeys = read(resolve(__dirname, '../../web/src/shell-keys.ts'))
const menuKeys = read(resolve(__dirname, '../src/renderer/univer-menu-keys.ts'))

interface Chord {
  code: string
  mod?: boolean
  meta?: boolean
  shift?: boolean
  alt?: boolean
}
type Evidence =
  /** global-shortcuts.ts resolves the chord on the grid (`inApp` where only the app has it) */
  | { global: Chord; inApp?: boolean; mac?: boolean }
  /** excel-format-shortcuts.ts turns the chord into a format or border */
  | { format: Chord }
  /** the text of a binding in a Univer package or in excel-shortcuts.ts */
  | { univer: string; binding: string }
  | { excel: string }
  /** the shell's own key (apps/web/src/shell-keys.ts) */
  | { shell: string }
  /** the key that opens the grid's menu (univer-menu-keys.ts) */
  | { menu: string }
  | { clear: string }
  /** quick access's Search commands key (docs/spec/command-search.md, Keys) */
  | { search: Chord; mac: boolean }
  /** F6, the shell's key between the top bar and the editor (accessibility.md, No trap) */
  | { region: { key: string; ctrlKey?: boolean } }

const g = (code: string, mods: Omit<Chord, 'code'> = {}): Evidence => ({
  global: { code, ...mods },
})
const EVIDENCE: Record<string, Evidence[]> = {
  open: [{ shell: "key === 'o'" }],
  save: [{ shell: "key === 's'" }],
  'save-as': [{ shell: 'requestSave(tab, event.shiftKey)' }],
  print: [g('KeyP', { mod: true })],
  undo: [{ univer: 'ui', binding: 'binding: 90 | 4096' }],
  redo: [
    { univer: 'ui', binding: 'binding: 89 | 4096' },
    { excel: 'binding: KeyCode.Z | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT' },
  ],
  cut: [{ univer: 'ui', binding: 'binding: 88 | 4096' }],
  copy: [{ univer: 'ui', binding: 'binding: 67 | 4096' }],
  paste: [{ univer: 'ui', binding: 'binding: 86 | 4096' }],
  'paste-values': [g('KeyV', { mod: true, shift: true })],
  'fill-down': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.D | MetaKeys.CTRL_COMMAND' }],
  'fill-right': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.R | MetaKeys.CTRL_COMMAND' }],
  clear: [{ clear: 'Delete' }, { clear: 'Backspace' }],
  repeat: [{ univer: 'sheets-ui', binding: 'id: RepeatLastActionCommand.id' }],
  find: [{ univer: 'find-replace', binding: 'binding: KeyCode.F | MetaKeys.CTRL_COMMAND' }],
  replace: [
    { univer: 'find-replace', binding: 'binding: KeyCode.H | MetaKeys.CTRL_COMMAND' },
    // ⌃H on a Mac, where ⌘H hides the app
    { univer: 'find-replace', binding: 'mac: KeyCode.H | MetaKeys.MAC_CTRL' },
  ],
  'go-to': [g('KeyG', { mod: true }), g('F5')],
  'flash-fill': [g('KeyE', { mod: true })],
  regions: [{ region: { key: 'F6' } }, { region: { key: 'F6', ctrlKey: true } }],
  'open-menu': [{ menu: "key === 'F10' && event.shiftKey" }],
  'sheet-tabs': [{ region: { key: 'F6' } }],
  'command-search': [
    { search: { code: 'KeyQ', alt: true }, mac: false },
    { search: { code: 'KeyU', mod: true, meta: true }, mac: true },
  ],
  'edit-cell': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.F2' }],
  'confirm-down': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.ENTER,' }],
  'confirm-right': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.TAB,' }],
  cancel: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.ESC' }],
  'fill-selection': [
    { univer: 'sheets-ui', binding: 'binding: KeyCode.ENTER | MetaKeys.CTRL_COMMAND' },
  ],
  'line-break': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.ENTER | MetaKeys.ALT' }],
  absolute: [{ univer: 'sheets-formula-ui', binding: 'binding: KeyCode.F4' }],
  move: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.ARROW_DOWN,' }],
  'move-edge': [
    { univer: 'sheets-ui', binding: 'binding: KeyCode.ARROW_DOWN | MetaKeys.CTRL_COMMAND,' },
  ],
  extend: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.ARROW_DOWN | MetaKeys.SHIFT,' }],
  'extend-edge': [
    {
      univer: 'sheets-ui',
      binding: 'binding: KeyCode.ARROW_DOWN | MetaKeys.SHIFT | MetaKeys.CTRL_COMMAND',
    },
  ],
  'row-start': [{ excel: 'binding: KEY_HOME,' }],
  'first-cell': [{ excel: 'binding: KEY_HOME | MetaKeys.CTRL_COMMAND' }],
  'last-cell': [{ excel: 'binding: KEY_END | MetaKeys.CTRL_COMMAND' }],
  'select-all': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.A | MetaKeys.CTRL_COMMAND' }],
  'select-column': [
    { excel: 'binding: KeyCode.SPACE | MetaKeys.CTRL_COMMAND' },
    { excel: 'mac: KeyCode.SPACE | MetaKeys.MAC_CTRL' },
  ],
  'select-row': [{ excel: 'binding: KeyCode.SPACE | MetaKeys.SHIFT' }],
  screen: [g('PageDown'), g('PageUp')],
  bold: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.B | MetaKeys.CTRL_COMMAND' }],
  italic: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.I | MetaKeys.CTRL_COMMAND' }],
  underline: [{ univer: 'sheets-ui', binding: 'binding: KeyCode.U | MetaKeys.CTRL_COMMAND' }],
  strike: [
    g('Digit5', { mod: true }),
    { univer: 'sheets-ui', binding: 'binding: KeyCode.X | MetaKeys.SHIFT | MetaKeys.CTRL_COMMAND' },
  ],
  'format-cells': [g('Digit1', { mod: true })],
  'font-bigger': [g('Period', { mod: true, shift: true })],
  'font-smaller': [g('Comma', { mod: true, shift: true })],
  'outline-border': [
    { format: { code: 'Digit7', mod: true, shift: true } },
    { format: { code: 'Digit0', meta: true, alt: true } },
  ],
  'no-border': [
    { format: { code: 'Minus', mod: true, shift: true } },
    { format: { code: 'Minus', meta: true, alt: true } },
  ],
  general: [{ format: { code: 'Backquote', mod: true, shift: true } }],
  number: [{ format: { code: 'Digit1', mod: true, shift: true } }],
  time: [{ format: { code: 'Digit2', mod: true, shift: true } }],
  date: [{ format: { code: 'Digit3', mod: true, shift: true } }],
  currency: [{ format: { code: 'Digit4', mod: true, shift: true } }],
  percent: [{ format: { code: 'Digit5', mod: true, shift: true } }],
  scientific: [{ format: { code: 'Digit6', mod: true, shift: true } }],
  'hide-rows': [{ excel: 'binding: KeyCode.Digit9 | MetaKeys.CTRL_COMMAND,' }],
  'unhide-rows': [{ excel: 'binding: KeyCode.Digit9 | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT' }],
  'hide-columns': [{ excel: 'binding: KeyCode.Digit0 | MetaKeys.CTRL_COMMAND,' }],
  'unhide-columns': [{ excel: 'binding: KeyCode.Digit0 | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT' }],
  'insert-cells': [{ excel: 'binding: KeyCode.EQUAL | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT' }],
  'delete-cells': [{ excel: 'binding: KeyCode.MINUS | MetaKeys.CTRL_COMMAND,' }],
  'group-rows': [g('ArrowRight', { alt: true, shift: true })],
  'ungroup-rows': [g('ArrowLeft', { alt: true, shift: true })],
  filter: [
    {
      univer: 'sheets-filter-ui',
      binding: 'binding: KeyCode.L | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT',
    },
    { global: { code: 'KeyF', meta: true, shift: true }, mac: true },
  ],
  autosum: [
    g('Equal', { alt: true }),
    { global: { code: 'KeyT', meta: true, shift: true }, mac: true },
  ],
  'insert-function': [g('F3', { shift: true })],
  'name-manager': [g('F3', { mod: true })],
  'show-formulas': [g('Backquote', { mod: true })],
  'calculate-now': [g('F9')],
  'calculate-sheet': [g('F9', { shift: true })],
  'trace-precedents': [g('BracketLeft', { mod: true })],
  'trace-dependents': [g('BracketRight', { mod: true })],
  'formula-bar': [g('KeyU', { mod: true, shift: true })],
  link: [g('KeyK', { mod: true })],
  note: [g('F2', { shift: true })],
  'insert-date': [g('Semicolon', { mod: true })],
  'insert-time': [g('Semicolon', { mod: true, shift: true })],
  sheet: [g('F11', { shift: true })],
  'zoom-in': [{ univer: 'sheets-ui', binding: 'binding: KeyCode.EQUAL | MetaKeys.CTRL_COMMAND,' }],
  'zoom-reset': [g('Digit1', { mod: true, alt: true })],
  'next-sheet': [
    { global: { code: 'PageDown', alt: true }, inApp: false },
    { global: { code: 'PageUp', alt: true }, inApp: false },
    { excel: 'binding: KEY_PAGE_DOWN | MetaKeys.CTRL_COMMAND' },
    { excel: 'mac: KeyCode.ARROW_RIGHT | MetaKeys.ALT' },
  ],
}

const guards = (inApp: boolean, isMac: boolean): GlobalShortcutGuards => ({
  isMac,
  inApp,
  modalOpen: false,
  cellEditing: false,
  gridTarget: true,
  formulaBarTarget: false,
})
const keyEvent = ({ code, mod, meta, shift, alt }: Chord) => ({
  code,
  metaKey: !!meta,
  ctrlKey: !!mod,
  altKey: !!alt,
  shiftKey: !!shift,
  defaultPrevented: false,
})

function holds(evidence: Evidence): boolean {
  if ('global' in evidence)
    return (
      resolveGlobalShortcut(
        keyEvent(evidence.global),
        guards(evidence.inApp ?? false, evidence.mac ?? false),
      ) !== null
    )
  if ('format' in evidence) return formatShortcutCommand(keyEvent(evidence.format)) !== null
  if ('univer' in evidence) return univer(evidence.univer).includes(evidence.binding)
  if ('excel' in evidence) return excelShortcuts.includes(evidence.excel)
  if ('shell' in evidence) return shellKeys.includes(evidence.shell)
  if ('menu' in evidence) return menuKeys.includes(evidence.menu)
  if ('region' in evidence)
    return isRegionKey({ altKey: false, metaKey: false, ...evidence.region } as never)
  if ('search' in evidence)
    return isCommandSearchKey(
      { ...keyEvent(evidence.search), getModifierState: () => false } as never,
      evidence.mac,
    )
  return isClearSelectionHotkey({
    key: evidence.clear,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  })
}

describe('the Sheets keyboard shortcuts list', () => {
  it('every Sheets shortcut row is a key Sheets binds', () => {
    const rows = sheetsShortcutRows(false, true)
    expect(rows.length).toBeGreaterThan(60)
    // one evidence entry per row and no row without one
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length)
    expect(rows.map((row) => row.id).sort()).toEqual(Object.keys(EVIDENCE).sort())
    for (const [id, list] of Object.entries(EVIDENCE)) {
      expect(list.length, id).toBeGreaterThan(0)
      for (const evidence of list)
        expect(holds(evidence), `${id}: ${JSON.stringify(evidence)}`).toBe(true)
    }
    // every name is in the list's own dictionary or one Sheets already has; every group is
    // listed and has a title
    for (const row of rows) {
      expect(row.label in en || row.label in englishStrings, row.id).toBe(true)
      expect(GROUPS, row.id).toContain(row.group)
    }
    for (const group of GROUPS) expect(en[group], group).toBeTruthy()
  })

  it("the Sheets list shows the browser's or the app's sheet keys", () => {
    const keys = (inApp: boolean, mac: boolean) =>
      sheetsShortcutRows(inApp, mac).find((row) => row.id === 'next-sheet')!.keys
    expect(keys(false, false)).toEqual(['⌥PageDown', '⌥PageUp'])
    expect(keys(true, false)).toEqual(['⌘PageDown', '⌘PageUp'])
    expect(keys(false, true)).toEqual(['⌥PageDown', '⌥PageUp', '⌥→', '⌥←'])
    // the Mac-only keys are left out elsewhere
    const filter = (mac: boolean) =>
      sheetsShortcutRows(false, mac).find((row) => row.id === 'filter')!.keys
    expect(filter(false)).toEqual(['⇧⌘L'])
    expect(filter(true)).toEqual(['⇧⌘L', '⇧⌘F'])
  })
})
