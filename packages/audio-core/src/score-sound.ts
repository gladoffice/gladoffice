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

/** LU of each track against the mix of the tracks, loudest first; null: it is not heard */
type TrackLevels = Record<string, number | null>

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

const round = (x: number, digits = 1) =>
  Number.isFinite(x) ? Math.round(x * 10 ** digits) / 10 ** digits : null
const seconds = (x: number) => round(x, 2)!
const loudestFirst = (levels: Map<string, number | null>): TrackLevels =>
  Object.fromEntries([...levels].sort((a, b) => (b[1] ?? -Infinity) - (a[1] ?? -Infinity)))

/**
 * Measures `doc` from its start to the score's end, as `music render` writes it. `renderer`
 * renders only what it does not hold already. `pause` runs between the steps, for a Worker
 * to hear its messages; what it throws ends the measurement.
 */
export async function measureScore(
  renderer: MusicRenderer,
  doc: MusicDoc,
  pause: () => Promise<void> | void = () => {},
): Promise<ScoreSound> {
  const { left, right, sampleRate: rate } = renderer.update(doc)
  await pause()
  const arrangement = arrange(playedScore(doc))
  const { bars } = arrangement
  const end = secondsAt(arrangement, arrangement.totalBeats)
  const starts = bars.map((bar) => secondsAt(arrangement, bar.start))
  const toEnd = (x: Channels) => x.map((c) => c.subarray(0, Math.round(end * rate)))
  const metered = (x: Channels) => {
    const meter = loudnessMeter(rate, x.length)
    meter.add(toEnd(x))
    return meter
  }
  const mix = toEnd([left, right])
  const silences = quietStretches(mix, rate, SILENCE_DBFS, SILENCE_SECONDS).map(([a, b]) => ({
    from: a / rate,
    seconds: (b - a) / rate,
  }))

  const firsts = bars.flatMap((bar, i) =>
    i && bars[i - 1]!.section === bar.section && bars[i - 1]!.pass === bar.pass ? [] : [i],
  )
  const levels = (playing: { track: { id: string } }[]) =>
    new Map<string, number | null>(playing.map(({ track }) => [track.id, null]))
  const spans = firsts.map((first, i) => {
    const next = firsts[i + 1] ?? bars.length
    const playing = arrangement.tracks.filter(({ events }) =>
      events.some((e) => e.bar >= first && e.bar < next),
    )
    return { first, next, from: starts[first]!, to: starts[next] ?? end, tracks: levels(playing) }
  })
  const whole = { from: 0, to: end, tracks: levels(arrangement.tracks) }
  const loud = metered(mix)
  const dry = metered(renderer.dryMix)
  for (const id of whole.tracks.keys()) {
    await pause()
    const track = metered([renderer.dryTrack(id)])
    for (const { from, to, tracks } of [whole, ...spans])
      if (tracks.has(id)) tracks.set(id, round(track.lufs(from, to) - dry.lufs(from, to)))
  }
  await pause()

  return {
    seconds: seconds(end),
    lufs: round(loud.lufs()),
    truePeakDb: round(20 * Math.log10(truePeak(mix))),
    tracks: loudestFirst(whole.tracks),
    sections: spans.map(({ first, next, from, to, tracks }) => {
      const quiet = silences.filter((s) => s.from >= from && s.from < to)
      return {
        section: bars[first]!.section.id,
        bars: [first + 1, next],
        from: seconds(from),
        to: seconds(to),
        lufs: round(loud.lufs(from, to)),
        tracks: loudestFirst(tracks),
        ...(quiet.length
          ? {
              silences: quiet.map((s) => ({
                bar: bars[starts.filter((at) => at <= s.from + 0.01).length - 1]!.bar,
                from: seconds(s.from),
                seconds: seconds(s.seconds),
              })),
            }
          : {}),
      }
    }),
  }
}
