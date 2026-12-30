// SPDX-License-Identifier: Apache-2.0
// What the editor and the command search (command-search.ts) need of the bar menu before it
// is drawn, kept apart so BarMenu.svelte itself loads after the first open.

import { loadLateOps } from '@gladoffice/music-core'
import type { BarSpan } from './suggest'

/** A bar of a section and where its menu opens. */
export interface BarMenuAt {
  section: string
  bar: number
  at: { x: number; y: number }
}

/** What the rows do in the editor that draws the menu. */
export interface BarMenuEnv {
  apply(ops: unknown[]): unknown
  /** `apply` for ops that load on use (`loadLateOps`) */
  applyLate(ops: unknown[]): unknown
  editChord(bar: BarMenuAt): void
  /** the menu's bar, or the selected bars when it is one of them */
  spans(bar: BarMenuAt): BarSpan[]
  paste(section: string, bar: number): unknown
}

/** The rows' label keys, in order (BarMenu.svelte's rows follow it). */
export const BAR_MENU_KEYS = [
  'addBarBefore',
  'addBarAfter',
  'duplicateBar',
  'deleteBar',
  'editChord',
  'respellNotes',
  'pasteAsNewBars',
] as const

/** The bars a row works on: the selected ones when the menu's bar is one of them, else that bar. */
export const menuSpans = (selected: BarSpan[] | null, { section, bar }: BarMenuAt): BarSpan[] =>
  selected?.some((s) => s.section === section && bar >= s.bar && bar <= s.toBar)
    ? selected
    : [{ section, bar, toBar: bar }]

/** Where the command search opens the menu: just under the first bar's number. */
export function besideBarNumber(editor: HTMLElement): { x: number; y: number } {
  const number = editor.querySelector('.music-bar-number')?.getBoundingClientRect()
  return { x: number?.left ?? 16, y: (number?.bottom ?? 16) + 4 }
}

/** Runs an edit whose op loads on use; refused when it cannot load or the bars moved meanwhile. */
export async function whenLoaded(
  controller: { readonly revision: number },
  run: () => unknown,
  refused: (error?: unknown) => unknown,
): Promise<void> {
  const { revision } = controller
  try {
    await loadLateOps()
  } catch (error) {
    return void refused(error)
  }
  if (controller.revision === revision) run()
  else refused()
}
