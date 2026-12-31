// SPDX-License-Identifier: Apache-2.0
// Synthesized sounds and the built-ins' metadata (docs/spec/sound-effects.md, Placed and
// synthesized sounds).
import { describe, expect, it } from 'vitest'
import { renderSfx, SFX_IDS } from '../src/sfx/index'
import { peakFrame } from '../src/sfx/measure'
import { SFX_META } from '../src/sfx/meta'
import { pitchHz, renderSynth, SYNTH_PARAM_NAMES, SYNTH_RECIPES } from '../src/sfx/synth'
import { validSynthParams } from '../src/sfx/synth-check'
import { hash32 } from '../src/synth/prng'
import { META_RATE, soundMeta } from '../scripts/sfx-meta'

/** FNV-1a over the samples' bits */
const hashOf = (x: Float32Array) =>
  hash32(
    Array.from(new Uint32Array(x.buffer, x.byteOffset, x.length), (v) => v.toString(36)).join(','),
  )

/** zero crossings per second over [from, to) seconds: about twice the frequency of a sine */
function crossings(x: Float32Array, rate: number, from: number, to: number): number {
  let count = 0
  for (let i = Math.round(from * rate) + 1; i < Math.round(to * rate); i++)
    if (x[i - 1]! < 0 !== x[i]! < 0) count++
  return count / (to - from)
}

const errorOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (err) {
    return (err as Error).message
  }
  return ''
}

/** pinned at 48 kHz, seed 7, default params: a change to a recipe shows here */
const PINNED: Record<string, number> = {}

