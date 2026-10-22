// SPDX-License-Identifier: Apache-2.0
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createChart, createDocument, createShape } from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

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
    const starts = [
      ...slide.bodySuffix.matchAll(
        /presetClass="entr"[^>]*>\s*<p:stCondLst><p:cond delay="(\d+)"/g,
      ),
    ]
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

describe('chart builds in PowerPoint', () => {
  const chartDeck = () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    const chart = createChart({ type: 'column' })
    chart.animation = fx({ effect: 'chart-grow', duration: 1200, params: { stagger: 80 } })
    const box = createShape({ x: 1500, y: 100, width: 200, height: 100 })
    box.animation = fx({ trigger: 'click', order: 1 })
    doc.pages[0]!.elements.push(chart, box)
    return doc
  }
  const builds = (xml: string, spid: string) =>
    [...xml.matchAll(/<p:bld(?:P|Graphic) spid="(\d+)"/g)].filter((m) => m[1] === spid).length

  it('a chart build comes back as one chart-grow', async () => {
    const back = (await importPptx((await exportPptx(chartDeck())).bytes)).doc.pages[0]!
    const chart = back.elements.find((e) => e.type === 'chart')!
    expect(chart.animation).toMatchObject({
      effect: 'chart-grow',
      duration: 1200,
      params: { stagger: 80 },
    })
    expect(chart.animations ?? []).toEqual([])
  })

  it('saving onto a chart build keeps one build entry for the chart', async () => {
    const { bytes: original } = await exportPptx(chartDeck())
    const { doc: opened, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(opened) }
    const edited = structuredClone(opened)
    const box = edited.pages[0]!.elements.find((e) => e.type !== 'chart')!
    box.animation!.duration = 900
    const slide = (await openPptx((await savePptxOnto(edited, base)).bytes)).deck.slides[0]!
    const spid = /<p:bldGraphic spid="(\d+)"/.exec(slide.bodySuffix)?.[1]
    expect(spid).toBeDefined()
    expect(builds(slide.bodySuffix, spid!)).toBe(1)
  })

  it('a chart build added to a saved deck is written as a chart build', async () => {
    const doc = chartDeck()
    const chart = doc.pages[0]!.elements[0]!
    delete chart.animation
    const { bytes: original } = await exportPptx(doc)
    const { doc: opened, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(opened) }
    const edited = structuredClone(opened)
    edited.pages[0]!.elements.find((e) => e.type === 'chart')!.animation = fx({
      effect: 'chart-grow',
      duration: 1200,
      trigger: 'click',
      order: 2,
    })
    const slide = (await openPptx((await savePptxOnto(edited, base)).bytes)).deck.slides[0]!
    const spid = /<p:graphicFrame>[\s\S]*?<p:cNvPr id="(\d+)"/.exec(slide.bodySuffix)?.[1]
    expect(slide.bodySuffix).toMatch(/<p:bldGraphic spid="\d+" grpId="0"><p:bldSub><a:bldChart/)
    expect(slide.bodySuffix).not.toMatch(new RegExp(`<p:bldP spid="${spid}"`))
  })
})
