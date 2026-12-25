// SPDX-License-Identifier: Apache-2.0
// What is the template's and what is the person's, and where the person's goes when the template
// changes (docs/spec/template-semantics.md, Samples, Nothing is lost).
import { describe, expect, it } from 'vitest'
import { halfEmMeasurer as measurer, posterTemplate, textsOf } from '../agent/test-deck'
import { createChart } from '../chart/data'
import { ELEMENT_FIELDS } from '../export/glad-fields'
import { NESTED_FIELDS } from '../export/glad-nested-fields'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createMedia } from '../media/media'
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  Page,
  ShapeElement,
  Template,
  TextElement,
} from '../types'
import {
  cloneElements,
  createDocument,
  createFormControl,
  createGroup,
  createImage,
  createLine,
  createShape,
  createText,
  docFromTemplate,
} from '../utils/factory'
import { elementAabb, rectsIntersect } from '../utils/geometry'
import { forEachElement } from '../utils/pages'
import { placedElements } from '../utils/placed'
import { clonePageWithNewIds } from '../utils/resize'
import { isSample, LOOK, restOf, sampleId } from '../utils/sample'
import { createTable } from '../utils/table'
import { keepInTemplate, putKept, takeTemplate } from '../utils/take-template'
import { keepContent } from './apply'
import { addTemplatePage } from './template-page'
import { addSection, sectionRanges } from '../sections/sections'

const A = posterTemplate('a', 'A', '#aa3300')
const B = posterTemplate('b', 'B', '#003366')
/** a template of a title and nothing else */
const bare: Template = {
  ...A,
  id: 'bare',
  pages: [
    {
      id: 'only',
      background: '#101820',
      elements: [
        createText({
          role: 'title',
          text: 'S',
          x: 60,
          y: 60,
          width: 900,
          height: 100,
          fontSize: 80,
          color: '#ffffff',
        }),
      ],
    },
  ],
}

/** the template with its page three times */
const three = (t: Template): Template => ({
  ...t,
  pages: ['x', 'y', 'z'].map((id) => ({ ...t.pages[0]!, id })),
})

const elements = (d: Pick<ArtboardDocument, 'pages'>) => {
  const out: CanvasElement[] = []
  for (const p of d.pages) forEachElement(p, (el) => void out.push(el))
  return out
}
const byId = (d: Pick<ArtboardDocument, 'pages'>, id: string) =>
  elements(d).filter((el) => el.id === id)
const words = (d: Pick<ArtboardDocument, 'pages'>) => d.pages.flatMap(textsOf).map((t) => t.text)

/** the document in the template, saved and opened again */
function apply(d: ArtboardDocument, t: Template, only?: number): ArtboardDocument {
  const { pages } = keepContent(d, t, { measurer, spill: d.kind !== 'deck', only })
  const next = structuredClone(d)
  if (only === undefined) keepInTemplate(next, pages, t.id)
  else putKept(next, pages, only)
  return parseGladOfficeFile(serializeDoc(next))
}
function edited(t: Template, change: (texts: TextElement[], page: Page) => void) {
  const d = docFromTemplate(t)
  change(textsOf(d.pages[0]!), d.pages[0]!)
  return parseGladOfficeFile(serializeDoc(d))
}
const own = (elements: CanvasElement[], kind: ArtboardDocument['kind'] = 'design') => {
  const d: ArtboardDocument = { ...createDocument({ width: 1080, height: 1350 }), kind }
  d.pages[0]!.elements = elements
  return d
}
const box = (o: Partial<ShapeElement> = {}) =>
  createShape({ x: 100, y: 300, width: 200, height: 120, fill: '#cc3344', ...o })

