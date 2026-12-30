// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// The Keyboard shortcuts list's rows (ShortcutsDialog.svelte), also read by command search
// for its shortcut-only commands (command-search.ts).
import { IS_MAC } from '@gladoffice/i18n'
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'

/** a group of the list: its heading and its rows, each [keys, name] (English sources) */
type ShortcutGroupRows = { title: string; rows: [string, string][] }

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
      ['⌘Z / ⇧⌘Z', 'Undo / redo'],
      ['⌘C / ⌘X / ⌘V', 'Copy / cut / paste'],
      ['⌘D', 'Duplicate'],
      ['⌘-drag / ⌥-drag', 'Duplicate while moving'],
      ['⌥⌘C / ⌥⌘V', 'Copy style / paste style'],
      ['Del', 'Delete'],
      ['⌘A', 'Select all'],
      ['⌘G / ⇧⌘G', 'Group / ungroup'],
      ['Enter / F2 / double-click', 'Edit text, type in a shape, crop image, fill photo frame'],
      ['Esc', 'Deselect / finish editing'],
      ['V', 'Select tool (put the pen down)'],
    ],
  },
  {
    title: 'Arrange',
    rows: [
      ['← ↑ → ↓', 'Nudge 1px'],
      ['⇧-arrows', 'Nudge 10px'],
      ['⇧-drag', 'Move along one axis'],
      ['⇧-drag a corner', 'Keep or free the proportions'],
      ['⌘-drag a handle', 'Resize from the centre'],
      ['⇧-rotate', 'Rotate in 15° steps'],
      ['Tab / ⇧Tab', 'Select the next / previous object'],
      ['⌘] / ⌘[', 'Bring forward / send backward'],
      ['⇧⌘] / ⇧⌘[', 'Bring to front / send to back'],
    ],
  },
  {
    title: 'Text',
    rows: [
      ['Tab / ⇧Tab', 'List level down / up'],
      ['⌘] / ⌘[', 'Font size up / down 1 pt'],
      ['⇧⌘> / ⇧⌘<', 'Grow / shrink font'],
    ],
  },
  {
    title: 'View',
    rows: [
      ['⌘-scroll / pinch', 'Zoom'],
      ['Space + drag / two fingers', 'Pan'],
      ['⌘= / ⌘-', 'Zoom in / out'],
      ['⌘0', 'Fit width & height'],
      ['⌥⌘0', 'Fit width'],
      ['⌥⌘1', 'Reset zoom to 100%'],
      ['PgDn / PgUp', 'Next / previous page'],
      ['Scroll at a fit', 'Next / previous page'],
      ['⌥⌘P', 'Present'],
      // command search (docs/spec/command-search.md, Keys): Ctrl/⌘K, and Alt+Q (⌃⌘U on macOS)
      [`⌘K / ${COMMAND_SEARCH_KEYS}`, 'Search commands'],
      // F6, the shell's (docs/spec/accessibility.md, No trap)
      [REGION_KEYS.join(' / '), 'Move between the top bar and the editor'],
      [STATUS_BAR_KEYS[0], 'Status bar'],
      ['?', 'This list'],
    ],
  },
]

/** a deck adds its keys, as PowerPoint has them on this system (docs/spec/editors.md):
 *  the show, and on Windows and Linux Ctrl+Enter for the next placeholder */
const PRESENT: ShortcutGroupRows = {
  title: 'Present',
  rows: [
    [IS_MAC ? 'F5 / ⇧⌘↩' : 'F5', 'From beginning'],
    [IS_MAC ? '⇧F5 / ⌘↩' : '⇧F5', 'From current slide'],
    ['⌥F5', 'Presenter view'],
  ],
}
const IN_THE_SHOW: ShortcutGroupRows = {
  title: 'In the show',
  rows: [
    ['Click / N / → / Space', 'Next'],
    ['P / ← / Backspace', 'Previous'],
    ['S / +', 'Pause or resume'],
    ['H', 'Show the next hidden slide'],
    ['B / W', 'Black / white screen'],
  ],
}
/** a website adds auto layout's keys (docs/spec/editors.md, Auto layout and breakpoints) */
const AUTO_LAYOUT: ShortcutGroupRows = {
  title: 'Auto layout',
  rows: [
    ['⇧A', 'Add auto layout'],
    ['← ↑ → ↓', 'Move earlier or later in auto layout'],
  ],
}
/** a website's or an app's View group adds Fit viewport after Fit width
 *  (design-editing.md, Status bar zoom group) */
const withFitViewport = (groups: ShortcutGroupRows[]): ShortcutGroupRows[] =>
  groups.map((g) =>
    g.title === 'View'
      ? {
          ...g,
          rows: g.rows.flatMap((r): [string, string][] =>
            r[1] === 'Fit width' ? [r, ['⌥⌘2', 'Fit viewport']] : [r],
          ),
        }
      : g,
  )
/** the rows of the list for a document of `kind` (`resolveKind`) */
export function shortcutGroups(kind: string): ShortcutGroupRows[] {
  const groups = SHORTCUT_GROUPS.map((group) => {
    if (group.title !== 'Edit') return group
    const rows: ShortcutGroupRows['rows'] = [
      ...group.rows,
      ['⌘M', kind === 'deck' ? 'New slide' : kind === 'video' ? 'Add scene' : 'Add page'],
    ]
    if (kind === 'deck' && !IS_MAC) rows.push(['⌘↩', 'Next placeholder'])
    return { ...group, rows }
  })
  if (kind === 'deck') return [...groups, PRESENT, IN_THE_SHOW]
  if (kind === 'site') return [...withFitViewport(groups), AUTO_LAYOUT, IN_THE_SHOW]
  if (kind === 'app') return [...withFitViewport(groups), IN_THE_SHOW]
  return [...groups, IN_THE_SHOW]
}
