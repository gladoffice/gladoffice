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

/**
 * Measures `doc` from its start to the score's end, where `music render` ends. `renderer`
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
    bar: bars[starts.filter((at) => at <= a / rate + 0.01).length - 1]!.bar,
    from: a / rate,
    seconds: seconds((b - a) / rate),
  }))
  const loud = metered(mix)
  const dry = metered(renderer.dryMix)
  const tracks: { id: string; events: { bar: number }[]; meter: typeof dry }[] = []
  for (const { track, events } of arrangement.tracks) {
    await pause()
    tracks.push({ id: track.id, events, meter: metered([renderer.dryTrack(track.id)]) })
  }
  await pause()
  const levels = (of: typeof tracks, from: number, to: number): TrackLevels =>
    Object.fromEntries(
      of
        .map(({ id, meter }) => [id, round(meter.lufs(from, to) - dry.lufs(from, to))] as const)
        .sort((a, b) => (b[1] ?? -Infinity) - (a[1] ?? -Infinity)),
    )

  const firsts = bars.flatMap((bar, i) =>
    i && bars[i - 1]!.section === bar.section && bars[i - 1]!.pass === bar.pass ? [] : [i],
  )
  return {
    seconds: seconds(end),
    lufs: round(loud.lufs()),
    truePeakDb: round(20 * Math.log10(truePeak(mix))),
    tracks: levels(tracks, 0, end),
    sections: firsts.map((first, i) => {
      const next = firsts[i + 1] ?? bars.length
      const from = starts[first]!
      const to = starts[next] ?? end
      const playing = tracks.filter((t) => t.events.some((e) => e.bar >= first && e.bar < next))
      const quiet = silences.filter((s) => s.from >= from && s.from < to)
      return {
        section: bars[first]!.section.id,
        bars: [first + 1, next],
        from: seconds(from),
        to: seconds(to),
        lufs: round(loud.lufs(from, to)),
        tracks: levels(playing, from, to),
        ...(quiet.length ? { silences: quiet.map((s) => ({ ...s, from: seconds(s.from) })) } : {}),
      }
    }),
  }
}
