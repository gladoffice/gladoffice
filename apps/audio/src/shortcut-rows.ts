// SPDX-License-Identifier: Apache-2.0
// The Audio editor's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button;
// docs/spec/audio.md, Keys): the keys AudioEditor.svelte's keydown handles, each checked by
// tests/shortcut-rows.test.ts against the editor, plus the shell's. Loaded with the list or
// the command search only.
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS } from '@gladoffice/ui/region-keys'
import type { KeyTableRow } from '@gladoffice/ui/shortcut-table'
import type { Key } from './i18n'

export const AUDIO_SHORTCUT_ROWS: readonly KeyTableRow<Key>[] = [
  { id: 'playPause', label: 'scPlayPause', keys: ['Space'] },
  { id: 'moveCursor', label: 'scMoveCursor', keys: ['←', '→'] },
  { id: 'trackEdges', label: 'scTrackEdges', keys: ['Home', 'End'] },
  { id: 'extend', label: 'scExtend', keys: ['⇧←', '⇧→', '⇧Home', '⇧End'] },
  { id: 'cursorOnly', label: 'scCursorOnly', keys: ['Esc'] },
  { id: 'selectAll', label: 'scSelectAll', keys: ['⌘A'] },
  { id: 'cut', label: 'cut', keys: ['⌘X'] },
  { id: 'copy', label: 'copy', keys: ['⌘C'] },
  { id: 'paste', label: 'paste', keys: ['⌘V'] },
  { id: 'delete', label: 'delete', keys: ['Delete', 'Backspace'] },
  { id: 'addLabel', label: 'addLabel', keys: ['⌘B'] },
  { id: 'undo', label: 'scUndo', keys: ['⌘Z'] },
  { id: 'redo', label: 'scRedo', keys: ['⌘Y', '⇧⌘Z'] },
  // docs/spec/command-search.md, Keys
  { id: 'searchCommands', label: 'searchCommands', keys: [COMMAND_SEARCH_KEYS] },
  // F6: the shell's, between the top bar and the editor (docs/spec/accessibility.md, No trap)
  { id: 'regions', label: 'regions', keys: REGION_KEYS },
]

/** rows a drawn control already shows (the Edit menu's rows, quick access) */
export const SHOWN = new Set([
  'cut',
  'copy',
  'paste',
  'delete',
  'addLabel',
  'undo',
  'redo',
  'searchCommands',
])
