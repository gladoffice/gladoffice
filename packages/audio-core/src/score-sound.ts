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
 * and in any order; `figures` takes the finished render.
 */
export function scoreMeter(doc: MusicDoc, rate: number) {
  const arrangement = arrange(playedScore(doc))
  const { bars } = arrangement
  const end = secondsAt(arrangement, arrangement.totalBeats)
  const starts = bars.map((bar) => secondsAt(arrangement, bar.start))
  const toEnd = (x: Channels) => x.map((c) => c.subarray(0, Math.round(end * rate)))
  const metered = (x: Channels) => {
    const meter = loudnessMeter(rate, x.length)
    const kept = toEnd(x)
    for (let at = 0; at < kept[0]!.length; at += METER_FRAMES)
      meter.add(kept.map((c) => c.subarray(at, at + METER_FRAMES)))
    return meter
  }
  const heard = new Map<string | null, ReturnType<typeof metered>>()
  const levels = (of: typeof arrangement.tracks, from: number, to: number): TrackLevels => {
    const mix = heard.get(null)!.lufs(from, to)
    return of
      .map(({ track }): TrackLevels[number] => [
        track.id,
        round((heard.get(track.id)?.lufs(from, to) ?? -Infinity) - mix),
      ])
      .sort((a, b) => (b[1] ?? -Infinity) - (a[1] ?? -Infinity))
  }

  const firsts = bars.flatMap((bar, i) =>
    i && bars[i - 1]!.section === bar.section && bars[i - 1]!.pass === bar.pass ? [] : [i],
  )

  const figures = (render: Channels): ScoreSound => {
    // a render stops with the last tail: rests after it are silence of the score too
    const mix = toEnd(render).map((c) => {
      const whole = new Float32Array(Math.round(end * rate))
      whole.set(c)
      return whole
    })
    const loud = metered(mix)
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
      heard.set(track, metered(channels))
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
  const { left, right, sampleRate } = renderer.update(doc)
  const meter = scoreMeter(doc, sampleRate)
  meter.hear(null, renderer.dryMix)
  for (const { id } of doc.tracks) {
    await pause()
    meter.hear(id, [renderer.dryTrack(id)])
  }
  await pause()
  return meter.figures([left, right])
}
