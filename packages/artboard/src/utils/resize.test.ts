// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createGroup,
  createImage,
  createPage,
  createShape,
  createText,
} from './factory'
import { resizeDocument, resizePageContent, resizedCopy, copyPages } from './resize'
import { elementAabb } from './geometry'
import { editDiagram, syncDiagramText } from '../smartart/element'
import { isDiagram } from '../smartart/find'
import { smartArt } from '../smartart/smartart'
import { styleRange } from '../text/runs'
import { createChart } from '../chart/data'
import { createTable } from './table'
import type { GroupElement, ShapeElement, TableElement } from '../types'

const square = { width: 1080, height: 1080 }
const story = { width: 1080, height: 1920 }

it('the comments of a copied page have ids of their own, replies with their thread', () => {
  const at = { author: 'A', text: 'T', at: '2026-12-31T00:00:00Z', x: 0, y: 0 }
  const comments = [
    { ...at, id: 'c' },
    { ...at, id: 'r', parent: 'c' },
  ]
  const [copy] = copyPages({ ...square, pages: [{ ...createPage(), comments }] })
  const [root, reply] = copy!.comments!
  expect(['c', 'r']).not.toContain(root!.id)
  expect(reply!.id).not.toBe('r')
  expect(reply!.parent).toBe(root!.id)
})

it('a diagram on a copied page is edited in place, not drawn a second time', () => {
  const group = smartArt('mind-map', 900, 600, 'Text')
  const count = group.children.length
  const [copy] = copyPages({ ...square, pages: [{ ...createPage(), elements: [group] }] })
  const copied = copy!.elements[0]!
  if (!isDiagram(copied)) throw new Error('no diagram')
  editDiagram(copied, { op: 'setText', id: copied.diagram.nodes[0]!.id, text: 'Spring' })
  expect(copied.children).toHaveLength(count)
  expect(syncDiagramText(copied).nodes[0]!.text).toBe('Spring')
})

it("a recorded talk's pen and laser stay on what they marked when the deck is resized", () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const page = doc.pages[0]!
  page.elements = [createShape({ x: 400, y: 200, width: 300, height: 100 })]
  doc.recording = {
    duration: 2000,
    slides: [{ page: page.id, at: 0 }],
    ink: [{ page: page.id, at: 100, end: 200, d: 'M400 200 L700 300' }],
    laser: [
      [
        [300, 400, 200],
        [400, 700, 300],
      ],
    ],
  }
  resizeDocument(doc, 960, 720, true)
  const { x, y, width, height } = page.elements[0]!
  expect([x, y, width, height]).toEqual([200, 190, 150, 50])
  expect(doc.recording.ink![0]!.d).toBe('M200 190 L350 240')
  expect(doc.recording.laser).toEqual([
    [
      [300, 200, 190],
      [400, 350, 240],
    ],
  ])
})

it('on a slide that is one picture the pen and laser follow its crop', () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const picture = createImage({ x: 0, y: 0, width: 1920, height: 1080, naturalAspect: 16 / 9 })
  const other = createPage()
  other.elements = [createShape({ x: 100, y: 50, width: 400, height: 100 })]
  doc.pages[0]!.elements = [picture]
  doc.pages.push(other)
  // the picture as the slide's background; the header of a 32 by 18 PNG
  const src = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x20\0\0\0\x12')}`
  for (const mode of ['fill', 'stretch'] as const)
    doc.pages.push({ ...createPage(), elements: [], backgroundImage: { src, mode } })
  const ink = { at: 100, end: 200, d: 'M960 200 L1000 200' }
  doc.recording = {
    duration: 2000,
    slides: doc.pages.map(({ id }, i) => ({ page: id, at: i * 1000 })),
    ink: doc.pages.map(({ id }) => ({ ...ink, page: id })),
    // a trail may end after the next slide came: it is its first point's slide's
    laser: [
      [
        [900, 960, 200],
        [1010, 960, 200],
      ],
      [[1300, 960, 200]],
    ],
  }
  resizeDocument(doc, 1440, 1080, true)
  expect(doc.recording.ink!.map(({ d }) => d)).toEqual([
    'M720 200 L760 200',
    'M720 285 L750 285',
    'M720 200 L760 200',
    'M720 200 L750 200',
  ])
  expect(doc.recording.laser).toEqual([
    [
      [900, 720, 200],
      [1010, 720, 200],
    ],
    [[1300, 720, 285]],
  ])
})

