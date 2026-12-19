// SPDX-License-Identifier: Apache-2.0
// What the editor and the command search (command-search.ts) need of the bar menu before it
// is drawn, kept apart so BarMenu.svelte itself loads after the first open.

/** A bar of a section and where its menu opens. */
export interface BarMenuAt {
  section: string
  bar: number
  at: { x: number; y: number }
}

/** What the rows do in the editor that draws the menu. */
export interface BarMenuEnv {
  apply(ops: unknown[]): unknown
  editChord(bar: BarMenuAt): void
  paste(section: string, bar: number): unknown
}

/** The rows' label keys, in order (BarMenu.svelte's rows follow it). */
export const BAR_MENU_KEYS = [
  'addBarBefore',
  'addBarAfter',
  'duplicateBar',
  'deleteBar',
  'editChord',
  'pasteAsNewBars',
] as const

/** Where the command search opens the menu: just under the first bar's number. */
export function besideBarNumber(editor: HTMLElement): { x: number; y: number } {
  const number = editor.querySelector('.music-bar-number')?.getBoundingClientRect()
  return { x: number?.left ?? 16, y: (number?.bottom ?? 16) + 4 }
}
