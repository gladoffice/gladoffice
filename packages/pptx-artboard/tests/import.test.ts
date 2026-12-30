// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createLine,
  createShape,
  createText,
  docFromTemplate,
  resolveStyle,
  textParagraphs,
  type CanvasElement,
  type ImageElement,
  type ShapeElement,
  type Template,
  type TextElement,
  shapeGeometry,
} from '@gladoffice/artboard/model'
import {
  addElement,
  createBlankPptx,
  openPptx,
  savePptx,
  setShapeCustomGeometry,
  type TextElement as PptxShape,
} from '@gladoffice/pptx-engine'
import { compatReasons, exportPptx, importPptx, type LoadImage } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const fixture = (name: string) =>
  new Uint8Array(readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures', name)))
const loadImage: LoadImage = async (src) => {
  const name = /^asset:(.+)$/.exec(src)?.[1]
  if (!name) return null
  return {
    bytes: new Uint8Array(readFileSync(resolve(repo, 'packages/templates/assets/img', name))),
    ext: name.split('.').pop()!,
  }
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((e) => (e.type === 'group' ? [e, ...flat(e.children)] : [e]))
const texts = (els: CanvasElement[]) => flat(els).filter((e): e is TextElement => e.type === 'text')

describe('PPTX import', () => {
  it('group flips mirror nested shape geometry and child positions', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(repo, 'fixtures/slides/08-groups-zorder.pptx')),
    )
    for (const axis of ['H', 'V'] as const) {
      const parts = unzipSync(bytes)
      parts['ppt/slides/slide2.xml'] = strToU8(
        strFromU8(parts['ppt/slides/slide2.xml']!).replace('flipH="1"', `flip${axis}="1"`),
      )
      const { doc } = await importPptx(zipSync(parts))
      const groups = doc.pages[1]!.elements.filter((e) => e.type === 'group')
      const original = groups.find((e) => e.name === 'Group 2')!
      const flipped = groups.find((e) => e.name === 'Group 12')!
      expect(flipped.children).toHaveLength(original.children.length)
      const check = (before: CanvasElement, after: CanvasElement, w: number, h: number) => {
        expect(after.x).toBeCloseTo(axis === 'H' ? w - before.x - before.width : before.x, 1)
        expect(after.y).toBeCloseTo(axis === 'V' ? h - before.y - before.height : before.y, 1)
        if (before.type === 'shape' && after.type === 'shape') {
          expect(!!after.flipH).toBe(axis === 'H' ? !before.flipH : !!before.flipH)
          expect(!!after.flipV).toBe(axis === 'V' ? !before.flipV : !!before.flipV)
        }
        if (before.type === 'group' && after.type === 'group')
          before.children.forEach((c, i) =>
            check(c, after.children[i]!, before.width, before.height),
          )
      }
      original.children.forEach((c, i) =>
        check(c, flipped.children[i]!, original.width, original.height),
      )
    }
  })

  it('pptx corpus imports with a report and no crash', async () => {
    const corpus: Uint8Array[] = [
      fixture('01_standard_business.pptx'),
      fixture('05_unicode_cjk_emoji.pptx'),
      new Uint8Array(readFileSync(resolve(repo, 'fixtures/blank/blank.pptx'))),
    ]
    const template = JSON.parse(
      readFileSync(
        resolve(
          repo,
          'packages/templates/templates/presentation-tidal-marsh-restoration-report-g2262.json',
        ),
        'utf8',
      ),
    ) as Template
    corpus.push((await exportPptx(docFromTemplate(template), { loadImage })).bytes)
    for (const bytes of corpus) {
      const { doc, report } = await importPptx(bytes, { name: 'Deck' })
      expect(doc.kind).toBe('deck')
      expect(doc.pages.length).toBeGreaterThan(0)
      expect(Array.isArray(report.items)).toBe(true)
      for (const item of report.items) {
        expect(['info', 'approx', 'lost']).toContain(item.severity)
        expect(item.count).toBeGreaterThan(0)
      }
    }
  })

  it('placeholder deck imports with inherited styles', async () => {
    const { doc, report } = await importPptx(fixture('01_standard_business.pptx'), {
      name: '01_standard_business',
    })
    expect(doc).toMatchObject({ width: 1920, height: 1080, name: '01_standard_business' })
    const all = texts(doc.pages[0]!.elements)
    // the title inherits 44 pt from the master title style: 88 px
    const title = all.find((t) => t.fontSize === 88)
    expect(title?.text.length).toBeGreaterThan(0)
    expect(all.some((t) => t.color.toUpperCase() === '#888888')).toBe(true)
    // placeholders are flattened, which the report says once
    expect(report.items.some((i) => i.code === 'placeholder.flattened')).toBe(true)
  })

  it('importPptx gives the main thread back after each slide and reports it', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Three' })
    doc.kind = 'deck'
    doc.pages.push(
      { id: 'p2', background: '#ffffff', elements: [] },
      { id: 'p3', background: '#ffffff', elements: [] },
    )
    const { bytes } = await exportPptx(doc)
    const events: string[] = []
    const scheduler = (globalThis as { scheduler?: unknown }).scheduler
    ;(globalThis as { scheduler?: unknown }).scheduler = {
      yield: async () => {
        events.push('yield')
      },
    }
    try {
      const { doc: back } = await importPptx(bytes, {
        progress: (n, count) => events.push(`${n}/${count}`),
      })
      expect(back.pages).toHaveLength(3)
    } finally {
      ;(globalThis as { scheduler?: unknown }).scheduler = scheduler
    }
    // the engine's parse gives it back after each slide too, before the conversion starts, and
    // the master and its layout come last
    expect(events).toEqual([
      ...['yield', 'yield', 'yield'],
      ...['1/3', 'yield', '2/3', 'yield', '3/3', 'yield'],
      ...['yield', 'yield'],
    ])
  })

  it('exported deck re-imports to the same document', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Round trip' })
    doc.kind = 'deck'
    doc.pages[0]!.background = '#102030'
    doc.pages[0]!.notes = 'Speaker notes'
    const text = createText({
      x: 100,
      y: 80,
      width: 900,
      height: 140,
      fontSize: 64,
      fontFamily: 'Inter',
      color: '#ffffff',
      autoHeight: false,
    })
    text.paragraphs = [
      { runs: [{ text: 'Hello ' }, { text: 'world', fontWeight: 700, color: '#ff8800' }] },
      { runs: [{ text: 'Second line, in italics', italic: true }] },
    ]
    text.text = 'Hello world\nSecond line, in italics'
    const shape = createShape({
      shapeId: 'circle',
      fill: '#00aa55',
      x: 1200,
      y: 300,
      width: 400,
      height: 300,
      rotation: 15,
    })
    const line = createLine({
      x: 200,
      y: 700,
      width: 600,
      height: 24,
      stroke: '#ffcc00',
      strokeWidth: 6,
      endCap: 'arrow',
      rotation: 10,
    })
    const png = readFileSync(resolve(repo, 'apps/web/public/icon-192.png'))
    const picture = createImage({
      src: 'data:image/png;base64,' + png.toString('base64'),
      x: 1300,
      y: 700,
      width: 300,
      height: 300,
      naturalAspect: 1,
    })
    doc.pages[0]!.elements.push(text, shape, line, picture)
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes, { name: 'Round trip' })
    const page = back.pages[0]!
    expect(page.background).toBe('#102030')
    expect(page.notes).toBe('Speaker notes')
    const [t, s, l, p] = page.elements
    expect(t).toMatchObject({ type: 'text', fontSize: 64, fontFamily: 'Inter', color: '#ffffff' })
    // the base style may differ (import picks the most common one); every run looks the same
    const looks = (el: TextElement) =>
      textParagraphs(el).map((q) => q.runs.map((r) => ({ text: r.text, ...resolveStyle(el, r) })))
    expect(looks(t as TextElement)).toEqual(looks(text))
    for (const [a, b] of [
      [t, text],
      [s, shape],
      [l, line],
      [p, picture],
    ] as const) {
      for (const k of ['x', 'y', 'width', 'rotation'] as const)
        expect(Math.abs(a![k] - b[k]), `${b.type}.${k}`).toBeLessThanOrEqual(1)
    }
    expect(Math.abs(s!.height - shape.height)).toBeLessThanOrEqual(1)
    expect(s).toMatchObject({ type: 'shape', shapeId: 'circle', fill: '#00aa55' })
    expect(l).toMatchObject({ type: 'line', stroke: '#ffcc00', strokeWidth: 6, endCap: 'arrow' })
    expect(p).toMatchObject({ type: 'image' })
    expect((p as { src: string }).src).toMatch(/^data:image\/png;base64,/)
  })

  it('pptx anchors and hidden slides round-trip', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Anchors' })
    doc.pages.push({ id: 'second', background: '#ffffff', elements: [], hidden: true })
    const title = createText({
      text: 'Centred title',
      x: 100,
      y: 100,
      width: 1200,
      height: 300,
      autoHeight: false,
      verticalAlign: 'middle',
    })
    const footer = createText({
      text: 'Footer',
      x: 100,
      y: 900,
      width: 600,
      height: 120,
      autoHeight: false,
      verticalAlign: 'bottom',
    })
    doc.pages[0]!.elements.push(title, footer)
    const { doc: back, report } = await importPptx((await exportPptx(doc)).bytes)
    const [t, f] = back.pages[0]!.elements as TextElement[]
    expect(t).toMatchObject({ autoHeight: false, verticalAlign: 'middle', y: 100, height: 300 })
    expect(f).toMatchObject({ autoHeight: false, verticalAlign: 'bottom' })
    expect(back.pages[0]!.hidden).toBeUndefined()
    expect(back.pages[1]!.hidden).toBe(true)
    expect(report.items.some((i) => i.code === 'text.vertical-align')).toBe(false)
  })

  it('placeholder titles keep their anchor instead of moving', async () => {
    const { doc } = await importPptx(fixture('01_standard_business.pptx'))
    const title = texts(doc.pages[0]!.elements).find((t) => t.fontSize === 88)!
    // python-pptx titles are centred vertically in a fixed box
    expect(title).toMatchObject({ autoHeight: false, verticalAlign: 'middle' })
  })

  it('pptx presets and freeforms import as paths', async () => {
    const opened = await openPptx(await createBlankPptx())
    const slide = opened.deck.slides[0]!
    const box = (x: number) => ({ x: x * 6350, y: 0, cx: 400 * 6350, cy: 200 * 6350 })
    addElement(slide, { kind: 'rightArrow', offset: box(0), fillColor: '#FF0000' })
    addElement(slide, { kind: 'roundRect', offset: box(500), fillColor: '#00FF00' })
    addElement(slide, { kind: 'rect', offset: box(1000), fillColor: '#0000FF' })
    const freeform = slide.elements.at(-1)!
    setShapeCustomGeometry(slide, freeform.id, {
      w: 400 * 6350,
      h: 200 * 6350,
      cmds: [
        { op: 'M', pts: [0, 0] },
        { op: 'L', pts: [400 * 6350, 100 * 6350] },
        { op: 'L', pts: [0, 200 * 6350] },
        { op: 'Z', pts: [] },
      ],
    })
    const bytes = await savePptx(opened)
    expect(compatReasons(await openPptx(bytes))).toEqual([])
    const [arrow, rounded, triangle] = (await importPptx(bytes)).doc.pages[0]!
      .elements as ShapeElement[]
    // presets with yellow handles keep PowerPoint's adjustments and draw from them
    expect(arrow).toMatchObject({
      shapeId: 'arrow-right',
      fill: '#ff0000',
      adjust: { adj1: 50000, adj2: 50000 },
    })
    expect(arrow!.path).toBeUndefined()
    expect(shapeGeometry(arrow!).d).toMatch(/^M[\d. ]+L/)
    // rounded corners keep their radius as arcs; the freeform keeps its points
    expect(rounded).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 16667 } })
    expect(shapeGeometry(rounded!).d).toMatch(/A/)
    expect(triangle!.path).toBe('M0 0L100 50L0 100Z')
    // and back out: the path becomes custom geometry with the same points
    const doc = createDocument({ width: 1920, height: 1080, name: 'Paths' })
    doc.pages[0]!.elements.push({ ...triangle!, x: 0, y: 0 })
    const again = await openPptx((await exportPptx(doc)).bytes)
    const geometry = (again.deck.slides[0]!.elements[0] as PptxShape).customGeometry
    expect(geometry).toBeTruthy()
  })

  it('pptx paragraph spacing, alignment and levels round-trip', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Paragraphs' })
    const text = createText({
      x: 100,
      y: 100,
      width: 1200,
      height: 600,
      fontSize: 40,
      autoHeight: false,
      text: 'Agenda\nResults\nDetails',
    })
    text.paragraphs = [
      { runs: [{ text: 'Agenda' }], align: 'center', spaceAfter: 24 },
      { runs: [{ text: 'Results' }], spaceBefore: 12 },
      { runs: [{ text: 'Details' }], level: 1 },
    ]
    doc.pages[0]!.elements.push(text)
    const { doc: back, report } = await importPptx((await exportPptx(doc)).bytes)
    const t = back.pages[0]!.elements[0] as TextElement
    expect(textParagraphs(t).map(({ runs: _runs, ...p }) => p)).toEqual([
      { align: 'center', spaceAfter: 24 },
      { spaceBefore: 12 },
      { level: 1 },
    ])
    const codes = report.items.map((i) => i.code)
    expect(codes).not.toContain('text.paragraph-spacing')
    expect(codes).not.toContain('text.paragraph-align')
    expect(codes).not.toContain('text.list-level')
  })

  it('a stretched picture fills its box and round-trips through pptx', async () => {
    const png = readFileSync(resolve(repo, 'apps/web/public/icon-192.png'))
    const doc = createDocument({ width: 1920, height: 1080, name: 'Stretch' })
    // a square picture in a 2:1 box, its left fifth cut away and the rest stretched
    doc.pages[0]!.elements.push(
      createImage({
        src: 'data:image/png;base64,' + png.toString('base64'),
        x: 100,
        y: 100,
        width: 800,
        height: 400,
        naturalAspect: 1,
        stretch: { l: 0.2, t: 0, r: 0, b: 0 },
      }),
    )
    const { doc: back, report } = await importPptx((await exportPptx(doc)).bytes)
    const picture = back.pages[0]!.elements[0] as ImageElement
    expect(picture.stretch!.l).toBeCloseTo(0.2, 4)
    for (const k of ['t', 'r', 'b'] as const) expect(picture.stretch![k]).toBeCloseTo(0, 4)
    expect(report.items.map((i) => i.code)).not.toContain('picture.stretched-crop')
  })

  it('an off-centre crop keeps its position through pptx', async () => {
    const png = readFileSync(resolve(repo, 'apps/web/public/icon-192.png'))
    const src = 'data:image/png;base64,' + png.toString('base64')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Crop' })
    // a square picture in a 2:1 box shows its upper part; a square in a 1:2 box its right part
    doc.pages[0]!.elements.push(
      createImage({ src, x: 100, y: 100, width: 800, height: 400, naturalAspect: 1, cropY: 0.2 }),
      createImage({ src, x: 1000, y: 100, width: 300, height: 600, naturalAspect: 1, cropX: 0.9 }),
    )
    const bytes = (await exportPptx(doc)).bytes
    const pics = (await openPptx(bytes)).deck.slides[0]!.elements.filter(
      (e) => e.type === 'picture',
    ) as { srcRect?: { l?: number; t?: number; r?: number; b?: number } }[]
    // half of each picture is cut away, split by the crop position
    expect(pics[0]!.srcRect!.t).toBeCloseTo(0.1, 3)
    expect(pics[0]!.srcRect!.b).toBeCloseTo(0.4, 3)
    expect(pics[1]!.srcRect!.l).toBeCloseTo(0.45, 3)
    expect(pics[1]!.srcRect!.r).toBeCloseTo(0.05, 3)
    const [wide, tall] = (await importPptx(bytes)).doc.pages[0]!.elements as ImageElement[]
    expect(wide!.stretch).toBeUndefined()
    expect(wide!.cropY).toBeCloseTo(0.2, 3)
    expect(wide!.cropScale).toBeCloseTo(1, 3)
    expect(tall!.cropX).toBeCloseTo(0.9, 3)
    expect(tall!.cropScale).toBeCloseTo(1, 3)
  })

  it('a letterboxed picture keeps its negative crop through pptx', async () => {
    const png = readFileSync(resolve(repo, 'apps/web/public/icon-192.png'))
    const doc = createDocument({ width: 1920, height: 1080, name: 'Letterbox' })
    // a square picture drawn in the middle half of a 2:1 box, margins left and right
    doc.pages[0]!.elements.push(
      createImage({
        src: 'data:image/png;base64,' + png.toString('base64'),
        x: 100,
        y: 100,
        width: 800,
        height: 400,
        naturalAspect: 1,
        stretch: { l: -0.5, t: 0, r: -0.5, b: 0 },
      }),
    )
    const picture = (await importPptx((await exportPptx(doc)).bytes)).doc.pages[0]!
      .elements[0] as ImageElement
    expect(picture.stretch!.l).toBeCloseTo(-0.5, 4)
    expect(picture.stretch!.r).toBeCloseTo(-0.5, 4)
    for (const k of ['t', 'b'] as const) expect(picture.stretch![k]).toBeCloseTo(0, 4)
  })
})

describe('what PowerPoint brings counts as set by hand', () => {
  it('animations, picture looks and transitions from PowerPoint count as set by hand', async () => {
    const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`
    const doc = createDocument({ width: 1920, height: 1080, name: 'Hand' })
    const [first] = doc.pages
    first!.transition = { effect: 'push', duration: 700 }
    first!.elements.push(
      createText({
        text: 'Animated',
        animation: { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 },
      }),
      createImage({
        src: png,
        x: 600,
        width: 200,
        height: 200,
        naturalAspect: 1,
        recolor: { kind: 'grayscale' },
      }),
      createShape({ x: 1000, fill: '#123456' }),
    )
    doc.pages.push({ id: 'plain', background: '#ffffff', elements: [createShape({})] })
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc
    const els = flat(back.pages[0]!.elements)
    expect(els.find((e) => e.type === 'text')!.custom).toEqual(['animation'])
    expect(els.find((e) => e.type === 'image')!.custom).toEqual(['recolor'])
    expect(els.find((e) => e.type === 'shape')!.custom).toBeUndefined()
    expect(back.pages[0]!.custom).toEqual(['transition'])
    expect(back.pages[1]!.custom).toBeUndefined()
  })
})
