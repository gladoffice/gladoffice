// SPDX-License-Identifier: Apache-2.0
/** Mechanical MIDI quantization, interval colouring and fully filled notation. */
import {
  DURATION_BASES,
  durationTicks,
  fillTicks,
  timeVoice,
  validDuration,
  voiceEvents,
  voicesIn,
  type Bar,
  type Duration,
  type NoteEvent,
  type TimeSig,
  type VoiceNo,
} from '../model'
import { MAX_EVENTS } from '../file'
import type { InterchangeNote } from './report'

export interface MidiBar {
  start: number
  ticks: number
  timeSig: TimeSig
  bar: Bar
}
export interface MidiNote {
  start: number
  end: number
  pitch: number
  vel: number
  program: number
}
export interface PedalMark {
  at: number
  down: boolean
}
export function midiBarAt(bars: MidiBar[], at: number): number {
  let lo = 0,
    hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid]!.start <= at + 1e-8) lo = mid
    else hi = mid - 1
  }
  return lo
}

const NOTE_DURATIONS: Duration[] = DURATION_BASES.flatMap((base) =>
  [undefined, 1, 2].map((dots) => ({ base, ...(dots ? { dots: dots as 1 | 2 } : {}) })),
)
  .filter(validDuration)
  .sort((a, b) => durationTicks(b) - durationTicks(a))
function noteDurations(ticks: number): Duration[] {
  const out: Duration[] = []
  while (ticks > 0) {
    const dur = NOTE_DURATIONS.find((d) => durationTicks(d) <= ticks)
    if (!dur) throw new Error('MIDI quantization produced an unwritable duration.')
    out.push({ ...dur })
    ticks -= durationTicks(dur)
  }
  return out
}
interface Interval {
  start: number
  end: number
  pitches: number[]
  /** the velocity of each pitch */
  vels: Map<number, number>
  voice: number
}
/** Voices a MIDI track may use (schema 4: up to 8). */
const VOICES = 8

/** The stem's velocity (its lowest pitch's) and, when the others differ, chordVel. */
function chordVelocities(interval: Interval): Pick<NoteEvent, 'vel' | 'chordVel'> {
  const [first, ...rest] = interval.pitches.map((p) => interval.vels.get(p)!)
  return rest.some((v) => v !== first) ? { vel: first!, chordVel: rest } : { vel: first! }
}

