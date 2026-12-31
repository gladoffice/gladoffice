// SPDX-License-Identifier: Apache-2.0
// The motion engine in PowerPoint (docs/spec/motion.md, 5.4 and 9.4): the registry's
// presets, the page camera as motion paths per depth layer, and what PowerPoint has not.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  buildTimeline,
  createChart,
  createDocument,
  createImage,
  createMedia,
  createPage,
  createShape,
  createText,
  effectsOf,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  getSlideAnimations,
  getSlideTransition,
  openPptx,
  savePptx,
  setSlideAnimations,
  setSlideTransition,
  type AnimEffectKind,
  type SlideTransitionKind,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportLosses, exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { resizeDocument } from '@gladoffice/artboard/utils/resize'
import { ANIMATION_EFFECTS, MEDIA_EFFECTS } from '@gladoffice/artboard/animation/effects'

const fx = (effect: string, extra: Record<string, unknown> = {}) =>
  ({ effect, duration: 500, delay: 0, trigger: 'auto', order: 0, ...extra }) as never

it('automatic effects that play in another order than their objects are painted keep their starts', async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.pages[0]!.elements = [
    createShape({ animation: fx('fade', { delay: 1500, order: 2 }) }),
    createShape({ x: 300, animation: fx('fade', { delay: 500, order: 0 }) }),
    createShape({ x: 600, animation: fx('fade', { delay: 1000, order: 1 }) }),
  ]
  const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
  let clock = 0
  const played = buildTimeline(back.pages[0]!).auto.map((s) => [
    back.pages[0]!.elements.findIndex((el) => el.id === s.id),
    (clock += s.delay),
  ])
  expect(played).toEqual([
    [1, 500],
    [2, 1500],
    [0, 3000],
  ])
})

it("a text's exit by word is the whole text's in PowerPoint, and the notice names it", async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  const word = { params: { split: 'word' } }
  doc.pages[0]!.elements = [
    createText({ text: 'Two words', animation: fx('fly-out-up', word) }),
    createText({
      text: 'Two words',
      y: 200,
      animation: fx('zoom-out', { params: { split: 'none' } }),
    }),
    // a shape leaves as one, as here
    createShape({ x: 600, animation: fx('fade-out', word) }),
  ]
  const result = await exportPptx(doc)
  expect(getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)).toHaveLength(3)
  expect(result.notice).toEqual([{ page: 0, kind: 'animation-effect', element: 'fly-out-up' }])
})

/** what each click plays: the place of its object on the page, and its start from the click */
const clickStarts = (page: Page) =>
  buildTimeline(page).clicks.map((click) => {
    let clock = 0
    return click.map((s) => [page.elements.findIndex((el) => el.id === s.id), (clock += s.delay)])
  })

it('effects of one click that play in another order than their objects are painted keep their starts', async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  const click = (delay: number, order = 1) => ({
    animation: fx('fade', { trigger: 'click', order, delay }),
  })
  doc.pages[0]!.elements = [
    createShape(click(3000)),
    createShape({ x: 300, ...click(-2500) }),
    createShape({ x: 600, ...click(1000) }),
    createShape({ x: 800, ...click(0, 2) }),
  ]
  const starts = [
    [
      [0, 3000],
      [1, 500],
      [2, 1500],
    ],
    [[3, 0]],
  ]
  const once = await importPptx((await exportPptx(doc)).bytes)
  expect(clickStarts(once.doc.pages[0]!)).toEqual(starts)
  const twice = await importPptx((await exportPptx(once.doc)).bytes)
  expect(clickStarts(twice.doc.pages[0]!)).toEqual(starts)
})

it.each([
  ['column', 'click'],
  ['pie', 'click'],
  ['column', 'auto'],
] as const)(
  'what plays after a %s chart that grows on the same %s keeps its start',
  async (type, trigger) => {
    const doc = createDocument({ width: 1000, height: 500 })
    const chart = createChart({ type })
    const click = trigger === 'click'
    chart.animation = fx('chart-grow', { trigger, order: click ? 1 : -1, duration: 1000 })
    doc.pages[0]!.elements = [
      chart,
      createShape({ animation: fx('fade', { trigger, order: click ? 1 : 0, delay: 900 }) }),
    ]
    const shape = (page: Page) => {
      if (click) return clickStarts(page)[0]!.find(([i]) => i === 1)![1]
      let clock = 0
      const starts = buildTimeline(page).auto.map((s) => [s.id, (clock += s.delay)] as const)
      return starts.find(([id]) => id === page.elements[1]!.id)![1]
    }
    const once = (await importPptx((await exportPptx(doc)).bytes)).doc
    const twice = (await importPptx((await exportPptx(once)).bytes)).doc
    expect(shape(once.pages[0]!)).toBe(shape(doc.pages[0]!))
    expect(shape(twice.pages[0]!)).toBe(shape(doc.pages[0]!))
  },
)

it("an effect after another one keeps its own delay in PowerPoint's own timing", async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.pages[0]!.elements = [0, 300, 600].map((x) =>
    createShape({ x, animation: fx('fade', { trigger: 'click', order: 1 }) }),
  )
  const files = unzipSync((await exportPptx(doc)).bytes)
  const name = 'ppt/slides/slide1.xml'
  const xml = strFromU8(files[name]!)
  // PowerPoint's nodes: what comes after an effect is in a node that starts at its end
  const effects = [
    ...xml.matchAll(/<p:par><p:cTn\b[^>]*presetClass=(?:(?!<p:par>).)*?<\/p:cTn><\/p:par>/gs),
  ]
  expect(effects).toHaveLength(3)
  const own = (i: number, type: string, delay: number) =>
    effects[i]![0].replace(/nodeType="\w+"/, `nodeType="${type}"`).replace(
      /delay="\d+"/,
      `delay="${delay}"`,
    )
  const after =
    '</p:childTnLst></p:cTn></p:par><p:par><p:cTn id="99" fill="hold"><p:stCondLst>' +
    '<p:cond delay="500"/></p:stCondLst><p:childTnLst>'
  files[name] = strToU8(
    xml.replace(
      effects.map((e) => e[0]).join(''),
      () =>
        own(0, 'clickEffect', 0) + after + own(1, 'afterEffect', 200) + own(2, 'withEffect', 100),
    ),
  )
  const { doc: back } = await importPptx(zipSync(files))
  expect(clickStarts(back.pages[0]!)).toEqual([
    [
      [0, 0],
      [1, 700],
      [2, 600],
    ],
  ])
})

it('a Custom motion step is left out of the PowerPoint file and listed', async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  const kf = JSON.stringify([{ offset: 0 }, { offset: 1, rotate: 40 }])
  doc.pages[0]!.elements = [
    createShape({ animation: fx('keyframes', { params: { kf } }) }),
    createShape({ x: 300, animation: fx('fade') }),
  ]
  const result = await exportPptx(doc)
  const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
  expect(anims.map((a) => a.effect)).toEqual(['fade'])
  expect(result.notice).toEqual([{ page: 0, kind: 'animation-effect', element: 'keyframes' }])
})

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

