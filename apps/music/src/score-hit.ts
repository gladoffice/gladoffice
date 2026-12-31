// SPDX-License-Identifier: Apache-2.0
// Hit-testing on a drawn bar of the score (ScoreView.svelte): staves, ticks, staff steps
// and the edited voice's events.
import { rests, timeVoice, type Arrangement, type VoiceNo } from '@gladoffice/music-core'
import type { Address } from './controller.svelte'
import { cursorX, tickAtX } from './layout'
import { playbackAt } from './loop'
import type { DrawnBar, DrawnEvent, DrawnStaff } from './notation'

/** Where the play cursor stands at `seconds`, or null outside the drawn bars. */
export function cursorAt(
  drawn: readonly (DrawnBar[] | undefined)[],
  arrangement: Arrangement,
  seconds: number,
) {
  const position = playbackAt(arrangement, seconds)
  const at = position?.bar
  if (!at) return null
  // repeats are written once: the cursor stands on the written bar of the current pass
  for (const [system, bars] of drawn.entries()) {
    const bar = bars?.find((b) => b.section === at.section.id && b.bar === at.bar)
    if (!bar) continue
    const top = first(bar).top
    const bottom = staffBottom(bar.staves.at(-1)!)
    const x = cursorX(bar, position.tick, bar.ticks)
    return { system, x, top: top - 14, height: bottom - top + 28 }
  }
  return null
}

type Cursor = ReturnType<typeof cursorAt>
/**
 * A playing cursor glides forward on its system as the music goes on. A loop's wrap, a seek, a
 * new system and the first place after a rest (a hidden tab) jump: `moved` is the seconds of
 * music since the last place, NaN at the first, and `ms` the time since it: music that is
 * further on than that time explains was sought.
 */
export const glides = (from: Cursor, to: Cursor, moved: number, ms: number) =>
  !!from &&
  !!to &&
  to.system === from.system &&
  to.x >= from.x &&
  moved >= 0 &&
  moved <= (3 * ms) / 1000

/** The bottom line of a staff, or of the tablature under it. */
export const staffBottom = (staff: DrawnStaff) => staff.tab?.bottom ?? staff.bottom
/** Whether a y is on a staff's tablature: no pitch is written there. */
export const onTab = (staff: DrawnStaff, y: number) =>
  !!staff.tab && y > (staff.bottom + staff.tab.top) / 2

/** The staff a y falls on, with its tablature: the nearest one. */
export function staffAt(bar: DrawnBar, y: number): DrawnStaff {
  const away = (staff: DrawnStaff) => Math.max(staff.top - y, y - staffBottom(staff))
  return bar.staves.reduce((best, staff) => (away(staff) < away(best) ? staff : best))
}

/**
 * The written note under a point, in any voice of the staff: a notehead or its fret number
 * (`pitch` its place in the ascending pitches) or, with `stem`, its stem (the whole chord).
 */
export function noteAt(staff: DrawnStaff, x: number, y: number) {
  const played = staff.events.filter((e) => !e.rest && e.ticks)
  if (onTab(staff, y)) {
    for (const e of played)
      for (const f of e.frets ?? [])
        if (Math.abs(y - f.y) <= 7 && x >= f.x - 5 && x <= f.x + f.w + 5)
          return { drawn: e, pitch: f.pitch, head: e.heads[f.pitch]!, stem: false, fret: true }
    return undefined
  }
  const reach = halfSpace(staff) * 1.4
  const away = (h: number) => Math.abs(h - y)
  const nearest = (e: DrawnEvent) => e.heads.reduce((a, b) => (away(b) < away(a) ? b : a))
  // the nearest head: a second's heads are a half space apart
  for (const e of played) {
    if (!e.heads.length || x < e.box.x - 4 || x > e.box.x + e.box.w + 4) continue
    const head = nearest(e)
    if (away(head) <= reach)
      return { drawn: e, pitch: e.heads.indexOf(head), head, stem: false, fret: false }
  }
  // a stem: a few pixels either side of it, between its ends
  for (const e of played) {
    const { stem } = e
    if (!stem || !e.heads.length || Math.abs(x - stem.x) > 4) continue
    if (y < stem.top - 2 || y > stem.bottom + 2) continue
    const head = nearest(e)
    return { drawn: e, pitch: e.heads.indexOf(head), head, stem: true, fret: false }
  }
  return undefined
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
