// SPDX-License-Identifier: Apache-2.0
// The accessibility check of presentations (docs/spec/document-accessibility.md, Part D).
import { expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, GroupElement, TableElement } from '../types'
import {
  createDocument,
  createGroup,
  createImage,
  createPage,
  createShape,
  createText,
} from '../utils/factory'
import { createChart } from '../chart/data'
import { createTable } from '../utils/table'
import { checkDeck } from './accessibility'
import { critiqueDesign, estimateLayouter } from './critic'
import { applyDesignOps } from './design-ops'

const PNG = 'data:image/png;base64,AA=='
const title = (text: string, id = text) => createText({ id, text, role: 'title', x: 100, y: 60 })
const body = (id: string, y: number, extra = {}) =>
  createText({ id, text: id, x: 100, y, width: 600, height: 60, ...extra })
function deck(...slides: CanvasElement[][]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = slides.map((elements) => ({ ...createPage('#ffffff'), elements }))
  return doc
}
const found = (doc: ArtboardDocument) =>
  checkDeck(doc).map(({ rule, page, ids }) => [rule, page, ...ids])

it('a slide with something on it needs a title, and each slide its own', () => {
  const doc = deck([title('Plan')], [body('words', 300)], [title('plan ', 'again')], [])
  expect(found(doc)).toEqual([
    ['no_slide_title', 1],
    ['duplicate_title', 2, 'again'],
  ])
  doc.pages[1]!.hidden = true
  doc.pages[2]!.hidden = true
  expect(found(doc)).toEqual([])
  const placed = createText({ text: 'Placed', placeholder: 'title' })
  expect(found(deck([placed]))).toEqual([])
})

it('pictures, charts and diagrams need alternative text unless they are decorative', () => {
  const image = (id: string, extra = {}) => createImage({ id, src: PNG, ...extra })
  const diagram = { ...createGroup({ children: [image('part')] }), id: 'diagram' } as GroupElement
  diagram.diagram = { layout: 'process', nodes: [] } as unknown as GroupElement['diagram']
  const elements = [
    title('Plan'),
    image('photo'),
    image('told', { alt: 'A lake' }),
    image('file', { alt: 'IMG_2041.jpg' }),
    image('ornament', { alt: '' }),
    image('empty', { src: '' }),
    image('formula', { equation: 'x^2' }),
    image('texture', { deco: 'texture' }),
    image('master', { master: true }),
    { ...createChart(), id: 'chart' },
    diagram,
    { ...createGroup({ children: [image('covered')] }), id: 'group', alt: 'Two boats' },
  ] as CanvasElement[]
  const doc = deck(elements)
  expect(found(doc)).toEqual([
    ['missing_alt_text', 0, 'photo'],
    ['missing_alt_text', 0, 'file'],
    ['missing_alt_text', 0, 'chart'],
    ['missing_alt_text', 0, 'diagram'],
  ])
  const result = applyDesignOps(doc, [
    { op: 'updateElement', id: 'photo', set: { alt: 'The lake' } },
    { op: 'updateElement', id: 'file', set: { alt: 'A "before.png" and after' } },
    { op: 'updateElement', id: 'chart', set: { alt: 'Sales rise' } },
    { op: 'updateElement', id: 'diagram', set: { alt: '' } },
  ])
  expect('doc' in result && found(result.doc)).toEqual([])
})

it('a table whose first row names its columns is mended with its Header row', () => {
  const table = createTable({ rows: 3, cols: 2 }) as TableElement
  Object.assign(table, { id: 'table', look: undefined })
  const set = (row: number, col: number, text: string) =>
    Object.assign(table.rows[row]!.cells[col]!, { text })
  const doc = deck([title('Plan'), table])
  expect(found(doc)).toEqual([])
  set(0, 1, 'Year')
  set(1, 1, 'Spring')
  // labels and values, whose first row is none
  expect(found(doc)).toEqual([])
  set(1, 1, '2026')
  set(2, 1, '2027')
  const [finding] = checkDeck(doc)
  expect(finding).toMatchObject({ rule: 'table_header', ids: ['table'] })
  const result = applyDesignOps(doc, [finding!.fix!])
  expect('doc' in result && found(result.doc)).toEqual([])
  table.firstRow = true
  expect(found(doc)).toEqual([])
})

it("text of too little contrast is the critic's finding", () => {
  const doc = deck([title('Plan'), body('pale', 400, { color: '#dddddd', fontSize: 30 })])
  const issues = critiqueDesign(doc, { layouter: estimateLayouter })
  expect(checkDeck(doc, issues)).toMatchObject([{ rule: 'low_contrast', ids: ['pale'] }])
})

it("text at the edge of an arrow is measured against the arrow, by its preset's outline", () => {
  const label = (text: string, y: number, x: number, width: number, height: number) =>
    body(text, y, { color: '#ffffff', fontSize: 16, x, width, height })
  const contrast = (extra = {}, on = label('on', 105, 108, 60, 24)) => {
    const arrow = createShape({
      ...{ id: 'arrow', shapeId: 'prst:homePlate', x: 100, y: 100, width: 300, height: 120 },
      ...{ fill: '#0b5563', ...extra },
    })
    return critiqueDesign(deck([arrow, on]), { layouter: estimateLayouter })
      .filter((i) => i.check === 'contrast')
      .map((i) => i.ids[0])
  }
  expect(contrast()).toEqual([])
  // white on the page's white, beyond the corner the flipped arrow leaves free
  expect(contrast({ flipH: true, adjust: { adj: 100000 } })).toEqual(['on'])
  // near the middle of its box, and still beyond its point
  const pointed = { width: 180, adjust: { adj: 100000 } }
  expect(contrast(pointed, label('Hub', 114, 230, 40, 20))).toEqual(['Hub'])
  expect(contrast(pointed, label('Hub', 150, 130, 40, 20))).toEqual([])
})

it('a described group is something on the slide, which needs a title', () => {
  const doc = deck([createGroup({ children: [createImage({ src: PNG })], alt: 'A lake' })])
  expect(found(doc)).toEqual([['no_slide_title', 0]])
})

it('a text read after one that stands below it is reported once a slide', () => {
  const late = deck([body('second', 500), body('third', 700), title('Plan')])
  expect(found(late)).toEqual([['reading_order', 0, 'Plan']])
  // a line above the title is read after it
  expect(
    found(deck([body('Plan', 300, { role: 'title' }), body('kicker', 10, { height: 40 })])),
  ).toEqual([])
  // beside each other, on the master, or a footer: no sure order
  const beside = body('right', 200, { x: 1000 })
  const footer = body('footer', 1000, { footer: 'text' })
  const number = body('number', 1000, { role: 'page-number' })
  expect(found(deck([footer, number, title('Plan'), beside, body('left', 400)]))).toEqual([])
})
