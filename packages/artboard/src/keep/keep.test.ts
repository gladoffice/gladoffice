// SPDX-License-Identifier: Apache-2.0
// Keeping content when a template is applied (docs/spec/template-semantics.md).
import { describe, expect, it } from 'vitest'
import type { ElementRole, PageRole } from '../roles'
import type {
  CanvasElement,
  ChartElement,
  GroupElement,
  ImageElement,
  MediaElement,
  Page,
  TableElement,
  TextElement,
  TextParagraph,
} from '../types'
import { createImage, createShape, createText } from '../utils/factory'
import { elementAabb, rectsIntersect } from '../utils/geometry'
import { createTable } from '../utils/table'
import { keepContent } from './apply'
import { pageContent } from './content'
import { coverCrop, gridPlaces } from './fill'
import { shrinkStep, textHeight, type LineMeasurer } from './fit'
import { pageRoles } from './infer'

/** every character is half its font size wide; words never break */
const measurer: LineMeasurer = {
  lines(runs, maxWidth) {
    let lines = 1
    let x = 0
    for (const r of runs) {
      const size = Number(/([\d.]+)px/.exec(r.font)![1])
      for (const word of r.text.split(/(?<= )/)) {
        const w = word.length * size * 0.5
        if (x + w > maxWidth + 0.01 && x > 0) {
          lines++
          x = 0
        }
        x += w
      }
    }
    return lines
  },
}

const W = 1920
const H = 1080
const SIZE = { width: W, height: H }

const text = (role: ElementRole | undefined, value: string, extra: Partial<TextElement> = {}) =>
  createText({ text: value, ...(role ? { role } : {}), ...extra })
const picture = (src: string, extra: Partial<ImageElement> = {}) =>
  createImage({ src, role: 'picture', ...extra })
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  id: `p${Math.random().toString(36).slice(2, 8)}`,
  background: '#ffffff',
  elements,
  ...extra,
})
const group = (children: CanvasElement[], extra: Partial<GroupElement> = {}): GroupElement => ({
  id: `g${Math.random().toString(36).slice(2, 8)}`,
  type: 'group',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  children,
  ...extra,
})
const deck = (pages: Page[]) => ({ width: W, height: H, pages })

