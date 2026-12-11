// SPDX-License-Identifier: Apache-2.0
/**
 * A MusicXML score's rit., rall. and accel. as ramps, and its "a tempo" and "Tempo I" as
 * tempo changes (docs/spec/music/interchange.md, MusicXML › Played tempo and loudness).
 */
import type { Bar } from '../model'
import type { Report } from './musicxml-notes'

/** A place in the score: a bar's index and a tick in it. */
interface Place {
  index: number
  at: number
}
export interface RampWord extends Place {
  type: 'rit' | 'accel'
  report: Report
  /** where the dashes written with it stop */
  stop?: Place
}
export interface RestoreWord extends Place {
  kind: 'a tempo' | 'tempo I'
}

/** The default amount of a ramp with no tempo to reach (score-model.md, Played tempo). */
const FACTOR = { rit: 0.75, accel: 1.33 }

const order = (a: Place, b: Place) => a.index - b.index || a.at - b.at

/**
 * Writes the ramps and restored tempos into `bars`, whose bar tempos and mid-bar tempos are
 * final; `lengths` are the bars' ticks, `opening` the score's first tempo.
 */
export function placeRamps(
  bars: Bar[],
  lengths: number[],
  opening: number,
  words: RampWord[],
  restores: RestoreWord[],
): void {
  const tempos = (): (Place & { bpm: number })[] =>
    bars.flatMap((bar, index) => [
      ...(index > 0 && bar.tempo !== undefined ? [{ index, at: 0, bpm: bar.tempo }] : []),
      ...(bar.tempoAt ?? []).map((t) => ({ index, at: t.at, bpm: t.bpm })),
    ])
  /** the tempo held at a place: the last change or ramp target at or before it */
  const heldAt = (place: Place) => {
    let bpm = opening
    const changes = [
      ...tempos(),
      ...bars.flatMap((bar, index) =>
        bar.ramp ? [{ index, at: bar.ramp.at ?? 0, bpm: bar.ramp.bpm }] : [],
      ),
    ].sort(order)
    for (const change of changes) if (order(change, place) <= 0) bpm = change.bpm
    return bpm
  }
  // on a whole tick; a word at a bar's end starts the next bar
  const placed = <T extends Place>(list: T[]): T[] =>
    list.flatMap((word) => {
      const at = Math.round(word.at)
      if (at < lengths[word.index]!) return [{ ...word, at }]
      return word.index + 1 < bars.length ? [{ ...word, index: word.index + 1, at: 0 }] : []
    })
  const ramps = placed(words)
  const restored = placed(restores)
  const events: (Place & { ramp?: RampWord; restore?: RestoreWord })[] = [
    ...ramps.map((ramp) => ({ index: ramp.index, at: ramp.at, ramp })),
    ...restored.map((restore) => ({ index: restore.index, at: restore.at, restore })),
  ].sort(order)
  let before: number | undefined
  for (const event of events) {
    if (event.restore) {
      const { index, at, kind } = event.restore
      const bpm = kind === 'tempo I' ? opening : before
      if (bpm === undefined || tempos().some((t) => order(t, event) === 0)) continue
      const bar = bars[index]!
      if (at === 0) {
        if (index > 0) bar.tempo = bpm
      } else bar.tempoAt = [...(bar.tempoAt ?? []), { at, bpm }].sort((a, b) => a.at - b.at)
      continue
    }
    const ramp = event.ramp!
    const bar = bars[ramp.index]!
    if (bar.ramp) {
      ramp.report('approximated', 'rit./accel. in a bar that already has one')
      continue
    }
    const from = heldAt(ramp)
    const changes = tempos()
    const ends = [
      ...changes,
      ...restored,
      ...ramps.filter((other) => other !== ramp),
      ...(ramp.stop ? [ramp.stop] : []),
    ]
      .filter((place) => order(place, ramp) > 0)
      .sort(order)
    const end = ends[0]
    const target = end && changes.find((t) => order(t, end) === 0)?.bpm
    const goes = target !== undefined && (ramp.type === 'rit' ? target < from : target > from)
    const count = end ? Math.max(1, end.index - ramp.index) : bars.length - ramp.index
    bar.ramp = {
      bpm: goes ? target : Math.min(1000, Math.max(1, Math.round(from * FACTOR[ramp.type]))),
      bars: Math.min(512, count),
      ...(ramp.at > 0 ? { at: ramp.at } : {}),
    }
    before = from
  }
}
