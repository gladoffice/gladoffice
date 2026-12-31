// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts
// button), each row checked against the editor by tests/shortcut-rows.test.ts. Loaded with the
// list or the command search only.
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
import type { KeyTableRow } from '@gladoffice/ui/shortcut-table'
import type { Key } from './i18n'

export const SUBTITLE_SHORTCUT_ROWS: readonly KeyTableRow<Key>[] = [
  { id: 'move', label: 'scMove', keys: ['↑', '↓'] },
  { id: 'page', label: 'scPage', keys: ['PageUp', 'PageDown'] },
  { id: 'ends', label: 'scEnds', keys: ['Home', 'End'] },
  { id: 'extend', label: 'scExtend', keys: ['⇧↑', '⇧↓'] },
  { id: 'selectAll', label: 'selectAll', keys: ['⌘A'] },
  { id: 'editText', label: 'scEditText', keys: ['Enter'] },
  { id: 'nextCue', label: 'scNextCue', keys: ['⌘Enter'] },
  { id: 'backToList', label: 'scBackToList', keys: ['Esc'] },
  { id: 'addCue', label: 'addCue', keys: ['Insert'] },
  { id: 'deleteCues', label: 'deleteCues', keys: ['Delete', 'Backspace'] },
  { id: 'findReplace', label: 'findReplace', keys: ['⌘F'] },
  { id: 'playPause', label: 'scPlayPause', keys: ['Space'] },
  { id: 'startHere', label: 'startHere', keys: ['['] },
  { id: 'endHere', label: 'endHere', keys: [']'] },
  { id: 'undo', label: 'scUndo', keys: ['⌘Z'] },
  { id: 'redo', label: 'scRedo', keys: ['⌘Y', '⇧⌘Z'] },
  // docs/spec/command-search.md, Keys
  { id: 'searchCommands', label: 'searchCommands', keys: [COMMAND_SEARCH_KEYS] },
  // F6: the shell's, between the top bar and the editor (docs/spec/accessibility.md, No trap)
  { id: 'regions', label: 'regions', keys: REGION_KEYS },
  { id: 'statusBar', label: 'statusBar', keys: STATUS_BAR_KEYS },
]

/** rows a drawn control already shows (the Edit menu's rows, quick access) */
export const SHOWN = new Set([
  'selectAll',
  'addCue',
  'deleteCues',
  'findReplace',
  'undo',
  'redo',
  'searchCommands',
])
