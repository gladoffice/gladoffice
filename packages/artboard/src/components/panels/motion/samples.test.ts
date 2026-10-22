// SPDX-License-Identifier: Apache-2.0
// The picker's previews (docs/spec/editors.md, Animate panel): every entry plays on a sample.
import { describe, expect, it } from 'vitest'
import { CAMERA_ROWS, EFFECT_ROWS } from '../../../animation/catalogue'
import { SAMPLE_ID, cameraSample, effectSample, sampleTimeline } from './samples'

describe('previews', () => {
  it('every effect previews on its sample with the engine', () => {
    for (const row of EFFECT_ROWS) {
      if (row.group === 'media' || row.preview === 'none') continue
      const tl = sampleTimeline(effectSample(row))
      const steps = [...tl.auto, ...(tl.loops ?? [])]
      expect(
        steps.some((s) => s.id === SAMPLE_ID && s.effect === row.id),
        row.id,
      ).toBe(true)
    }
  })

  it('a preview plays the parameters it is given', () => {
    const rise = EFFECT_ROWS.find((r) => r.id === 'rise')!
    const page = effectSample(rise, { distance: 80 })
    expect(page.elements[0]!.animation?.params).toEqual({ distance: 80 })
  })

  it('loops preview as loops, at most 2.4 s a run', () => {
    const kb = EFFECT_ROWS.find((r) => r.id === 'ken-burns')!
    const tl = sampleTimeline(effectSample(kb))
    expect(tl.loops?.[0]?.duration).toBe(2400)
  })

  it('every camera move previews its layers parting', () => {
    for (const row of CAMERA_ROWS) {
      const tl = sampleTimeline(cameraSample(row))
      expect(tl.camera?.length, row.id).toBeGreaterThan(0)
    }
  })
})
