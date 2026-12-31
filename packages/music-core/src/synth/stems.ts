// SPDX-License-Identifier: Apache-2.0
/**
 * Stems (docs/spec/music/synthesizer.md, Stems): each track of a score rendered alone, as it
 * sounds in the mix before the compressor and the limiter. One track is held at a time.
 */
import { volumeCurveGain } from '@gladoffice/gladformat/curve'
import { arrange } from '../arrange'
import type { MusicDoc, Track } from '../model'
import { playedScore } from '../played-track'
import { truePeak } from '../true-peak'
import { CutReverb, tailCuts } from './cuts'
import { outputStage } from './master'
import {
  SAMPLE_RATE,
  renderLength,
  renderSegment,
  segmentSpecs,
  trackGains,
  type StereoBuffer,
} from './render'
import { reverbPlan } from './reverb'

export interface StemOptions {
  /** the tracks that are muted, or silenced by another's solo, too */
  muted?: boolean
  /** seconds; default the end of the last tail, as a render of the mix */
  to?: number
  sampleRate?: number
}

export interface Stems {
  /** the tracks that sound, in the score's order */
  tracks: Track[]
  /** samples every stem lasts, from the first bar's start */
  length: number
  sampleRate: number
  /** `tracks[index]` alone; `progress` hears the share of it rendered */
  render(index: number, progress?: (share: number) => void): StereoBuffer
}

/** A stem's loudest sample; its true peak for a lossy format, which has no room above it. */
export function stemPeak({ left, right }: StereoBuffer, lossy: boolean): number {
  if (lossy) return truePeak([left, right])
  let peak = 0
  for (const side of [left, right]) for (const x of side) peak = Math.max(peak, Math.abs(x))
  return peak
}

export function scoreStems(score: MusicDoc, options: StemOptions = {}): Stems {
  const played = playedScore(score)
  const doc: MusicDoc = options.muted
    ? {
        ...played,
        tracks: played.tracks.map((t) => ({ ...t, mix: { ...t.mix, mute: false, solo: false } })),
      }
    : played
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  const arrangement = arrange(doc)
  const specs = segmentSpecs(doc, arrangement, sampleRate)
  const plan = reverbPlan(doc.master.reverb, sampleRate)
  // the whole score's length and cuts, whichever track is rendered: the stems line up
  const cuts = tailCuts(doc, arrangement, sampleRate).reverb
  const total = renderLength(specs, plan.tail)
  const length =
    options.to === undefined ? total : Math.min(total, Math.round(options.to * sampleRate))
  const heard = specs
    .map((spec) => ({ spec, gains: trackGains(doc, spec) }))
    .filter(
      ({ spec, gains }) =>
        (gains.dryL || gains.dryR) && (spec.volume?.some((p) => volumeCurveGain(p.value)) ?? true),
    )
  const tracks = doc.tracks.filter((track) => heard.some(({ spec }) => spec.track.id === track.id))
  // without the limiter's curve the master's drive and level are one gain: the stems add up
  const gain = outputStage({ ...doc.master, limiter: false })(1)
  return {
    tracks,
    length,
    sampleRate,
    render(index, progress) {
      const track = tracks[index]!
      const own = heard.filter(({ spec }) => spec.track.id === track.id)
      const left = new Float32Array(length)
      const right = new Float32Array(length)
      own.forEach(({ spec, gains }, done) => {
        const samples = renderSegment(spec, doc.seed, sampleRate)
        const n = Math.min(samples.length, length - spec.start)
        for (let i = 0; i < n; i++) {
          const x = samples[i]! * gain
          left[spec.start + i] = left[spec.start + i]! + x * gains.dryL
          right[spec.start + i] = right[spec.start + i]! + x * gains.dryR
        }
        // the reverb is the last step
        progress?.((done + 1) / (own.length + 1))
      })
      // The track's share of the reverb. Its send is its dry sound at one level, so the dry
      // buffers are the send bus too: the network takes each sample in before it adds to it.
      const wet = doc.master.reverb.wet * track.mix.reverbSend
      if (wet > 0)
        new CutReverb(plan, cuts, 0, sampleRate).process(
          left,
          right,
          0,
          length,
          left,
          right,
          0,
          wet,
        )
      progress?.(1)
      return { left, right, sampleRate }
    },
  }
}
