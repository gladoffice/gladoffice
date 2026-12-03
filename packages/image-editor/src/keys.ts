// SPDX-License-Identifier: Apache-2.0
// The key table (docs/spec/image-editor.md, Keyboard): the editor's key handler and the
// Keyboard shortcuts list both read `keyTable`, so they cannot differ. Keys are written as
// 'Mod+Shift+D': Mod is Ctrl (⌘ on macOS), then Alt, Shift and the key (a letter, a digit,
// a symbol or a key name such as Backspace or ArrowLeft).
import { platformShortcuts, type Lang } from '@gladoffice/i18n'
import type { Key } from './i18n'
import type { CommandDef, ModeDef } from './tools/context'
import type { RailGroup } from './tools/registry'

export type Section =
  'tools' | 'colors' | 'selection' | 'layers' | 'image' | 'view' | 'history' | 'file'

/** the sections of the shortcuts list, in order, with their headings */
export const SECTIONS: readonly { id: Section; name: Key }[] = [
  { id: 'tools', name: 'shortcutTools' },
  { id: 'colors', name: 'shortcutColors' },
  { id: 'selection', name: 'shortcutSelection' },
  { id: 'layers', name: 'layers' },
  { id: 'image', name: 'imageMenu' },
  { id: 'view', name: 'shortcutView' },
  { id: 'history', name: 'history' },
  { id: 'file', name: 'shortcutFile' },
]

export interface KeyRow {
  /** the action: the editor's own id, `tool:<group>`, `toolNext`, `command:<id>` or `mode:<id>` */
  id: string
  section: Section
  /** the keys that do it */
  keys: readonly string[]
  /** what it does: a dictionary key, or several (the tools of a group) */
  label: Key | readonly Key[]
  /** what the list shows instead of `keys`, where they are many */
  show?: readonly string[]
  /** what the list shows in words instead of `keys` (a dictionary key) */
  showText?: Key
  /** handled elsewhere (the shared File menu, the clipboard events): listed, not acted on */
  passive?: boolean
}

/**
 * whether the row changes the document (a layer's opacity under Move, a fill, a selection, a
 * step), so it waits while the editor is busy; only choosing a tool, the brush's size and
 * hardness, the colours and the view leave it as it is
 */
export const changesDocument = (row: KeyRow) =>
  row.section !== 'view' && !/^(tool:|toolNext$|brushSize$|hardness$|swapColors$|resetColors$)/.test(row.id)

const ARROWS = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']

/** the editor's own keys, after the tools' letters */
const OWN: readonly KeyRow[] = [
  { id: 'brushSize', section: 'tools', keys: ['[', ']'], label: 'brushSize' },
  { id: 'hardness', section: 'tools', keys: ['Shift+[', 'Shift+]'], label: 'hardness' },
  {
    id: 'amount',
    section: 'tools',
    keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    label: 'opacity',
    show: ['1 … 9', '0'],
  },
  { id: 'commit', section: 'tools', keys: ['Enter'], label: 'commit' },
  { id: 'cancel', section: 'tools', keys: ['Escape'], label: 'cancel' },
  { id: 'swapColors', section: 'colors', keys: ['X'], label: 'swapColors' },
  { id: 'resetColors', section: 'colors', keys: ['D'], label: 'resetColors' },
  { id: 'fillForeground', section: 'colors', keys: ['Alt+Backspace'], label: 'fillForeground' },
  { id: 'fillBackground', section: 'colors', keys: ['Mod+Backspace'], label: 'fillBackground' },
  { id: 'selectAll', section: 'selection', keys: ['Mod+A'], label: 'selectAll' },
  { id: 'deselect', section: 'selection', keys: ['Mod+D'], label: 'deselect' },
  { id: 'reselect', section: 'selection', keys: ['Mod+Shift+D'], label: 'reselect' },
  { id: 'invert', section: 'selection', keys: ['Mod+Shift+I'], label: 'invert' },
  {
    id: 'deleteSelected',
    section: 'selection',
    keys: ['Delete', 'Backspace'],
    label: 'deleteSelected',
  },
  { id: 'nudge', section: 'selection', keys: ARROWS, label: 'nudge', show: ['← ↑ → ↓'] },
  {
    id: 'nudgeMore',
    section: 'selection',
    keys: ARROWS.map((k) => `Shift+${k}`),
    label: 'nudgeMore',
    show: ['Shift+← ↑ → ↓'],
  },
  {
    id: 'freeTransform',
    section: 'layers',
    keys: ['Mod+T', 'Mod+Alt+Shift+T'],
    label: 'freeTransform',
  },
  { id: 'layerViaCopy', section: 'layers', keys: ['Mod+J'], label: 'layerViaCopy' },
  { id: 'mergeDown', section: 'layers', keys: ['Mod+E'], label: 'mergeDown' },
  {
    id: 'newLayer',
    section: 'layers',
    keys: ['Mod+Shift+N', 'Mod+Alt+Shift+N'],
    label: 'newLayer',
  },
  // the browser's cut, copy and paste events do them (src/clipboard.ts): listed, the keys left to the browser
  { id: 'cut', section: 'layers', keys: ['Mod+X'], label: 'cut', passive: true },
  { id: 'copy', section: 'layers', keys: ['Mod+C'], label: 'copy', passive: true },
  { id: 'paste', section: 'layers', keys: ['Mod+V'], label: 'paste', passive: true },
  { id: 'pasteInPlace', section: 'layers', keys: ['Mod+Shift+V'], label: 'pasteInPlace', passive: true },
  { id: 'repeatFilter', section: 'image', keys: ['Mod+Alt+F'], label: 'repeatFilter' },
  // the shared zoom keys (editor/ZoomBar.svelte) run these by key code too; Fit width only there
  { id: 'fit', section: 'view', keys: ['Mod+0'], label: 'fitPage' },
  { id: 'fitWidth', section: 'view', keys: ['Mod+Alt+0'], label: 'fitWidth', passive: true },
  { id: 'actualSize', section: 'view', keys: ['Mod+1', 'Mod+Alt+1'], label: 'actualSize' },
  { id: 'zoomIn', section: 'view', keys: ['Mod+=', 'Mod++', '+', '='], label: 'zoomIn' },
  { id: 'zoomOut', section: 'view', keys: ['Mod+-', '-'], label: 'zoomOut' },
  { id: 'holdHand', section: 'view', keys: ['Space'], label: 'holdHand' },
  { id: 'holdZoom', section: 'view', keys: ['Mod+Space'], label: 'holdZoom' },
  { id: 'shortcuts', section: 'view', keys: ['?'], label: 'shortcuts' },
  { id: 'undo', section: 'history', keys: ['Mod+Z'], label: 'undo' },
  { id: 'redo', section: 'history', keys: ['Mod+Y', 'Mod+Shift+Z'], label: 'redo' },
  { id: 'stepBackward', section: 'history', keys: ['Mod+Alt+Z'], label: 'stepBackward' },
  { id: 'save', section: 'file', keys: ['Mod+S'], label: 'save', passive: true },
  { id: 'saveAs', section: 'file', keys: ['Mod+Shift+S'], label: 'saveAs', passive: true },
]

