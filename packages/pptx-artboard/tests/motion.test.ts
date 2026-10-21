// SPDX-License-Identifier: Apache-2.0
// The motion engine in PowerPoint (docs/spec/motion.md, 5.4 and 9.4): the registry's
// presets, the page camera as motion paths per depth layer, and what PowerPoint has not.
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, createShape, createText } from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx } from '../src/index'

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

describe('the humour effects in PowerPoint (docs/spec/motion.md, 9.8)', () => {
  it('humour effects export as their nearest presets and the notice lists them', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Humour' })
    const effects: [string, Record<string, unknown>?][] = [
      ['window-drag', { params: { from: 'right' } }],
      ['popup-slam'],
      ['wordart-bounce'],
      ['caption-slam'],
      ['crash-zoom'],
      ['annotate'],
      ['tier-drop'],
      ['chat-pop'],
      ['stuck-progress'],
      ['fireworks'],
      ['blink', { trigger: 'loop' }],
    ]
    effects.forEach(([effect, extra], i) => {
      const el = createShape({ x: 100 + (i % 6) * 280, y: 100 + Math.floor(i / 6) * 400 })
      el.animation = fx(effect, { order: i, ...extra })
      doc.pages[0]!.elements.push(el)
    })
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.direction ?? null])).toEqual([
      ['flyIn', 'right'],
      ['zoom', null],
      ['bounce', null],
      ['zoom', null],
      ['zoom', null],
      ['wipe', 'left'],
      ['bounce', null],
      ['zoom', null],
      ['wipe', 'left'],
    ])
    // what PowerPoint has not (left out, listed first) and what it plays as another preset
    expect(result.notice.map((n) => n.element).sort()).toEqual(effects.map(([e]) => e).sort())
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('the kitsch transitions play and export as their nearest PowerPoint transition', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Kitsch' })
    doc.pages = (['checkerboard', 'blinds-tr', 'newsflash', 'fade'] as const).map((effect) => ({
      ...createDocument({ width: 1920, height: 1080, name: 'p' }).pages[0]!,
      transition: { effect, duration: 900 },
    }))
    const result = await exportPptx(doc)
    const slides = (await openPptx(result.bytes)).deck.slides
    expect(slides[0]!.bodySuffix).toContain('<p:dissolve')
    expect(slides[1]!.bodySuffix).toContain('<p:wipe')
    expect(slides[2]!.bodySuffix).toContain('<p:zoom')
    expect(slides[3]!.bodySuffix).toContain('<p:fade')
    expect(result.notice).toEqual([
      { page: 0, kind: 'animation-effect', element: 'checkerboard' },
      { page: 1, kind: 'animation-effect', element: 'blinds-tr' },
      { page: 2, kind: 'animation-effect', element: 'newsflash' },
    ])
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })
})