describe("a template's samples", () => {
  it('an element that comes in with a template is a sample while it holds what it held', () => {
    const d = docFromTemplate(A)
    expect(elements(d).every(isSample)).toBe(true)
    const [title] = textsOf(d.pages[0]!)
    Object.assign(title!, {
      x: 5,
      color: '#ff00ff',
      fontFamily: 'Lobster',
      rotation: 9,
      custom: ['color'],
    })
    title!.link = { page: d.pages[0]!.id }
    expect(isSample(title!)).toBe(true)
    title!.link = { url: 'https://example.com' }
    expect(isSample(title!)).toBe(false)
    delete title!.link
    title!.text += '!'
    expect(isSample(title!)).toBe(false)
    // of a page, its notes
    const page = { ...d.pages[0]!, notes: 'Say hello' }
    expect([isSample(d.pages[0]!), isSample(page)]).toEqual([true, false])
  })

  it('the print covers every field an element can have but its look and place', () => {
    const look = (path: string) => path.split(/[.[\]]+/).some((key) => LOOK.has(key))
    const list = (of: Readonly<Record<string, readonly string[]>>) =>
      Object.entries(of).flatMap(([at, keys]) => keys.map((key) => `${at}.${key}`))
    const nested = Object.entries(NESTED_FIELDS).map(([at, keys]) => [at, keys.split(' ')])
    const fields = [...list(ELEMENT_FIELDS), ...list(Object.fromEntries(nested))].filter(
      (path) => !/^(doc|page)\./.test(path) && !look(path),
    )
    /** an element with `value` at the path, `a.b[].c` */
    const at = (path: string, value: string) => {
      const [type, ...keys] = path.split('.')
      const inner = keys.reduceRight<unknown>((v, key) => {
        for (const _ of key.matchAll(/\[\]/g)) v = [v]
        return { [key.replaceAll('[]', '')]: v }
      }, value)
      const el = { id: 'a', type: type === 'element' ? 'shape' : type, custom: ['generated'] }
      return Object.assign(el, inner) as unknown as CanvasElement
    }
    const missed = fields.filter((path) => {
      const el = at(path, 'a')
      return isSample({ ...at(path, 'b'), id: sampleId(el) })
    })
    // a link to a page goes with its page; a plain run repeats the element's own text
    const known = /^(element\.link\.(page|element)|(text|table)\..*\.runs\[\]\.text)$/
    expect(missed.filter((path) => !known.test(path))).toEqual([])
    // and the list names only fields there are
    const names = new Set(
      [...list(ELEMENT_FIELDS), ...list(Object.fromEntries(nested))].join('.').split('.'),
    )
    expect([...LOOK].filter((key) => !names.has(key))).toEqual([])
  })

  it('a link, a form field, a formula, a parameter or one character changed is the person’s', () => {
    const cell = { text: 'Site' }
    const table = createTable({ rows: 1, cols: 1 })
    table.rows[0]!.cells[0] = cell
    const long = 'data:text/javascript;base64,' + 'a'.repeat(9000)
    const code = {
      ...createShape(),
      type: 'code',
      src: `${long}1${long}`,
      params: { color: '#fff' },
    }
    const linked = [{ runs: [{ text: 'Si' }, { text: 'te', href: 'https://example.com' }] }]
    const calc = { formula: 'a*b', decimals: 0, prefix: '', suffix: '' }
    const cases: [CanvasElement, object][] = [
      [createText({ text: 'Site' }), { paragraphs: linked }],
      [table, { rows: [{ height: 9, cells: [{ ...cell, paragraphs: linked }] }] }],
      [createText({ calc }), { calc: { ...calc, formula: 'a*b*1.2' } }],
      [createText(), { link: { show: 'next' } }],
      [code as CanvasElement, { src: `${long}2${long}` }],
      [code as CanvasElement, { params: { color: '#000' } }],
      ...[
        { placeholder: 'You' },
        { fieldName: 'me' },
        { control: 'date' },
        { checked: true },
        { min: 0 },
      ].map((change): [CanvasElement, object] => [createFormControl('checkbox'), change]),
    ]
    for (const [el, change] of cases) {
      const sample = { ...el, id: sampleId(el) }
      expect(isSample(sample)).toBe(true)
      expect(isSample({ ...sample, ...change } as CanvasElement), JSON.stringify(change)).toBe(
        false,
      )
    }
    // what the app writes itself: a result, words recoloured, a link that follows its page
    const run = { text: 'Site', color: '#ff0000' }
    const page = [{ runs: [{ text: 'Site', href: 'page:x' }] }]
    const kept: [CanvasElement, object][] = [
      [createText({ calc }), { text: '12' }],
      [createText({ text: 'Site' }), { paragraphs: [{ runs: [run] }] }],
      [createText({ text: 'Site' }), { link: { page: 'x' }, paragraphs: page }],
    ]
    for (const [el, change] of kept)
      expect(isSample({ ...el, id: sampleId(el), ...change } as CanvasElement)).toBe(true)
  })

  it('every way in marks the samples', () => {
    const taken = createDocument({ width: 1080, height: 1350 })
    takeTemplate(taken, A)
    const added = createDocument({ width: 1920, height: 1080 })
    addTemplatePage(added, A, 0, 0, false)
    const laid = own([createText({ text: 'Mine', fontSize: 90 })])
    const kept = keepContent(laid, A, { measurer })
    for (const page of [taken.pages[0]!, added.pages[1]!])
      expect(elements({ pages: [page] }).every(isSample)).toBe(true)
    // the design round the person's text is the template's, the text is not
    expect(
      elements(kept)
        .filter((el) => !isSample(el))
        .map((el) => el.id),
    ).toEqual([laid.pages[0]!.elements[0]!.id])
  })

  it('an id written by hand, or one that only looks like a print, is the person’s', () => {
    const el = createText({ text: 'Mine' })
    for (const id of ['t1', 'a_b', 'abcdefghij_1234567', 'abcdefghij_', '_0ztntfp', ''])
      expect(isSample({ ...el, id })).toBe(false)
    // a print on an id of another form is no sample either
    const print = sampleId(el).slice(-7)
    expect(isSample({ ...el, id: `abcdefghij_${print}` })).toBe(true)
    expect(isSample({ ...el, id: `my-id_${print}` })).toBe(false)
    expect(isSample({ ...el, id: `abcdefghij_${print}_rest` })).toBe(false)
  })

  it('a copied page holds the same samples; a pasted or duplicated element is the person’s', () => {
    const d = docFromTemplate(A)
    const copy = clonePageWithNewIds(d.pages[0]!)
    expect(elements({ pages: [copy] }).every(isSample)).toBe(true)
    expect(new Set([...elements({ pages: [copy] }), ...elements(d)].map((el) => el.id)).size).toBe(
      2 * elements(d).length,
    )
    expect(cloneElements(d.pages[0]!.elements).some(isSample)).toBe(false)
  })

  it('a document with nothing of the person’s becomes the new template', () => {
    const d = docFromTemplate(A)
    // moved and recoloured, still the template's
    Object.assign(textsOf(d.pages[0]!)[0]!, { x: 5, color: '#ff00ff' })
    expect(words(apply(d, B))).toEqual(words(docFromTemplate(B)))
    expect(apply(d, B).pages).toHaveLength(1)
  })
})