describe('batch 1 in PowerPoint (docs/spec/motion.md, 9.7)', () => {
  it('new effects are written as their nearest PowerPoint preset and listed', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 1' })
    const effects = [
      ['rise', 'fade', undefined],
      ['scale-in', 'zoom', undefined],
      ['drop', 'flyIn', 'top'],
      ['squash-pop', 'zoom', undefined],
      ['stop-motion', 'fade', undefined],
      ['stamp', 'zoom', undefined],
      ['tape', 'fade', undefined],
      ['cutout-drop', 'flyIn', 'top'],
      ['draw-on', 'wipe', 'left'],
      ['route-draw', 'wipe', 'left'],
    ] as const
    effects.forEach(([effect], i) => {
      const el = createShape({ x: 100 + i * 150, y: 100, width: 100, height: 100 })
      el.animation = fx(effect, { order: i })
      doc.pages[0]!.elements.push(el)
    })
    const loose = createShape({ x: 100, y: 600, width: 100, height: 100 })
    loose.animation = fx('hover-lift', { trigger: 'hover' })
    const shine = createShape({ x: 300, y: 600, width: 100, height: 100 })
    shine.animation = fx('sheen', { order: 20 })
    doc.pages[0]!.elements.push(loose, shine)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.direction])).toEqual(
      effects.map(([, preset, side]) => [preset, side]),
    )
    expect(result.notice.map((n) => n.element).sort()).toEqual(
      [...effects.map(([effect]) => effect), 'hover-lift', 'sheen'].sort(),
    )
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it("highlight and underline are written as the runs' own", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Marks' })
    const marked = createText({ text: 'Key words', x: 100, y: 100, width: 600, height: 80 })
    marked.animation = fx('highlighter')
    const lined = createText({ text: 'Call to action', x: 100, y: 300, width: 600, height: 80 })
    lined.animation = fx('underline-draw')
    doc.pages[0]!.elements.push(marked, lined)
    const result = await exportPptx(doc)
    const { doc: back } = await importPptx(result.bytes)
    const [a, b] = back.pages[0]!.elements as TextElement[]
    expect(a!.paragraphs?.[0]?.runs.every((r) => r.highlight === '#fff5c1')).toBe(true)
    expect(b!.underline || b!.paragraphs?.[0]?.runs.every((r) => r.underline)).toBe(true)
    expect(result.notice.map((n) => n.element).sort()).toEqual(['highlighter', 'underline-draw'])
  })

  it('new transitions are written as their nearest PowerPoint transition and listed', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Transitions' })
    const effects = [
      'parallax-push',
      'brush-wipe',
      'plate-slide',
      'eraser-wipe',
      'grid-push',
    ] as const
    doc.pages = effects.map((effect) => ({
      ...createPage(),
      transition: { effect, duration: 900 },
    }))
    const result = await exportPptx(doc)
    const { doc: back } = await importPptx(result.bytes)
    expect(back.pages.map((p) => p.transition?.effect)).toEqual([
      'push',
      'wipe',
      'push',
      'wipe',
      'push',
    ])
    expect(result.notice.map((n) => [n.page, n.element])).toEqual(effects.map((e, i) => [i, e]))
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('push-in and pull-out are left out and listed; depth parallax moves the pictures and written depths', async () => {
    for (const move of ['push-in', 'pull-out'] as const) {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Push' })
      doc.pages[0]!.elements.push(createImage({ x: 200, y: 150, width: 900, height: 600, src: '' }))
      doc.pages[0]!.camera = { move }
      const result = await exportPptx(doc, { loadImage: async () => null })
      expect(getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)).toEqual([])
      expect(result.notice).toEqual([{ page: 0, kind: 'animation-effect', element: move }])
    }
    const doc = createDocument({ width: 1920, height: 1080, name: '2.5D' })
    const ground = {
      ...createImage({ x: 100, y: 100, width: 1200, height: 800, src: '' }),
      depth: -0.6,
    }
    const subject = {
      ...createImage({ x: 500, y: 300, width: 300, height: 400, src: '' }),
      depth: 0.5,
    }
    const badge = { ...createShape({ x: 1500, y: 200, width: 100, height: 100 }), depth: 0.4 }
    const plain = createShape({ x: 1500, y: 500, width: 100, height: 100 })
    doc.pages[0]!.elements.push(ground, subject, badge, plain)
    doc.pages[0]!.camera = { move: 'depth-parallax', direction: 'right' }
    const result = await exportPptx(doc, { loadImage: async () => null })
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    // the two pictures and the badge, whose depth is written, travel; the plain shape
    // stays (docs/spec/motion.md, 7.14)
    expect(anims.map((a) => a.effect)).toEqual(['motionPath', 'motionPath', 'motionPath'])
    expect(result.notice).toEqual([])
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

  it('the gallery effects export as their nearest presets and the notice lists them', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Gallery' })
    const effects: [string, Record<string, unknown>?][] = [
      ['radial-stagger'],
      ['needle-sweep'],
      ['neon-strike'],
      ['skew-settle', { params: { from: 'left' } }],
      ['inscribe'],
      ['pendulum'],
      ['letters-converge'],
      ['slider-reveal'],
      ['row-build'],
      ['quake', { trigger: 'click' }],
      ['ripple-ring', { trigger: 'click' }],
      ['fire-flicker', { trigger: 'loop' }],
    ]
    effects.forEach(([effect, extra], i) => {
      const el = createShape({ x: 100 + (i % 6) * 280, y: 100 + Math.floor(i / 6) * 400 })
      el.animation = fx(effect, { order: i, ...extra })
      doc.pages[0]!.elements.push(el)
    })
    // a dealt group takes the preset as one
    const a = createShape({ x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ x: 120, y: 0, width: 100, height: 100 })
    doc.pages[0]!.elements.push({
      ...createShape({ x: 100, y: 900, width: 220, height: 100 }),
      type: 'group',
      children: [a, b],
      animation: fx('deal', { order: 20 }),
    } as never)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((x) => [x.effect, x.direction ?? null])).toEqual([
      ['zoom', null],
      ['fade', null],
      ['fade', null],
      ['flyIn', 'left'],
      ['wipe', 'left'],
      ['teeter', null],
      ['fade', null],
      ['wipe', 'left'],
      ['wipe', 'top'],
      // the dealt group flies from the bottom, PowerPoint's own side
      ['flyIn', null],
      ['teeter', null],
    ])
    expect([...new Set(result.notice.map((n) => n.element))].sort()).toEqual(
      [...effects.map(([e]) => e), 'deal'].sort(),
    )
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('the signature effects export as their nearest presets and the notice lists them (9.17)', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Signatures' })
    const effects: [string, Record<string, unknown>?][] = [
      ['stitch'],
      ['weave'],
      ['pull-print'],
      ['cut-unfold'],
      ['fold-unfold'],
      ['tile-flip'],
      ['lead-light'],
      ['pattern-grow'],
      ['backlight'],
      ['halftone-develop'],
      ['dab-in'],
      ['spray-in', { params: { from: 'right' } }],
      ['pixel-resolve'],
      ['paint-fill'],
      ['key-block'],
      ['iso-build'],
      ['glitch-in'],
      ['crt-on'],
      ['smear-in', { params: { from: 'right' } }],
      ['stomp'],
      ['scroll-unroll'],
    ]
    effects.forEach(([effect, extra], i) => {
      const el = createShape({ x: 60 + (i % 7) * 260, y: 60 + Math.floor(i / 7) * 330 })
      el.animation = fx(effect, { order: i, ...extra })
      doc.pages[0]!.elements.push(el)
    })
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((x) => [x.effect, x.direction ?? null])).toEqual([
      ['wipe', 'top'],
      ['wipe', 'top'],
      // from the bottom: PowerPoint's own side, read back as none
      ['wipe', null],
      ['splitIn', null],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['wipe', 'right'],
      ['fade', null],
      ['fade', null],
      ['fade', null],
      ['flyIn', null],
      ['fade', null],
      ['zoom', null],
      ['flyIn', 'right'],
      ['zoom', null],
      ['wipe', 'left'],
    ])
    expect([...new Set(result.notice.map((n) => n.element))].sort()).toEqual(
      effects.map(([e]) => e).sort(),
    )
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

describe('the classic effects in PowerPoint (docs/spec/pptx-mapping.md, Animations)', () => {
  it('every classic entrance, emphasis and exit effect saves and opens as itself', async () => {
    // typewriter and count-up are played as wipe and fade, by design (pptx-mapping.md)
    const classic = ANIMATION_EFFECTS.filter(
      (e) => !MEDIA_EFFECTS.includes(e) && !['path', 'count-up', 'typewriter'].includes(e),
    )
    const doc = createDocument({ width: 1920, height: 1080, name: 'Classic' })
    doc.pages[0]!.elements = classic.map((effect, i) => {
      const el = createText({
        text: `Effect ${i}`,
        x: 40 + (i % 6) * 300,
        y: 60 + Math.floor(i / 6) * 200,
        width: 260,
        height: 120,
      })
      el.animation = fx(effect, { trigger: 'click', order: i })
      return el
    })
    const result = await exportPptx(doc)
    // nothing is approximated, so nothing is listed
    expect(result.notice.filter((n) => n.kind === 'animation-effect')).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
    const { doc: back } = await importPptx(result.bytes)
    const effects = back.pages[0]!.elements.map((el) => effectsOf(el).map((a) => a.effect))
    expect(effects).toEqual(classic.map((effect) => [effect]))
  })
})

describe('the batch 1 effects in PowerPoint (docs/spec/motion.md, 9.9)', () => {
  it("the new effects map to PowerPoint's nearest preset and are listed", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 1' })
    const cases: [string, Record<string, unknown>, string, string | undefined][] = [
      ['iris', { params: { x: 20 } }, 'shapeIn', undefined],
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

describe('batch 2 in PowerPoint (docs/spec/motion.md, 9.10)', () => {
  it("chart-grow writes PowerPoint's chart build by category", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    const chart = createChart({ type: 'column' })
    chart.animation = fx('chart-grow', { duration: 1200 })
    doc.pages[0]!.elements.push(chart)
    const result = await exportPptx(doc)
    const slide = (await openPptx(result.bytes)).deck.slides[0]!
    const anims = getSlideAnimations(slide)
    // the background, then the four categories 60 ms apart, wiping up (PowerPoint's own side)
    expect(anims.map((a) => [a.effect, a.direction, a.trigger, a.chart])).toEqual([
      ['wipe', undefined, 'afterPrev', { step: 'gridLegend' }],
      ...[0, 1, 2, 3].map((i) => ['wipe', undefined, 'withPrev', { step: 'category', index: i }]),
    ])
    expect(anims.slice(1).map((a) => a.delayMs)).toEqual([0, 60, 60, 60])
    expect(slide.bodySuffix).toMatch(
      /<p:bldGraphic spid="\d+" grpId="0"><p:bldSub><a:bldChart bld="category"\/><\/p:bldSub><\/p:bldGraphic>/,
    )
    expect(slide.bodySuffix).toContain(
      '<a:chart seriesIdx="-4" categoryIdx="2" bldStep="category"/>',
    )
    expect(slide.bodySuffix).not.toContain('<p:bldP ')
    expect(result.notice).toEqual([])
    // a pie's wedges fade in one by one
    const pie = createDocument({ width: 1920, height: 1080, name: 'Pie' })
    const p = createChart({ type: 'pie' })
    p.animation = fx('chart-grow', { duration: 1200 })
    pie.pages[0]!.elements.push(p)
    const pies = getSlideAnimations((await openPptx((await exportPptx(pie)).bytes)).deck.slides[0]!)
    expect(pies.every((a) => a.effect === 'fade')).toBe(true)
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('native PowerPoint transitions are written with a fallback and read back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Native' })
    const native = {
      'zoom-through': ['<p14:flythrough/>', '<p:zoom/>'],
      'page-curl': ['<p15:prstTrans prst="pageCurlDouble"/>', '<p:wipe dir="l"/>'],
      curtains: ['<p15:prstTrans prst="curtains"/>', '<p:split orient="horz" dir="out"/>'],
      ripple: ['<p14:ripple/>', '<p:circle/>'],
      gallery: ['<p14:gallery/>', '<p:push dir="u"/>'],
      conveyor: ['<p14:conveyor/>', '<p:push dir="u"/>'],
      cube: ['<p14:prism/>', '<p:push dir="u"/>'],
      press: ['<p15:prstTrans prst="peelOff"/>', '<p:wipe dir="l"/>'],
      'pop-up-page': ['<p15:prstTrans prst="origami"/>', '<p:fade/>'],
    } as const
    const ids = Object.keys(native) as (keyof typeof native)[]
    doc.pages = ids.map((effect) => ({ ...createPage(), transition: { effect, duration: 1200 } }))
    const result = await exportPptx(doc)
    const slides = (await openPptx(result.bytes)).deck.slides
    ids.forEach((id, i) => {
      const body = slides[i]!.bodySuffix
      const [own, fallback] = native[id]
      expect(body, id).toContain(own)
      expect(body, id).toMatch(
        /<mc:Choice [^>]*Requires="p1[45]"><p:transition [^>]*p14:dur="1200"/,
      )
      expect(body, id).toContain(`<mc:Fallback><p:transition spd="slow">${fallback}</p:transition>`)
    })
    // PowerPoint plays them: nothing to list
    expect(result.notice).toEqual([])
    const { doc: back } = await importPptx(result.bytes)
    expect(back.pages.map((p) => p.transition)).toEqual(
      ids.map((effect) => ({ effect, duration: 1200 })),
    )
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('the signature transitions export as their nearest PowerPoint transition and are listed', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Signature' })
    const nearest = {
      'ink-wipe': 'fade',
      'torn-paper': 'split',
      seam: 'split',
      shutter: 'circle',
      'pixel-dissolve': 'dissolve',
      'scroll-roll': 'wipe',
      'whip-pan': 'push',
    } as const
    const ids = Object.keys(nearest) as (keyof typeof nearest)[]
    doc.pages = ids.map((effect) => ({ ...createPage(), transition: { effect, duration: 900 } }))
    const result = await exportPptx(doc)
    const { doc: back } = await importPptx(result.bytes)
    expect(back.pages.map((p) => p.transition?.effect)).toEqual(ids.map((id) => nearest[id]))
    expect(result.notice.map((n) => [n.page, n.element])).toEqual(ids.map((e, i) => [i, e]))
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('particles, loops, morphs and the bar race are left out and listed; card flip is Grow & Turn', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 2' })
    const els = (['confetti', 'shape-morph', 'card-flip', 'progress-fill'] as const).map(
      (effect, i) => {
        const el = createShape({ x: 100 + i * 300, y: 100, width: 200, height: 100 })
        el.animation = fx(effect)
        return el
      },
    )
    const loop = createShape({ x: 100, y: 500, width: 200, height: 200 })
    loop.animation = fx('fall-loop', { trigger: 'loop' })
    doc.pages[0]!.elements.push(...els, loop)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.direction])).toEqual([
      ['flipIn', undefined],
      ['wipe', 'left'],
    ])
    expect(result.notice.map((n) => n.element)).toEqual([
      'confetti',
      'shape-morph',
      'fall-loop',
      'card-flip',
    ])
  })
})

describe('batch 3, the scroll half, in PowerPoint (docs/spec/motion.md, 9.11)', () => {
  it('scroll effects are left out of PowerPoint and listed', async () => {
    const doc = createDocument({ width: 1440, height: 900, name: 'Scroll' })
    const scroll = [
      'scroll-scrub',
      'sticky-stack',
      'h-scroll',
      'fixed-backdrop',
      'scroll-fade',
      'scroll-value',
    ]
    for (const [i, effect] of scroll.entries()) {
      const el = createShape({ x: i * 200, y: 100, width: 150, height: 100 })
      el.animation = fx(effect, { trigger: 'scroll' })
      doc.pages[0]!.elements.push(el)
    }
    const band = createText({ text: 'NEW · NEW', x: 0, y: 400, width: 1440, height: 60 })
    band.animation = fx('marquee', { trigger: 'loop' })
    const card = createShape({ x: 0, y: 600, width: 300, height: 200 })
    card.animation = fx('hover-tilt', { trigger: 'hover' })
    const kept = createShape({ x: 600, y: 600, width: 300, height: 200 })
    kept.animation = fx('fade')
    doc.pages[0]!.elements.push(band, card, kept)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((x) => x.effect)).toEqual(['fade'])
    expect(result.notice.map((n) => n.element)).toEqual([...scroll, 'marquee', 'hover-tilt'])
  })

  it('a link to an element of a page links to its slide', async () => {
    const doc = createDocument({ width: 1440, height: 900, name: 'Links' })
    doc.pages.push(createPage())
    const nav = createShape({ x: 0, y: 0, width: 200, height: 80 })
    nav.link = { page: doc.pages[1]!.id, element: 'contact' }
    doc.pages[0]!.elements.push(nav)
    const result = await exportPptx(doc)
    const back = await importPptx(result.bytes)
    const link = back.doc.pages[0]!.elements.find((e) => e.link)?.link
    expect(link).toEqual({ page: back.doc.pages[1]!.id })
  })
})

describe('batch 3, the app and material half, in PowerPoint (docs/spec/motion.md, 9.12)', () => {
  it('the new effects and transitions export as their nearest PowerPoint form and are listed', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 3' })
    const entrances = (['carve', 'drip', 'build-up', 'film-burn'] as const).map((effect, i) => {
      const el = createShape({ x: 100 + i * 300, y: 100, width: 200, height: 100 })
      el.animation = fx(effect)
      return el
    })
    const press = createShape({ x: 100, y: 400, width: 200, height: 80 })
    press.animation = fx('tap-press', { trigger: 'hover', duration: 120 })
    const loops = (['infinite-zoom', 'mesh-drift'] as const).map((effect, i) => {
      const el = createShape({ x: 400 + i * 300, y: 400, width: 200, height: 200 })
      el.animation = fx(effect, { trigger: 'loop', duration: 8000 })
      return el
    })
    doc.pages[0]!.elements.push(...entrances, press, ...loops)
    const nearest = {
      'shared-axis': 'push',
      'container-transform': 'zoom',
      'fade-through': 'fade',
      'film-burn': 'fade',
    } as const
    const ids = Object.keys(nearest) as (keyof typeof nearest)[]
    doc.pages.push(
      ...ids.map((effect) => ({
        ...createPage(),
        transition: {
          effect,
          duration: 400,
          ...(effect === 'shared-axis' ? { params: { axis: 'y' } } : {}),
        },
      })),
    )
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.direction])).toEqual([
      ['fade', undefined],
      ['wipe', 'top'],
      // from the bottom: PowerPoint's own default side, read back as none
      ['flyIn', undefined],
      ['fade', undefined],
    ])
    expect(
      result.notice
        .filter((n) => n.page === 0)
        .map((n) => n.element)
        .sort(),
    ).toEqual(
      ['build-up', 'carve', 'drip', 'film-burn', 'infinite-zoom', 'mesh-drift', 'tap-press'].sort(),
    )
    expect(result.notice.filter((n) => n.page > 0).map((n) => [n.page, n.element])).toEqual(
      ids.map((e, i) => [i + 1, e]),
    )
    const { doc: back } = await importPptx(result.bytes)
    expect(back.pages.slice(1).map((p) => p.transition?.effect)).toEqual(
      ids.map((id) => nearest[id]),
    )
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })
})

