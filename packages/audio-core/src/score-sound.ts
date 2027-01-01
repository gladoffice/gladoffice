// SPDX-License-Identifier: Apache-2.0
/**
 * The sound of a rendered score in figures (docs/spec/music/synthesizer.md, Sound
 * measurements): what `music_check` gives an agent that asks for the sound. Here rather than
 * in music-core, which cannot import this package's loudness meter.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import { arrange, playedScore, secondsAt, type MusicRenderer } from '@gladoffice/music-core/engine'
import { loudnessMeter, quietStretches } from './effects'
import type { Channels } from './model'
import { truePeak } from './true-peak'

const SILENCE_DBFS = -60
const SILENCE_SECONDS = 1

/** frames a meter takes at once: it keeps a buffer as long */
const METER_FRAMES = 65_536
/** seconds of a score rendered and metered between two pauses */
const STEP_SECONDS = 8

/** [track id, LU against the mix of the tracks], loudest first; null: not heard, or too short */
type TrackLevels = [string, number | null][]

export interface ScoreSound {
  seconds: number
  /** integrated, null when silent or under 0.4 s */
  lufs: number | null
  truePeakDb: number | null
  tracks: TrackLevels
  /** in play order: a section the form plays twice is here twice */
  sections: {
    section: string
    /** first and last bar as played, from 1 */
    bars: [number, number]
    /** seconds */
    from: number
    to: number
    lufs: number | null
    /** the tracks with notes here */
    tracks: TrackLevels
    /** stretches of the mix that start here: the section's own bar, seconds */
    silences?: { bar: number; from: number; seconds: number }[]
  }[]
}

/** + 0: a rounded -0 is 0 */
const round = (x: number, digits = 1) =>
  Number.isFinite(x) ? Math.round(x * 10 ** digits) / 10 ** digits + 0 : null
const seconds = (x: number) => round(x, 2)!

/**
 * The meters of `doc`'s sound from its start to the score's end, where `music render` ends.
 * `hear` takes each track alone and (null) the mix of the tracks, as `renderScore` gives them
 * (whole) or a progressive render (piece by piece), and in any order; `figures` takes the
 * finished render.
 */
export function scoreMeter(doc: MusicDoc, rate: number) {
  const arrangement = arrange(playedScore(doc))
  const { bars } = arrangement
  const end = secondsAt(arrangement, arrangement.totalBeats)
  const starts = bars.map((bar) => secondsAt(arrangement, bar.start))
  const frames = Math.round(end * rate)
  /** Meters `x`, which follows the `after` frames heard before. */
  const add = (meter: ReturnType<typeof loudnessMeter>, x: Channels, after = 0) => {
    const length = Math.min(x[0]!.length, frames - after)
    for (let at = 0; at < length; at += METER_FRAMES)
      meter.add(x.map((c) => c.subarray(at, Math.min(at + METER_FRAMES, length))))
  }
  const heard = new Map<
    string | null,
    { meter: ReturnType<typeof loudnessMeter>; frames: number }
  >()
  const levels = (of: typeof arrangement.tracks, from: number, to: number): TrackLevels => {
    const mix = heard.get(null)!.meter.lufs(from, to)
    return of
      .map(({ track }): TrackLevels[number] => [
        track.id,
        round((heard.get(track.id)?.meter.lufs(from, to) ?? -Infinity) - mix),
      ])
      .sort((a, b) => (b[1] ?? -Infinity) - (a[1] ?? -Infinity))
  }

  const firsts = bars.flatMap((bar, i) =>
    i && bars[i - 1]!.section === bar.section && bars[i - 1]!.pass === bar.pass ? [] : [i],
  )

  const figures = (render: Channels): ScoreSound => {
    // a render stops with the last tail: rests after it are silence of the score too
    const mix = render.map((c) => {
      if (c.length >= frames) return c.subarray(0, frames)
      const whole = new Float32Array(frames)
      whole.set(c)
      return whole
    })
    const loud = loudnessMeter(rate, mix.length)
    add(loud, mix)
    const silences = quietStretches(mix, rate, SILENCE_DBFS, SILENCE_SECONDS).map(([a, b]) => ({
      // the bar as played, which also says the section
      at: starts.filter((start) => start <= a / rate + 0.01).length - 1,
      from: seconds(a / rate),
      seconds: seconds((b - a) / rate),
    }))
    return {
      seconds: seconds(end),
      lufs: round(loud.lufs()),
      truePeakDb: round(20 * Math.log10(truePeak(mix))),
      tracks: levels(arrangement.tracks, 0, end),
      sections: firsts.map((first, i) => {
        const next = firsts[i + 1] ?? bars.length
        const from = starts[first]!
        const to = starts[next] ?? end
        const playing = arrangement.tracks.filter((t) =>
          t.events.some((e) => e.bar >= first && e.bar < next),
        )
        const quiet = silences.filter((s) => s.at >= first && s.at < next)
        return {
          section: bars[first]!.section.id,
          bars: [first + 1, next],
          from: seconds(from),
          to: seconds(to),
          lufs: round(loud.lufs(from, to)),
          tracks: levels(playing, from, to),
          ...(quiet.length
            ? { silences: quiet.map(({ at, ...s }) => ({ bar: bars[at]!.bar, ...s })) }
            : {}),
        }
      }),
    }
  }

  return {
    /** seconds */
    end,
    hear(track: string | null, channels: Channels) {
      const before = heard.get(track) ?? { meter: loudnessMeter(rate, channels.length), frames: 0 }
      add(before.meter, channels, before.frames)
      before.frames += channels[0]!.length
      heard.set(track, before)
    },
    figures,
  }
}

/**
 * Measures the `doc` a `MusicRenderer` plays: it renders only what it does not hold already.
 * `pause` runs between the steps, for a Worker to hear its messages; what it throws ends the
 * measurement.
 */
export async function measureScore(
  renderer: MusicRenderer,
  doc: MusicDoc,
  pause: () => Promise<void> | void = () => {},
): Promise<ScoreSound> {
  const meter = scoreMeter(doc, renderer.sampleRate)
  const pass = renderer.progressive(doc, 0, Infinity, meter.hear)
  const left = new Float32Array(pass.length)
  const right = new Float32Array(pass.length)
  for (;;) {
    await pause()
    const chunk = pass.next(STEP_SECONDS * renderer.sampleRate)
    if (!chunk) return meter.figures([left, right])
    left.set(chunk.left, chunk.from)
    right.set(chunk.right, chunk.from)
  }
}
