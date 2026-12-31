// SPDX-License-Identifier: Apache-2.0
// What the editor and the command search (command-search.ts) need of the bar menu before it
// is drawn, kept apart so BarMenu.svelte itself loads after the first open.

import {
  DRUM_PRESETS,
  loadLateOps,
  notesTracks,
  type MusicDoc,
  type Track,
  type TrackClef,
} from '@gladoffice/music-core'
import type { BarSpan } from './suggest'

/** A bar of a section and where its menu opens. */
export interface BarMenuAt {
  section: string
  bar: number
  at: { x: number; y: number }
  /** the track of the staff that was right-clicked (default: the current one) */
  track?: string
}

/** What the rows do in the editor that draws the menu. */
export interface BarMenuEnv {
  apply(ops: unknown[]): unknown
  /** `apply` for ops that load on use (`loadLateOps`) */
  applyLate(ops: unknown[]): unknown
  /** the track whose clef the menu changes; none: its staff keeps its clef (drums, accompaniment) */
  clefTrack(bar: BarMenuAt): ClefTrack | undefined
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
  'clefFromHere',
  'respellNotes',
  'pasteAsNewBars',
] as const

export interface ClefTrack {
  track: Track
  /** the song has other staves whose clef could be meant */
  several: boolean
  /** the bar's own change of its clef */
  change?: TrackClef
}
export function clefTrack(
  doc: MusicDoc,
  id: string,
  { section, bar }: BarMenuAt,
): ClefTrack | undefined {
  const tracks = notesTracks(doc).filter((t) => !DRUM_PRESETS.includes(t.instrument.preset))
  const track = tracks.find((t) => t.id === id)
  return (
    track && {
      track,
      several: tracks.length > 1,
      change: doc.sections.find((s) => s.id === section)?.bars[bar - 1]?.clefs?.[id],
    }
  )
}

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
