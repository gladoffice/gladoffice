// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createImage,
  createLine,
  createShape,
  createText,
  docFromTemplate,
  type Template,
} from '@gladoffice/artboard/model'
import {
  getElementLink,
  getSlideAnimations,
  getSlideNotes,
  getSlideTransition,
  openPptx,
  type TextElement as PptxText,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportLosses, exportPptx, importPptx, savePptxOnto, type LoadImage } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
// template pictures are `asset:<file>` in the catalogue
const loadImage: LoadImage = async (src) => {
  const name = /^asset:(.+)$/.exec(src)?.[1]
  if (!name) return null
  return {
    bytes: new Uint8Array(readFileSync(resolve(repo, 'packages/templates/assets/img', name))),
    ext: name.split('.').pop()!,
  }
}
const texts = (opened: Awaited<ReturnType<typeof openPptx>>, i: number) =>
  opened.deck.slides[i]!.elements.filter(
    (e): e is PptxText => e.type === 'text' || e.type === 'shape',
  )
    .flatMap((e) => (e.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')))
    .filter(Boolean)

describe('PPTX export', () => {
  it('export uses 6350 EMU per px', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Talk' })
    doc.pages[0]!.elements.push(
      createText({ text: 'Title', fontSize: 88, x: 100, y: 200, width: 800, height: 120 }),
    )
    const opened = await openPptx((await exportPptx(doc)).bytes)
    expect(opened.deck.size).toMatchObject({ cx: 12192000, cy: 6858000 })
    const title = opened.deck.slides[0]!.elements[0] as PptxText
    expect(title.transform.offset).toMatchObject({ x: 635000, y: 1270000, cx: 5080000 })
    expect(title.text!.paragraphs[0]!.runs[0]!.fontSize).toBe(44)
  })

  it('per-run text styles survive save and export', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Runs' })
    const text = createText({
      x: 0,
      y: 0,
      width: 1000,
      height: 200,
      fontSize: 40,
      fontFamily: 'Inter',
      color: '#222222',
    })
    text.paragraphs = [
      {
        runs: [
          { text: 'Plain ' },
          { text: 'bold', fontWeight: 700 },
          { text: ' red', color: '#ff0000', italic: true },
          {
            text: ' wide',
            letterSpacing: 0.1,
            underline: true,
            strike: true,
            fontFamily: 'Fraunces',
            fontSize: 60,
          },
        ],
      },
    ]
    doc.pages[0]!.elements.push(text)
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const runs = (opened.deck.slides[0]!.elements[0] as PptxText).text!.paragraphs[0]!.runs
    expect(runs.map((r) => r.text)).toEqual(['Plain ', 'bold', ' red', ' wide'])
    expect(runs[0]).toMatchObject({ fontSize: 20, fontFamily: 'Inter', color: '#222222' })
    expect(runs[1]!.bold).toBe(true)
    expect(runs[2]).toMatchObject({ italic: true, color: '#FF0000' })
    expect(runs[3]).toMatchObject({
      underline: true,
      strike: true,
      fontFamily: 'Fraunces',
      fontSize: 30,
    })
    expect(runs[3]!.letterSpacing).toBeCloseTo(3, 1)
  })

  it('pptx export names a hosted width sibling or leaves the width out', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Widths' })
    const text = createText({ text: 'narrow wide', fontFamily: 'Archivo', fontStretch: 125 })
    text.paragraphs = [{ runs: [{ text: 'narrow', fontStretch: 80 }, { text: ' wide' }] }]
    const odd = createText({ text: 'axes', fontFamily: 'Recursive', fontVariation: { MONO: 1 } })
    doc.pages[0]!.elements.push(text, odd)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    const opened = await openPptx(bytes)
    const [box, other] = opened.deck.slides[0]!.elements as PptxText[]
    const runs = box!.text!.paragraphs[0]!.runs
    expect(runs.map((r) => r.fontFamily)).toEqual(['Archivo Narrow', 'Archivo'])
    expect(other!.text!.paragraphs[0]!.runs[0]!.fontFamily).toBe('Recursive')
  })

  it('a PPTX export splits a run where the fallback face changes', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Mixed scripts' })
    const text = createText({ text: '', fontFamily: 'Noto Sans SC', color: '#222222' })
    text.paragraphs = [
      { runs: [{ text: '多哈滨海路١٤号' }] },
      { runs: [{ text: '14:30·' }, { text: 'มล老师', fontWeight: 700 }] },
    ]
    doc.pages[0]!.elements.push(
      text,
      // a family that is not a GladOffice font keeps its runs: PowerPoint falls back itself
      createText({ text: 'دبي 春', fontFamily: 'Segoe UI' }),
    )
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const [mixed, device] = opened.deck.slides[0]!.elements as PptxText[]
    const runs = (p: number) =>
      mixed!.text!.paragraphs[p]!.runs.map((r) => [r.text, r.fontFamily, !!r.bold])
    expect(runs(0)).toEqual([
      ['多哈滨海路', 'Noto Sans SC', false],
      ['١٤', 'Noto Sans Arabic', false],
      ['号', 'Noto Sans SC', false],
    ])
    expect(runs(1)).toEqual([
      ['14:30·', 'Noto Sans SC', false],
      ['มล', 'Noto Sans Thai', true],
      ['老师', 'Noto Sans SC', true],
    ])
    // each part names its family in every script slot
    expect(mixed!.text!.paragraphs[0]!.runs[1]).toMatchObject({ color: '#222222', fontSize: 12 })
    expect(device!.text!.paragraphs[0]!.runs.map((r) => r.text)).toEqual(['دبي 春'])
  })

  it('a device font is written by its name (docs/spec/fonts.md)', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Device font' })
    doc.pages[0]!.elements.push(createText({ text: 'Agenda', fontFamily: 'Segoe UI' }))
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const text = opened.deck.slides[0]!.elements[0] as PptxText
    expect(text.text!.paragraphs[0]!.runs[0]).toMatchObject({ fontFamily: 'Segoe UI' })
  })

  it('backgrounds, pictures with their crop, and speaker notes', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Mixed' })
    doc.pages[0]!.background = {
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#112233', offset: 0 },
        { color: '#445566', offset: 1 },
      ],
    }
    doc.pages[0]!.notes = 'Say hello'
    const png = readFileSync(resolve(repo, 'apps/web/public/icon-192.png'))
    const picture = createImage({
      src: 'data:image/png;base64,' + png.toString('base64'),
      x: 10,
      y: 20,
      width: 400,
      height: 200,
      naturalAspect: 1,
      cropScale: 1,
      cropX: 0.5,
      cropY: 0.5,
    })
    doc.pages[0]!.elements.push(picture)
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const slide = opened.deck.slides[0]!
    expect(slide.elements.some((e) => e.type === 'picture')).toBe(true)
    const pic = slide.elements.find((e) => e.type === 'picture') as {
      srcRect?: { t: number; b: number }
    }
    // a square image cover-fit into a 2:1 box loses a quarter at top and bottom
    expect(pic.srcRect?.t).toBeCloseTo(0.25, 2)
    expect(pic.srcRect?.b).toBeCloseTo(0.25, 2)
    expect(getSlideNotes(opened.archive, slide.path)).toBe('Say hello')
  })

  it('library shapes export as presets or custom geometry', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shapes' })
    doc.pages[0]!.elements.push(
      createShape({ shapeId: 'rect', fill: '#ff0000', x: 0, y: 0, width: 100, height: 50 }),
      createShape({ shapeId: 'circle', fill: '#00ff0080', x: 200, y: 0, width: 100, height: 100 }),
      createShape({
        shapeId: 'star',
        fill: '#0000ff',
        stroke: '#111111',
        strokeWidth: 4,
        strokeStyle: 'dashed',
        x: 400,
        y: 0,
        width: 120,
        height: 120,
        rotation: 30,
      }),
    )
    const result = await exportPptx(doc)
    expect(result.notice).toEqual([])
    const els = (await openPptx(result.bytes)).deck.slides[0]!.elements as PptxText[]
    expect(els.map((e) => e.presetGeometry ?? (e.customGeometry ? 'custom' : '?'))).toEqual([
      'rect',
      'ellipse',
      'custom',
    ])
    expect(els[0]!.fill).toMatchObject({ type: 'solid', color: '#FF0000' })
    expect(els[2]!.stroke?.dash).toBe('dash')
    expect(els[2]!.transform.rot).toBe(30 * 60000)
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('lines keep their length, arrowheads and angle', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Lines' })
    doc.pages[0]!.elements.push(
      createLine({
        x: 100,
        y: 100,
        width: 300,
        height: 24,
        endCap: 'arrow',
        startCap: 'circle',
        rotation: 45,
        stroke: '#123456',
        strokeWidth: 6,
      }),
    )
    const result = await exportPptx(doc)
    const line = (await openPptx(result.bytes)).deck.slides[0]!.elements[0] as PptxText
    expect(line.transform.offset).toMatchObject({
      x: 100 * 6350,
      y: 112 * 6350,
      cx: 300 * 6350,
      cy: 0,
    })
    expect(line.transform.rot).toBe(45 * 60000)
    expect(line.stroke).toMatchObject({
      width: 6 * 6350,
      headEnd: { type: 'oval' },
      tailEnd: { type: 'arrow' },
    })
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('groups flatten with their children where they were', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Group' })
    const child = createShape({ shapeId: 'rect', x: 10, y: 20, width: 100, height: 100 })
    doc.pages[0]!.elements.push({
      ...createShape({}),
      type: 'group',
      x: 500,
      y: 300,
      width: 300,
      height: 300,
      children: [child],
    } as never)
    const result = await exportPptx(doc)
    const el = (await openPptx(result.bytes)).deck.slides[0]!.elements[0] as PptxText
    expect(el.transform.offset).toMatchObject({ x: 510 * 6350, y: 320 * 6350 })
  })

  it('a hidden group, also inside a shown group, is written hidden', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Hidden group' })
    const group = (children: unknown[], hidden = false) =>
      ({
        ...createShape({}),
        type: 'group',
        x: 0,
        y: 0,
        width: 300,
        height: 300,
        hidden,
        children,
      }) as never
    const shape = () => createShape({ shapeId: 'rect', x: 10, y: 20, width: 100, height: 100 })
    doc.pages[0]!.elements.push(group([shape()], true), group([shape(), group([shape()], true)]))
    const slides = unzipSync((await exportPptx(doc)).bytes)
    const xml = strFromU8(slides['ppt/slides/slide1.xml']!)
    const shapes = [...xml.matchAll(/<p:nvSpPr><p:cNvPr\b[^>]*>/g)].map(([tag]) => tag)
    expect(shapes.map((tag) => tag.includes(' hidden="1"'))).toEqual([true, false, true])
  })

  it('a template becomes a deck and exports a valid pptx', async () => {
    const template = JSON.parse(
      readFileSync(
        resolve(
          repo,
          'packages/templates/templates/presentation-tidal-marsh-restoration-report-g2262.json',
        ),
        'utf8',
      ),
    ) as Template
    const doc = docFromTemplate(template)
    const result = await exportPptx(doc, { loadImage })
    const opened = await openPptx(result.bytes)
    expect(opened.deck.slides).toHaveLength(doc.pages.length)
    expect(texts(opened, 0).join(' ')).toContain('The tide came back')
    expect(
      opened.deck.slides[0]!.elements.filter((e) => e.type === 'picture').length,
    ).toBeGreaterThan(0)
    // shapes and lines export too; only the SVG picture needs the browser to rasterise it
    expect(result.notice.map((n) => n.kind)).toEqual(['image-source', 'left-out'])
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
  })

  it('entrance animations map to pptx timing', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Timing' })
    const box = { width: 200, height: 100, fill: '#336699' }
    const [a, b, c, d] = [0, 1, 2, 3].map((i) => createShape({ ...box, x: i * 300, y: 100 }))
    // plays when the slide appears
    a!.animation = { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 }
    // first click: two together, the second 250 ms later
    b!.animation = { effect: 'fly-left', duration: 500, delay: 0, trigger: 'click', order: 1 }
    c!.animation = { effect: 'zoom', duration: 300, delay: 250, trigger: 'click', order: 1 }
    // second click
    d!.animation = { effect: 'typewriter', duration: 600, delay: 0, trigger: 'click', order: 2 }
    doc.pages[0]!.elements.push(a!, b!, c!, d!)
    doc.pages[0]!.transition = { effect: 'push', duration: 700 }
    const result = await exportPptx(doc)
    const slide = (await openPptx(result.bytes)).deck.slides[0]!
    expect(getSlideTransition(slide)).toBe('push')
    expect(
      getSlideAnimations(slide).map(({ effect, trigger, durationMs, delayMs, direction }) => ({
        effect,
        trigger,
        durationMs,
        delayMs,
        ...(direction ? { direction } : {}),
      })),
    ).toEqual([
      { effect: 'fade', trigger: 'afterPrev', durationMs: 400, delayMs: 0 },
      { effect: 'flyIn', trigger: 'onClick', durationMs: 500, delayMs: 0, direction: 'left' },
      { effect: 'zoom', trigger: 'withPrev', durationMs: 300, delayMs: 250 },
      { effect: 'wipe', trigger: 'onClick', durationMs: 600, delayMs: 0, direction: 'left' },
    ])
    expect(result.notice.map((n) => n.kind)).toEqual(['animation-effect'])
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
    // and back: the same steps, typewriter now a wipe
    const back = (await importPptx(result.bytes)).doc.pages[0]!.elements
    expect(back.map((e) => e.animation)).toEqual([
      a!.animation,
      b!.animation,
      c!.animation,
      { ...d!.animation, effect: 'wipe', params: { from: 'left' } },
    ])
  })

  it('approximated animation effects are not counted as elements left out', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Losses' })
    const shape = createShape({ width: 200, height: 100, fill: '#336699' })
    shape.animation = { effect: 'typewriter', duration: 600, delay: 0, trigger: 'auto', order: 0 }
    const again = createShape({ width: 200, height: 100, fill: '#336699' })
    again.animation = { ...shape.animation }
    doc.pages[0]!.elements.push(shape, again)
    const second = createPage()
    second.elements.push(createImage({ src: 'https://example.invalid/a.png' }))
    doc.pages.push(second)
    const { notice } = await exportPptx(doc)
    expect(exportLosses(notice)).toEqual({
      lost: [{ slide: 2, kind: 'picture' }],
      effects: ['typewriter'],
      workbooks: 0,
      pictures: 0,
      scaled: false,
      leftOut: [],
    })
  })

  it('a lock and a weight PowerPoint does not have are named, once, and not as elements left out', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Left out' })
    const at = { width: 600, height: 90, text: 'Hello' }
    const semi = createText({ ...at, fontWeight: 600 })
    const mixed = createText({ ...at, fontWeight: 400 })
    mixed.paragraphs = [{ runs: [{ text: 'Hel' }, { text: 'lo', fontWeight: 500 }] }]
    doc.pages[0]!.elements.push(semi, mixed, createText({ ...at, fontWeight: 700 }))
    const made = await exportPptx(doc)
    expect(exportLosses(made.notice)).toMatchObject({ lost: [], leftOut: ['Weight'] })
    const next = structuredClone(doc)
    next.pages[0]!.elements[2]!.locked = true
    const base = { bytes: made.bytes, source: made.source, snapshot: doc }
    const saved = await savePptxOnto(next, base)
    expect(exportLosses(saved.notice)).toMatchObject({ lost: [], leftOut: ['Lock'] })
    const moved = structuredClone(next)
    moved.pages[0]!.elements[1]!.x += 10
    const again = { bytes: saved.bytes, source: saved.source, snapshot: next }
    expect(exportLosses((await savePptxOnto(moved, again)).notice).leftOut).toEqual([])
  })

  it('PowerPoint gets at steps as a chain', async () => {
    // absolute starts (docs/spec/video.md, 1): 2000 ms, 300 ms after it, and 500 ms
    const doc = createDocument({ width: 1920, height: 1080, name: 'At' })
    const box = { width: 200, height: 100, fill: '#336699' }
    const [a, b, c] = [0, 1, 2].map((i) => createShape({ ...box, x: i * 300, y: 100 }))
    a!.animation = { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0, at: 2000 }
    b!.animation = { effect: 'zoom', duration: 400, delay: 300, trigger: 'auto', order: 1 }
    c!.animation = { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 2, at: 500 }
    doc.pages[0]!.elements.push(a!, b!, c!)
    const slide = (await openPptx((await exportPptx(doc)).bytes)).deck.slides[0]!
    expect(
      getSlideAnimations(slide).map(({ effect, trigger, delayMs }) => ({
        effect,
        trigger,
        delayMs,
      })),
    ).toEqual([
      { effect: 'fade', trigger: 'afterPrev', delayMs: 500 },
      { effect: 'fade', trigger: 'withPrev', delayMs: 1500 },
      { effect: 'zoom', trigger: 'withPrev', delayMs: 300 },
    ])
    // the document itself is left as it was
    expect(a!.animation!.at).toBe(2000)
  })

  it('count-up exports to PowerPoint as a fade', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Count' })
    const figure = createText({ text: '1,900 t', x: 0, y: 100, width: 400, height: 120 })
    figure.animation = { effect: 'count-up', duration: 1200, delay: 0, trigger: 'click', order: 0 }
    doc.pages[0]!.elements.push(figure)
    const result = await exportPptx(doc)
    const slide = (await openPptx(result.bytes)).deck.slides[0]!
    expect(
      getSlideAnimations(slide).map(({ effect, durationMs }) => ({ effect, durationMs })),
    ).toEqual([{ effect: 'fade', durationMs: 1200 }])
    expect(result.notice).toEqual([{ page: 0, kind: 'animation-effect', element: 'count-up' }])
    const back = (await importPptx(result.bytes)).doc.pages[0]!.elements
    expect(back[0]!.animation).toMatchObject({ effect: 'fade', duration: 1200, trigger: 'click' })
  })

  it('page links become slide jumps', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Links' })
    const second = createPage()
    doc.pages.push(second)
    const jump = createShape({ x: 0, y: 0, width: 200, height: 100, fill: '#ff0000' })
    jump.link = { page: second.id }
    const web = createText({ text: 'GladOffice', x: 0, y: 300, width: 400, height: 80 })
    web.link = { url: 'https://example.com/' }
    doc.pages[0]!.elements.push(jump, web)
    const result = await exportPptx(doc)
    const opened = await openPptx(result.bytes)
    const [s, t] = opened.deck.slides[0]!.elements
    expect(getElementLink(opened, 0, s!.id)).toMatchObject({ kind: 'slide', slideIndex: 1 })
    expect(getElementLink(opened, 0, t!.id)).toMatchObject({
      kind: 'url',
      url: 'https://example.com/',
    })
    if (xmllintAvailable()) expect(await validatePptx(result.bytes)).toEqual([])
    const back = (await importPptx(result.bytes)).doc
    expect(back.pages[0]!.elements.map((e) => e.link)).toEqual([
      { page: back.pages[1]!.id },
      { url: 'https://example.com/' },
    ])
  })

  it('split and wipe transitions round-trip', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Transitions' })
    doc.pages.push(createPage())
    doc.pages[0]!.transition = { effect: 'split', duration: 500 }
    doc.pages[1]!.transition = { effect: 'wipe', duration: 1000 }
    const { bytes } = await exportPptx(doc)
    const opened = await openPptx(bytes)
    expect(opened.deck.slides.map((s) => getSlideTransition(s))).toEqual(['split', 'wipe'])
    const back = (await importPptx(bytes)).doc
    expect(back.pages.map((p) => p.transition)).toEqual([
      { effect: 'split', duration: 500 },
      { effect: 'wipe', duration: 1000 },
    ])
  })
})