describe('layout-aware resize', () => {
  it('never distorts shapes: circles stay circles', () => {
    const doc = createDocument(square)
    const circle = createShape({ shapeId: 'circle', x: 440, y: 440, width: 200, height: 200 })
    doc.pages[0].elements.push(circle)
    resizePageContent(doc.pages[0], square, { width: 1920, height: 1080 })
    expect(circle.width).toBeCloseTo(circle.height)
  })

  it('stretches full-bleed backgrounds to the new edges', () => {
    const doc = createDocument(square)
    const bg = createImage({ x: 0, y: 0, width: 1080, height: 1080 })
    doc.pages[0].elements.push(bg)
    resizePageContent(doc.pages[0], square, story)
    expect(elementAabb(bg)).toEqual({ x: 0, y: 0, width: 1080, height: 1920 })
  })

  it('keeps edge-anchored content at its edge and centered content centered', () => {
    const doc = createDocument(square)
    const footer = createText({ x: 80, y: 980, width: 400, height: 40, fontSize: 24 })
    const title = createText({ x: 240, y: 520, width: 600, height: 40, fontSize: 48 })
    doc.pages[0].elements.push(footer, title)
    resizePageContent(doc.pages[0], square, story)
    // footer stays 60px above the bottom edge
    expect(1920 - (footer.y + footer.height)).toBeCloseTo(60)
    // title stays horizontally centered and scales type uniformly (s = 1)
    expect(title.x + title.width / 2).toBeCloseTo(540)
    expect(title.fontSize).toBe(48)
  })

  it("a deck's slides move as one piece, centred, and only a full-page background fills the new page", () => {
    const from = { width: 1440, height: 1080 }
    const doc = createDocument(from)
    doc.kind = 'deck'
    const bg = createImage({ x: 0, y: 0, width: 1440, height: 1080 })
    const photo = createImage({ x: 0, y: 270, width: 1400, height: 540 })
    const left = createShape({ shapeId: 'rect', x: 40, y: 900, width: 300, height: 100 })
    const right = createShape({ shapeId: 'circle', x: 340, y: 900, width: 100, height: 100 })
    const words = createText({ x: 0, y: 0, width: 1440, height: 1080, fontSize: 40 })
    doc.pages[0].elements.push(bg, photo, left, right, words)
    const at = (page: (typeof doc.pages)[number]) =>
      page.elements.map((e) => [e.x, e.y, e.width, e.height])

    const wide = structuredClone(doc)
    resizeDocument(wide, 1920, 1080, true)
    const moved = [
      [0, 0, 1920, 1080],
      [240, 270, 1400, 540],
      [280, 900, 300, 100],
      [580, 900, 100, 100],
      [240, 0, 1440, 1080],
    ]
    expect(at(wide.pages[0])).toEqual(moved)
    expect(at(resizedCopy(doc, 1920, 1080, 'Wide').pages[0])).toEqual(moved)

    // back to 4:3: scaled by one factor to fit, the room above and below
    resizeDocument(wide, 1440, 1080, true)
    expect(at(wide.pages[0])[0]).toEqual([0, 0, 1440, 1080])
    expect(at(wide.pages[0])[2]).toEqual([210, 810, 225, 75])

    // a design keeps its objects at the edges
    doc.kind = 'design'
    resizeDocument(doc, 1920, 1080, true)
    expect(at(doc.pages[0])[2]).toEqual([40, 900, 300, 100])
  })

  it("a design scaled whole moves as a deck's slide does, its guides too", () => {
    const doc = createDocument({ width: 1000, height: 500 })
    doc.kind = 'design'
    doc.guides = [{ orient: 'v', pos: 100 }]
    doc.pages[0].elements.push(
      createShape({ shapeId: 'rect', x: 0, y: 0, width: 1000, height: 500 }),
      createShape({ shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 }),
    )
    resizeDocument(doc, 2000, 500, 'whole')
    expect(doc.pages[0].elements.map((e) => [e.x, e.y, e.width, e.height])).toEqual([
      [0, 0, 2000, 500],
      [600, 100, 200, 100],
    ])
    expect(doc.guides[0]!.pos).toBe(600)
  })

  it('motion, tiles and pen strokes stay with the drawing', () => {
    const doc = createDocument({ width: 1000, height: 500 })
    doc.kind = 'video'
    const step = { duration: 1000, delay: 0, trigger: 'auto' as const, order: 0 }
    const tile = { src: 'data:,', mode: 'tile' as const, tile: { width: 20, height: 10 } }
    doc.pages[0].backgroundImage = tile
    const kf = JSON.stringify([{ offset: 0 }, { offset: 1, x: 600, scale: 2, blur: 10 }])
    doc.pages[0].elements.push(
      createShape({
        shapeId: 'rect',
        width: 200,
        height: 100,
        fillImage: tile,
        animations: [
          { ...step, effect: 'path', path: 'M0 0 L600 0' },
          { ...step, effect: 'keyframes', params: { kf } },
        ],
      }),
      // a pen stroke from corner to corner is no background
      createShape({ shapeId: 'rect', path: 'M0 0L100 100', x: 0, y: 0, width: 1000, height: 500 }),
    )
    resizeDocument(doc, 500, 500, 'whole')
    const [box, stroke] = doc.pages[0].elements as [ShapeElement, ShapeElement]
    expect(box.animations![0]!.path).toBe('M0 0L300 0')
    expect(JSON.parse(box.animations![1]!.params!.kf as string)).toEqual([
      { offset: 0 },
      { offset: 1, x: 300, scale: 2, blur: 5 },
    ])
    expect(box.fillImage!.tile).toEqual({ width: 10, height: 5 })
    expect(doc.pages[0].backgroundImage!.tile).toEqual({ width: 10, height: 5 })
    expect([stroke.x, stroke.y, stroke.width, stroke.height]).toEqual([0, 125, 500, 250])
  })

  it("a deck's masters, layouts and guides move with its slides", () => {
    const doc = createDocument({ width: 1440, height: 1080 })
    doc.kind = 'deck'
    const logo = () => createShape({ shapeId: 'circle', x: 60, y: 540, width: 80, height: 80 })
    doc.pages[0].elements.push(logo())
    const page = { ...createPage(), elements: [logo()] }
    doc.masters = [{ id: 'm', name: 'Master', kind: 'master', page }]
    const box = { role: 'title' as const, x: 60, y: 540, width: 800, height: 100, fontSize: 40 }
    doc.layouts = [{ id: 'l', name: 'Layout', placeholders: [box] }]
    doc.guides = [
      { orient: 'v', pos: 60 },
      { orient: 'h', pos: 540 },
    ]
    const places = () => [
      doc.pages[0].elements[0],
      doc.masters![0]!.page.elements[0]!,
      doc.layouts![0]!.placeholders[0]!,
      { x: doc.guides![0]!.pos, y: doc.guides![1]!.pos },
    ]
    const together = (x: number, y: number) => {
      for (const at of places()) expect([at.x, at.y]).toEqual([x, y])
    }
    resizeDocument(doc, 1920, 1080, true)
    together(300, 540)
    resizeDocument(doc, 960, 1080, true)
    together(150, 540)
    expect(doc.layouts[0]!.placeholders[0]).toMatchObject({ width: 400, height: 50, fontSize: 20 })
    // the size alone: nothing moves
    resizeDocument(doc, 1920, 1080, false)
    together(150, 540)
  })

  it('a comment stays at the object it is on', () => {
    const doc = createDocument({ width: 1440, height: 1080 })
    const at = { x: 1300, y: 540 }
    doc.pages[0].elements.push(createShape({ shapeId: 'circle', width: 100, height: 100, ...at }))
    doc.pages[0].comments = [{ id: 'c', author: 'A', text: 'Here', at: '', x: 1350, y: 590 }]
    for (const kind of ['deck', 'design'] as const) {
      const sized = { ...structuredClone(doc), kind }
      resizeDocument(sized, 1920, 1080, true)
      const { elements, comments } = sized.pages[0]
      expect([comments![0]!.x, comments![0]!.y], kind).toEqual([
        elements[0]!.x + 50,
        elements[0]!.y + 50,
      ])
    }
  })

  it('keeps the place of an object with no height', () => {
    const doc = createDocument(square)
    const rule = createShape({ shapeId: 'rect', x: 100, y: 200, width: 300, height: 0 })
    doc.pages[0].elements.push(rule)
    resizePageContent(doc.pages[0], square, { width: 2160, height: 2160 })
    expect([rule.x, rule.y]).toEqual([200, 400])
  })

  it('scales type by the smaller ratio when shrinking', () => {
    const doc = createDocument(story)
    const t = createText({ x: 100, y: 100, width: 300, height: 60, fontSize: 60 })
    doc.pages[0].elements.push(t)
    resizePageContent(doc.pages[0], story, { width: 540, height: 1920 })
    expect(t.fontSize).toBe(30)
  })

  it('resizedCopy leaves the source untouched and re-ids everything', () => {
    const doc = createDocument(square)
    const shape = createShape({ x: 10, y: 10 })
    doc.pages[0].elements.push(shape)
    const copy = resizedCopy(doc, 1920, 1080, 'Wide')
    expect(copy.id).not.toBe(doc.id)
    expect(copy.pages[0].elements[0].id).not.toBe(shape.id)
    expect(shape.x).toBe(10)
    expect(copy.width).toBe(1920)
    expect(copy.name).toBe('Wide')
  })
})

