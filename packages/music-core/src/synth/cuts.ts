// SPDX-License-Identifier: Apache-2.0
/**
 * Cut tails (docs/spec/music/format-ops.md, setSectionMix cutTails): at the start of a
 * section with `cutTails`, the sound still ringing from before stops with a 5 ms fade.
 * A track's segments that reach past the cut fade out there (render.ts); the reverb's
 * network fades its old tail out and starts again at rest, so it takes only the section's
 * own sound. Both stay linear in the send bus, so the editor's renderer can still patch
 * the reverb with the reverb of a difference.
 */
import { secondsAt, type Arrangement } from '../arrange'
import type { MusicDoc, Section, Track } from '../model'
import { reverbState, reverberateFrom, type ReverbPlan } from './reverb'

export const CUT_FADE_SECONDS = 0.005

interface TailCuts {
  /** piece samples where the reverb's tail is cut, increasing */
  reverb: number[]
  /** per track id: piece samples where its notes from before are cut, increasing */
  tracks: Map<string, number[]>
}

const cutsTrack = (section: Section, track: Track) =>
  !!(section.cutTails || section.mix?.[track.id]?.cutTails)

/** The cut points of a score: every start of a section (each pass) that cuts. */
export function tailCuts(doc: MusicDoc, arrangement: Arrangement, sr: number): TailCuts {
  const cuts: TailCuts = { reverb: [], tracks: new Map() }
  arrangement.bars.forEach((t, i) => {
    const before = arrangement.bars[i - 1]
    if (!i || (before!.section === t.section && before!.pass === t.pass)) return
    const section = t.section
    const at = Math.round(secondsAt(arrangement, t.start) * sr)
    let all = doc.tracks.length > 0
    for (const track of doc.tracks) {
      if (!cutsTrack(section, track)) {
        all = false
        continue
      }
      const list = cuts.tracks.get(track.id)
      if (list) list.push(at)
      else cuts.tracks.set(track.id, [at])
    }
    if (all) cuts.reverb.push(at)
  })
  return cuts
}

export const fadeSamples = (sr: number) => Math.max(1, Math.round(CUT_FADE_SECONDS * sr))

/**
 * A segment's fade before the first cut after its first note: [from, to) as offsets into
 * it (it ends at `to`, the cut), or undefined when it ends before the cut. A sung phrase starts
 * before its first note, by its consonants.
 */
export function segmentCut(
  cuts: number[] | undefined,
  start: number,
  length: number,
  fade: number,
  firstNote = start,
): [number, number] | undefined {
  const at = cuts?.find((c) => c > firstNote)
  return at !== undefined && at < start + length
    ? [Math.max(0, at - fade - start), at - start]
    : undefined
}

/** Fade rendered samples out over [from, to); they end at `to`. */
export function fadeOut(samples: Float32Array, [from, to]: [number, number]): Float32Array {
  const out = samples.length > to ? samples.slice(0, to) : samples
  for (let i = from; i < out.length; i++) out[i] = out[i]! * ((to - i - 1) / (to - from))
  return out
}

/**
 * The reverb with its tail cut at `cuts`: the network's output fades out over the 5 ms
 * before a cut and the network starts again at rest there. It runs over the piece in
 * consecutive spans from its sample `at`, whatever buffers hold them. Without cuts it is the
 * plain network (the same calls, the same samples).
 */
export class CutReverb {
  private state
  private next = 0
  private readonly fade: number

  constructor(
    private readonly plan: ReverbPlan,
    private readonly cuts: readonly number[],
    private at: number,
    sr: number,
  ) {
    this.state = reverbState(plan)
    this.fade = fadeSamples(sr)
    // cuts at or before the first sample run do not apply: the network starts at rest there
    while (this.next < cuts.length && cuts[this.next]! <= at) this.next++
  }

  /** Run `count` send samples from send index `from`, adding `gain ×` the output at index − `outFrom`. */
  process(
    sendL: ArrayLike<number>,
    sendR: ArrayLike<number>,
    from: number,
    count: number,
    outL: Float32Array | Float64Array,
    outR: Float32Array | Float64Array,
    outFrom: number,
    gain: number,
  ): void {
    const end = from + count
    // the piece's sample at send index 0
    const base = this.at - from
    this.at += count
    for (let pos = from; pos < end;) {
      if (this.next < this.cuts.length && this.cuts[this.next]! - base === pos) {
        this.state = reverbState(this.plan)
        this.next++
      }
      const cut = this.next < this.cuts.length ? this.cuts[this.next]! - base : Infinity
      const fadeFrom = cut - this.fade
      if (pos < fadeFrom) {
        const stop = Math.min(end, fadeFrom)
        reverberateFrom(
          this.plan,
          this.state,
          sendL,
          sendR,
          pos,
          stop - pos,
          outL,
          outR,
          outFrom,
          gain,
        )
        pos = stop
        continue
      }
      // inside the fade before a cut: the output ramps down to nothing at the cut
      const stop = Math.min(end, cut)
      const n = stop - pos
      const tmpL = new Float64Array(n)
      const tmpR = new Float64Array(n)
      reverberateFrom(this.plan, this.state, sendL, sendR, pos, n, tmpL, tmpR, pos, gain)
      for (let j = 0; j < n; j++) {
        const o = pos + j - outFrom
        if (o < 0 || o >= outL.length) continue
        const g = (cut - (pos + j) - 1) / this.fade
        outL[o] = outL[o]! + tmpL[j]! * g
        outR[o] = outR[o]! + tmpR[j]! * g
      }
      pos = stop
    }
  }
}
