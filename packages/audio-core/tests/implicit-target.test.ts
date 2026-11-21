// SPDX-License-Identifier: Apache-2.0
// The implicit range and the mix target of a batch (docs/spec/audio.md, AI).
import { describe, expect, it } from 'vitest'
import { loudness } from '../src/effects'
import { mix } from '../src/mix'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine } from './helpers'

const RATE = 8000

function voice(seconds = 8, amp = 0.5) {
  const left = sine(440, seconds, RATE, amp)
  return AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
}

const at = (doc: AudioDoc, from: number, to: number) =>
  peak(doc.renderTrack('t1', Math.round(from * RATE), Math.round(to * RATE))[0]!)

describe('implicit targets', () => {
  it('only select sets the range later ops without from and to act on', async () => {
    const doc = voice()
    const result = await applyAudioOps(doc, [
      { op: 'fadeOut', from: 7, to: 8 },
      { op: 'gain', db: -6 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    // the gain reached the whole track, not only the faded second
    expect(at(doc, 1, 2)).toBeCloseTo(0.5 * 10 ** (-6 / 20), 2)

    const selected = voice()
    const second = await applyAudioOps(selected, [
      { op: 'select', from: 2, to: 3 },
      { op: 'fadeOut', from: 7, to: 8 },
      { op: 'gain', db: -6 },
    ])
    if ('failure' in second) throw new Error(second.failure.error)
    expect(at(selected, 2.1, 2.9)).toBeCloseTo(0.5 * 10 ** (-6 / 20), 2)
    expect(at(selected, 4, 5)).toBeCloseTo(0.5, 2)
  })

  it('normalize after a ranged fade in brings the whole track to the peak, not only the fade', async () => {
    // the corpus case: trim, a fade in over 0.5 s, then normalize without a range
    const doc = voice(10, 0.1)
    const result = await applyAudioOps(doc, [
      { op: 'trim', from: 1, to: 9 },
      { op: 'fadeIn', from: 0, to: 0.5 },
      { op: 'normalize', peakDb: -1 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const target = 10 ** (-1 / 20)
    // the rest of the track reaches the peak, and the fade stays a ramp below it
    expect(at(doc, 2, 7)).toBeCloseTo(target, 2)
    expect(at(doc, 0, 0.2)).toBeLessThan(0.5 * target)
    expect(at(doc, 0, 8)).toBeCloseTo(target, 2)
  })

  it('records say when the selection or the whole track applies', async () => {
    const doc = voice()
    const result = await applyAudioOps(doc, [
      { op: 'eq', low: 3 },
      { op: 'select', from: 2, to: 3 },
      { op: 'gain', db: -3 },
      { op: 'fadeIn', from: 0, to: 1 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.summary[0]).toContain('the whole track')
    expect(result.summary[2]).toContain('the selection')
    expect(result.summary[3]).not.toMatch(/the selection|the whole track/)
  })

  it('loudnessMatch without track or range brings the mix to the target, after addTrack too', async () => {
    const doc = voice(6, 0.1)
    const bed = sine(220, 6, RATE, 0.05)
    const result = await applyAudioOps(
      doc,
      [
        { op: 'addTrack', name: 'Bed', file: 'bed.wav' },
        { op: 'loudnessMatch', lufs: -16 },
      ],
      { load: async () => [bed, bed.slice()] },
    )
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.summary[1]).toContain('the mix')
    expect(Math.abs(loudness(mix(doc), RATE) - -16)).toBeLessThan(0.5)
  })

  it('loudnessMatch on the mix changes overlapping clips once', async () => {
    // two clips overlapping on one track (a sound laid over another)
    const source = [sine(440, 2, RATE, 0.1)]
    const clips = [
      { source, offset: 0, length: 2 * RATE, at: 0 },
      { source, offset: 0, length: 2 * RATE, at: RATE },
    ]
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('Layers', clips)])
    for (const ceiling of [undefined, -1]) {
      const copy = new AudioDoc(RATE, 1, doc.tracks)
      const result = await applyAudioOps(copy, [
        { op: 'loudnessMatch', lufs: -20, ...(ceiling ? { truePeakCeilingDb: ceiling } : {}) },
      ])
      if ('failure' in result) throw new Error(result.failure.error)
      expect(Math.abs(loudness(mix(copy), RATE) - -20)).toBeLessThan(0.3)
      expect(copy.length).toBe(3 * RATE)
    }
  })

  it('loudnessMatch on a selection acts on that range only', async () => {
    const doc = voice(6, 0.1)
    const result = await applyAudioOps(doc, [
      { op: 'select', from: 0, to: 3 },
      { op: 'loudnessMatch', lufs: -16 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(at(doc, 4, 5)).toBeCloseTo(0.1, 3)
    expect(at(doc, 1, 2)).toBeGreaterThan(0.13)
  })
})