describe('resize with tables', () => {
  it('a table inside a group scales its columns and rows with its box', () => {
    const t = createTable({ rows: 1, cols: 2, width: 400, height: 100 })
    const group: GroupElement = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [{ ...t, x: 0, y: 0 }],
    }
    const page = { ...createPage(), elements: [group] }
    resizePageContent(page, { width: 1000, height: 1000 }, { width: 500, height: 500 })
    const inner = (page.elements[0] as GroupElement).children[0] as TableElement
    expect(inner.width).toBe(200)
    expect(inner.columns.reduce((a, b) => a + b, 0)).toBeCloseTo(200)
    expect(inner.rows[0]!.height).toBeCloseTo(50)
  })
})

describe('resizedCopy with long pages and links', () => {
  it('scales page height overrides, keeps kind and remaps page links', () => {
    const doc = createDocument({ name: 'site', width: 1440, height: 900 })
    doc.kind = 'site'
    doc.pages[0].height = 3000
    doc.pages.push({ id: 'p2', background: '#fff', elements: [] })
    doc.pages[0].elements = [createText({ x: 0, y: 2800, link: { page: 'p2' } })]
    const copy = resizedCopy(doc, 720, 450, 'small')
    expect(copy.pages[0].height).toBe(1500)
    expect(copy.pages[1].height).toBeUndefined()
    expect(copy.kind).toBe('site')
    const link = (copy.pages[0].elements[0] as { link?: { page?: string } }).link
    expect(link?.page).toBe(copy.pages[1].id)
    expect(copy.pages[0].elements[0].y).toBeLessThan(1500)
  })
})

