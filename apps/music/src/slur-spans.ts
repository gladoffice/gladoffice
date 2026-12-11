// SPDX-License-Identifier: Apache-2.0
/** Which notes the score's slurs join, and each system's share of them (editor.md, Bar context). */
import { presetGroup, type InstrumentPreset } from '@gladoffice/music-core'
import { timeStaff, type StaffEvent } from './staff-events'

/** An event of the score: its staff, its bar (in the score, or in a system) and its index there. */
export interface SlurEnd {
  staff: number
  bar: number
  event: number
}
/** A slur's piece in one system: an end that lies outside it runs to the system's edge. */
export interface SlurSpan {
  from?: SlurEnd
  to?: SlurEnd
  /** the staff of a piece with neither end in the system */
  staff?: number
}
type Loose = SlurEnd & { n: number }

const HANDS = /^(.*?)\s*\b(r|l)(?:ight hand|eft hand|h)$/i
const STAVES = /^(.*) ([12])$/
/** a part the file names is read with confidence; a part guessed from names is not */
const CROSS_BARS = { named: 12, guessed: 4 }
const NAMED = 'part:'

/**
 * Each staff's part for cross-staff slurs: a track's own `part` (a MusicXML import's), else
 * a grand staff is two neighbouring tracks of one preset named as one instrument's hands
 * ("Right hand", "Primo left hand", the library's names; "Piano RH") or, for a keyboard, its two staves
 * ("Piano 1", "Piano 2", as a MusicXML import names them). Every other staff is a part of
 * its own.
 */
export function grandStaffParts(
  tracks: ({ name: string; part?: string; instrument: { preset: InstrumentPreset } } | undefined)[],
): (string | undefined)[] {
  const parts: (string | undefined)[] = tracks.map((t, k) =>
    t ? (t.part !== undefined ? NAMED + t.part : String(k)) : undefined,
  )
  tracks.forEach((low, k) => {
    const high = tracks[k - 1]
    if (!high || !low || high.instrument.preset !== low.instrument.preset) return
    if (high.part !== undefined || low.part !== undefined) return
    // [instrument, staff] of each name, lower-cased
    const split = (re: RegExp, name: string) =>
      re
        .exec(name)
        ?.slice(1)
        .map((s) => s.toLowerCase()) ?? ['', '']
    const pair = (re: RegExp, first: string, second: string) => {
      const [a, b] = [split(re, high.name), split(re, low.name)]
      return a[1] === first && b[1] === second && a[0] === b[0]
    }
    const keys = presetGroup(low.instrument.preset) === 'keys'
    if (pair(HANDS, 'r', 'l') || (keys && pair(STAVES, '1', '2'))) parts[k] = parts[k - 1]
  })
  return parts
}

/**
 * Slurs pair per staff in written order, ends before starts (score-model.md, Slurs); a start
 * left over then takes the next free end of its number, at most four bars on (twelve in a
 * part the file names), on the other staff of its part (`parts`, grandStaffParts), as a
 * MusicXML cross-staff slur arrives. Starts and ends still alone are not drawn.
 */
export function pairSlurs(
  bars: { events: StaffEvent[][] }[],
  parts: (string | undefined)[],
): { from: SlurEnd; to: SlurEnd }[] {
  const pairs: { from: SlurEnd; to: SlurEnd }[] = []
  const starts: Loose[] = [],
    ends: Loose[] = []
  parts.forEach((_, staff) => {
    const open = new Map<number, SlurEnd>()
    bars.forEach(({ events }, bar) =>
      (events[staff] ?? []).forEach((e, event) => {
        if (!e.slur) return
        const at = { staff, bar, event }
        for (const n of e.slur.end ?? []) {
          const from = open.get(n)
          if (from) pairs.push({ from, to: at })
          else ends.push({ ...at, n })
          open.delete(n)
        }
        for (const n of e.slur.start ?? []) {
          const left = open.get(n)
          if (left) starts.push({ ...left, n })
          open.set(n, at)
        }
      }),
    )
    for (const [n, at] of open) starts.push({ ...at, n })
  })
  if (!starts.length || !ends.length) return pairs
  const onset = (at: SlurEnd) => {
    const events = bars[at.bar]!.events[at.staff]!
    const e = events[at.event]!
    // an event not found never compares as later
    return timeStaff(events, e.voice ?? 1).find((t) => t.event === e)?.start ?? NaN
  }
  // The library's cross-staff slurs span at most four bar lines; a farther end is a stray
  // one, whose slur would run over whole pages. A part the file names allows longer phrases.
  const after = (end: SlurEnd, start: SlurEnd) =>
    end.bar - start.bar <=
      (parts[start.staff]?.startsWith(NAMED) ? CROSS_BARS.named : CROSS_BARS.guessed) &&
    (end.bar > start.bar || (end.bar === start.bar && onset(end) >= onset(start)))
  for (const start of starts) {
    const part = parts[start.staff]
    const i = ends.findIndex(
      (end) =>
        end.n === start.n &&
        part !== undefined &&
        Math.abs(end.staff - start.staff) === 1 &&
        parts[end.staff] === part &&
        after(end, start),
    )
    if (i < 0) continue
    const [{ n: _, ...to }] = ends.splice(i, 1) as [Loose]
    const { n: __, ...from } = start
    pairs.push({ from, to })
  }
  return pairs
}

/** The pieces of the paired slurs that fall in the bars `first` to `last`, bars counted from `first`. */
export function systemSlurs(
  pairs: { from: SlurEnd; to: SlurEnd }[],
  first: number,
  last: number,
): SlurSpan[] {
  const inside = (at: SlurEnd) =>
    at.bar >= first && at.bar <= last ? { ...at, bar: at.bar - first } : undefined
  return pairs
    .filter(({ from, to }) => from.bar <= last && to.bar >= first)
    .map(({ from, to }) => {
      const a = inside(from),
        b = inside(to)
      return a || b ? { ...(a ? { from: a } : {}), ...(b ? { to: b } : {}) } : { staff: from.staff }
    })
}
