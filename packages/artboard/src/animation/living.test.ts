// SPDX-License-Identifier: Apache-2.0
// Living Photo in the motion engine with its switch off (Vitest's default;
// docs/spec/living-photo.md, 1 and 2): the effect is registered and saved, but nothing plays,
// lists or loads.
import { describe, expect, it } from 'vitest'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { createImage, createPage } from '../utils/factory'
import type { ElementAnimation, ImageElement, Page } from '../types'
import { effectsFor, effectRow } from './catalogue'
import { EFFECTS } from './effects/index'
import { isLiving, livingCrop } from './living'
import { liveLivingRuntime, loadLivingRuntime } from './living-runtime'
import { livingStill } from './living-still'
import { buildTimeline } from './timeline'

const clock: ElementAnimation = {
  effect: 'living-photo',
  trigger: 'loop',
  duration: 15000,
  delay: 0,
  order: 0,
  params: { still: 0 },
}
const photo = (over: Partial<ImageElement> = {}): ImageElement => ({
  ...createImage({ src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300 }),
  id: 'sea',
  naturalAspect: 4 / 3,
  living: { v: 1, seed: 1, layers: [{ kind: 'glow', amount: 0.5 }] },
  animation: { ...clock },
  ...over,
})
const page = (el: ImageElement): Page => ({ ...createPage(), elements: [el] })

describe('Living Photo, switch off', () => {
  it('the switch is off by default in unit tests', () => {
    expect(FEATURE_LIVING).toBe(false)
  })

  it('the living-photo effect is a 15 s loop that carries its phase, still under reduced motion', () => {
    const e = EFFECTS['living-photo']!
    expect(e).toMatchObject({
      kind: 'loop',
      duration: 15000,
      params: { still: 0 },
      reduced: 'none',
    })
    expect(e.pptx).toBeNull()
    expect(e.keyframes!({} as never)).toEqual([
      { o: 0, ph: 0 },
      { o: 1, ph: 1 },
    ])
  })

  it('the catalogue has a row for images only, listed nowhere with the switch off', () => {
    expect(effectRow('living-photo')).toMatchObject({ group: 'loop', only: ['image'] })
    const listed = effectsFor({ category: 'presentation', trigger: 'loop', types: ['image'] })
    expect(listed.map((r) => r.id)).not.toContain('living-photo')
  })

  it('off, a living picture is a plain picture: no plan, no still, no runtime', async () => {
    const el = photo()
    expect(isLiving(el)).toBe(false)
    expect(isLiving(el, true)).toBe(true)
    const step = buildTimeline(page(el), { width: 800, height: 600, seed: 'x' }).loops![0]!
    expect(step.effect).toBe('living-photo')
    expect(step.lp).toBeUndefined()
    expect(liveLivingRuntime()).toBeNull()
    expect(await loadLivingRuntime()).toBeNull()
    expect(await livingStill(el)).toBeNull()
  })

  it('the crop is the part of the photo the box shows, mirrored with the flips', () => {
    // a 4:3 photo in a 400 × 300 box at 2× zoom, panned to the right edge
    const el = photo({ cropScale: 2, cropX: 1, cropY: 0.5 })
    expect(livingCrop(el).map((n) => +n.toFixed(3))).toEqual([0.5, 0.25, 0.5, 0.5])
    expect(livingCrop({ ...el, flipH: true }).map((n) => +n.toFixed(3))).toEqual([
      0, 0.25, 0.5, 0.5,
    ])
    expect(livingCrop(photo())).toEqual([0, 0, 1, 1])
  })
})
