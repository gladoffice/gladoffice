// SPDX-License-Identifier: Apache-2.0
// Code & Text's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): a
// choice of the keys CodeMirror's keymaps bind in CodeEditor.svelte, each checked by
// tests/shortcut-rows.test.ts against the editor, plus the shell's. Loaded with the list or
// the command search only.
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
import type { KeyTableRow } from '@gladoffice/ui/shortcut-table'
import type { CodeKey, CodeStrings } from './strings'

export const CODE_SHORTCUT_ROWS: readonly KeyTableRow<CodeKey>[] = [
  { id: 'print', label: 'print', keys: ['⌘P'] },
  { id: 'find', label: 'find', keys: ['⌘F'] },
  { id: 'findNext', label: 'scFindNext', keys: ['⌘G', 'F3'] },
  { id: 'findPrevious', label: 'scFindPrevious', keys: ['⇧⌘G', '⇧F3'] },
  { id: 'selectNext', label: 'scSelectNext', keys: ['⌘D'] },
  { id: 'selectMatches', label: 'scSelectMatches', keys: ['⇧⌘L'] },
  { id: 'gotoLine', label: 'goToLine', keys: ['⌥⌘G'] },
  { id: 'undo', label: 'scUndo', keys: ['⌘Z'] },
  // CodeMirror's historyKeymap: Ctrl+Y off a Mac, ⇧⌘Z on one
  { id: 'redo', label: 'scRedo', keys: ['⌘Y'], mac: ['⇧⌘Z'] },
  { id: 'selectAll', label: 'scSelectAll', keys: ['⌘A'] },
  { id: 'selectLine', label: 'scSelectLine', keys: ['⌥L'], mac: ['⌃L'] },
  { id: 'moveLine', label: 'scMoveLine', keys: ['⌥↑', '⌥↓'] },
  { id: 'copyLine', label: 'scCopyLine', keys: ['⌥⇧↑', '⌥⇧↓'] },
  { id: 'deleteLine', label: 'scDeleteLine', keys: ['⇧⌘K'] },
  { id: 'addCursor', label: 'scAddCursor', keys: ['⌥⌘↑', '⌥⌘↓'] },
  { id: 'indent', label: 'scIndent', keys: ['Tab', '⇧Tab', '⌘]', '⌘['] },
  { id: 'comment', label: 'scComment', keys: ['⌘/'] },
  { id: 'bracket', label: 'scBracket', keys: ['⇧⌘\\'] },
  // docs/spec/accessibility.md, No trap
  { id: 'tabFocus', label: 'scTabFocus', keys: ['⌃M'], mac: ['⌥⇧M'] },
  // docs/spec/command-search.md, Keys
  { id: 'searchCommands', label: 'searchCommands', keys: [COMMAND_SEARCH_KEYS] },
  // F6: the shell's, between the top bar and the editor (docs/spec/accessibility.md, No trap)
  { id: 'regions', label: 'regions', keys: REGION_KEYS },
  { id: 'statusBar', label: 'statusBar', keys: STATUS_BAR_KEYS },
]

/** the English of the rows' own keys (strings.ts keeps them out of Code's first open) */
export const ROW_ENGLISH = {
  scFindNext: 'Find next',
  scFindPrevious: 'Find previous',
  scSelectNext: 'Select the next match',
  scSelectMatches: 'Select every match',
  scUndo: 'Undo',
  scRedo: 'Redo',
  scSelectAll: 'Select all',
  scSelectLine: 'Select the line',
  scMoveLine: 'Move the line up or down',
  scCopyLine: 'Copy the line up or down',
  scDeleteLine: 'Delete the line',
  scAddCursor: 'Add a cursor above or below',
  scIndent: 'Indent or outdent',
  scComment: 'Comment or uncomment',
  scBracket: 'Go to the matching bracket',
  scTabFocus: 'Let Tab move the focus instead of indenting',
  searchCommands: 'Search commands',
  regions: 'Move between the top bar and the editor',
}

/** a row's label in the dictionary's language; the English `en` has no row keys at run time */
export const rowLabel = (strings: CodeStrings, key: CodeKey): string =>
  strings[key] ?? (ROW_ENGLISH as Partial<CodeStrings>)[key] ?? key

/** rows a drawn control already shows (Find, the File menu's Print, quick access) */
export const SHOWN = new Set(['print', 'find', 'undo', 'redo', 'searchCommands'])