describe('copyPages (templates applied inside the editor)', () => {
  const site = () => {
    const doc = createDocument({ width: 1440, height: 900 })
    const about = createPage()
    about.height = 3000
    doc.pages[0].height = 3600
    doc.pages[0].elements = [createText({ id: 'nav', link: { page: about.id } })]
    about.elements = [createText({ id: 'home', link: { page: doc.pages[0].id } })]
    doc.pages.push(about)
    return doc
  }

  it('gives fresh ids and keeps page links pointing inside the copy', () => {
    const src = site()
    const pages = copyPages(src)
    expect(pages[0].id).not.toBe(src.pages[0].id)
    expect(pages[0].elements[0].link).toEqual({ page: pages[1].id })
    expect(pages[1].elements[0].link).toEqual({ page: pages[0].id })
  })

  it('re-lays out each long page from its own height', () => {
    const pages = copyPages(site(), { width: 720, height: 450 })
    expect(pages[0].height).toBe(1800)
    expect(pages[1].height).toBe(1500)
  })
})

describe('resize with auto layout', () => {
  it('scales the gaps, padding, margins and limits of a layout and the gap of a hive, but not the tablet and phone widths', () => {
    const inner = createShape({ x: 0, y: 0, width: 100, height: 100 })
    inner.layout = { width: 'fill', maxWidth: 300, margin: { t: 10, r: 0, b: 20, l: 0 } }
    const stack = createGroup({ x: 100, y: 100, width: 400, height: 400, children: [inner] })
    const padding = { t: 8, r: 12, b: 16, l: 20 }
    const auto = { direction: 'row', gap: 24, padding, align: 'start', justify: 'start' } as const
    stack.autoLayout = { ...auto, lineGap: 10 }
    stack.responsive = { phone: { autoLayout: { gap: 12 } } }
    const hive = createGroup({ x: 600, y: 100, width: 200, height: 200, children: [] })
    hive.honeycomb = { columns: 3, gap: 8 }
    const doc = createDocument(square)
    const page = doc.pages[0]!
    page.autoLayout = { ...auto, direction: 'column' }
    page.elements.push(stack, hive)
    resizePageContent(page, square, { width: 2160, height: 2160 })
    const twice = { ...auto, gap: 48, padding: { t: 16, r: 24, b: 32, l: 40 } }
    expect(page.autoLayout).toEqual({ ...twice, direction: 'column' })
    expect(stack.autoLayout).toEqual({ ...twice, lineGap: 20 })
    expect(stack.responsive).toEqual({ phone: { autoLayout: { gap: 12 } } })
    expect(inner.layout).toEqual({
      ...{ width: 'fill', maxWidth: 600 },
      margin: { t: 20, r: 0, b: 40, l: 0 },
    })
    expect(hive.honeycomb).toEqual({ columns: 3, gap: 16 })
  })
})