describe('batch 4 in PowerPoint (docs/spec/motion.md, 9.14)', () => {
  it('batch 4 effects export to PowerPoint as listed', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Batch 4' })
    const sky = createShape({ x: 0, y: 0, width: 1920, height: 1080 })
    sky.animation = fx('shader-bg', { trigger: 'loop', duration: 20000 })
    const card = createShape({ x: 600, y: 200, width: 600, height: 400 })
    card.animation = fx('turntable-3d', { trigger: 'loop', duration: 6000 })
    const title = createText({ text: 'Under tension', x: 100, y: 800, width: 900, height: 120 })
    title.animation = fx('axis-morph', { duration: 1200 })
    const lens = createText({ text: 'Lens', x: 1100, y: 800, width: 600, height: 120 })
    lens.animation = fx('axis-lens', { trigger: 'hover' })
    doc.pages[0]!.elements.push(sky, card, title, lens)
    const result = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    // axis-morph is a fade; the loops and the lens are left out
    expect(anims.map((a) => a.effect)).toEqual(['fade'])
    expect(result.notice.map((n) => n.element).sort()).toEqual(
      ['axis-lens', 'axis-morph', 'shader-bg', 'turntable-3d'].sort(),
    )
  })
})

describe('animations started by a click on an object (docs/spec/pptx-mapping.md, Animations)', () => {
  /** the sequence PowerPoint writes for effects that a click on shape `trigger` starts */
  const sequence = (trigger: number, effect: string, target: number, id: number) =>
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">` +
    `<p:stCondLst><p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${trigger}"/></p:tgtEl></p:cond></p:stCondLst>` +
    `<p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst><p:par><p:cTn id="${id + 1}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
    `<p:childTnLst><p:par><p:cTn id="${id + 2}" ${effect} fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
    `<p:childTnLst><p:set><p:cBhvr><p:cTn id="${id + 3}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${target}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
    `<p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn>` +
    `<p:nextCondLst><p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${trigger}"/></p:tgtEl></p:cond></p:nextCondLst></p:seq>`
  const ENTRANCE = 'presetID="10" presetClass="entr" presetSubtype="0"'
  const TOGGLE = 'presetID="2" presetClass="mediacall" presetSubtype="0"'

  /** a deck of two slides, the second with three shapes and these sequences */
  async function deck(sequences: (question: number, answer: number) => string) {
    const doc = createDocument({ width: 1920, height: 1080 })
    const shapes = ['Question', 'Answer', 'Other'].map((name) =>
      createShape({ shapeId: 'rect', name }),
    )
    doc.pages.push({ ...createPage(), elements: shapes })
    const made = (await exportPptx(doc)).bytes
    const { elements } = (await openPptx(made)).deck.slides[1]!
    const [question, answer] = elements.map((el) => elementSpid(el)!)
    const zip = unzipSync(made)
    const part = 'ppt/slides/slide2.xml'
    const timing = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${sequences(question!, answer!)}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
    zip[part] = strToU8(strFromU8(zip[part]!).replace('</p:sld>', `${timing}</p:sld>`))
    const bytes = zipSync(zip)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    return { bytes, imported: await importPptx(bytes) }
  }

  it('the import report names the slide of a click-triggered animation, and a save keeps it', async () => {
    const { bytes, imported } = await deck(
      (question, answer) =>
        sequence(question, `${ENTRANCE} repeatCount="2000"`, answer, 3) +
        sequence(question, TOGGLE, answer, 13),
    )
    const { doc, report, source } = imported
    expect(report.items).toContainEqual({
      code: 'animation.trigger',
      severity: 'lost',
      slide: 1,
      count: 2,
    })
    expect(doc.pages[1]!.elements.some((el) => el.animation)).toBe(false)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.pages[1]!.elements[1]!.x += 40
    const saved = strFromU8(
      unzipSync((await savePptxOnto(doc, base)).bytes)['ppt/slides/slide2.xml']!,
    )
    expect(saved.match(/nodeType="interactiveSeq"/g)).toHaveLength(2)
  })

  it('a click-triggered animation stays when the slide gets an animation of its own', async () => {
    const { bytes, imported } = await deck((question, answer) =>
      sequence(question, ENTRANCE, answer, 3),
    )
    const { doc, source } = imported
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.pages[1]!.elements[2]!.animation = fx('zoom', { trigger: 'click', order: 1 })
    const { bytes: saved } = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved)).deck.slides[1]!
    const [question, answer] = slide.elements.map((el) => elementSpid(el)!)
    const [own, triggered] = getSlideAnimations(slide)
    expect(own!.effect).toBe('zoom')
    expect(own!.triggerSpid).toBeUndefined()
    expect(triggered).toMatchObject({ effect: 'fade', spid: answer, triggerSpid: question })
  })

  it("a clip's own click to play, which PowerPoint writes for every video, is no trigger", async () => {
    const { imported } = await deck((_question, clip) => sequence(clip, TOGGLE, clip, 3))
    expect(imported.report.items.map((item) => item.code)).not.toContain('animation.trigger')
  })
})

