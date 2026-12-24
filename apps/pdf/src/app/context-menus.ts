// SPDX-License-Identifier: Apache-2.0
// The rows of the page thumbnail menu and the picture menu, read by their ActionMenus and by
// command search (docs/spec/command-search.md, Known gaps closed 2026-12-07), so the search
// lists what the menus draw.
import { documentAllows, documentStore } from '@/app/stores/documentStore';
import { linkHost } from '@/app/editor/link-host';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';

export interface ContextMenuRow<C extends string = string> {
  command: C;
  /** a translation key */
  label: string;
  /** drawn only when this holds */
  when?: () => boolean;
  disabled?: () => boolean;
  /** acts at once with nothing to confirm: command search offers no Run */
  destructive?: true;
}

const locked = () => !documentAllows('assemble');

export const PAGES_MENU = [
  { command: 'pages-menu.rotateRight', label: 'layout.menu.rotateRight', disabled: locked },
  { command: 'pages-menu.rotateLeft', label: 'layout.menu.rotateLeft', disabled: locked },
  { command: 'pages-menu.rotate180', label: 'layout.menu.rotate180', disabled: locked },
  'separator',
  { command: 'pages-menu.insertBefore', label: 'layout.menu.insertBefore', disabled: locked },
  { command: 'pages-menu.insertAfter', label: 'layout.menu.insertAfter', disabled: locked },
  { command: 'pages-menu.insertFile', label: 'layout.menu.insertFile', disabled: locked },
  { command: 'pages-menu.duplicate', label: 'layout.menu.duplicate', disabled: locked },
  'separator',
  {
    command: 'pages-menu.extract',
    label: 'layout.menu.extract',
    disabled: () => !documentAllows('copy'),
  },
  {
    command: 'pages-menu.delete',
    label: 'layout.menu.delete',
    disabled: () => locked() || documentStore.current.pages.length <= 1,
    destructive: true,
  },
] as const satisfies readonly (ContextMenuRow | 'separator')[];

export const IMAGE_MENU = [
  { command: 'image-menu.cutout', label: 'imageTools.cutout' },
  { command: 'image-menu.edit', label: 'imageTools.edit' },
  // a linked tab (docs/spec/image-editor.md, Linked tab)
  {
    command: 'image-menu.editInTab',
    label: 'imageTools.editInTab',
    when: () => !!linkHost.openLinked,
  },
] as const satisfies readonly ContextMenuRow[];

type Row = ContextMenuRow | 'separator';
type CommandOf<R> = R extends { command: infer C extends string } ? C : never;

/** A menu's entries: each shown row with its translated label and its action. */
export function menuEntries<R extends readonly Row[]>(
  rows: R,
  t: (key: string) => string,
  actions: Record<CommandOf<R[number]>, () => void>,
): ActionMenuEntry[] {
  return rows.flatMap((row): ActionMenuEntry[] =>
    row === 'separator'
      ? ['separator' as const]
      : row.when?.() === false
        ? []
        : [
            {
              label: t(row.label),
              command: row.command,
              disabled: row.disabled?.(),
              onSelect: actions[row.command as CommandOf<R[number]>],
            },
          ],
  );
}