describe('insertSynth recipes', () => {
  it('each recipe renders the same samples for the same params and seed', () => {
    const seen = new Set<number>()
    for (const recipe of SYNTH_RECIPES) {
      const a = renderSynth(recipe, {}, 48_000, 7)
      const b = renderSynth(recipe, {}, 48_000, 7)
      expect(hashOf(a), recipe).toBe(hashOf(b))
      PINNED[recipe] = hashOf(a)
      seen.add(hashOf(a))
      // every rate renders, finite
      for (const rate of [8000, 22_050, 44_100])
        expect(renderSynth(recipe, {}, rate, 7).every(Number.isFinite), `${recipe}@${rate}`).toBe(
          true,
        )
      // the noisy recipes change with the seed, the others do not
      const other = hashOf(renderSynth(recipe, {}, 48_000, 8))
      if (recipe === 'noise' || recipe === 'impact' || recipe === 'tick')
        expect(other, recipe).not.toBe(hashOf(a))
      else expect(other, recipe).toBe(hashOf(a))
    }
    expect(seen.size).toBe(SYNTH_RECIPES.length)
    expect(PINNED).toMatchInlineSnapshot(`
      {
        "bell": 2352317549,
        "impact": 4078663833,
        "noise": 2464293678,
        "pluck": 3369761821,
        "tick": 2371262931,
        "tone": 1860646401,
      }
    `)
  })

  it('a recipe peaks at exactly 1 before gain', () => {
    for (const recipe of SYNTH_RECIPES) {
      const x = renderSynth(recipe, {}, 44_100, 3)
      expect(
        x.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
        recipe,
      ).toBe(1)
    }
  })

  it('each recipe takes only its own params and names the range', () => {
    expect(errorOf(() => renderSynth('tone', { frq: 400 }))).toMatch(
      /params\.frq: tone takes freq.*did you mean "freq"/,
    )
    expect(errorOf(() => renderSynth('pluck', { q: 2 }))).toContain('pluck takes freq, partials')
    expect(errorOf(() => renderSynth('tone', { decay: 40 }))).toContain(
      'params.decay: must be from 0 to 30',
    )
    expect(errorOf(() => renderSynth('noise', { filter: 'notch' }))).toContain('band, low, high')
    expect(errorOf(() => renderSynth('bell', { ratios: [1, 99] }))).toContain('params.ratios')
    expect(errorOf(() => renderSynth('pluck', { partials: [[1, 1]] }))).toContain('params.partials')
    expect(errorOf(() => renderSynth('tone', { freq: 'H9' }))).toContain('note name')
    expect(errorOf(() => renderSynth('tine'))).toContain('did you mean "tone"')
    // the op schema lists every name some recipe takes
    expect(SYNTH_PARAM_NAMES).toContain('noiseLevel')
    expect(new Set(SYNTH_PARAM_NAMES).size).toBe(SYNTH_PARAM_NAMES.length)
  })

  it('the synth check takes what renderSynth takes', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['tone', {}],
      ['tone', { freq: 'A4', toFreq: 220, curve: 'smooth', harmonics: [1, 0.5] }],
      ['noise', { filter: 'low', q: 4 }],
      ['pluck', { partials: [[1, 1, 0.2]] }],
      ['bell', { ratios: [1, 2.7], amps: [1, 0.5] }],
      ['impact', { noiseLevel: 2 }],
      ['tick', { decay: 0.01 }],
      ['tone', { frq: 400 }],
      ['tone', { decay: 40 }],
      ['noise', { filter: 'notch' }],
      ['bell', { ratios: [1, 99] }],
      ['pluck', { partials: [[1, 1]] }],
      ['tone', { freq: 'H9' }],
      ['tine', {}],
    ]
    for (const [recipe, params] of cases) {
      const renders = errorOf(() => renderSynth(recipe, params, 8000)) === ''
      expect(validSynthParams(recipe, params), `${recipe} ${JSON.stringify(params)}`).toBe(renders)
    }
    expect(validSynthParams('tone', undefined)).toBe(true)
    expect(validSynthParams('tone', 'loud')).toBe(false)
    expect(validSynthParams('tone', [1])).toBe(false)
  })

  it('a note name or MIDI string is a frequency', () => {
    expect(pitchHz('A4')).toBe(440)
    expect(pitchHz('69')).toBe(440)
    expect(pitchHz('a3')).toBe(220)
    expect(pitchHz('C#5')).toBeCloseTo(554.365, 2)
    expect(pitchHz('Bb3')).toBeCloseTo(233.082, 2)
    expect(pitchHz('X1')).toBeUndefined()
    expect(pitchHz('200')).toBeUndefined()
    expect(hashOf(renderSynth('bell', { freq: 'A4' }))).toBe(
      hashOf(renderSynth('bell', { freq: 440 })),
    )
  })

  it('lengths, glides and pitch follow the parameters', () => {
    const rate = 48_000
    // tone: length attack + 5·decay by default; a glide ends on toFreq
    expect(renderSynth('tone', { attack: 0.01, decay: 0.1 }, rate)).toHaveLength(0.51 * rate)
    expect(renderSynth('tone', { decay: 0 }, rate)).toHaveLength(rate)
    const sweep = renderSynth(
      'tone',
      { freq: 500, toFreq: 2000, glide: 0.2, length: 0.5, decay: 0 },
      rate,
    )
    expect(crossings(sweep, rate, 0.3, 0.45)).toBeCloseTo(4000, -2)
    expect(crossings(sweep, rate, 0, 0.02)).toBeLessThan(1400)
    // the ratio (the variation's pitch) scales every frequency
    const up = renderSynth('tone', { freq: 1000, decay: 0, length: 0.2 }, rate, 0, 2 ** (1 / 12))
    expect(crossings(up, rate, 0.05, 0.15) / 2).toBeCloseTo(1000 * 2 ** (1 / 12), -1)
    // noise: a low filter keeps the lows, a high one the highs
    const low = renderSynth('noise', { filter: 'low', freq: 300, decay: 0, length: 0.3 }, rate, 1)
    const high = renderSynth(
      'noise',
      { filter: 'high', freq: 6000, decay: 0, length: 0.3 },
      rate,
      1,
    )
    expect(crossings(low, rate, 0.05, 0.25)).toBeLessThan(crossings(high, rate, 0.05, 0.25) / 4)
    // tick: short; pluck and bell: as long as their slowest partial needs
    expect(renderSynth('tick', {}, rate).length).toBe(0.0325 * rate)
    expect(renderSynth('pluck', {}, rate).length).toBe(Math.round(1.402 * rate))
    expect(renderSynth('bell', { decay: 0.2 }, rate).length).toBe(Math.round(1.002 * rate))
  })

  it('a peak is the energy centre of the loudest 10 ms', () => {
    const rate = 48_000
    const x = new Float32Array(rate)
    x[30_000] = 1
    expect(peakFrame(x, rate)).toBe(30_000)
    // a swell peaking at 0.3 s
    const swell = Float32Array.from(
      { length: rate },
      (_, i) => Math.sin(i / 3) * Math.exp(-(((i / rate - 0.3) / 0.05) ** 2)),
    )
    expect(Math.abs(peakFrame(swell, rate) - 0.3 * rate)).toBeLessThan(0.01 * rate)
    expect(peakFrame(new Float32Array(100), rate)).toBe(0)
  })
})

describe('built-in sound metadata', () => {
  it("the built-ins' metadata matches fresh renders (a sample of ids)", () => {
    // a sample: every built-in takes about 20 s under load; the script renders them all.
    // The later sounds load by group: sfx2.test.ts has them
    const ids = SFX_IDS.slice(0, 101)
    const sample = ids.filter((_, i) => i % 9 === 0)
    for (const id of sample) {
      const fresh = soundMeta(renderSfx(id, META_RATE, { cache: false }), META_RATE)
      const kept = SFX_META[id]
      expect(fresh.seconds, id).toBeCloseTo(kept.seconds, 3)
      expect(Math.abs(fresh.peak - kept.peak), id).toBeLessThanOrEqual(0.001)
      expect(fresh.band[0], id).toBeCloseTo(kept.band[0], -1)
      expect(fresh.band[1], id).toBeCloseTo(kept.band[1], -1)
      expect(fresh.centroid, id).toBeCloseTo(kept.centroid, -1)
    }
  })
})
