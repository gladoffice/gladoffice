// SPDX-License-Identifier: Apache-2.0
// The motion engine in PowerPoint (docs/spec/motion.md, 5.4 and 9.4): the registry's
// presets, the page camera as motion paths per depth layer, and what PowerPoint has not.
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, createShape, createText } from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

const fx = (effect: string, extra: Record<string, unknown> = {}) =>
  ({ effect, duration: 500, delay: 0, trigger: 'auto', order: 0, ...extra }) as never

describe('the page camera in PowerPoint', () => {
  it('drift writes one motion path per depth layer, with the slide; edges and text stay', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Camera' })
    const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080, src: '' })
    const picture = createImage({ x: 200, y: 150, width: 900, height: 600, src: '' })
    const sticker = { ...createShape({ x: 1300, y: 200, width: 200, height: 200 }), depth: 0.4 }
    const title = createText({ text: 'Title', x: 1200, y: 600, width: 500, height: 120 })
    title.animation = fx('fly-up', { duration: 600 })
    doc.pages[0]!.elements.push(ground, picture, sticker, title)
    doc.pages[0]!.camera = { move: 'drift', direction: 'right' }
    const result = await exportPptx(doc, { loadImage: async () => null })
    const slide = (await openPptx(result.bytes)).deck.slides[0]!
    const anims = getSlideAnimations(slide)
    // the picture (depth −0.5) and the sticker (+0.4) travel; the ground touches the edge
    expect(anims.map((a) => [a.effect, a.trigger, a.durationMs])).toEqual([
      ['motionPath', 'afterPrev', 4600],
      ['motionPath', 'withPrev', 4600],
      ['flyIn', 'withPrev', 600],
    ])
    // the picture goes with the camera (right), the sticker against it
    const [far, near] = anims
    expect(far!.motionPath).toMatch(/^M ?0 0 L ?0\.005 0$/)
    expect(near!.motionPath).toMatch(/^M ?0 0 L ?-0\.004 0$/)
    expect(result.notice.some((n) => n.element === 'drift')).toBe(true)
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('more than three depth layers: the slide stays still and the notice says so', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Layers' })
    for (const [i, depth] of [-1, -0.5, 0.2, 0.4].entries())
      doc.pages[0]!.elements.push({
        ...createShape({ x: 100 + i * 300, y: 300, width: 200, height: 200 }),
        depth,
      })
    doc.pages[0]!.camera = { move: 'drift' }
    const result = await exportPptx(doc)
    expect(getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)).toEqual([])
    expect(result.notice).toEqual([{ page: 0, kind: 'animation-effect', element: 'drift' }])
  })
})

describe('effects PowerPoint does not have', () => {
  it('scroll parallax and loops are left out and listed; a wipe keeps its side', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Sites' })
    const a = createShape({ x: 0, y: 100, width: 200, height: 100 })
    a.animation = fx('scroll-parallax', { trigger: 'scroll' })
    const b = createShape({ x: 300, y: 100, width: 200, height: 100 })
    b.animation = fx('pulse', { trigger: 'loop' })
    const c = createShape({ x: 600, y: 100, width: 200, height: 100 })
    c.animation = fx('wipe', { params: { from: 'top' } })
    doc.pages[0]!.elements.push(a, b, c)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((x) => [x.effect, x.direction])).toEqual([['wipe', 'top']])
    expect(result.notice.map((n) => n.element)).toEqual(['scroll-parallax', 'pulse'])
  })
})

describe('the batch 1 effects in PowerPoint (docs/spec/motion.md, 9.7)', () => {
  it("the new effects map to PowerPoint's nearest preset and are listed", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 1' })
    const cases: [string, Record<string, unknown>, string, string | undefined][] = [
      ['iris', {}, 'zoom', undefined],
      ['diagonal-wipe', { params: { from: 'right' } }, 'wipe', 'right'],
      ['ink-roll', { params: { from: 'top' } }, 'wipe', 'top'],
      // PowerPoint's own side (the bottom) reads back as no side
      ['text-rise', {}, 'flyIn', undefined],
      ['block-slam', { params: { from: 'right' } }, 'flyIn', 'right'],
      ['grid-push', {}, 'wipe', undefined],
      ['odometer', {}, 'fade', undefined],
      ['ink-bleed', {}, 'fade', undefined],
    ]
    cases.forEach(([effect, extra], i) => {
      const el = createShape({ x: 100 + i * 200, y: 100, width: 150, height: 100 })
      el.animation = fx(effect, extra)
      doc.pages[0]!.elements.push(el)
    })
    // Ken Burns has no preset: the picture stays still, and the notice says so
    const still = createImage({ x: 0, y: 600, width: 400, height: 300, src: '' })
    still.animation = fx('ken-burns', { trigger: 'loop' })
    doc.pages[0]!.elements.push(still)
    const result = await exportPptx(doc, { loadImage: async () => null })
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.direction])).toEqual(cases.map(([, , e, d]) => [e, d]))
    expect(
      result.notice
        .filter((n) => n.kind === 'animation-effect')
        .map((n) => n.element)
        .sort(),
    ).toEqual([...cases.map(([e]) => e), 'ken-burns'].sort())
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it("a wipe's side survives PowerPoint import", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Wipes' })
    const sides = ['top', 'right', 'left'] as const
    sides.forEach((from, i) => {
      const el = createShape({ x: 100 + i * 300, y: 100, width: 200, height: 100 })
      el.animation = fx('wipe', { params: { from }, order: i })
      doc.pages[0]!.elements.push(el)
    })
    const out = createShape({ x: 100, y: 500, width: 200, height: 100 })
    out.animation = fx('wipe-out', { params: { to: 'right' }, order: 3 })
    doc.pages[0]!.elements.push(out)
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes, { name: 'Back' })
    const effects = back.pages[0]!.elements.map((el) => [
      el.animation?.effect,
      el.animation?.params,
    ])
    expect(effects).toEqual([
      ['wipe', { from: 'top' }],
      ['wipe', { from: 'right' }],
      ['wipe', { from: 'left' }],
      ['wipe-out', { to: 'right' }],
    ])
  })
})