describe("the person's own", () => {
  it('fills the slots first; the page keeps samples only while it is not finished', () => {
    const d = edited(A, ([title]) => {
      title!.text = 'Jazz night'
      delete title!.paragraphs
    })
    const half = words(apply(d, B))
    expect(half).toContain('Jazz night')
    expect(half).toHaveLength(words(docFromTemplate(B)).length)
    const whole = own([createText({ text: 'Jazz night', fontSize: 90 })])
    expect(words(apply(whole, B))).toEqual(['Jazz night'])
  })

  it('words that are the template’s are kept when the person pasted them', () => {
    const sample = textsOf(docFromTemplate(A).pages[0]!)
    const d = own([createText({ text: 'My title', fontSize: 90 }), ...cloneElements(sample)])
    const after = words(apply(d, B))
    for (const t of sample) expect(after).toContain(t.text)
  })

  it('what is written on a form’s blank travels, in letters or not; the blank does not', () => {
    const t = structuredClone(bare)
    const line = (y: number) =>
      createText({ role: 'blank', text: '__________', x: 60, y, width: 400, height: 40 })
    t.pages[0]!.elements.push(line(300), line(400), createLine({ role: 'blank', x: 60, y: 500 }))
    const d = edited(t, ([title, date]) => {
      title!.text = 'My form'
      date!.text = '24/12/2026'
    })
    expect(words(apply(d, B)).filter((w) => /[\d_]/.test(w))).toEqual(['24/12/2026'])
  })

  it('a group keeps its turn, opacity and animation, and a diagram its words', () => {
    const fade = { effect: 'fade', duration: 500, delay: 0, trigger: 'click', order: 1 } as const
    const group = createGroup({
      x: 500,
      y: 500,
      width: 300,
      height: 100,
      rotation: 30,
      opacity: 0.4,
      animation: fade,
      custom: ['animation'],
      children: [box({ x: 0, y: 0 }), box({ x: 220, y: 0, width: 80 })],
    })
    const step = box({ x: 100, y: 900 })
    const label = createText({
      text: 'Step one',
      x: 110,
      y: 910,
      width: 180,
      height: 40,
      fontSize: 24,
      color: '#ffffff',
    })
    let d = own([createText({ text: 'My title', fontSize: 90 }), group, step, label])
    for (const t of [B, bare, A]) {
      d = apply(d, t)
      const [g] = byId(d, group.id) as GroupElement[]
      expect(g).toMatchObject({ rotation: 30, opacity: 0.4, animation: fade })
      expect(g!.children).toHaveLength(2)
      const page = d.pages.find((p) => p.elements.some((el) => el.id === step.id))!
      const [s, l] = [step.id, label.id].map((id) => page.elements.find((el) => el.id === id)!)
      const k = s!.width / step.width
      expect((l!.x - s!.x) / k).toBeCloseTo(10, 0)
      expect((l!.y - s!.y) / k).toBeCloseTo(10, 0)
      expect(l).toMatchObject({ color: '#ffffff', text: 'Step one' })
      expect(byId(d, step.id)).toHaveLength(1)
    }
  })

  it('plain shapes and lines of a page made by hand stay with every template', () => {
    for (const kind of ['design', 'deck', 'site'] as const) {
      const band = box({ x: 0, y: 0, width: 1080, height: 90 })
      const rule = createLine({ x: 60, y: 420, width: 700, height: 0 })
      const plain = [band, box(), box({ x: 700, stroke: '#222222', fill: 'transparent' }), rule]
      let d = own([createText({ text: 'My title', fontSize: 90 }), ...plain], kind)
      for (const t of [B, bare, A]) {
        d = apply(d, t)
        for (const { id } of plain) {
          const found = byId(d, id)
          expect([kind, found.length, found[0]?.hidden ?? false]).toEqual([kind, 1, false])
        }
      }
    }
  })

  it('a person’s group whose words go to the template keeps its drawings together, and its name', () => {
    const title = (o: Partial<TextElement> = {}) =>
      createText({ role: 'title', text: 'My title', width: 300, height: 60, y: 200, ...o })
    const [a, b] = [box({ x: 0, y: 0 }), box({ x: 240, y: 20, width: 60, height: 60 })]
    const at = { x: 100, y: 900, width: 300, height: 260, name: 'My banner' }
    const banner = createGroup({ ...at, children: [a, b, title()] })
    let d = own([banner])
    for (const t of [B, bare, A]) {
      d = apply(d, t)
      const [g] = byId(d, banner.id) as GroupElement[]
      expect(g).toMatchObject({ name: 'My banner', width: 300, height: 120 })
      expect(g!.children.map((el) => [el.id, el.x, el.y])).toEqual([
        [a.id, 0, 0],
        [b.id, 240, 20],
      ])
      expect(words(d).filter((w) => w === 'My title')).toHaveLength(1)
    }
    // with one drawing or none, the drawing has the name, else the first in it without one
    for (const [children, holder] of [
      [[box({ x: 0, y: 0 }), title()], 0],
      [[title()], 0],
      [[box({ x: 0, y: 0, name: 'Mine' }), title()], 1],
    ] as [CanvasElement[], number][]) {
      const after = apply(own([createGroup({ ...at, children })]), B)
      expect(
        elements(after)
          .filter((el) => el.name === 'My banner')
          .map((el) => el.type),
      ).toEqual([children[holder]!.type])
    }
  })

  it('a video, a table and a chart stay where they took a picture’s place in a group', () => {
    const t = structuredClone(bare)
    const band = box({ x: 0, y: 0, width: 960, height: 600 })
    const frame = createImage({ role: 'picture', src: '', x: 40, y: 40, width: 880, height: 520 })
    t.pages[0]!.elements.push(
      createGroup({ x: 60, y: 300, width: 960, height: 600, children: [band, frame] }),
    )
    const at = { x: 100, y: 400, width: 600, height: 400 }
    const video = { src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }
    for (const el of [
      createMedia({ kind: 'video', ...video, ...at }),
      createTable(at),
      createChart(at),
    ]) {
      const d = apply(own([createText({ text: 'My title', fontSize: 90 }), el]), t)
      expect(byId(d, el.id), el.type).toHaveLength(1)
    }
  })

  it('words beside a collection’s cards travel, and come back beside the cards', () => {
    const text = (role: 'heading' | 'body', words: string, y: number) =>
      createText({ role, text: words, x: 0, y, width: 440, height: 60, fontSize: 30 })
    const card = (x: number) =>
      createGroup({
        ...{ role: 'item', x, y: 100, width: 440, height: 160 },
        children: [text('heading', 'Name', 0), text('body', 'What it is', 70)],
      })
    const t = structuredClone(bare)
    t.pages[0]!.elements.push(
      createGroup({
        ...{ role: 'collection', x: 60, y: 300, width: 960, height: 260 },
        children: [text('heading', 'Our things', 0), card(0), card(500)],
      }),
    )
    let d = docFromTemplate(t)
    const heading = textsOf(d.pages[0]!).find((el) => el.text === 'Our things')!
    heading.text = 'My heading'
    for (const to of [B, bare, t]) {
      d = apply(d, to)
      expect(words(d).filter((w) => w === 'My heading')).toHaveLength(1)
      expect(words(d)).not.toContain('Our things')
    }
    const group = d.pages[0]!.elements.find((el) => el.type === 'group') as GroupElement
    expect(group.children.map((el) => el.id)).toContain(heading.id)
  })

  /** a page with more words than one page of a template holds */
  const long = (kind?: ArtboardDocument['kind']) => {
    const extra = Array.from({ length: 9 }, (_, i) =>
      createText({
        text: `Line ${i} ${'of my own words '.repeat(12)}`,
        x: 60,
        y: 100 + 90 * i,
        width: 900,
        fontSize: 30,
      }),
    )
    return own([createText({ text: 'My title', x: 60, y: 10, fontSize: 90 }), ...extra], kind)
  }

  it('what has no room goes to one page after it, which the next template takes back', () => {
    const start = long()
    start.customShows = [{ id: 's', name: 'Show', pages: [start.pages[0]!.id] }]
    const mine = words(start).sort()
    let d = start
    for (const t of [bare, B, A, bare, B]) {
      d = apply(d, t)
      expect(d.pages).toEqual([d.pages[0], ...restOf(d.pages, 0)])
      expect([d.pages[0]!.id, d.pages.length]).toEqual([start.pages[0]!.id, 2])
      expect(d.customShows![0]!.pages).toEqual(d.pages.map((p) => p.id))
      expect(
        words(d)
          .filter((w) => mine.includes(w))
          .sort(),
      ).toEqual(mine)
      for (const p of d.pages) {
        const texts = placedElements(p.elements).filter(({ el }) => el.type === 'text')
        const boxes = texts.map(({ el, x, y }) => elementAabb({ ...el, x, y }))
        for (const [i, a] of boxes.entries())
          for (const b of boxes.slice(i + 1)) expect(rectsIntersect(a, b)).toBe(false)
      }
    }
    // the last page is the last with the page after it too: it takes the closing page
    const more = { ...d, pages: [own([createText({ text: 'First' })]).pages[0]!, ...d.pages] }
    expect(keepContent(more, three(A)).chosen).toEqual([0, 2])
    // the second page of a pair alone in a template keeps to itself
    const alone = apply(d, A, 1)
    expect(
      words(alone)
        .filter((w) => mine.includes(w))
        .sort(),
    ).toEqual(mine)
    expect(new Set(alone.pages.map((p) => p.id)).size).toBe(alone.pages.length)
    // and without the first page it is a page like any other
    const { id } = d.pages[1]!
    d.pages.shift()
    expect(apply(d, A).pages[0]!.id).toBe(id)
  })

  it('drawings that shrink to have room there keep their arrangement', () => {
    const [big, small] = [
      box({ x: 100, y: 300, width: 800, height: 900 }),
      box({ x: 480, y: 600, width: 200, height: 100 }),
    ]
    const texts = Array.from({ length: 30 }, (_, i) =>
      createText({ text: `Word ${i}`, x: 910, y: 40 * i, width: 160, fontSize: 40 }),
    )
    const after = apply(own([big, small, ...texts], 'deck'), bare)
    const [a, b] = [big, small].map(({ id }) => byId(after, id)[0]!)
    expect(a!.width).toBeLessThan(800)
    const k = a!.width / 800
    expect(b!.x - a!.x).toBeCloseTo(380 * k, 3)
    expect(b!.y - a!.y).toBeCloseTo(300 * k, 3)
    expect([a!.height, b!.width, b!.height].map((v) => Math.round(v / k))).toEqual([900, 200, 100])
  })

  it('the page after it is the person’s once they work on it or move it', () => {
    const comment = { id: 'c', author: 'a', text: 'Mine', at: '2026-12-24T00:00:00Z', x: 1, y: 1 }
    const changes: ((page: Page, d: ArtboardDocument) => unknown)[] = [
      (page) => page.elements.push(createText({ text: 'Written later', x: 60, y: 900 })),
      (page) => (textsOf(page)[0]!.text += ' and more'),
      (page) => (page.notes = 'Say this last'),
      (page) => (page.name = 'Details'),
      (page) => (page.comments = [comment]),
      (page, d) => (d.pages = [page, d.pages[0]!]),
    ]
    for (const change of changes) {
      const d = apply(long('deck'), B)
      const page = d.pages[1]!
      addSection(d, 1, 'Later')
      // to look at it or to give it another place and colour changes nothing
      Object.assign(textsOf(page)[0]!, { x: 5, color: '#ff00ff' })
      expect(restOf(d.pages, 0)).toHaveLength(1)
      change(page, d)
      const { id } = page
      const [notes, comments, later] = [page.notes, page.comments, words({ pages: [page] })]
      for (const t of [A, B]) {
        const after = apply(d, t)
        const at = after.pages.findIndex((p) => p.id === id)
        expect(after.pages[at], String(change)).toMatchObject({ id, ...(notes ? { notes } : {}) })
        expect(after.pages[at]!.comments).toEqual(comments)
        const there = words({ pages: after.pages.slice(at, at + 2) })
        expect(later.filter((w) => !there.includes(w))).toEqual([])
        const start = after.sections!.find((s) => s.name === 'Later')!.start
        expect(start).toBe(id)
      }
    }
  })

  it('sections and custom shows follow: of an untouched deck, and of a page that went', () => {
    const d = docFromTemplate(three(A))
    d.kind = 'deck'
    addSection(d, 1, 'Part two')
    d.customShows = [{ id: 's', name: 'Short', pages: [d.pages[0]!.id, d.pages[2]!.id] }]
    const after = apply(d, three(B))
    expect(sectionRanges(after).map((r) => r.pages)).toEqual([[0], [1, 2]])
    expect(after.customShows![0]!.pages).toEqual([after.pages[0]!.id, after.pages[2]!.id])
    const short = apply(d, { ...three(B), pages: three(B).pages.slice(0, 2) })
    expect(sectionRanges(short).map((r) => r.pages)).toEqual([[0], [1]])
    expect(short.customShows![0]!.pages).toEqual([short.pages[0]!.id])
    // the page after a page goes back into it: what named it names the page
    const texts = Array.from({ length: 12 }, (_, i) =>
      createText({ text: `Word ${i}`, x: 60, y: 200 + 90 * i, width: 900, fontSize: 40 }),
    )
    const pair = apply(own([createText({ text: 'My title', y: 10, fontSize: 90 }), ...texts]), B)
    expect(restOf(pair.pages, 0)).toHaveLength(1)
    const { id } = pair.pages[1]!
    pair.pages.push(own([createText({ text: 'Last', link: { page: id } })]).pages[0]!)
    pair.customShows = [{ id: 's', name: 'Short', pages: [id] }]
    addSection(pair, 1, 'Later')
    pair.pages[0]!.elements = pair.pages[0]!.elements.slice(0, 1)
    const one = apply(pair, bare, 0)
    const [first, last] = one.pages.map((p) => p.id)
    expect(one.pages).toHaveLength(2)
    expect(textsOf(one.pages[1]!)[0]!.link).toEqual({ page: first })
    expect(one.sections!.map((s) => s.start)).toEqual([first, last])
    expect(one.customShows![0]!.pages).toEqual([])
  })

  it('A, then B, then A gives A’s page back', () => {
    const a = edited(A, (texts) => {
      for (const t of texts) {
        t.name = `Layer ${t.text}`
        t.text = `My ${t.text}`
        delete t.paragraphs
      }
    })
    const back = apply(apply(a, B), A)
    expect(back.pages).toHaveLength(1)
    const at = (d: ArtboardDocument) =>
      textsOf(d.pages[0]!).map((t) => [t.id, t.name, t.text, t.role, t.x, t.y, t.fontFamily])
    expect(at(back)).toEqual(at(a))
  })

  it('a web link on a group goes with its words and pictures, whoever wrote them', () => {
    const link = { url: 'https://mine.example' }
    const holders = (d: ArtboardDocument) =>
      elements(d).filter((el) => JSON.stringify(el.link) === JSON.stringify(link))
    /** the template with its title in a card, which has a link of its own */
    const card = (t: Template, url?: string): Template => {
      const [page] = structuredClone(t.pages)
      const title = textsOf(page!).find((el) => el.role === 'title')!
      page!.elements = page!.elements.filter((el) => el !== title)
      const { x, y, width, height } = title
      const plate = box({ x: 0, y: 0, width, height })
      const children = [plate, { ...title, x: 0, y: 0 }]
      page!.elements.push(
        createGroup({ x, y, width, height, children, ...(url ? { link: { url } } : {}) }),
      )
      return { ...t, pages: [page!] }
    }
    for (const change of [() => {}, (texts: TextElement[]) => void (texts.at(-1)!.text = 'Mine')]) {
      let d = edited(card(A, 'https://template.example'), change)
      const group = d.pages[0]!.elements.at(-1)!
      group.link = link
      for (const t of [B, bare, card(B), A]) {
        d = apply(d, t)
        expect(holders(d).map((el) => el.type)).toEqual(['text'])
        expect(byId(d, holders(d)[0]!.id)).toHaveLength(1)
      }
    }
    // a group that travels whole keeps it itself
    const whole = createGroup({ x: 100, y: 900, width: 200, height: 120, link, children: [box()] })
    const after = apply(own([createText({ text: 'My title', fontSize: 90 }), whole]), B)
    expect(holders(after).map((el) => el.id)).toEqual([whole.id])
    // one taken apart for a drawing with a role leaves it to its drawings
    const mark = box({ role: 'icon' })
    const parts = createGroup({ x: 100, y: 900, width: 400, height: 420, link })
    parts.children = [mark, box({ y: 0 })]
    const drawn = apply(own([createText({ text: 'My title', fontSize: 90 }), parts]), B)
    expect(
      holders(drawn)
        .map((el) => el.id)
        .sort(),
    ).toEqual(parts.children.map((el) => el.id).sort())
    // where every word has a link, one to a page gives way, never a web link of the user's
    const words = ['Shop', 'Home', 'About'].map((text, i) =>
      createText({ text, role: 'label', x: i * 200, width: 180 }),
    )
    const menu = createGroup({ x: 100, y: 900, width: 580, height: 60, link, children: words })
    const d = own([createText({ text: 'My title', fontSize: 90 }), menu])
    const [shop, home, about] = words
    shop!.link = { url: 'https://shop.example' }
    home!.link = about!.link = { page: d.pages[0]!.id }
    const kept = apply(d, B)
    expect(holders(kept).map((el) => el.id)).toEqual([home!.id])
    expect(byId(kept, shop!.id)[0]!.link).toEqual(shop!.link)
    // the template's own link goes with the template
    const left = apply(
      edited(card(A, 'https://template.example'), (texts) => void (texts.at(-1)!.text = 'Mine')),
      B,
    )
    expect(JSON.stringify(left.pages)).not.toContain('template.example')
  })

  it('links, triggers, synced effects and connectors still name the person’s element', () => {
    const [from, to] = [box({ x: 100, y: 1000 }), box({ x: 700, y: 1000 })]
    const title = createText({ text: 'My title', fontSize: 90 })
    const click = { effect: 'fade', duration: 500, delay: 0, trigger: 'click', order: 1 } as const
    const line = createLine({
      x: 300,
      y: 1060,
      width: 400,
      height: 4,
      connector: { kind: 'straight', start: { id: from.id, site: 3 }, end: { id: to.id, site: 1 } },
      animation: { ...click, clickOn: title.id, sync: from.id },
    })
    let d = own([title, from, to, line])
    from.link = { page: d.pages[0]!.id, element: title.id }
    for (const t of [B, bare, A]) {
      d = apply(d, t)
      const ids = new Set(elements(d).map((el) => el.id))
      const [l] = byId(d, line.id) as (typeof line)[]
      expect(l!.connector).toMatchObject({ start: { id: from.id }, end: { id: to.id } })
      expect(l!.animation).toMatchObject({ clickOn: title.id, sync: from.id })
      for (const id of [title.id, from.id, to.id]) expect(ids).toContain(id)
      expect(byId(d, from.id)[0]!.link).toMatchObject({ element: title.id })
    }
  })

  it('a hidden element is no slot, and the old background is hidden behind the new one', () => {
    const t = structuredClone(bare)
    t.pages[0]!.elements.unshift({ ...createImage({ role: 'picture', src: '' }), hidden: true })
    const photo = createImage({
      src: 'data:image/png;base64,AAAA',
      x: 60,
      y: 300,
      width: 300,
      height: 200,
    })
    const ground = box({ x: 0, y: 0, width: 1080, height: 1350 })
    const secret = createText({ text: 'Later', hidden: true, x: 60, y: 60 })
    const d = apply(own([ground, createText({ text: 'My title', fontSize: 90 }), photo, secret]), t)
    expect(elements(d).filter((el) => el.type === 'image' && el.src === photo.src)).toMatchObject([
      { id: photo.id },
    ])
    expect(byId(d, photo.id)[0]!.hidden).toBeFalsy()
    expect([ground.id, secret.id].map((id) => byId(d, id)[0]!.hidden)).toEqual([true, true])
  })

  it('a style’s texture goes behind the new page; a frame drawn round the page stays in sight', () => {
    const page = { x: 0, y: 0, width: 1080, height: 1350 }
    const fillImage = { src: 'data:image/png;base64,AAAA', mode: 'tile' } as const
    // from a file of before, without a print
    const texture = box({
      ...page,
      id: 'p-texture',
      deco: 'texture',
      fill: 'transparent',
      fillImage,
    })
    const title = createText({ text: 'My title', fontSize: 90 })
    const d = apply(own([texture, title]), bare)
    expect([d.pages.length, byId(d, texture.id)[0]!.hidden]).toEqual([1, true])
    const frame = box({ ...page, fill: 'transparent', stroke: '#cc0000', strokeWidth: 8 })
    expect(byId(apply(own([frame, title]), bare), frame.id)[0]!.hidden).toBeFalsy()
  })

  it('a colour and font set by hand stay, unless the colour cannot be read there', () => {
    const custom = ['color', 'fontFamily']
    const title = (color: string) =>
      own([createText({ text: 'My title', fontSize: 90, color, fontFamily: 'Lobster', custom })])
    // on the dark page of the title template
    expect(textsOf(apply(title('#ffcc00'), bare).pages[0]!)[0]).toMatchObject({
      color: '#ffcc00',
      fontFamily: 'Lobster',
    })
    expect(textsOf(apply(title('#111111'), bare).pages[0]!)[0]).toMatchObject({
      color: '#ffffff',
      fontFamily: 'Lobster',
    })
  })

  it('a file from before, without prints, keeps all it holds on one page more at most', () => {
    let d = docFromTemplate(A)
    for (const el of elements(d)) el.id = el.id.slice(0, 10)
    d.pages[0]!.id = 'old'
    const all = words(d).sort()
    for (const t of [B, bare, A, B, A]) {
      d = apply(d, t)
      expect(d.pages.length).toBeLessThanOrEqual(2)
      expect(
        words(d)
          .filter((w) => all.includes(w))
          .sort(),
      ).toEqual(all)
    }
  })
})