const texts = (p: Page): TextElement[] => {
  const out: TextElement[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(p.elements)
  return out
}
const textOf = (p: Page) => texts(p).map((t) => t.text)

/** a three-page template with roles: title, content, picture */
function template(roles: { title?: PageRole; content?: PageRole; picture?: PageRole } = {}) {
  const title = page(
    [
      createShape({ id: 'deco-title', x: 0, y: 0, width: W, height: 40, fill: '#123456' }),
      text('title', 'Sample deck title', {
        x: 160,
        y: 300,
        width: 1600,
        height: 120,
        fontSize: 96,
        fontFamily: 'Fraunces',
        color: '#0b3d2e',
      }),
      text('subtitle', 'Sample subtitle', {
        x: 160,
        y: 460,
        width: 1600,
        height: 60,
        fontSize: 40,
      }),
    ],
    { ...(roles.title ? { role: roles.title } : {}), notes: 'Sample notes of the template' },
  )
  const content = page(
    [
      text('title', 'Sample content title', {
        x: 120,
        y: 80,
        width: 1680,
        height: 100,
        fontSize: 72,
      }),
      text('body', 'Sample body text that explains the sample.', {
        x: 120,
        y: 240,
        width: 1680,
        height: 600,
        fontSize: 40,
        autoHeight: false,
        paragraphs: [
          { spaceAfter: 12, runs: [{ text: 'Sample body text that explains the sample.' }] },
        ],
      }),
    ],
    roles.content ? { role: roles.content } : {},
  )
  const pic = page(
    [
      picture('asset:sample.webp', { x: 960, y: 0, width: 960, height: 1080, naturalAspect: 1.5 }),
      text('title', 'Sample picture title', {
        x: 80,
        y: 400,
        width: 800,
        height: 100,
        fontSize: 64,
      }),
      createShape({ id: 'deco-pic', x: 80, y: 520, width: 200, height: 8, fill: '#bacb72' }),
    ],
    roles.picture ? { role: roles.picture } : {},
  )
  return { width: W, height: H, pages: [title, content, pic] }
}

/** a deck made in Slides: placeholders, no roles */
function threeSlides() {
  const title = page(
    [
      text(undefined, 'Annual report', {
        placeholder: 'title',
        x: 240,
        y: 200,
        width: 1440,
        height: 400,
        fontSize: 120,
      }),
      text(undefined, 'Fiscal year 2026', {
        placeholder: 'subtitle',
        x: 240,
        y: 640,
        width: 1440,
        height: 200,
      }),
    ],
    { layout: 'title-slide', notes: 'Welcome everyone' },
  )
  const bullets: TextParagraph[] = [
    {
      runs: [
        { text: 'Revenue grew ' },
        { text: 'twelve percent', fontWeight: 700, color: '#ff0000' },
      ],
    },
    { runs: [{ text: 'Costs fell', italic: true }] },
    { level: 1, runs: [{ text: 'mostly freight', href: 'https://example.com' }] },
  ]
  const body = text(undefined, '', {
    placeholder: 'body',
    x: 140,
    y: 300,
    width: 1640,
    height: 700,
    fontFamily: 'Comic Neue',
    listStyle: 'bullet',
  })
  body.paragraphs = bullets
  body.text = 'Revenue grew twelve percent\nCosts fell\nmostly freight'
  const content = page(
    [
      text(undefined, 'Highlights', {
        placeholder: 'title',
        x: 140,
        y: 60,
        width: 1640,
        height: 200,
        fontSize: 88,
      }),
      body,
    ],
    { layout: 'title-content' },
  )
  const pic = page(
    [
      text(undefined, 'Our new depot', {
        placeholder: 'title',
        x: 140,
        y: 60,
        width: 1640,
        height: 200,
        fontSize: 88,
      }),
      createImage({
        src: 'data:image/png;base64,AAAA',
        x: 300,
        y: 300,
        width: 800,
        height: 600,
        naturalAspect: 2,
        cropX: 0,
        cropY: 0.5,
      }),
    ],
    { layout: 'title-only' },
  )
  return deck([title, content, pic])
}

describe('roles at apply time', () => {
  it('infers title, subtitle, body and label on a page without roles', () => {
    const p = page([
      text(
        undefined,
        'A long paragraph of body text that goes on for quite a while, more than sixty.',
        {
          x: 100,
          y: 400,
          fontSize: 30,
        },
      ),
      text(undefined, 'Big title', { x: 100, y: 100, width: 800, height: 100, fontSize: 90 }),
      text(undefined, 'Right below', { x: 100, y: 210, width: 800, height: 50, fontSize: 40 }),
      text(undefined, 'Note', { x: 1500, y: 1000, fontSize: 20 }),
      createImage({ src: 'x.png', x: 1000, y: 100, width: 600, height: 500 }),
      createShape({ x: 0, y: 0, width: W, height: 20 }),
    ])
    const { slots } = pageRoles(page(p.elements), SIZE, 'source', 1, 3)
    expect(slots.map((s) => s.role)).toEqual(['title', 'picture', 'subtitle', 'body', 'label'])
  })

  it('reads placeholder roles and a group of like groups as a collection', () => {
    const item = (n: number) =>
      group(
        [
          text(undefined, `Item ${n}`, { x: 0, y: 0, fontSize: 40 }),
          text(undefined, 'Detail', { x: 0, y: 60, fontSize: 20 }),
        ],
        {
          x: n * 450,
        },
      )
    const p = page([
      text(undefined, 'Agenda', { placeholder: 'title' }),
      group([item(0), item(1), item(2)], { x: 100, y: 300, width: 1300 }),
    ])
    const { slots } = pageRoles(p, SIZE, 'template', 1, 3)
    expect(slots.map((s) => s.role)).toEqual(['title', 'collection'])
    expect(slots[1]!.items).toHaveLength(3)
  })

  it("reads the user's page by its boxes, not by which box was brought to front", () => {
    const body = (value: string, x: number) =>
      text('body', value, { x, y: 300, width: 700, height: 400 })
    const p = page([body('Right column', 1000), body('Left column', 100)])
    const { slots } = pageRoles(p, SIZE, 'source', 1, 3)
    expect(slots.map((s) => (s.el as TextElement).text)).toEqual(['Left column', 'Right column'])
  })

  it('on a page with roles, elements without one are decoration', () => {
    const p = page([text('title', 'T'), text(undefined, 'A monogram'), createShape()])
    expect(pageRoles(p, SIZE, 'template', 0, 1).slots.map((s) => s.role)).toEqual(['title'])
  })
})

describe('keeping content', () => {
  it('applying a template keeps titles, body text and pictures', () => {
    const source = threeSlides()
    const result = keepContent(source, template(), { measurer })
    expect(result.pages).toHaveLength(3)
    expect(result.chosen).toEqual([0, 1, 2])
    const [title, content, pic] = result.pages
    // ids, notes and order stay; the template's notes and sample text do not
    expect(result.pages.map((p) => p.id)).toEqual(source.pages.map((p) => p.id))
    expect(title!.notes).toBe('Welcome everyone')
    expect(textOf(title!)).toEqual(['Annual report', 'Fiscal year 2026'])
    // the text takes the template's style
    const t = texts(title!)[0]!
    expect([t.fontFamily, t.color, t.x, t.y]).toEqual(['Fraunces', '#0b3d2e', 160, 300])
    // decoration stays
    expect(title!.elements.some((e) => e.type === 'shape')).toBe(true)

    // emphasis and links stay, fonts and colours do not; the list keeps its bullets
    const body = texts(content!)[1]!
    expect(body.text).toBe('Revenue grew twelve percent\nCosts fell\nmostly freight')
    expect(body.fontFamily).not.toBe('Comic Neue')
    expect(body.listStyle).toBe('bullet')
    const runs = body.paragraphs!.flatMap((p) => p.runs)
    expect(runs.find((r) => r.text === 'twelve percent')).toEqual({
      text: 'twelve percent',
      fontWeight: 700,
    })
    expect(runs.find((r) => r.text === 'Costs fell')?.italic).toBe(true)
    expect(runs.find((r) => r.text === 'mostly freight')?.href).toBe('https://example.com')
    expect(body.paragraphs![2]!.level).toBe(1)
    // the template's paragraph spacing carries over
    expect(body.paragraphs![0]!.spaceAfter).toBe(12)

    // the picture fills the template's frame at its focus: the centre of what it showed
    // (a third of the way across), so the frame pans as far left as that allows
    const frame = pic!.elements.find((e): e is ImageElement => e.type === 'image')!
    expect(frame.src).toBe('data:image/png;base64,AAAA')
    expect([frame.x, frame.width, frame.height]).toEqual([960, 960, 1080])
    expect(frame.naturalAspect).toBe(2)
    expect(frame.cropX).toBeCloseTo(0.2)
    expect(textOf(pic!)).toEqual(['Our new depot'])
    expect(result.moved).toBe(0)
    expect(result.placed).toBe(0)
  })

  const fade = {
    effect: 'fade' as const,
    duration: 500,
    delay: 0,
    trigger: 'auto' as const,
    order: 1,
  }
  const spin = {
    effect: 'spin' as const,
    duration: 800,
    delay: 200,
    trigger: 'click' as const,
    order: 2,
  }
  const zoomIn = {
    effect: 'zoom' as const,
    duration: 400,
    delay: 0,
    trigger: 'auto' as const,
    order: 1,
  }
  const frameOf = (p: Page) => p.elements.find((e): e is ImageElement => e.type === 'image')!

  it('a picture keeps its zoom, and the filters and recolour set by hand, in its new frame', () => {
    const source = threeSlides()
    const img = frameOf(source.pages[2]!)
    // zoomed in 1.5× on the middle of a 2:1 picture, in sepia and greyscale
    Object.assign(img, {
      cropScale: 1.5,
      cropX: 0.5,
      filters: { ...img.filters, sepia: 40, contrast: 120 },
      recolor: { kind: 'grayscale' },
      custom: ['filters', 'recolor', 'radius'],
    })
    const tpl = template()
    // the template's frame has a look of its own, which the picture's replaces
    frameOf(tpl.pages[2]!).filters.blur = 3
    const frame = frameOf(keepContent(source, tpl, { measurer }).pages[2]!)
    expect(frame.cropScale).toBe(1.5)
    expect([frame.cropX, frame.cropY]).toEqual([0.5, 0.5])
    expect(frame.filters).toEqual({ ...img.filters })
    expect(frame.recolor).toEqual({ kind: 'grayscale' })
    // the marks of what came along; the frame's own corners are the template's
    expect(frame.custom).toEqual(['filters', 'recolor'])

    // a picture without filters takes the frame's
    const plain = threeSlides()
    expect(frameOf(keepContent(plain, tpl, { measurer }).pages[2]!).filters.blur).toBe(3)
    // filters and recolour a template gave it are the next template's to set; the zoom stays
    const designed = threeSlides()
    Object.assign(frameOf(designed.pages[2]!), {
      cropScale: 1.5,
      filters: { ...img.filters, sepia: 40 },
      recolor: { kind: 'grayscale' },
    })
    const next = frameOf(keepContent(designed, tpl, { measurer }).pages[2]!)
    expect([next.cropScale, next.filters.blur, next.filters.sepia, next.recolor]).toEqual([
      1.5,
      3,
      0,
      undefined,
    ])
    expect(next.custom).toBeUndefined()
  })

  it('a picture shown smaller than its box covers the new frame', () => {
    const source = threeSlides()
    const img = frameOf(source.pages[2]!)
    // a PowerPoint crop that shows the whole picture inside a wider box
    Object.assign(img, { stretch: { l: -0.25, t: 0, r: -0.25, b: 0 } })
    delete img.naturalAspect
    const frame = frameOf(keepContent(source, template(), { measurer }).pages[2]!)
    expect(frame.cropScale).toBe(1)
    expect(frame.stretch).toBeUndefined()
    // a PowerPoint crop that zooms in on the middle third
    const zoomed = threeSlides()
    Object.assign(frameOf(zoomed.pages[2]!), {
      stretch: { l: 1 / 3, t: 1 / 3, r: 1 / 3, b: 1 / 3 },
    })
    const z = frameOf(keepContent(zoomed, template(), { measurer }).pages[2]!)
    expect(z.cropScale).toBeCloseTo(3)
  })

  it('content keeps the animations set by hand; others take the slot’s', () => {
    const source = threeSlides()
    const [, content, pic] = source.pages
    const title = content!.elements[0]!
    Object.assign(title, { animation: fade, animations: [spin], custom: ['animation', 'color'] })
    Object.assign(frameOf(pic!), { animation: { ...fade, order: 3 }, custom: ['animations'] })
    // the picture page's title has an animation a template gave it
    pic!.elements[0]!.animation = spin
    const tpl = template()
    // the template animates its content title and its picture title
    const [, tplContent, tplPic] = tpl.pages
    tplContent!.elements[0]!.animation = zoomIn
    tplPic!.elements[1]!.animation = zoomIn
    const result = keepContent(source, tpl, { measurer })
    const t = texts(result.pages[1]!)[0]!
    expect([t.text, t.animation, t.animations]).toEqual(['Highlights', fade, [spin]])
    expect([...t.custom!].sort()).toEqual(['animation', 'color'])
    // the body had none, nor had its slot
    expect(texts(result.pages[1]!)[1]!.animation).toBeUndefined()
    expect(frameOf(result.pages[2]!).animation).toEqual({ ...fade, order: 3 })
    // the picture page's title had no animation set by hand: the slot's stays
    const picTitle = texts(result.pages[2]!)[0]!
    expect([picTitle.text, picTitle.animation]).toEqual(['Our new depot', zoomIn])

    // template A, then B: B's animations
    const a = keepContent(threeSlides(), tpl, { measurer })
    const b = template()
    b.pages[1]!.elements[0]!.animation = spin
    const again = keepContent({ width: W, height: H, pages: a.pages }, b, { measurer })
    expect(texts(again.pages[1]!)[0]!.animation).toEqual(spin)
    expect(texts(again.pages[1]!)[0]!.custom).toBeUndefined()
  })

  it('a page keeps the transition set by hand; otherwise the template page’s wins', () => {
    const source = threeSlides()
    const push = { effect: 'push' as const, duration: 700 }
    const fadeIn = { effect: 'fade' as const, duration: 400 }
    Object.assign(source.pages[1]!, { transition: push, custom: ['transition'] })
    // a transition a template gave it, and none set by hand on a page with no transition
    source.pages[2]!.transition = { effect: 'wipe', duration: 500 }
    Object.assign(source.pages[0]!, { custom: ['transition'] })
    const tpl = template()
    for (const p of tpl.pages) p.transition = fadeIn
    const pages = keepContent(source, tpl, { measurer }).pages
    expect(pages.map((p) => [p.transition, p.custom])).toEqual([
      [undefined, ['transition']],
      [push, ['transition']],
      [fadeIn, undefined],
    ])
  })

  it('a page keeps the background set by hand; otherwise the template page’s wins', () => {
    const source = threeSlides()
    const mine = { src: 'data:image/png;base64,AA==', mode: 'tile' as const }
    const theirs = { src: 'data:image/png;base64,BB==', mode: 'stretch' as const }
    // a fill set by hand with no picture, a fill and picture set by hand, and a
    // background a template gave it
    Object.assign(source.pages[0]!, { background: '#101010', custom: ['background'] })
    Object.assign(source.pages[1]!, {
      background: '#202020',
      backgroundImage: mine,
      custom: ['transition', 'background'],
    })
    Object.assign(source.pages[2]!, { background: '#303030', backgroundImage: mine })
    const tpl = template()
    for (const p of tpl.pages) Object.assign(p, { background: '#fafafa', backgroundImage: theirs })
    const pages = keepContent(source, tpl, { measurer }).pages
    expect(pages.map((p) => [p.background, p.backgroundImage, p.custom])).toEqual([
      ['#101010', undefined, ['background']],
      ['#202020', mine, ['transition', 'background']],
      ['#fafafa', theirs, undefined],
    ])
    // the kept background is the page's own copy
    expect(pages[1]!.backgroundImage).not.toBe(source.pages[1]!.backgroundImage)
  })

  it('a page takes the template page with its own role', () => {
    const tpl = template({ title: 'title', content: 'content', picture: 'closing' })
    // a closing page that holds only a title still takes the closing design
    const source = deck([
      page([text('title', 'Hello')], { role: 'title' }),
      page([text('title', 'Thanks')], { role: 'closing' }),
      page([text('title', 'Plan'), text('body', 'Do the work')], { role: 'content' }),
    ])
    expect(keepContent(source, tpl).chosen).toEqual([0, 2, 1])
  })

  it('a template page serves several pages, in the deck’s order', () => {
    const source = deck([
      page([text('title', 'One'), text('body', 'First body')]),
      page([text('title', 'Two'), text('body', 'Second body')]),
    ])
    const { pages, chosen } = keepContent(source, template())
    expect(chosen).toEqual([1, 1])
    expect(pages.map(textOf)).toEqual([
      ['One', 'First body'],
      ['Two', 'Second body'],
    ])
    // every page has its own elements
    expect(texts(pages[0]!)[0]!.id).not.toBe(texts(pages[1]!)[0]!.id)
  })

  it('a collection takes as many items as the content has', () => {
    const tplItem = (n: number) =>
      group(
        [
          createShape({ x: 0, y: 0, width: 400, height: 300 }),
          text('heading', `Sample ${n}`, { x: 20, y: 20, width: 360, height: 50, fontSize: 36 }),
          text('body', `Sample detail ${n}`, {
            x: 20,
            y: 90,
            width: 360,
            height: 40,
            fontSize: 24,
          }),
        ],
        { role: 'item', x: n * 450, y: 0, width: 400, height: 300 },
      )
    const tpl = {
      width: W,
      height: H,
      pages: [
        page([
          text('title', 'Sample features', {
            x: 100,
            y: 60,
            width: 1600,
            height: 100,
            fontSize: 72,
          }),
          group([tplItem(0), tplItem(1), tplItem(2)], {
            role: 'collection',
            x: 100,
            y: 300,
            width: 1300,
            height: 300,
          }),
        ]),
      ],
    }
    const srcItem = (n: number) =>
      group([text('heading', `Feature ${n}`), text('body', `Why ${n} matters`, { y: 80 })], {
        role: 'item',
        x: n * 300,
      })
    const source = deck([
      page([
        text('title', 'Five features'),
        group([0, 1, 2, 3, 4].map(srcItem), { role: 'collection', y: 300, width: 1500 }),
      ]),
    ])
    const { pages } = keepContent(source, tpl, { measurer })
    const coll = pages[0]!.elements.find((e): e is GroupElement => e.type === 'group')!
    expect(coll.children).toHaveLength(5)
    expect(textOf(pages[0]!)).toEqual([
      'Five features',
      ...[0, 1, 2, 3, 4].flatMap((n) => [`Feature ${n}`, `Why ${n} matters`]),
    ])
    // each item keeps the template's item design and the items stay on the page
    for (const item of coll.children as GroupElement[]) {
      expect(item.children[0]!.type).toBe('shape')
      expect(coll.x + item.x + item.width).toBeLessThanOrEqual(W)
      expect(coll.y + item.y + item.height).toBeLessThanOrEqual(H)
    }
    // in the right half of the page too
    const box = { role: 'collection' as const, x: 1050, y: 300, width: 850, height: 300 }
    tpl.pages[0]!.elements[1] = group([tplItem(0), tplItem(1)], box)
    const half = keepContent(source, tpl, { measurer }).pages[0]!.elements.find(
      (e): e is GroupElement => e.type === 'group',
    )!
    for (const item of half.children) {
      expect(item.width).toBeGreaterThan(100)
      expect(half.x + item.x + item.width).toBeLessThanOrEqual(W)
    }
  })

  it('a collection with fewer items uses the template’s first places', () => {
    const items = [0, 1, 2].map((n) => ({ x: n * 450, y: 0, width: 400, height: 300 }))
    expect(gridPlaces(items, 2, SIZE)).toEqual({
      places: [
        { x: 0, y: 0 },
        { x: 450, y: 0 },
      ],
      scale: 1,
    })
    // a row with room continues as a row; past the page it shrinks
    const row = gridPlaces(items, 4, SIZE)
    expect(row.places.map((p) => p.y)).toEqual([0, 0, 0, 0])
    expect(row.scale).toBe(1)
    const tight = gridPlaces(items, 6, { width: 1600, height: 400 })
    expect(tight.scale).toBeLessThan(1)
  })

  it('more items than a staggered grid has stand beside or under its own, never over them', () => {
    const grids: [string, [number, number, number, number][]][] = [
      [
        'a row stepping up and down',
        [
          [0, 0, 373, 470],
          [413, 40, 373, 470],
          [826, 0, 373, 470],
        ],
      ],
      [
        'a row whose last is wider',
        [
          [0, 0, 378, 288],
          [418, 50, 378, 288],
          [836, 0, 444, 288],
        ],
      ],
      [
        'a stair',
        [
          [0, 0, 411, 240],
          [435, 22, 411, 240],
          [869, 44, 411, 240],
        ],
      ],
      [
        'rows moved sideways',
        [
          [0, 0, 900, 99],
          [150, 170, 900, 99],
          [0, 340, 900, 99],
        ],
      ],
      [
        'a last row with room',
        [
          [0, 0, 400, 200],
          [440, 30, 400, 200],
          [0, 260, 400, 200],
        ],
      ],
      [
        'a pyramid',
        [
          [300, 0, 200, 80],
          [100, 110, 200, 80],
          [400, 110, 200, 80],
        ],
      ],
      [
        'a last row a little aside',
        [
          [0, 0, 100, 100],
          [110, 0, 100, 100],
          [20, 110, 100, 100],
        ],
      ],
      [
        'a steep stair',
        [
          [0, 0, 380, 300],
          [420, 115, 380, 300],
          [840, 230, 380, 300],
        ],
      ],
      [
        'a wide last row',
        [
          [0, 0, 400, 166],
          [500, 0, 400, 166],
          [0, 300, 900, 126],
        ],
      ],
      [
        'buenos-aires-running-review, page 5',
        [
          [100, 425, 420, 300],
          [1390, 425, 420, 300],
          [620, 860, 1150, 145],
        ],
      ],
      [
        'lane-into-story, page 6',
        [
          [0, 0, 458, 200],
          [1222, 0, 478, 200],
          [590, 492, 1100, 258],
        ],
      ],
      [
        'harvest-reading-room, page 4',
        [
          [10, 205, 430, 280],
          [1240, 205, 430, 280],
          [605, 10, 470, 165],
        ],
      ],
      [
        'measure-and-mend, page 6',
        [
          [0, 271, 390, 369],
          [445, 0, 390, 271],
          [890, 271, 390, 369],
          [1335, 0, 390, 271],
        ],
      ],
      [
        'a row whose first is wider',
        [
          [0, 0, 180, 100],
          [190, 0, 100, 100],
          [300, 0, 100, 100],
        ],
      ],
    ]
    for (const [name, boxes] of grids)
      for (const n of [4, 5, 6, 7].filter((n) => n > boxes.length)) {
        const items = boxes.map(([x, y, width, height]) => ({ x, y, width, height }))
        const { places, scale } = gridPlaces(items, n, { width: 1300, height: 700 })
        // a hair smaller, so that touching sides do not count
        const made = places.map((p, i) => {
          const { width, height } = items[i] ?? items[0]!
          return { ...p, width: width * scale - 0.01, height: height * scale - 0.01 }
        })
        made.forEach((a, i) => {
          expect(a.x + a.width, name).toBeLessThanOrEqual(1300)
          expect(a.y + a.height, name).toBeLessThanOrEqual(700)
          expect(
            made.slice(i + 1).some((b) => rectsIntersect(a, b)),
            `${name}, ${n} items`,
          ).toBe(false)
        })
      }
  })

  it('text that does not fit shrinks', () => {
    // under twice what the slot holds: a longer one goes to the page after it, at its size
    const long = Array.from({ length: 20 }, (_, i) => `Point number ${i} of the plan`).join('\n')
    const source = deck([page([text('title', 'Plan'), text('body', long)])])
    const { pages, fit } = keepContent(source, template(), { measurer })
    const body = texts(pages[0]!)[1]!
    expect(body.autofit).toBe('shrink')
    expect(body.fontScale).toBeLessThan(1)
    expect(body.height).toBe(600)
    expect(fit).toContain(body.id)
    // the largest step that fits: this one fits, the one above it does not
    expect(textHeight(body, measurer)).toBeLessThanOrEqual(600.5)
    const bigger = { ...body, fontScale: body.fontScale! + 0.075 }
    expect(textHeight(bigger, measurer)).toBeGreaterThan(600)
  })

  it('a growing box takes the room down to the next element, then shrinks', () => {
    const el = createText({ text: 'x', width: 400, fontSize: 40, lineHeight: 1 })
    expect(textHeight(el, measurer)).toBe(40)
    expect(shrinkStep(el, 40, measurer)).toBeNull()
    const words = createText({ text: 'aaaa '.repeat(40), width: 400, fontSize: 40, lineHeight: 1 })
    // 20 chars of 20 px per line: 10 lines
    expect(textHeight(words, measurer)).toBe(400)
    expect(shrinkStep(words, 200, measurer)).toEqual({ fontScale: 0.7, lnSpcReduction: 0.2 })

    const tpl = {
      width: W,
      height: H,
      pages: [
        page([
          text('title', 'Sample', {
            x: 100,
            y: 100,
            width: 800,
            height: 60,
            fontSize: 48,
            lineHeight: 1,
          }),
          createShape({ x: 100, y: 400, width: 800, height: 10 }),
        ]),
      ],
    }
    // three lines (144 px) fit above the rule at y 400: the box grows
    const three = deck([
      page([text('title', 'w'.repeat(33) + ' ' + 'w'.repeat(33) + ' ' + 'w'.repeat(33))]),
    ])
    const grown = texts(keepContent(three, tpl, { measurer }).pages[0]!)[0]!
    expect(grown.autofit).toBeUndefined()
    expect(grown.height).toBe(144)
    // ten lines do not: the box stops at the rule and shrinks
    const ten = deck([page([text('title', ('w'.repeat(33) + ' ').repeat(10))])])
    const shrunk = texts(keepContent(ten, tpl, { measurer }).pages[0]!)[0]!
    expect(shrunk.autofit).toBe('shrink')
    expect(shrunk.height).toBeCloseTo(400 - 48 * 0.3 - 100)
  })

  it('content with no slot stays where there is room for it, and never goes to the notes', () => {
    const source = deck([
      page(
        [
          text('title', 'Plan'),
          text('body', 'First body'),
          text('body', 'Second body', { y: 400 }),
          text('quote', 'A quote', { y: 600 }),
          createImage({ role: 'picture', src: 'a.png', x: 1800, y: 900, width: 300, height: 200 }),
        ],
        { notes: 'Speaker notes' },
      ),
    ])
    const tpl = { width: W, height: H, pages: [template().pages[1]!] }
    const result = keepContent(source, tpl)
    const p = result.pages[0]!
    expect(textOf(p).sort()).toEqual(['A quote', 'First body', 'Plan', 'Second body'])
    expect(p.notes).toBe('Speaker notes')
    expect(result).toMatchObject({ moved: 0, added: 0, placed: 1 })
    // a picture with no frame keeps its size, moved inside the page
    const img = p.elements.find((e): e is ImageElement => e.type === 'image')!
    expect([img.src, img.width, img.height]).toEqual(['a.png', 300, 200])
    const boxes = p.elements.map(elementAabb)
    for (const [i, a] of boxes.entries()) {
      expect([a.x >= 0, a.y >= 0, a.x + a.width <= W, a.y + a.height <= H]).not.toContain(false)
      // nothing covers anything
      for (const b of boxes.slice(i + 1)) expect(rectsIntersect(a, b)).toBe(false)
    }
  })

  it('unused sample text goes, an unused placeholder stays empty, sample artwork stays', () => {
    const tpl = template()
    tpl.pages[2]!.elements.push(
      text(undefined, 'Sample caption', {
        placeholder: 'body',
        x: 80,
        y: 600,
        width: 800,
        height: 80,
      }),
    )
    const source = deck([page([text('title', 'Only a title')], { role: 'picture' })])
    const p = keepContent(source, { ...tpl, pages: [tpl.pages[2]!] }).pages[0]!
    expect(textOf(p)).toEqual(['Only a title', ''])
    expect(texts(p)[1]!.placeholder).toBe('body')
    expect(p.elements.some((e) => e.type === 'image' && e.src === 'asset:sample.webp')).toBe(true)
  })

  // write_content into website templates left groups without children (schema errors)
  it('a group whose sample texts all went goes too', () => {
    const tpl = template()
    tpl.pages[1]!.elements.push(
      group(
        [
          group([text('label', 'Sample tag', { x: 10, y: 10, width: 200, height: 40 })], {
            x: 0,
            y: 0,
            width: 300,
            height: 100,
          }),
        ],
        { x: 1400, y: 900, width: 300, height: 100 },
      ),
    )
    const source = deck([page([text('title', 'Plan'), text('body', 'First body')])])
    const p = keepContent(source, { ...tpl, pages: [tpl.pages[1]!] }).pages[0]!
    const empty = (els: CanvasElement[]): boolean =>
      els.some((e) => e.type === 'group' && (!e.children.length || empty(e.children)))
    expect(empty(p.elements)).toBe(false)
    expect(textOf(p)).toEqual(['Plan', 'First body'])
  })

  // a thank-you slide said the user's words but still mailed the template's address
  it("a filled text drops the template's own web or mail link", () => {
    const tpl = template()
    const body = texts(tpl.pages[1]!).find((t) => t.role === 'body')!
    body.link = { url: 'mailto:hello@template.example' }
    const source = deck([page([text('title', 'Plan'), text('body', 'Questions? Ask us')])])
    const p = keepContent(source, { ...tpl, pages: [tpl.pages[1]!] }).pages[0]!
    const filled = texts(p).find((t) => t.text === 'Questions? Ask us')!
    expect(filled.link).toBeUndefined()
  })

  // a website written with write_content kept every emptied section as a bare colour band
  it('a group left with only its background goes too', () => {
    const tpl = template()
    tpl.pages[1]!.elements.push(
      group(
        [
          createShape({ shapeId: 'rect', x: 0, y: 0, width: 1920, height: 300, fill: '#c93521' }),
          text('label', 'Sample section', { x: 100, y: 100, width: 600, height: 40 }),
          text('caption', 'Sample words', { x: 100, y: 160, width: 600, height: 40 }),
        ],
        { x: 0, y: 760, width: 1920, height: 300 },
      ),
      // a decoration that never held text stays
      group([createShape({ shapeId: 'ellipse', x: 0, y: 0, width: 50, height: 50 })], {
        x: 1800,
        y: 20,
        width: 50,
        height: 50,
      }),
    )
    const source = deck([page([text('title', 'Plan'), text('body', 'First body')])])
    const p = keepContent(source, { ...tpl, pages: [tpl.pages[1]!] }).pages[0]!
    const bands = p.elements.filter(
      (e) => e.type === 'group' && e.children.some((c) => c.type === 'shape' && c.width === 1920),
    )
    expect(bands).toEqual([])
    expect(p.elements.some((e) => e.type === 'group' && e.x === 1800)).toBe(true)
    expect(textOf(p)).toEqual(['Plan', 'First body'])
  })

  // an imported PowerPoint deck: the footer text became a heading on the new design
  it('Header and Footer boxes are not content: they stay on the page, the template keeps none', () => {
    const footer = (kind: TextElement['footer'], value: string, x: number) =>
      text(undefined, value, { footer: kind, x, y: 1001, width: 400, height: 40, fontSize: 18 })
    const source = deck([
      page([
        text(undefined, 'Where we stand', { placeholder: 'title', fontSize: 48 }),
        text(undefined, 'Volume up 14 %\nHub at 92 %', { placeholder: 'body', y: 250 }),
        footer('date', '3 November 2026', 80),
        footer('text', 'Harbour Logistics · Quarterly review', 760),
      ]),
    ])
    const tpl = { width: W, height: H, pages: [template().pages[1]!] }
    const result = keepContent(source, tpl)
    const p = result.pages[0]!
    expect(pageContent(source.pages[0]!, SIZE, 0, 1).items.map((i) => i.role)).toEqual([
      'title',
      'body',
    ])
    expect(result.unplaced).toEqual([])
    const kept = texts(p).filter((t) => t.footer)
    expect(kept.map((t) => [t.footer, t.text, t.y])).toEqual([
      ['date', '3 November 2026', 1001],
      ['text', 'Harbour Logistics · Quarterly review', 1001],
    ])
    expect(texts(p).find((t) => t.text.startsWith('Volume'))!.footer).toBeUndefined()
  })

  const tableOf = () => {
    const t = createTable({ rows: 2, cols: 2, x: 200, y: 300, width: 800, height: 200 })
    t.rows[0]!.cells[0]!.text = 'Region'
    t.rows[1]!.cells[1]!.text = '12.5'
    return t
  }
  const chartOf = (): ChartElement => ({
    id: 'chart1',
    type: 'chart',
    x: 200,
    y: 300,
    width: 900,
    height: 500,
    rotation: 0,
    opacity: 1,
    animation: fade,
    chart: {
      type: 'column',
      categories: ['Q1', 'Q2'],
      series: [{ name: 'Revenue', values: [3, 5] }],
      legend: 'bottom',
    },
  })
  const videoOf = (): MediaElement => ({
    id: 'video1',
    type: 'media',
    kind: 'video',
    src: 'data:video/mp4;base64,AAAA',
    mimeType: 'video/mp4',
    x: 200,
    y: 300,
    width: 640,
    height: 360,
    rotation: 0,
    opacity: 1,
  })
  const titled = (title: string, obj: CanvasElement) =>
    page([
      text(undefined, title, { placeholder: 'title', x: 140, y: 60, width: 1640, height: 200 }),
      obj,
    ])
  const objects = (p: Page) =>
    p.elements.filter((e) => ['table', 'chart', 'media'].includes(e.type))

  it('a table, chart or video takes a picture slot’s box when the template has no slot of its own, kept whole', () => {
    const source = deck([
      titled('Figures', tableOf()),
      titled('Trend', chartOf()),
      titled('Tour', videoOf()),
    ])
    const tpl = template()
    // the template animates its picture: a chart keeps its own animation, not the slot's
    tpl.pages[2]!.elements[0]!.animation = zoomIn
    const result = keepContent(source, tpl, { measurer })
    expect(result.chosen).toEqual([2, 2, 2])
    expect(result.placed).toBe(0)
    const [table, chart, video] = result.pages.map((p) => {
      const found = objects(p)
      expect(found).toHaveLength(1)
      // the template's sample picture goes: the object took its frame
      expect(p.elements.some((e) => e.type === 'image')).toBe(false)
      return found[0]!
    })
    for (const el of [table!, chart!, video!])
      expect([el.x, el.y, el.width, el.height]).toEqual([960, 0, 960, 1080])
    const t = table as TableElement
    expect(t.rows.map((r) => r.cells.map((c) => c.text))).toEqual([
      ['Region', ''],
      ['', '12.5'],
    ])
    expect(t.columns.reduce((a, b) => a + b, 0)).toBeCloseTo(960)
    expect((chart as ChartElement).chart).toEqual(chartOf().chart)
    expect(chart!.animation).toEqual(fade)
    expect((video as MediaElement).src).toBe('data:video/mp4;base64,AAAA')
    expect((video as MediaElement).kind).toBe('video')
    expect(video!.animation).toBeUndefined()
  })

  it('a table, chart or video takes a slot of its own role', () => {
    const tpl = template()
    const chartSlot: ChartElement = {
      ...chartOf(),
      id: 'sample-chart',
      role: 'chart',
      x: 120,
      y: 240,
      width: 1680,
      height: 700,
      chart: { ...chartOf().chart, series: [{ name: 'Sample', values: [1, 1] }] },
    }
    delete chartSlot.animation
    tpl.pages.push(
      page([
        text('title', 'Sample chart title', { x: 120, y: 80, width: 1680, height: 100 }),
        chartSlot,
      ]),
    )
    const result = keepContent(deck([titled('Trend', chartOf())]), tpl, { measurer })
    expect(result.chosen).toEqual([3])
    const charts = result.pages[0]!.elements.filter((e): e is ChartElement => e.type === 'chart')
    expect(charts).toHaveLength(1)
    expect([charts[0]!.x, charts[0]!.y, charts[0]!.width, charts[0]!.height]).toEqual([
      120, 240, 1680, 700,
    ])
    expect(charts[0]!.chart.series).toEqual([{ name: 'Revenue', values: [3, 5] }])
  })

  it('a table, chart or video with no slot keeps its own size', () => {
    // a template without a picture page has no frame for them
    const tpl = template()
    tpl.pages.pop()
    const source = deck([
      titled('Figures', tableOf()),
      titled('Trend', chartOf()),
      titled('Tour', videoOf()),
    ])
    const result = keepContent(source, tpl, { measurer })
    expect(result.placed).toBe(3)
    const kept = result.pages.map((p) => objects(p))
    expect(kept.map((els) => els.length)).toEqual([1, 1, 1])
    const [[table], [chart], [video]] = kept
    expect([table!.width, table!.height]).toEqual([800, 200])
    expect((table as TableElement).rows[1]!.cells[1]!.text).toBe('12.5')
    expect([chart!.width, chart!.height]).toEqual([900, 500])
    expect((chart as ChartElement).chart).toEqual(chartOf().chart)
    expect([video!.width, video!.height, (video as MediaElement).src]).toEqual([
      640,
      360,
      'data:video/mp4;base64,AAAA',
    ])
  })

  it('Notes, Advance Slide timing, comments, hidden state, name and the page id stay with the page on Apply to every slide', () => {
    const source = threeSlides()
    const comment = {
      id: 'c1',
      author: 'Ana',
      text: 'Check the figures',
      at: '2026-12-01T10:00:00Z',
      x: 100,
      y: 100,
    }
    Object.assign(source.pages[1]!, {
      notes: 'Pause here',
      advanceAfter: 4000,
      comments: [comment],
      hidden: true,
      name: 'Highlights slide',
    })
    Object.assign(source.pages[2]!, { advanceAfter: 0 })
    const tpl = template()
    // the template's own timing and names never reach the deck
    for (const p of tpl.pages)
      Object.assign(p, { advanceAfter: 9000, name: 'Sample page', hidden: true, comments: [] })
    const result = keepContent(source, tpl, { measurer })
    const [title, content, pic] = result.pages
    expect(result.pages.map((p) => p.id)).toEqual(source.pages.map((p) => p.id))
    expect(content!.notes).toBe('Pause here')
    expect(content!.advanceAfter).toBe(4000)
    expect(content!.comments).toEqual([comment])
    expect(content!.hidden).toBe(true)
    expect(content!.name).toBe('Highlights slide')
    expect(pic!.advanceAfter).toBe(0)
    for (const p of [title!, pic!]) {
      expect(p.hidden).toBeUndefined()
      expect(p.name).toBeUndefined()
      expect(p.comments).toBeUndefined()
    }
    expect(title!.advanceAfter).toBeUndefined()
  })

  it('redesigns one page only', () => {
    const source = threeSlides()
    const result = keepContent(source, template(), { only: 2 })
    expect(result.pages).toHaveLength(1)
    expect(result.pages[0]!.id).toBe(source.pages[2]!.id)
    expect(result.chosen).toEqual([2])
  })

  it('fits the template to the deck’s size', () => {
    const source = { ...threeSlides(), width: 1440, height: 1080 }
    const { pages } = keepContent(source, template())
    for (const p of pages)
      for (const el of p.elements) expect(el.x + el.width).toBeLessThanOrEqual(1440 + 1)
  })
})

describe('content', () => {
  it('extracts in reading order with emphasis only', () => {
    const c = pageContent(threeSlides().pages[1]!, SIZE, 1, 3)
    expect(c.role).toBe('content')
    expect(c.items.map((i) => i.role)).toEqual(['title', 'body'])
  })

  it('a picture covers its frame at its focus', () => {
    // a wide picture in a square frame: the focus decides the pan
    expect(coverCrop({ width: 100, height: 100 }, 2, { x: 0.25, y: 0.5 })).toEqual({
      cropX: 0,
      cropY: 0.5,
    })
    expect(coverCrop({ width: 100, height: 100 }, 2, { x: 0.5, y: 0.5 })).toEqual({
      cropX: 0.5,
      cropY: 0.5,
    })
    expect(coverCrop({ width: 100, height: 100 }, 2, { x: 0.9, y: 0.5 })).toEqual({
      cropX: 1,
      cropY: 0.5,
    })
  })
})
