// SPDX-License-Identifier: Apache-2.0
/**
 * Every stem of a song written, one held at a time (docs/spec/music/synthesizer.md, Stems):
 * the loop the editor (which renders in a Worker) and the CLI share. It loads no synthesizer.
 */
import type { StereoBuffer } from './synth/render'
import { LOSSY_KNEE } from './synth/lossy-headroom'

/** a rendered stem on its way to a file */
export interface StemPart extends StereoBuffer {
  /** the track's id */
  id: string
  /** how many stems the song has */
  count: number
  /** its loudest sample, for a lossy format its true peak (`stemPeak`) */
  peak: number
}

/**
 * Renders stem after stem and hands each to `keep`. A stem has no limiter, so it can be louder
 * than its file can hold: then every stem is written again at one lower gain, which keeps their
 * balance; `keep` hears those indexes a second time. Returns how many stems there are and that
 * gain in dB (0 as a rule).
 */
export async function writeStems(options: {
  lossy: boolean
  /** null when no track sounds */
  render: (
    index: number,
    progress: (share: number) => void,
  ) => Promise<StemPart | null> | StemPart | null
  keep: (stem: StemPart, index: number) => Promise<void>
  /** hears the share of the stems done; it starts again when they are written a second time */
  progress?: (share: number) => void
}): Promise<{ count: number; gainDb: number }> {
  const { lossy, render, keep, progress } = options
  // a lossy export leaves samples under its knee as they are (`lossyHeadroom`)
  const ceiling = lossy ? LOSSY_KNEE : 1
  let count = 1
  let gain = 1
  for (;;) {
    let allowed = gain
    for (let i = 0; i < count; i++) {
      const stem = await render(i, (share) => progress?.((i + share) / count))
      if (!stem) return { count: 0, gainDb: 0 }
      count = stem.count
      if (gain === 1) allowed = Math.min(allowed, ceiling / stem.peak)
      // too loud: the rest is only listened to, then all are written lower
      if (allowed < gain) continue
      if (gain < 1)
        for (const side of [stem.left, stem.right])
          for (let k = 0; k < side.length; k++) side[k] = side[k]! * gain
      await keep(stem, i)
    }
    if (allowed === gain) return { count, gainDb: 20 * Math.log10(gain) }
    gain = allowed
  }
}