describe('effects only PowerPoint has (docs/spec/pptx-mapping.md, Animations)', () => {
  it('an animation of its gallery plays as the nearest of its class', async () => {
    const nearest = {
      blinds: 'blinds',
      wave: 'wiggle',
      blink: 'pulse',
      dissolveOut: 'fade-out',
    }
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements = Object.keys(nearest).map((name) =>
      createShape({ shapeId: 'rect', name }),
    )
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const slide = opened.deck.slides[0]!
    setSlideAnimations(
      slide,
      Object.keys(nearest).map((effect, i) => ({
        spid: elementSpid(slide.elements[i]!)!,
        effect: effect as AnimEffectKind,
        trigger: 'onClick',
        durationMs: 500,
        delayMs: 0,
      })),
    )
    const { doc: back, report } = await importPptx(await savePptx(opened))
    expect(back.pages[0]!.elements.map((el) => el.animation?.effect)).toEqual(
      Object.values(nearest),
    )
    // the show plays PowerPoint's own frames instead (preset-player.test.ts)
    expect(report.items.map((i) => i.code)).not.toContain('animation.effect')
  })

  it('a transition of its gallery plays as the one it names for older versions', async () => {
    const kinds: SlideTransitionKind[] = ['vortex', 'shred', 'split', 'zoom']
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = kinds.map(() => createPage())
    const opened = await openPptx((await exportPptx(doc)).bytes)
    kinds.forEach((kind, i) => setSlideTransition(opened.deck.slides[i]!, kind))
    const back = (await importPptx(await savePptx(opened))).doc
    expect(back.pages.map((p) => p.transition?.effect)).toEqual(['fade', 'fade', 'split', 'fade'])
  })

  it('Circle, which it calls Shape, is written and read back', async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.transition = { effect: 'circle', duration: 750 }
    const { bytes } = await exportPptx(doc)
    expect(getSlideTransition((await openPptx(bytes)).deck.slides[0]!)).toBe('shape')
    expect((await importPptx(bytes)).doc.pages[0]!.transition).toEqual({
      effect: 'circle',
      duration: 750,
    })
  })
})

