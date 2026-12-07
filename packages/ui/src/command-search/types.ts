// SPDX-License-Identifier: Apache-2.0
// Command search (docs/spec/command-search.md): what an editor's adapter gives the shared
// search. Types and one constant, so an editor's first open carries none of it.

/** The answer for an editor without a command search (a viewer), the shell's and the assistant's. */
export const NO_INDEX = 'There is no controls index in this tab: its editor has no command search.'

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
  /**
   * Run may activate the control (docs/spec/command-search.md, Run): its click does the command
   * on its own, a dialog, panel or file picker that follows included, as a click would. Not
   * for a control whose value is chosen in place (a font or size list, a colour picker, a
   * slider, a field, a segmented value picker), a submenu parent, or a destructive command
   * whose control does not ask first. Leave it out when unsure; a disabled command never runs.
   */
  direct?: boolean
  /**
   * A "Save as <type>" entry (docs/spec/command-search.md, Save as and export types): the
   * type's id. Showing it is showing File › Save As…; Run asks the shell for that Save As
   * with the type selected.
   */
  saveType?: string
}

/** An editor's adapter: its live commands and how to show one. */
export interface CommandSearchSource {
  /** the alias file's key: `aliases/<editor>/<lang>.ts` */
  editor: string
  /** read when the search opens, from the editor's live command data */
  commands(): readonly SearchCommand[] | Promise<readonly SearchCommand[]>
  /**
   * Opens what holds the command (a menu, a submenu, a ribbon tab, a More menu) and returns
   * its control, or null when it cannot be shown now. Never runs the command. Not called for
   * `shortcut` and `context` commands. The element returned is the activatable control
   * itself (its click runs the command): Run activates it (docs/spec/command-search.md, Run).
   */
  reveal(id: string): Element | null | undefined | Promise<Element | null | undefined>
}

/** What `QuickAccess` takes: the adapter, often from a dynamic import (its code on use). */
export type CommandSearchProvider = () => CommandSearchSource | Promise<CommandSearchSource>

/**
 * The quick-access group of an editor with a command search: it keeps the editor's search and
 * its interface language, where the assistant's find_control reads them (command-search.md,
 * The assistant asks where).
 */
export interface CommandSearchHost extends HTMLElement {
  commandSearch?:
    | {
        provider: CommandSearchProvider
        lang(): string
        /** the assistant's entry, loaded as the search's own code is (the `command-search` chunk) */
        assistant(): Promise<typeof import('./assistant')>
      }
    | undefined
}
