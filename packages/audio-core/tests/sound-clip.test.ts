// SPDX-License-Identifier: Apache-2.0
// A synthesized sound as a video's clip (docs/spec/sound-effects.md, Synthesized clips in a
// video).
import { describe, expect, it } from 'vitest'
import { peakFrame } from '@gladoffice/music-core/sfx-measure'
import { renderSynth } from '@gladoffice/music-core/sfx-synth'
import { renderSynthClip, synthClipFromOp } from '../src/sound-clip'
import { seedOf } from '../src/sound-shape'
import { SOUND_OPS } from '../src/ops-sound'
import { SYNTH_RANGES } from '../src/synth-clip'
import { peak } from './helpers'

const RATE = 48_000
const ms = (frames: number) => (frames / RATE) * 1000

const errorOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (err) {
    return (err as Error).message
  }
  return ''
}

describe('synthesized clips', () => {
  it('synthClipFromOp places the onset, the peak or the end on at', () => {
    const op = { op: 'insertSynth', recipe: 'bell', params: { decay: 0.3 }, seed: 4, at: 2 }
    const mono = renderSynth('bell', { decay: 0.3 }, RATE, 4)
    const onset = synthClipFromOp(op)
    expect(onset).toEqual({
      start: 2000,
      duration: Math.ceil(ms(mono.length)),
      synth: { recipe: 'bell', params: { decay: 0.3 }, seed: 4, gainDb: -6 },
      name: 'Bell',
    })
    const atPeak = synthClipFromOp({ ...op, align: 'peak' })
    expect(atPeak.start).toBe(Math.round(2000 - ms(peakFrame(mono, RATE))))
    const atEnd = synthClipFromOp({ ...op, align: 'end', name: 'Ding' })
    expect(atEnd.start).toBe(Math.round(2000 - ms(mono.length)))
    expect(atEnd.name).toBe('Ding')
    // a start before 0: the clip starts at 0, the part before it dropped by its offset
    const early = synthClipFromOp({ ...op, at: 0.1, align: 'end' })
    expect(early.start).toBe(0)
    expect(early.offset).toBe(-Math.round(100 - ms(mono.length)))
    expect(early.duration).toBe(onset.duration - early.offset!)
  })

  it('synthClipFromOp takes the default seed from the op, as insertSynth does', () => {
    const op = { recipe: 'noise', at: 1.5, pan: 0.4, gainDb: -12 }
    const clip = synthClipFromOp(op)
    expect(clip.synth).toEqual({
      recipe: 'noise',
      seed: seedOf({ op: 'insertSynth', ...op }),
      gainDb: -12,
      pan: 0.4,
    })
    expect(synthClipFromOp({ ...op, op: 'insertSynth' }).synth.seed).toBe(clip.synth.seed)
    expect(synthClipFromOp({ ...op, at: 2 }).synth.seed).not.toBe(clip.synth.seed)
  })

  it('synthClipFromOp refuses vary and reverbSend', () => {
    const op = { op: 'insertSynth', recipe: 'tick', at: 1 }
    expect(errorOf(() => synthClipFromOp({ ...op, vary: 0.3 }))).toContain('vary')
    expect(errorOf(() => synthClipFromOp({ ...op, reverbSend: 0.2 }))).toContain('reverbSend')
    expect(errorOf(() => synthClipFromOp({ ...op, mode: 'insert' }))).toContain('mode')
    expect(errorOf(() => synthClipFromOp({ ...op, op: 'insertSound' }))).toContain('insertSynth')
    expect(errorOf(() => synthClipFromOp({ ...op, params: { decay: 99 } }))).toContain(
      'params.decay',
    )
    expect(errorOf(() => synthClipFromOp({ ...op, gainDb: 20 }))).toContain('gainDb')
    expect(errorOf(() => synthClipFromOp({ ...op, pan: 2 }))).toContain('pan')
    expect(errorOf(() => synthClipFromOp({ ...op, seed: 1.5 }))).toContain('seed')
    expect(errorOf(() => synthClipFromOp({ ...op, at: -1 }))).toContain('at')
    expect(errorOf(() => synthClipFromOp({ ...op, align: 'middle' }))).toContain('align')
    expect(errorOf(() => synthClipFromOp({ recipe: 'tick' }))).toContain('at')
  })

  it('renderSynthClip peaks at gainDb and pans by the Pan law', () => {
    const synth = { recipe: 'tone' as const, params: { freq: 440 }, seed: 1, gainDb: -12 }
    const centred = renderSynthClip(synth, RATE)
    expect(centred).toHaveLength(1)
    expect(peak(centred[0]!)).toBeCloseTo(10 ** (-12 / 20), 5)
    const [left, right] = renderSynthClip({ ...synth, pan: 0.5 }, RATE)
    // the near side keeps the level, the far side √2·cos((|p| + 1)·π/4)
    expect(peak(right!)).toBeCloseTo(10 ** (-12 / 20), 5)
    expect(peak(left!) / peak(right!)).toBeCloseTo(Math.SQRT2 * Math.cos((1.5 * Math.PI) / 4), 5)
    const hard = renderSynthClip({ ...synth, pan: -1 }, RATE)
    expect(peak(hard[1]!)).toBe(0)
  })
})

describe('synthesized clip ranges', () => {
  it("a clip's gain and pan ranges are insertSynth's", () => {
    const fields = SOUND_OPS.insertSynth.fields as unknown as Record<
      string,
      { minimum?: number; maximum?: number } | undefined
    >
    for (const key of ['gainDb', 'pan'] as const)
      expect({ minimum: fields[key]?.minimum, maximum: fields[key]?.maximum }).toEqual(
        SYNTH_RANGES[key],
      )
  })
})

describe('synthesized clips a file holds', () => {
  it('a clip whose parameters its recipe refuses renders as silence', () => {
    const [mono] = renderSynthClip(
      { recipe: 'impact', params: { frq: 80 }, seed: 1, gainDb: -6 },
      RATE,
    )
    expect(mono).toEqual(new Float32Array(1))
  })
})