it("a second motion path starts where the first ends, counted from the shape's place in the file", async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  const paths = ['M 0 0 L 200 100', 'M 0 0 L 0 -50', 'M 0 0 L 100 0']
  const [animation, ...animations] = paths.map((path, order) => fx('path', { path, order }))
  doc.pages[0]!.elements = [{ ...createShape(), animation, animations }]
  const { bytes } = await exportPptx(doc)
  const inFile = async (file: Uint8Array) =>
    getSlideAnimations((await openPptx(file)).deck.slides[0]!).map((a) => a.motionPath)
  const absolute = ['M 0 0 L 0.2 0.2', 'M 0.2 0.2 L 0.2 0.1', 'M 0.2 0.1 L 0.3 0.1']
  expect(await inFile(bytes)).toEqual(absolute)
  const { doc: back, source } = await importPptx(bytes)
  const el = back.pages[0]!.elements[0]!
  expect(effectsOf(el).map((a) => a.path)).toEqual(paths)
  // the last one follows when the one before goes
  const now = structuredClone(back)
  now.pages[0]!.elements[0]!.animations!.shift()
  const saved = await savePptxOnto(now, { bytes, source, snapshot: back })
  expect(await inFile(saved.bytes)).toEqual([absolute[0], 'M 0.2 0.2 L 0.3 0.2'])
})

it('what plays over a pause point stops there and goes on after the click', async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.kind = 'deck'
  const clip = {
    ...createMedia({
      kind: 'audio',
      src: 'data:audio/mpeg;base64,SUQzAwAAAAAAAA==',
      mimeType: 'audio/mpeg',
    }),
    duration: 60000,
  }
  const page = doc.pages[0]!
  page.elements = [
    { ...createShape(), animation: fx('path', { path: 'M 0 0 L 200 0', at: 500, duration: 1000 }) },
    clip,
  ]
  page.timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }] }
  const { bytes } = await exportPptx(doc)
  const anims = getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)
  const click = anims.findIndex((a) => a.trigger === 'onClick')
  const plays = (list: typeof anims) => list.map((a) => [a.effect, a.durationMs, a.motionPath])
  expect(plays(anims.slice(0, click))).toEqual([
    ['mediaPlay', 0, undefined],
    ['motionPath', 500, 'M 0 0 L 0.1 0'],
    ['mediaPause', 0, undefined],
  ])
  // the click that lets the clip go on does not end it
  const { bodySuffix } = (await openPptx(bytes)).deck.slides[0]!
  expect(/<p:audio\b[\s\S]*?<\/p:audio>/.exec(bodySuffix)![0]).not.toContain('onNext')
  // PowerPoint's Pause lets a paused clip go on
  expect(plays(anims.slice(click)).sort()).toEqual([
    ['mediaPause', 0, undefined],
    ['motionPath', 500, 'M 0.1 0 L 0.2 0'],
  ])
  const { doc: back } = await importPptx(bytes)
  const sound = back.pages[0]!.elements.find((el) => el.type === 'media')!
  expect(effectsOf(sound).map((a) => [a.effect, a.trigger])).toEqual([
    ['play', 'auto'],
    ['pause', 'auto'],
    ['play', 'click'],
  ])
})

it("one object's automatic effects listed out of turn keep their starts", async () => {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.pages[0]!.elements = [
    createShape({ animations: [fx('fade', { delay: 1500 }), fx('spin', { delay: -1000 })] }),
  ]
  const files = unzipSync((await exportPptx(doc)).bytes)
  const name = 'ppt/slides/slide1.xml'
  const xml = strFromU8(files[name]!)
  const effects = [
    ...xml.matchAll(/<p:par><p:cTn\b[^>]*presetClass=(?:(?!<p:par>).)*?<\/p:cTn><\/p:par>/gs),
  ].map((e) => e[0])
  expect(effects).toHaveLength(2)
  const typed = (effect: string, as: string) =>
    effect.replace(/nodeType="\w+"/, /nodeType="\w+"/.exec(as)![0])
  const [spin, fade] = effects as [string, string]
  const swapped = xml.replace(spin + fade, () => typed(fade, spin) + typed(spin, fade))
  expect(swapped).not.toBe(xml)
  files[name] = strToU8(swapped)
  const { doc: back } = await importPptx(zipSync(files))
  let clock = 0
  const starts = buildTimeline(back.pages[0]!).auto.map((s) => [s.effect, (clock += s.delay)])
  expect(Object.fromEntries(starts)).toEqual({ fade: 1500, spin: 500 })
})

