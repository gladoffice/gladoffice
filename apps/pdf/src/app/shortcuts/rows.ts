// SPDX-License-Identifier: Apache-2.0
// The PDF Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): only keys
// the PDF editor really handles, each checked by tests/app/shortcut-rows.test.ts against its
// key handlers. Keys are in Mac notation; the list shows them in the system's own names
// (`platformShortcuts`). Loaded with the list, never in the first open.
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button';
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys';
import type { en } from './locales/en';

export type ShortcutLabel = keyof typeof en;
type Group =
  'scGroupFile' | 'scGroupView' | 'scGroupMove' | 'scGroupEdit' | 'scGroupTools' | 'scGroupText';

export interface PdfShortcutRow {
  id: string;
  group: Group;
  /** a name of the list's own dictionary (`sc…`), or a key of the editor's own (`ribbon.…`) */
  label: ShortcutLabel | `${string}.${string}`;
  keys: readonly string[];
}

export const GROUPS: readonly Group[] = [
  'scGroupFile',
  'scGroupView',
  'scGroupMove',
  'scGroupEdit',
  'scGroupTools',
  'scGroupText',
];

export const PDF_SHORTCUT_ROWS: readonly PdfShortcutRow[] = [
  { id: 'open', group: 'scGroupFile', label: 'scOpen', keys: ['⌘O'] },
  { id: 'save', group: 'scGroupFile', label: 'scSave', keys: ['⌘S'] },
  { id: 'save-as', group: 'scGroupFile', label: 'scSaveAs', keys: ['⇧⌘S'] },
  { id: 'print', group: 'scGroupFile', label: 'dialogs.print.title', keys: ['⌘P'] },

  { id: 'zoom-in', group: 'scGroupView', label: 'ribbon.home.zoomIn', keys: ['⌘='] },
  { id: 'zoom-out', group: 'scGroupView', label: 'ribbon.home.zoomOut', keys: ['⌘-'] },
  { id: 'fit-page', group: 'scGroupView', label: 'status.fitWidthHeight', keys: ['⌘0'] },
  { id: 'fit-width', group: 'scGroupView', label: 'status.fitWidth', keys: ['⌥⌘0'] },
  { id: 'actual-size', group: 'scGroupView', label: 'ribbon.home.actualSize', keys: ['⌥⌘1'] },
  { id: 'find', group: 'scGroupView', label: 'scFind', keys: ['⌘F'] },

  { id: 'page', group: 'scGroupMove', label: 'scPage', keys: ['←', '→'] },
  {
    id: 'screen',
    group: 'scGroupMove',
    label: 'scScreen',
    keys: ['PageDown', 'PageUp', 'Space', '⇧Space'],
  },
  { id: 'edge', group: 'scGroupMove', label: 'scEdge', keys: ['Home', 'End'] },

  { id: 'undo', group: 'scGroupEdit', label: 'scUndo', keys: ['⌘Z'] },
  { id: 'redo', group: 'scGroupEdit', label: 'scRedo', keys: ['⌘Y', '⇧⌘Z'] },
  { id: 'copy', group: 'scGroupEdit', label: 'scCopy', keys: ['⌘C'] },
  { id: 'delete', group: 'scGroupEdit', label: 'scDelete', keys: ['Delete', 'Backspace'] },

  { id: 'hand', group: 'scGroupTools', label: 'ribbon.home.hand', keys: ['H'] },
  { id: 'select', group: 'scGroupTools', label: 'ribbon.home.select', keys: ['V'] },
  { id: 'escape', group: 'scGroupTools', label: 'scEscape', keys: ['Esc'] },
  // Alt+Q, ⌃⌘U on macOS (docs/spec/command-search.md, Keys)
  {
    id: 'search-commands',
    group: 'scGroupTools',
    label: 'scSearchCommands',
    keys: [COMMAND_SEARCH_KEYS],
  },
  // F6: the shell's, between the top bar and the editor (docs/spec/accessibility.md, No trap)
  { id: 'regions', group: 'scGroupTools', label: 'scRegions', keys: REGION_KEYS },
  { id: 'status-bar', group: 'scGroupTools', label: 'status.bar', keys: STATUS_BAR_KEYS },

  { id: 'duplicate', group: 'scGroupText', label: 'scDuplicate', keys: ['⌘D'] },
  { id: 'select-all', group: 'scGroupText', label: 'scSelectAll', keys: ['⌘A'] },
  // ⌃M: macOS keeps ⌘M for Minimize; the editor takes Control too
  { id: 'merge', group: 'scGroupText', label: 'scMerge', keys: ['⌃M'] },
  { id: 'delete-text', group: 'scGroupText', label: 'scDeleteText', keys: ['Delete'] },
  { id: 'leave', group: 'scGroupText', label: 'scLeave', keys: ['Esc'] },
];
