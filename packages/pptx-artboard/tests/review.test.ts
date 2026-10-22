// SPDX-License-Identifier: Apache-2.0
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createDocument, createShape } from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx } from '../src/index'

const fx = (extra: Record<string, unknown> = {}) =>
  ({ effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0, ...extra }) as never

describe('animation timing in PowerPoint', () => {
  it('steps that play together keep their delays from the step before', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Timing' })
    const shapes = [0, 1, 2, 3].map((i) =>
      createShape({ x: i * 300, y: 100, width: 200, height: 100 }),
    )
    shapes.forEach((s, i) => (s.animation = fx({ trigger: 'click', order: 1, delay: i ? 150 : 0 })))
    doc.pages[0]!.elements.push(...shapes)
    const bytes = (await exportPptx(doc)).bytes
    const slide = (await openPptx(bytes)).deck.slides[0]!
    // PowerPoint starts them at 0, 150, 300 and 450 ms after the click
    const starts = [...slide.bodySuffix.matchAll(/presetClass="entr"[^>]*>\s*<p:stCondLst><p:cond delay="(\d+)"/g)]
    expect(starts.map((m) => Number(m[1]))).toEqual([0, 150, 300, 450])
    expect(getSlideAnimations(slide).map((a) => a.delayMs)).toEqual([0, 150, 150, 150])
    // and back as they were
    const back = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back.map((e) => e.animation?.delay)).toEqual([0, 150, 150, 150])
  })
})

describe('wipes in PowerPoint', () => {
  it('a wipe from the bottom and a wipe out to the bottom keep their side', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Wipes' })
    const a = createShape({ x: 100, y: 100, width: 200, height: 100 })
    a.animation = fx({ effect: 'wipe', params: { from: 'bottom' } })
    const b = createShape({ x: 400, y: 100, width: 200, height: 100 })
    b.animation = fx({ effect: 'wipe-out', params: { to: 'bottom' }, order: 1 })
    doc.pages[0]!.elements.push(a, b)
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc.pages[0]!.elements
    expect(back.map((e) => [e.animation?.effect, e.animation?.params])).toEqual([
      ['wipe', { from: 'bottom' }],
      ['wipe-out', { to: 'bottom' }],
    ])
  })
})

describe('transitions in PowerPoint', () => {
  it('a transition of a fractional duration is written in whole ms', async () => {
    for (const effect of ['ripple', 'morph']) {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Ripple' })
      doc.pages[0]!.transition = { effect, duration: 1250.5 } as never
      const bytes = (await exportPptx(doc)).bytes
      const slide = (await openPptx(bytes)).deck.slides[0]!
      expect(slide.bodySuffix, effect).toContain('p14:dur="1251"')
      const back = (await importPptx(bytes)).doc.pages[0]!.transition
      expect(back, effect).toMatchObject({ effect, duration: 1251 })
    }
  })
})