it('a motion path keeps its length on the page when the deck is resized', async () => {
  const doc = createDocument({ width: 960, height: 540 })
  doc.kind = 'deck'
  doc.pages[0]!.elements.push({
    ...createShape({ shapeId: 'rect', x: 100, y: 100, width: 100, height: 100 }),
    animation: fx('path', { path: 'M 0 0 L 240 0' }),
  })
  const { bytes } = await exportPptx(doc)
  const { doc: opened, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
  for (const scaled of [true, false]) {
    const now = structuredClone(opened)
    resizeDocument(now, 1920, 1080, scaled)
    const back = (await importPptx((await savePptxOnto(now, base)).bytes)).doc
    // scaled content takes its path with it (editors/presentation.md, Page size)
    expect(back.pages[0]!.elements[0]!.animation!.path).toBe(
      scaled ? 'M0 0L480 0' : 'M 0 0 L 240 0',
    )
  }
})

describe('steps at absolute times in PowerPoint (docs/spec/video.md, 1)', () => {
  it('a save writes them as the chain Export writes, on a new page and a changed one', async () => {
    const page = createPage()
    page.elements = [1200, 300].map((at, i) => ({
      ...createShape({ shapeId: 'rect', x: 300 * i, width: 200, height: 100 }),
      animation: fx('fade', { at }),
    }))
    // two effects of one click stay on it
    const clicked = [600, 900].map((x) => ({
      ...createShape({ shapeId: 'rect', x, width: 200, height: 100 }),
      animation: fx('fade', { trigger: 'click', order: 1 }),
    }))
    page.elements.push(...clicked)
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = [createPage(), createPage()]
    const starts = async (bytes: Uint8Array, slide: number) =>
      getSlideAnimations((await openPptx(bytes)).deck.slides[slide]!).map((a) => [
        a.trigger,
        a.delayMs,
      ])
    const fresh = await exportPptx({ ...doc, pages: [page] })
    const wanted = await starts(fresh.bytes, 0)
    expect(wanted.map(([, ms]) => ms)).toEqual([300, 900, 0, 0])
    expect(wanted.map(([trigger]) => trigger).slice(2)).toEqual(['onClick', 'withPrev'])

    const { bytes } = await exportPptx(doc)
    const { doc: opened, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    opened.pages[0]!.elements = structuredClone(page.elements)
    opened.pages.push({ ...structuredClone(page), id: 'new' })
    const saved = await savePptxOnto(opened, base)
    expect(await starts(saved.bytes, 0)).toEqual(wanted)
    expect(await starts(saved.bytes, 2)).toEqual(wanted)
    // the next save, with nothing changed on them, leaves the slides as they are
    const next = { ...saved, snapshot: structuredClone(opened) }
    opened.pages[1]!.notes = 'Notes'
    const slide = (file: Uint8Array) => strFromU8(unzipSync(file)['ppt/slides/slide1.xml']!)
    expect(slide((await savePptxOnto(opened, next)).bytes)).toBe(slide(saved.bytes))
  })
})

describe('a slide with a timeline in PowerPoint (docs/spec/editors/design-animation.md)', () => {
  it('each pause point is a click, whose steps start when they did', async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    const at = (ms: number) => ({
      ...createShape({ shapeId: 'rect', x: ms / 4, width: 200, height: 100 }),
      animation: fx('fade', { at: ms }),
    })
    const page = doc.pages[0]!
    // the later step of the second segment is the first on the page
    page.elements = [at(1700), at(1100), at(300)]
    page.notes = 'Whole'
    page.timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000, notes: 'Second' }] }
    const { bytes, notice } = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.trigger, a.delayMs])).toEqual([
      ['afterPrev', 300],
      ['onClick', 100],
      ['withPrev', 600],
    ])
    expect(exportLosses(notice).settings).toEqual(['Timeline'])
    const { doc: back } = await importPptx(bytes)
    expect(back.pages[0]!.notes).toBe('Whole\nSecond')
    expect(page.timeline).toBeDefined()
  })
})

describe("PowerPoint's Zoom, preset 53 (docs/spec/pptx-mapping.md, Animations)", () => {
  /** a title that fades in, and two shapes with a PowerPoint preset (its Zoom), in and out */
  async function zooms(preset = 53) {
    const doc = createDocument({ width: 1920, height: 1080 })
    const title = createText({ text: 'Title', x: 100, y: 100, width: 600, height: 100 })
    title.animation = fx('fade', { trigger: 'click', order: 1 })
    const shapes = ['zoom', 'zoom-out'].map((effect, i) => ({
      ...createShape({ shapeId: 'rect', x: 300 * i, y: 500 }),
      animation: fx(effect, { trigger: 'click', order: 2 + i }),
    }))
    doc.pages[0]!.elements.push(title, ...shapes)
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const part = 'ppt/slides/slide1.xml'
    // PowerPoint's gallery writes 53 for Zoom; 23 is its Basic Zoom
    const xml = strFromU8(zip[part]!).replaceAll('presetID="23"', `presetID="${preset}"`)
    expect(xml.split(`presetID="${preset}"`).slice(1)).toHaveLength(2)
    zip[part] = strToU8(xml)
    const bytes = zipSync(zip)
    const { doc: opened, source } = await importPptx(bytes)
    return { bytes, opened, source }
  }

  it('a Zoom stays a Zoom when another shape of its slide is written again', async () => {
    const { bytes, opened, source } = await zooms()
    const effects = (d: typeof opened) => d.pages[0]!.elements.map((e) => e.animation?.effect)
    expect(effects(opened)).toEqual(['fade', 'zoom', 'zoom-out'])
    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    const title = opened.pages[0]!.elements[0] as TextElement
    title.text = 'Another title'
    title.color = '#123456'
    // words and looks alone leave the slide's timing as it was
    const kept = await savePptxOnto(opened, base)
    expect(kept.notice).toEqual([])
    const slide = strFromU8(unzipSync(kept.bytes)['ppt/slides/slide1.xml']!)
    expect(slide.match(/presetID="53"/g)).toHaveLength(2)
    title.animation = fx('fade', { trigger: 'click', order: 1, duration: 900 })
    const saved = await savePptxOnto(opened, base)
    expect(effects((await importPptx(saved.bytes)).doc)).toEqual(['fade', 'zoom', 'zoom-out'])
    expect(saved.notice).toEqual([])
    const again = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide1.xml']!)
    expect(again.match(/presetID="53"/g)).toHaveLength(2)
  })

  it('a save names the presets it wrote as another effect, once', async () => {
    // Thread, which PowerPoint's gallery no longer has
    const { bytes, opened, source } = await zooms(39)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    const title = opened.pages[0]!.elements[0]!
    title.animation = fx('fade', { trigger: 'click', order: 1, duration: 900 })
    // the others at another length, or they keep the file's own
    for (const el of opened.pages[0]!.elements.slice(1)) el.animation!.duration = 700
    const saved = await savePptxOnto(opened, base)
    const notice = (element: string) => ({ page: 0, kind: 'animation-effect', element })
    expect(saved.notice).toEqual([notice('fade'), notice('fade-out')])
    const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(opened) }
    title.animation = fx('fade', { trigger: 'click', order: 1, duration: 300 })
    expect((await savePptxOnto(opened, next)).notice).toEqual([])
  })

  it('a save names no replaced preset that the user took off or left on an untouched slide', async () => {
    const { bytes, opened, source } = await zooms(39)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    opened.pages[0]!.notes = 'Only the notes'
    expect((await savePptxOnto(opened, base)).notice).toEqual([])
    for (const el of opened.pages[0]!.elements.slice(1)) delete el.animation
    expect((await savePptxOnto(opened, base)).notice).toEqual([])
  })

  it("a box added, taken off or written again without effects leaves the slide's timing byte for byte", async () => {
    const { bytes: made } = await zooms()
    const part = 'ppt/slides/slide1.xml'
    const zip = unzipSync(made)
    // a build level, which the model has not, and a plain box that is there from the start
    const spid = /<p:cNvPr id="(\d+)"/.exec(strFromU8(zip[part]!).split('<p:sp>')[1]!)![1]!
    zip[part] = strToU8(
      strFromU8(zip[part]!).replace(
        '</p:tnLst>',
        () =>
          `</p:tnLst><p:bldLst><p:bldP spid="${spid}" grpId="0" build="p" bldLvl="2"/></p:bldLst>`,
      ),
    )
    const timing = (bytes: Uint8Array) =>
      /<p:timing>.*<\/p:timing>/s.exec(strFromU8(unzipSync(bytes)[part]!))![0]
    const bytes = zipSync(zip)
    const own = timing(bytes)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const { elements } = doc.pages[0]!
    elements.push(createText({ text: 'New', x: 100, y: 900, width: 300, height: 60 }))
    const added = await savePptxOnto(doc, base)
    expect(added.notice).toEqual([])
    expect(timing(added.bytes)).toBe(own)
    // written again as another kind of element, then gone
    const next = { bytes: added.bytes, source: added.source, snapshot: structuredClone(doc) }
    elements[3] = { ...createShape({ shapeId: 'star5', x: 100, y: 900 }), id: elements[3]!.id }
    const again = await savePptxOnto(doc, next)
    expect(timing(again.bytes)).toBe(own)
    const last = { bytes: again.bytes, source: again.source, snapshot: structuredClone(doc) }
    elements.pop()
    expect(timing((await savePptxOnto(doc, last)).bytes)).toBe(own)
    // one of the animated shapes written again: its effect is on the new shape
    const [, zoomed] = elements
    elements[1] = {
      ...createText({ text: 'Zoomed', x: 0, y: 500, width: 200, height: 60 }),
      ...{ id: zoomed!.id, animation: zoomed!.animation },
    }
    const back = (await importPptx((await savePptxOnto(doc, base)).bytes)).doc.pages[0]!
    expect(back.elements.map((e) => e.animation?.effect)).toEqual(['fade', 'zoom', 'zoom-out'])
  })
})