const SECTION_OF: Record<CommandDef['menu'], Section> = {
  select: 'selection',
  image: 'image',
  filter: 'image',
  layer: 'layers',
}

/**
 * The whole table for the tools, commands and modes the editor has: a row a shown group (its
 * letter), Shift+letter for the next tool of a group, the editor's own keys, every command's
 * shortcut and every tool mode's (Move → Warp).
 */
export function keyTable(
  rail: readonly RailGroup[],
  commands: readonly CommandDef[],
  modes: readonly ModeDef[] = [],
): KeyRow[] {
  const letters = rail.map((g) => g.group.letter)
  return [
    ...rail.map((g): KeyRow => ({
      id: `tool:${g.group.id}`,
      section: 'tools',
      keys: [g.group.letter],
      label: g.tools.map((tool) => tool.name),
    })),
    {
      id: 'toolNext',
      section: 'tools',
      keys: letters.map((l) => `Shift+${l}`),
      label: 'toolNext',
      showText: 'toolNextKeys',
    },
    ...OWN,
    ...commands
      .filter((c) => c.shortcut?.length)
      .map((c): KeyRow => ({
        id: `command:${c.id}`,
        section: SECTION_OF[c.menu],
        keys: c.shortcut!,
        label: c.name,
      })),
    ...modes
      .filter((m) => m.shortcut?.length)
      .map((m): KeyRow => ({
        id: `mode:${m.id}`,
        section: 'layers',
        keys: m.shortcut!,
        label: m.name,
      })),
  ]
}

interface Combo {
  mod: boolean
  alt: boolean
  shift: boolean
  key: string
}

function parse(combo: string): Combo {
  // the last part is the key, which may itself be '+'
  const plus = combo.endsWith('+')
  const parts = (plus ? combo.slice(0, -1) : combo).split('+').filter(Boolean)
  const key = plus ? '+' : parts.pop()!
  return {
    mod: parts.includes('Mod'),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
    key,
  }
}

/** the key of an event as the table writes it: a letter or digit by its place on the keyboard where the layout has none */
export function eventKey(e: KeyboardEvent): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase()
  const letter = /^Key([A-Z])$/.exec(e.code)
  if (letter) return letter[1]!
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)
  if (digit) return digit[1]!
  if (e.code === 'BracketLeft') return '['
  if (e.code === 'BracketRight') return ']'
  if (e.key === ' ') return 'Space'
  return e.key
}

/** whether the event is the combo; symbols typed with Shift ('?', '+') ignore Shift */
function matches(combo: string, e: KeyboardEvent): boolean {
  const c = parse(combo)
  if (eventKey(e) !== c.key) return false
  if (c.mod !== (e.ctrlKey || e.metaKey) || c.alt !== e.altKey) return false
  return c.key === '?' || c.key === '+' || c.shift === e.shiftKey
}

/** the row a key event does, if any */
export function findRow(rows: readonly KeyRow[], e: KeyboardEvent): KeyRow | undefined {
  return rows.find((row) => row.keys.some((combo) => matches(combo, e)))
}

const NAMES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowUp: '↑',
  ArrowRight: '→',
  ArrowDown: '↓',
}

/**
 * a combo as the system writes it, through the shared formatter (quality.md, Shortcut
 * display): ⇧⌘D on macOS (Option is ⌥), Ctrl+Shift+D elsewhere, in `lang`'s key names
 */
export function formatCombo(combo: string, mac: boolean, lang: Lang = 'en'): string {
  const c = parse(combo)
  const glyphs = `${c.alt ? '⌥' : ''}${c.shift ? '⇧' : ''}${c.mod ? '⌘' : ''}`
  return platformShortcuts(glyphs + (NAMES[c.key] ?? c.key), lang, mac)
}

/** what the shortcuts list shows for a row */
export function shownKeys(row: KeyRow, mac: boolean, lang?: Lang): string[] {
  return (row.show ?? row.keys).map((combo) => formatCombo(combo, mac, lang))
}