export function notateMidi(
  notes: MidiNote[],
  bars: MidiBar[],
  part: string,
  report: InterchangeNote[],
): NoteEvent[][] {
  const onsetsByBar = bars.map(() => new Map<number, number[]>())
  for (const note of notes) {
    const b = midiBarAt(bars, note.start),
      relative = note.start - bars[b]!.start
    const beat = Math.floor(relative / 48),
      onsets = onsetsByBar[b]!.get(beat) ?? []
    onsets.push(relative - beat * 48)
    onsetsByBar[b]!.set(beat, onsets)
  }
  const triplets = bars.map((bar, b) =>
    Array.from({ length: Math.ceil(bar.ticks / 48) }, (_, beat) => {
      const onsets = onsetsByBar[b]!.get(beat) ?? []
      const error = (grid: number) =>
        onsets.reduce((sum, t) => sum + Math.abs(t - Math.round(t / grid) * grid), 0)
      return error(8) + 1e-8 < error(12)
    }),
  )
  const snap = (at: number) => {
    const b = midiBarAt(bars, at),
      bar = bars[b]!,
      relative = at - bar.start
    const beat = Math.floor(relative / 48),
      step = triplets[b]![beat] ? 8 : 12
    return Math.min(
      bar.start + bar.ticks,
      bar.start + beat * 48 + Math.round((relative % 48) / step) * step,
    )
  }
  const groups = new Map<string, Interval[]>()
  for (const note of notes) {
    const start = snap(note.start)
    let end = snap(note.end)
    const measure = midiBarAt(bars, note.start) + 1
    if (end <= start) {
      const b = midiBarAt(bars, start),
        bar = bars[b]!
      const step = triplets[b]![Math.floor((start - bar.start) / 48)] ? 8 : 12
      end = Math.min(bars.at(-1)!.start + bars.at(-1)!.ticks, start + step)
      report.push({
        kind: 'approximated',
        part,
        measure,
        what: 'collapsed note duration extended to one grid step',
      })
    }
    for (const [label, from, to] of [
      ['onset', note.start, start],
      ['end', note.end, end],
    ] as const) {
      if (Math.abs(from - to) > 1e-8)
        report.push({
          kind: 'approximated',
          part,
          measure,
          what: `${label} moved by ${Number(Math.abs(from - to).toFixed(3))} ticks${label === 'onset' && Math.abs(from - to) > 6 ? ' (more than a 32nd)' : ''}`,
        })
    }
    if (end <= start) {
      report.push({
        kind: 'dropped',
        part,
        measure,
        what: `note ${note.pitch} at the file end has no writable duration`,
      })
      continue
    }
    const id = `${start}:${end}`
    const bucket = groups.get(id) ?? []
    const duplicate = bucket.find((g) => g.pitches.includes(note.pitch))
    const group = duplicate ?? bucket.find((g) => g.pitches.length < 16)
    if (group) {
      if (group.pitches.includes(note.pitch)) {
        report.push({
          kind: 'dropped',
          part,
          measure,
          what: `duplicate simultaneous note ${note.pitch}`,
        })
        group.vels.set(note.pitch, Math.max(group.vels.get(note.pitch)!, note.vel))
      } else {
        group.pitches.push(note.pitch)
        group.vels.set(note.pitch, note.vel)
      }
    } else {
      // A stem holds at most 16 pitches; further pitches use another voice.
      const interval: Interval = {
        start,
        end,
        pitches: [note.pitch],
        vels: new Map([[note.pitch, note.vel]]),
        voice: 0,
      }
      bucket.push(interval)
      groups.set(id, bucket)
    }
  }
  const intervals = [...groups.values()].flat().sort((a, b) => a.start - b.start || b.end - a.end)
  const kept = new Set<Interval>()
  let active: Interval[] = []
  for (const interval of intervals) {
    active = active.filter((n) => n.end > interval.start)
    active.push(interval)
    kept.add(interval)
    if (active.length <= VOICES) continue
    // On equal lengths the later interval loses, preserving deterministic source order.
    const shortest = active.reduce((a, b) => (a.end - a.start < b.end - b.start ? a : b))
    kept.delete(shortest)
    active = active.filter((n) => n !== shortest)
    report.push({
      kind: 'dropped',
      part,
      measure: midiBarAt(bars, shortest.start) + 1,
      what: `more than eight voices; shortest overlap dropped (pitches ${shortest.pitches.join(', ')})`,
    })
  }
  const ends = Array<number>(VOICES).fill(0)
  const voiced = intervals.filter((n) => kept.has(n))
  for (const interval of voiced) {
    const voice = ends.findIndex((end) => end <= interval.start)
    interval.voice = voice + 1
    ends[voice] = interval.end
    interval.pitches.sort((a, b) => a - b)
  }
  const intervalsByBar = bars.map(() => [] as Interval[])
  for (const interval of voiced) {
    const last = midiBarAt(bars, interval.end - 1e-7)
    for (let b = midiBarAt(bars, interval.start); b <= last; b++) intervalsByBar[b]!.push(interval)
  }
  return bars.map((bar, b) => {
    const barIntervals = intervalsByBar[b]!
    const out: NoteEvent[] = []
    const regions: { start: number; end: number; unit?: 8 | 16 | 32 }[] = []
    for (let beat = 0; beat * 48 < bar.ticks; beat++) {
      const start = bar.start + beat * 48,
        end = Math.min(start + 48, bar.start + bar.ticks)
      if (triplets[b]![beat]) {
        const boundaries = barIntervals
          .flatMap((n) => [n.start, n.end])
          .filter((t) => t > start && t < end)
        const unit = end - start === 48 && boundaries.every((t) => (t - start) % 16 === 0) ? 8 : 16
        const size = unit === 8 ? 48 : 24
        for (let at = start; at < end; at += size)
          regions.push({
            start: at,
            end: Math.min(at + size, end),
            unit: end - at < 24 ? 32 : unit,
          })
      } else {
        const last = regions.at(-1)
        if (last && !last.unit) last.end = end
        else regions.push({ start, end })
      }
    }
    for (let voice = 1; voice <= VOICES; voice++) {
      const own = barIntervals.filter((n) => n.voice === voice)
      if (voice !== 1 && !own.length) continue
      for (const region of regions) {
        const scale = region.unit ? 1.5 : 1
        const first = out.length
        let at = region.start
        const write = (to: number, interval?: Interval) => {
          const durations = interval
            ? noteDurations(Math.round((to - at) * scale))
            : fillTicks(Math.round((to - at) * scale))
          for (const dur of durations) {
            at += durationTicks(dur) / scale
            out.push({
              pitch: interval?.pitches[0] ?? null,
              dur,
              ...(interval
                ? {
                    ...(interval.pitches.length > 1 ? { chord: interval.pitches.slice(1) } : {}),
                    ...chordVelocities(interval),
                    ...(at < interval.end - 1e-8 ? { tie: true as const } : {}),
                  }
                : {}),
              ...(voice > 1 ? { voice: voice as Exclude<VoiceNo, 1> } : {}),
            })
          }
        }
        for (const interval of own) {
          if (interval.start >= region.end || interval.end <= region.start) continue
          if (interval.start > at) write(interval.start)
          write(Math.min(interval.end, region.end), interval)
        }
        if (at < region.end) write(region.end)
        if (region.unit && out[first]) out[first]!.tuplet = { n: 3, m: 2, unit: region.unit }
      }
    }
    if (out.length > MAX_EVENTS)
      throw new Error(
        `MIDI part "${part}" measure ${b + 1} exceeds ${MAX_EVENTS} written events; split the part before importing.`,
      )
    return out
  })
}