describe('the motion policy in PowerPoint (docs/spec/motion.md, 9.27)', () => {
  const presProps = (bytes: Uint8Array) => {
    const part = unzipSync(bytes)['ppt/presProps.xml']
    return part ? strFromU8(part) : ''
  }

  it("never writes PowerPoint's Show without animation, and reads back", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Policy' })
    const title = createText({ text: 'Title', x: 100, y: 100, width: 500, height: 120 })
    title.animation = fx('fly-up', { duration: 600 })
    doc.pages[0]!.elements.push(title)
    doc.motion = { policy: 'never' }
    const { bytes, source } = await exportPptx(doc, { loadImage: async () => null })
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(presProps(bytes)).toContain('<p:showPr showAnimation="0"/>')
    // the slide keeps its animation: PowerPoint's own switch turns it back on
    expect(getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)).toHaveLength(1)
    const back = (await importPptx(bytes)).doc
    expect(back.motion?.policy).toBe('never')

    // hover only: slides have no hover, so it is never there too
    doc.motion = { policy: 'hover-only' }
    expect(presProps((await exportPptx(doc, { loadImage: async () => null })).bytes)).toContain(
      '<p:showPr showAnimation="0"/>',
    )
    // system and always: PowerPoint plays its animations (it cannot follow the viewer)
    for (const policy of ['system', 'always'] as const) {
      doc.motion = { policy }
      expect(
        presProps((await exportPptx(doc, { loadImage: async () => null })).bytes),
      ).not.toContain('showAnimation')
    }
    // saved onto the file with another policy, the switch goes again
    const base: PptxBase = { bytes, source, snapshot: structuredClone(back) }
    const again = { ...back, motion: { policy: 'always' as const } }
    const saved = (await savePptxOnto(again, base)).bytes
    expect(presProps(saved)).not.toContain('showAnimation')
    expect((await importPptx(saved)).doc.motion?.policy).toBeUndefined()
  })

  it("a deck's own presentation properties keep their other settings", async () => {
    const original = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
      ),
    )
    const { doc, source } = await importPptx(original)
    expect(doc.motion?.policy).toBeUndefined()
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    // unchanged: the part as it was
    expect(presProps((await savePptxOnto(doc, base)).bytes)).toBe(presProps(original))
    const saved = (await savePptxOnto({ ...doc, motion: { policy: 'never' } }, base)).bytes
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
    expect(presProps(saved)).toContain('<p:showPr showAnimation="0"/><p:extLst>')
    expect(presProps(saved)).toContain('p14:discardImageEditData')
    expect((await importPptx(saved)).doc.motion?.policy).toBe('never')
  })

  // docs/spec/editors/design-slide-tools.md, Present button and its menu
  it('show loop round-trips through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Kiosk' })
    doc.kind = 'deck'
    doc.show = { loop: true }
    doc.motion = { policy: 'never' }
    const { bytes, source } = await exportPptx(doc, { loadImage: async () => null })
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(presProps(bytes)).toMatch(/<p:showPr (?=[^>]*loop="1")(?=[^>]*showAnimation="0")/)
    const back = (await importPptx(bytes)).doc
    expect(back.show).toEqual({ loop: true })
    // a deck that does not loop writes no loop
    delete doc.show
    expect(presProps((await exportPptx(doc, { loadImage: async () => null })).bytes)).not.toContain(
      'loop=',
    )
    // saved with the loop off, the attribute goes and the other setting stays
    const base: PptxBase = { bytes, source, snapshot: structuredClone(back) }
    const saved = (await savePptxOnto({ ...back, show: undefined }, base)).bytes
    expect(presProps(saved)).not.toContain('loop=')
    expect(presProps(saved)).toContain('showAnimation="0"')
    expect((await importPptx(saved)).doc.show).toBeUndefined()
    // and on again onto a file whose presProps part has other settings
    const original = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
      ),
    )
    const opened = await importPptx(original)
    const onto: PptxBase = {
      bytes: original,
      source: opened.source,
      snapshot: structuredClone(opened.doc),
    }
    const looped = (await savePptxOnto({ ...opened.doc, show: { loop: true } }, onto)).bytes
    if (xmllintAvailable()) expect(await validatePptx(looped)).toEqual([])
    expect(presProps(looped)).toContain('p14:discardImageEditData')
    expect((await importPptx(looped)).doc.show).toEqual({ loop: true })
  })

  /** the fixture deck with its presProps.xml body (inside `p:presentationPr`) replaced */
  const withPresProps = (body: string) => {
    const original = readFileSync(
      resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
    )
    const files = unzipSync(new Uint8Array(original))
    files['ppt/presProps.xml'] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        `${body}</p:presentationPr>`,
    )
    return zipSync(files)
  }
  const saveLoop = async (bytes: Uint8Array, loop: boolean) => {
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    return (await savePptxOnto({ ...doc, show: loop ? { loop: true } : undefined }, base)).bytes
  }
  /** the open tag of p:showPr */
  const showPr = (bytes: Uint8Array) => /<p:showPr\b[^>]*>/.exec(presProps(bytes))?.[0] ?? ''

  it('show loop is read and written in either quote style, once', async () => {
    // single quotes are XML too: read, and replaced rather than written beside
    expect((await importPptx(withPresProps("<p:showPr loop='1'/>"))).doc.show).toEqual({
      loop: true,
    })
    const on = await saveLoop(withPresProps("<p:showPr loop='0' showNarration='1'/>"), true)
    if (xmllintAvailable()) expect(await validatePptx(on)).toEqual([])
    expect(showPr(on).match(/\sloop\s*=/g)).toHaveLength(1)
    expect(showPr(on)).toContain('loop="1"')
    expect(showPr(on)).toContain('showNarration="1"')
    expect((await importPptx(on)).doc.show).toEqual({ loop: true })
    const off = await saveLoop(withPresProps("<p:showPr loop='1' showNarration='1'/>"), false)
    expect(showPr(off)).not.toContain('loop')
    expect(showPr(off)).toContain('showNarration="1"')
  })

  it('show loop leaves a Strict part alone and writes a missing part where its link points', async () => {
    const strict = withPresProps('<p:clrMru/>')
    const files = unzipSync(strict)
    const part = strFromU8(files['ppt/presProps.xml']!).replace(
      'http://schemas.openxmlformats.org/presentationml/2006/main',
      'http://purl.oclc.org/ooxml/presentationml/main',
    )
    files['ppt/presProps.xml'] = strToU8(part)
    expect(presProps(await saveLoop(zipSync(files), true))).toBe(part)
    // a Strict relationship too: the part is found, kept, and not linked a second time
    const relsPath = 'ppt/_rels/presentation.xml.rels'
    const rels = strFromU8(files[relsPath]!).replace(
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps',
      'http://purl.oclc.org/ooxml/officeDocument/relationships/presProps',
    )
    files[relsPath] = strToU8(rels)
    const saved = unzipSync(await saveLoop(zipSync(files), true))
    expect(strFromU8(saved['ppt/presProps.xml']!)).toBe(part)
    expect(strFromU8(saved[relsPath]!)).toBe(rels)
    // the relationship is there, the part is not: the part is written at its target
    const missing = unzipSync(withPresProps(''))
    delete missing['ppt/presProps.xml']
    const on = await saveLoop(zipSync(missing), true)
    if (xmllintAvailable()) expect(await validatePptx(on)).toEqual([])
    expect(showPr(on)).toContain('loop="1"')
    expect((await importPptx(on)).doc.show).toEqual({ loop: true })
  })

  it('a show setting a presProps part cannot take is named in the save notice', async () => {
    const strict = unzipSync(withPresProps('<p:clrMru/>'))
    strict['ppt/presProps.xml'] = strToU8(
      strFromU8(strict['ppt/presProps.xml']!).replace(
        'http://schemas.openxmlformats.org/presentationml/2006/main',
        'http://purl.oclc.org/ooxml/presentationml/main',
      ),
    )
    const bytes = zipSync(strict)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const saved = await savePptxOnto({ ...doc, show: { loop: true } }, base)
    // a setting, not an element left out
    expect(exportLosses(saved.notice)).toMatchObject({ lost: [], settings: ['Loop until Esc'] })
    // a part it can edit: no notice
    const fine = await saveLoop(withPresProps('<p:clrMru/>'), true)
    expect(showPr(fine)).toContain('loop="1"')
  })

  it('a presProps link written ./presProps.xml and a single-quoted Override make no second part', async () => {
    const files = unzipSync(withPresProps('<p:clrMru/>'))
    const relsPath = 'ppt/_rels/presentation.xml.rels'
    files[relsPath] = strToU8(
      strFromU8(files[relsPath]!).replace(/Target="presProps\.xml"/, 'Target="./presProps.xml"'),
    )
    const types = strFromU8(files['[Content_Types].xml']!).replace(
      /<Override PartName="\/ppt\/presProps\.xml" ContentType="([^"]*)"\/>/,
      "<Override PartName='/ppt/presProps.xml' ContentType='$1'/>",
    )
    files['[Content_Types].xml'] = strToU8(types)
    const on = unzipSync(await saveLoop(zipSync(files), true))
    expect(
      Object.keys(on).filter((p) => p.includes('presProps.xml') && !p.includes('_rels')),
    ).toEqual(['ppt/presProps.xml'])
    expect(strFromU8(on['ppt/presProps.xml']!)).toContain('loop="1"')
    expect(strFromU8(on['[Content_Types].xml']!).match(/presProps\.xml/g)).toHaveLength(1)
    // the part missing: written where the link points, its single-quoted Override kept as the one
    delete files['ppt/presProps.xml']
    const missing = unzipSync(await saveLoop(zipSync(files), true))
    expect(strFromU8(missing['ppt/presProps.xml']!)).toContain('loop="1"')
    expect(strFromU8(missing['[Content_Types].xml']!).match(/presProps\.xml/g)).toHaveLength(1)
  })

  it('show loop puts p:showPr directly in p:presentationPr, before clrMru and extLst', async () => {
    const on = await saveLoop(
      withPresProps(
        '<p:prnPr><p:extLst/></p:prnPr><p:clrMru><a:srgbClr val="FF0000"/></p:clrMru><p:extLst/>',
      ),
      true,
    )
    if (xmllintAvailable()) expect(await validatePptx(on)).toEqual([])
    expect(presProps(on)).toContain('<p:prnPr><p:extLst/></p:prnPr><p:showPr loop="1"/><p:clrMru>')
  })
})

