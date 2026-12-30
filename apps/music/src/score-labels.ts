// SPDX-License-Identifier: Apache-2.0
/** Where the labels above a bar's staves stand, in the system's pixels (`staffSpacing` keeps their room). */
import { NAME_LINE } from './layout'
import type { DrawnBar } from './notation'
import { first } from './score-hit'

/** Chord symbols sit above the staff and above the bar's highest note. */
export const chordTop = (bar: DrawnBar) =>
  Math.max(2, Math.min(first(bar).top - 34, ...first(bar).events.map((e) => e.box.y - 24)))

/** A staff's name: over the staff, and the first one's over the bar's chord symbols. */
export const nameTop = (bar: DrawnBar, staff: number, chords: boolean) =>
  staff === 0 && chords ? chordTop(bar) - NAME_LINE : bar.staves[staff]!.top - 28
