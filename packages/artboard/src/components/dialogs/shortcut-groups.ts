// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// The Keyboard shortcuts list's rows (ShortcutsDialog.svelte), also read by command search
// for its shortcut-only commands (command-search.ts).
import { IS_MAC } from '@gladoffice/i18n'
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'

/** a group of the list: its heading and its rows, each [keys, name] (English sources) */
export type ShortcutGroupRows = { title: string; rows: [string, string][] }

/** "?" — the keyboard cheat sheet, drawn by the shared list (editors.md, Keyboard shortcuts button) */
const SHORTCUT_GROUPS: ShortcutGroupRows[] = [
  {
    title: 'Insert',
    rows: [
      ['T', 'Add text'],
      ['R', 'Add rectangle'],
      ['C', 'Add circle'],
      ['L', 'Add line'],
    ],
  },
  {
    title: 'Edit',
    rows: [
      ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
      ['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / cut / paste'],
      ['Ctrl+D', 'Duplicate'],
      ['Alt + drag', 'Duplicate while moving'],
      ['Ctrl+Alt+C / Ctrl+Alt+V', 'Copy style / paste style'],
      ['Del', 'Delete'],
      ['Ctrl+A', 'Select all'],
      ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup'],
      ['Double-click', 'Edit text, crop image, fill photo frame'],
      ['Esc', 'Deselect / finish editing'],
      ['V', 'Select tool (put the pen down)'],
    ],
  },
  {
    title: 'Arrange',
    rows: [
      ['← ↑ → ↓', 'Nudge 1px'],
      ['Shift + arrows', 'Nudge 10px'],
      ['Shift + drag', 'Move along one axis'],
      ['Ctrl + drag', 'Move without snapping'],
      ['Ctrl+] / Ctrl+[', 'Bring forward / send backward'],
      ['Ctrl+Shift+] / Ctrl+Shift+[', 'Bring to front / send to back'],
    ],
  },
  {
    title: 'View',
    rows: [
      ['Ctrl + scroll / pinch', 'Zoom'],
      ['Space + drag / two fingers', 'Pan'],
      ['Ctrl+= / Ctrl+-', 'Zoom in / out'],
      ['Ctrl+0', 'Fit width & height'],
      ['Ctrl+Alt+0', 'Fit width'],
      ['Ctrl+Alt+1', 'Reset zoom to 100%'],
      ['Ctrl+Alt+P', 'Present'],
      // command search (docs/spec/command-search.md, Keys): Ctrl/⌘K, and Alt+Q (⌃⌘U on macOS)
      [`Ctrl+K / ${COMMAND_SEARCH_KEYS}`, 'Search commands'],
      ['?', 'This list'],
    ],
  },
]

/** a deck adds its keys, as PowerPoint has them on this system (docs/spec/editors.md):
 *  the show, and on Windows and Linux Ctrl+Enter for the next placeholder */
const PRESENT: ShortcutGroupRows = {
  title: 'Present',
  rows: IS_MAC
    ? [
        ['F5 / Ctrl+Shift+Enter', 'From beginning'],
        ['Shift+F5 / Ctrl+Enter', 'From current slide'],
      ]
    : [
        ['F5', 'From beginning'],
        ['Shift+F5', 'From current slide'],
      ],
}
/** a website adds auto layout's keys (docs/spec/editors.md, Auto layout and breakpoints) */
const AUTO_LAYOUT: ShortcutGroupRows = {
  title: 'Auto layout',
  rows: [
    ['Shift+A', 'Add auto layout'],
    ['← ↑ → ↓', 'Move earlier or later in auto layout'],
  ],
}
/** the rows of the list for a document of `kind` (`resolveKind`): a deck and a website add theirs */
export function shortcutGroups(kind: string): ShortcutGroupRows[] {
  return kind !== 'deck'
    ? kind === 'site'
      ? [...SHORTCUT_GROUPS, AUTO_LAYOUT]
      : SHORTCUT_GROUPS
    : [
        ...SHORTCUT_GROUPS.map((g) =>
          g.title === 'Edit' && !IS_MAC
            ? { ...g, rows: [...g.rows, ['Ctrl+Enter', 'Next placeholder'] as [string, string]] }
            : g,
        ),
        PRESENT,
      ]
}
