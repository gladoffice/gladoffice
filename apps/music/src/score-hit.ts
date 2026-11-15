// SPDX-License-Identifier: Apache-2.0
// Hit-testing on a drawn bar of the score (ScoreView.svelte): staves, ticks, staff steps
// and the edited voice's events.
import { rests, timeVoice, type VoiceNo } from '@gladoffice/music-core'
import type { Address } from './controller.svelte'
import { tickAtX } from './layout'
import type { DrawnBar, DrawnEvent, DrawnStaff } from './notation'

/** The staff a y falls on: the nearest one. */
export function staffAt(bar: DrawnBar, y: number): DrawnStaff {
  let best = bar.staves[0]!
  for (const staff of bar.staves)
    if (Math.abs(y - (staff.top + staff.bottom) / 2) < Math.abs(y - (best.top + best.bottom) / 2))
      best = staff
  return best
}
export const first = (bar: DrawnBar) => bar.staves[0]!

export function tickAt(bar: DrawnBar, x: number): number {
  return Math.min(bar.ticks - 1, Math.max(0, Math.floor(tickAtX(bar, x, bar.ticks))))
}

/** Half a staff space: one line or space of pitch. */
export const halfSpace = (staff: DrawnStaff) => (staff.bottom - staff.top) / 8
/** Staff steps from the top line at a y, kept within four ledger lines. */
export const stepAt = (staff: DrawnStaff, y: number) =>
  Math.max(-9, Math.min(17, Math.round((y - staff.top) / halfSpace(staff))))

/** One event of the edited voice on a staff: a drawn one, or a rest of a voice not written yet. */
export interface Slot {
  address: Address
  start: number
  ticks: number
  rest: boolean
  drawn?: DrawnEvent
}
export function slots(bar: DrawnBar, staff: DrawnStaff, v: VoiceNo): Slot[] {
  const extra = v !== 1 ? { voice: v } : {}
  const address = (note: number) => ({ section: bar.section, bar: bar.bar, note, ...extra })
  const own = staff.events.filter((e) => e.voice === v && e.ticks > 0)
  if (own.length)
    return own.map((e) => ({
      address: address(e.note),
      start: e.start,
      ticks: e.ticks,
      rest: e.rest,
      drawn: e,
    }))
  // a voice not written in this bar is a full-bar rest to write into
  return timeVoice(rests(bar.ticks)).map((t) => ({
    address: address(t.index + 1),
    start: t.start,
    ticks: t.ticks,
    rest: true,
  }))
}