export function attachPedal(
  marks: PedalMark[],
  events: NoteEvent[][],
  bars: MidiBar[],
  part: string,
  report: InterchangeNote[],
): void {
  const timed = events.flatMap((notes, b) =>
    voicesIn(notes).flatMap((v) =>
      timeVoice(voiceEvents(notes, v)).map((t) => ({
        at: bars[b]!.start + t.start,
        ticks: t.ticks,
        event: t.event,
        voice: v,
        measure: b + 1,
      })),
    ),
  )
  const starts = [...timed].sort((a, b) => a.at - b.at)
  const end = bars.at(-1)!.start + bars.at(-1)!.ticks
  const merge = (before: NoteEvent['pedal'], down: boolean, measure: number) => {
    if (!before) return down ? 'down' : 'up'
    if (before === 'up' && down) return 'change'
    report.push({
      kind: 'approximated',
      part,
      measure,
      what: 'coincident pedal marks replaced by the last state',
    })
    return down ? 'down' : 'up'
  }
  for (const mark of marks) {
    // a lift at the very end changes nothing: the pedal lifts there anyway
    if (!mark.down && mark.at >= end - 1e-8) continue
    const exact = starts.find((s) => !s.event.grace && Math.abs(s.at - mark.at) < 1e-8)
    if (exact) {
      exact.event.pedal = merge(exact.event.pedal, mark.down, exact.measure)
      continue
    }
    // inside a sounding voice-1 event: kept at its time (schema 4 `pedalAt`)
    const inside = timed.find(
      (s) => s.voice === 1 && !s.event.grace && s.at < mark.at && mark.at < s.at + s.ticks,
    )
    if (inside) {
      const at = Math.round((mark.at - inside.at) * 1e6) / 1e6
      const list = (inside.event.pedalAt ??= [])
      const same = list.find((m) => Math.abs(m.at - at) < 1e-8)
      if (same) same.pedal = merge(same.pedal, mark.down, inside.measure)
      else {
        list.push({ at, pedal: mark.down ? 'down' : 'up' })
        list.sort((a, b) => a.at - b.at)
      }
      continue
    }
    const nearest = starts.reduce((a, b) =>
      Math.abs(b.at - mark.at) < Math.abs(a.at - mark.at) ? b : a,
    )
    report.push({
      kind: 'approximated',
      part,
      measure: nearest.measure,
      what: 'pedal mark moved to the nearest event start',
    })
    nearest.event.pedal = merge(nearest.event.pedal, mark.down, nearest.measure)
  }
}
