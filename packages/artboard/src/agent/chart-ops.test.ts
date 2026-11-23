// SPDX-License-Identifier: Apache-2.0
// The animation ops on charts (docs/spec/motion/build-batches.md, Chart focus).
import { describe, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { createChart } from '../chart/data'
import { createDocument, createShape } from '../utils/factory'
import { ANIMATION_NOTES, applySlideOp, SLIDE_OP_SCHEMAS } from './slide-ops'

function doc() {
  const d = createDocument({ name: 'Chart', width: 1920, height: 1080 })
  d.pages[0]!.elements.push(
    Object.assign(createChart({ type: 'column' }), { id: 'chart' }),
    Object.assign(createShape(), { id: 'box' }),
  )
  return d
}

describe('chart effects in the animation ops', () => {
  it('the animation ops take chart effects on charts and check chart-focus stops', () => {
    const d = doc()
    const add = SLIDE_OP_SCHEMAS.addAnimation.parse({
      op: 'addAnimation',
      id: 'chart',
      effect: 'chart-focus',
      duration: 3000,
      params: { stops: '0:1 900:3/2 2000:-' },
    })
    applySlideOp(d, add)
    applySlideOp(d, { op: 'addAnimation', id: 'chart', effect: 'chart-grow' })
    const chart = d.pages[0]!.elements.find((e) => e.id === 'chart')!
    expect(effectsOf(chart).map((a) => [a.effect, a.params?.stops])).toEqual([
      ['chart-focus', '0:1 900:3/2 2000:-'],
      ['chart-grow', undefined],
    ])
    // not on other elements
    expect(() => applySlideOp(d, { op: 'addAnimation', id: 'box', effect: 'chart-focus' })).toThrow(
      /for charts/,
    )
    // stops that do not read, or that name what the chart does not have, are refused
    const bad = (stops: string) => () =>
      applySlideOp(d, { op: 'setAnimation', id: 'chart', index: 0, params: { stops } })
    expect(bad('0:1 400:x')).toThrow(/"400:x" does not read/)
    expect(bad('900:1 400:2')).toThrow(/"400:2" does not read/)
    // four categories and three series
    expect(bad('0:4')).toThrow(/categories 0-3 and series 0-2/)
    expect(bad('0:1/3')).toThrow(/series 0-2/)
    expect(bad('0:1~5')).toThrow(/series 0-2/)
    expect(effectsOf(chart)[0]!.params?.stops).toBe('0:1 900:3/2 2000:-')
    // the guide describes it
    const note = ANIMATION_NOTES.find((n) => n.startsWith('chart-focus'))!
    for (const word of [
      'params.stops',
      'c/s',
      '~k',
      'params.dim',
      'params.seriesDim',
      'params.glide',
      'params.blend',
      'params.line',
      'params.band',
    ])
      expect(note).toContain(word)
  })
})
