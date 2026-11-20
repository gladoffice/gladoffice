// SPDX-License-Identifier: Apache-2.0
// Command search (docs/spec/command-search.md): what an editor's adapter gives the shared
// search. Types only, so an editor's first open carries none of it.

/** Where a command lives, which decides how it is shown. */
export type CommandPlace =
  /** a row of a menu bar menu or the File menu (submenus included) */
  | 'menu'
  /** a toolbar button (perhaps folded into its More menu), the artboard's top bar */
  | 'toolbar'
  /** a ribbon control: its tab is switched to first */
  | 'ribbon'
  /** a control in a side panel or dialog the editor shows */
  | 'panel'
  /** only a keyboard shortcut: the row says so and nothing opens */
  | 'shortcut'
  /** only in the right-click menu: the row says so and nothing opens */
  | 'context'

export interface SearchCommand {
  /** the command id: the control's `data-command` (or the stable attribute `reveal` finds) */
  id: string
  /** the name in the interface language */
  name: string
  /** the name in English, matched too; omitted when the interface is English */
  nameEn?: string
  /** where it lives, outermost first, in the interface language: ['Image', 'Image rotation'] */
  path: readonly string[]
  /** the shortcut as the editor shows it (already in the platform's notation) */
  shortcut?: string
  disabled?: boolean
  /** why it is disabled, when the editor knows */
  reason?: string
  place: CommandPlace
}

/** An editor's adapter: its live commands and how to show one. */
export interface CommandSearchSource {
  /** the alias file's key: `aliases/<lang>/<editor>.ts` */
  editor: string
  /** read when the search opens, from the editor's live command data */
  commands(): readonly SearchCommand[] | Promise<readonly SearchCommand[]>
  /**
   * Opens what holds the command (a menu, a submenu, a ribbon tab, a More menu) and returns
   * its control, or null when it cannot be shown now. Never runs the command. Not called for
   * `shortcut` and `context` commands.
   */
  reveal(id: string): Element | null | undefined | Promise<Element | null | undefined>
}

/** What `QuickAccess` takes: the adapter, often from a dynamic import (its code on use). */
export type CommandSearchProvider = () => CommandSearchSource | Promise<CommandSearchSource>