describe('a group effect in PowerPoint (docs/spec/pptx-mapping.md, Export)', () => {
  /** a lower third: a plate and a name wiping in, the group wiping out after them */
  function lowerThird() {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Lower third' })
    const plate = createShape({ id: 'plate', x: 0, y: 0, width: 1100, height: 200 })
    plate.animation = fx('wipe', { order: 0, params: { from: 'left' } })
    const name = createText({
      id: 'name',
      text: 'Living room',
      x: 40,
      y: 26,
      width: 1000,
      height: 84,
    })
    name.animation = fx('wipe', { order: 1, delay: 150, params: { from: 'left' } })
    const edge = createShape({ id: 'edge', x: -12, y: 0, width: 12, height: 200 })
    doc.pages[0]!.elements.push({
      ...createShape({ x: 96, y: 784, width: 1112, height: 200 }),
      id: 'third',
      type: 'group',
      children: [edge, plate, name],
      animation: fx('wipe-out', { order: 5, delay: 2650 }),
    } as never)
    return doc
  }

  it("a group's exit leaves every child, those with effects of their own too", async () => {
    const result = await exportPptx(lowerThird())
    const anims = getSlideAnimations((await openPptx(result.bytes)).deck.slides[0]!)
    expect(anims.map((a) => [a.effect, a.trigger, a.delayMs])).toEqual([
      ['wipe', 'afterPrev', 0],
      ['wipe', 'withPrev', 150],
      // the group's one step: written for each child, together
      ['wipeOut', 'withPrev', 2650],
      ['wipeOut', 'withPrev', 0],
      ['wipeOut', 'withPrev', 0],
    ])
    expect(new Set(anims.slice(2).map((a) => a.spid)).size).toBe(3)
    // each child is wiped by its own edge in PowerPoint: listed as approximate
    expect(result.notice.map((n) => n.element)).toContain('wipe-out')
    const { doc } = await importPptx(result.bytes, { name: 'Back' })
    for (const el of doc.pages[0]!.elements)
      expect(
        effectsOf(el)
          .map((a) => a.effect)
          .at(-1),
        el.name,
      ).toBe('wipe-out')
  })
})