describe('resize with text runs', () => {
  it('scaling a text box scales run font sizes', () => {
    const doc = createDocument(square)
    const el = createText({ x: 0, y: 0, width: 1080, height: 40, fontSize: 24, text: 'Big word' })
    styleRange(el, 4, 8, { fontSize: 48 })
    doc.pages[0].elements.push(el)
    resizePageContent(doc.pages[0], square, { width: 540, height: 540 })
    expect(el.fontSize).toBe(12)
    expect(el.paragraphs?.[0].runs[1].fontSize).toBe(24)
  })

  it("scales the space around paragraphs, imported list markers and a table cell's own text and borders", () => {
    const page = createDocument(square).pages[0]
    const text = createText({ text: 'One' })
    const marker = { text: '•', fontSize: 20, x: 10, indent: 30, width: 12, height: 14 }
    text.paragraphs = [{ spaceBefore: 6, spaceAfter: 8, marker, runs: [{ text: 'One' }] }]
    const table = createTable({ rows: 1, cols: 2, width: 400, height: 100 })
    const line = { color: '#ff0000', width: 5 }
    const [cell] = table.rows[0]!.cells
    cell!.paragraphs = [{ spaceAfter: 4, runs: [{ text: 'Ab', fontSize: 40 }] }]
    cell!.borders = { top: line, bottom: line }
    page.elements = [text, table]
    resizePageContent(page, square, { width: 540, height: 540 })
    expect(text.paragraphs).toMatchObject([
      {
        ...{ spaceBefore: 3, spaceAfter: 4 },
        marker: { fontSize: 10, x: 5, indent: 15, width: 6, height: 7 },
      },
    ])
    expect(table.rows[0]!.cells[0]).toMatchObject({
      paragraphs: [{ spaceAfter: 2, runs: [{ fontSize: 20 }] }],
      borders: { top: { width: 2.5 }, bottom: { width: 2.5 } },
    })
  })

  it("scales an element's effects, a box's column gap and a chart's type and lines", () => {
    const page = createDocument(square).pages[0]
    page.elements = [
      createText({ glow: { color: '#ff0000', size: 8 }, columns: 2, columnGap: 20 }),
      createShape({
        softEdge: 10,
        reflection: { size: 0.5, distance: 6, transparency: 0.5 },
        bevel: { width: 12, height: 6, preset: 'circle' },
      }),
      createChart({ type: 'line' }),
    ]
    resizePageContent(page, square, { width: 540, height: 540 })
    expect(page.elements).toMatchObject([
      { glow: { size: 4 }, columnGap: 10 },
      { softEdge: 5, reflection: { size: 0.5, distance: 3 }, bevel: { width: 6, height: 3 } },
      { chart: { fontSize: 10, lineWidth: 1.5 } },
    ])
  })
})
