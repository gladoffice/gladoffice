// SPDX-License-Identifier: Apache-2.0
// What an op takes, the file keeps (docs/spec/editors/design.md, Resets are named).
import { beforeAll, describe, expect, it } from 'vitest'
import { limitOps } from '../../../../tools/testing/op-limits.mjs'
import { applyDesignOps, designOpCatalogBody } from '../agent/design-ops'
import { registerFlyThroughOps } from '../agent/fly-through-ops'
import { registerVideoOps } from '../agent/video-ops'
import type { ArtboardDocument, ChartElement, DocKind, TextElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { gladEntries, readGladEntries } from './glad-codec'
import { ELEMENT_FIELDS } from './glad-fields'
import { LIMITS } from './glad-limits'

registerVideoOps()
registerFlyThroughOps()

type Op = Record<string, unknown>
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const box = { x: 0, y: 0, width: 100, height: 50 }
const add = (type: string, id: string, more: Op = {}) => ({
  op: 'addElement',
  page: 0,
  element: { type, id, ...box, ...more },
})

const apply = (doc: ArtboardDocument, ops: Op[]): ArtboardDocument => {
  const result = applyDesignOps(doc, ops)
  if ('failure' in result) throw new Error(`${result.failure.op}: ${result.failure.error}`)
  return result.doc
}
const refusal = (doc: ArtboardDocument, op: Op) => {
  const result = applyDesignOps(doc, [op])
  return 'failure' in result ? result.failure.error : undefined
}
/** what a save says it cannot hold; the file it writes opens with nothing reset */
async function leftOut(doc: ArtboardDocument): Promise<string[]> {
  const resets: string[] = []
  const entries = await gladEntries(doc, undefined, { resets })
  const again: string[] = []
  await readGladEntries(entries, { resets: again })
  expect(again).toEqual([])
  return resets
}

function design(kind: DocKind, more: Op[] = []): ArtboardDocument {
  const doc = createDocument({ name: 'Limits', width: 800, height: 600 })
  doc.kind = kind
  return apply(doc, [
    { op: 'addPage' },
    add('text', 'text', { text: 'Hello there' }),
    add('shape', 'shape'),
    add('shape', 'other'),
    add('line', 'line'),
    add('image', 'image', { src: PNG }),
    { op: 'addTable', page: 0, rows: 2, cols: 2 },
    {
      op: 'addChart',
      page: 0,
      type: 'column',
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1, 2] }],
    },
    { op: 'addQrCode', page: 0, text: 'x' },
    { op: 'addNumberInput', page: 0, name: 'n' },
    { op: 'addComment', page: 0, text: 'x' },
    ...more,
  ])
}

describe('an op takes no value the file does not keep', () => {
  let docs: ArtboardDocument[]
  beforeAll(() => {
    docs = [
      design('site', [{ op: 'addFormControl', page: 0, control: 'text' }]),
      design('deck', [
        { op: 'addAnimation', id: 'shape', effect: 'fade' },
        { op: 'addSection', page: 0, name: 'One' },
        { op: 'addSmartArt', page: 0, layout: 'basic-list' },
      ]),
      design('video', [
        { op: 'setCaptions', cues: [{ start: 0, end: 500, text: 'x' }] },
        { op: 'addAnimation', id: 'other', effect: 'fade' },
      ]),
      design('design'),
    ]
    const deck = docs[1]!
    deck.recording = { duration: 1000, slides: [{ page: deck.pages[0]!.id, at: 0 }] }
  })
  // what an op needs beside its required fields
  const more: Record<string, Op> = {
    addEmbed: { code: '<iframe src="https://example.com/"></iframe>' },
    setFill: { id: 'shape' },
    move: { dx: 1 },
    resize: { width: 10 },
    distributeElements: { ids: ['text', 'shape', 'line'] },
    setGrain: { id: 'image' },
    setImageFill: { id: 'shape', picture: { image: 'image' } },
    setBackground: { fill: '#ff0000' },
    setCaptions: { cues: [{ start: 0, end: 500, text: 'x' }] },
    addCaption: { start: 500, end: 900 },
    setCaption: { text: 'y' },
    setCaptionStyle: { size: 0.05 },
    setEffects: { softEdge: 1 },
    setLink: { link: { url: 'https://example.com' } },
    tableMerge: { row: 0, col: 0 },
    setTableCell: { row: 0, col: 0, text: 'x' },
    setTableStyle: { header: true },
    setTableBorders: { width: 1 },
    setConstraints: { h: 'left' },
    addAnimation: { id: 'image' },
    setWordArt: { style: 1 },
    formatParagraphs: { align: 'left' },
    setSceneLength: { length: 2000 },
    retimeAnimation: { id: 'other', index: 0, duration: 500 },
    setFilm: { vignette: 0.5 },
    addResult: { formula: 'n + 1' },
    editSmartArt: { action: 'add', text: 'x' },
    zoomPath: { stops: [{ at: 0, until: 500, x: 50, y: 50 }] },
  }
  // these need an app, a library, a file or a document of their own
  const apart =
    /^(importDesignMd|addPhotos|applyBrand|fixPositions|.*Model3d.*|.*Map.*|highlightCountries|addEquation|setEquation|textToOutlines|removeBackground|tts|transcribeCaptions|.*Code|bulkCreate|editMasters|.*Layout|.*FlyThrough.*|arrangeBoards|.*LightField|.*AudioClip|setMediaClip|splitElement|addBlurredBackdrop|setAnimation|reorderAnimation|removeAnimation|.*Section|tableToInfographic|setQrCode|setSizing|ungroupElement)$/
  const ids = (doc: ArtboardDocument) => [
    ...doc.pages[0]!.elements.map((el) => el.id),
    doc.captions?.cues[0]?.id ?? '',
  ]

  it.each(designOpCatalogBody().ops.map((o) => [o.op, o.schema] as const))(
    '%s',
    async (name, schema) => {
      const known = (doc: ArtboardDocument, id: string) => (field: string, node: Op) => {
        const text = node.type === 'string'
        if (field === 'page') return 0
        if (field === 'id' && text) return /^add/.test(name) ? undefined : id
        if (field === 'ids') return ['text', 'image']
        // after its `at`, within the scene
        if (field === 'until') return 500
        if (field === 'comment' && text) return doc.pages[0]!.comments?.[0]?.id
        if (String(node.pattern).includes('a-f')) return '#ff0000'
        return undefined
      }
      const found = docs
        .flatMap((doc) =>
          ids(doc).map((id) => ({ doc, ops: limitOps(schema!, known(doc, id), more[name]) })),
        )
        .find(({ doc, ops }) => refusal(doc, ops[0]!) === undefined)
      if (!found)
        return expect(
          name,
          refusal(docs[0]!, limitOps(schema!, known(docs[0]!, 'text'), more[name])[0]!),
        ).toMatch(apart)
      for (const op of found.ops) {
        const result = applyDesignOps(found.doc, [op])
        if ('failure' in result) continue
        expect(await leftOut(result.doc), JSON.stringify(op).slice(0, 300)).toEqual([])
      }
    },
    120_000,
  )

  it.each(['text', 'shape', 'image', 'line'])(
    'updateElement of a %s',
    async (id) => {
      for (const field of ELEMENT_FIELDS[id]!)
        for (const value of [-1, 0.5, 50_001, 'ab', 'x'.repeat(501)]) {
          const result = applyDesignOps(docs[0]!, [
            { op: 'updateElement', id, set: { [field]: value } },
          ])
          if ('failure' in result) continue
          expect(await leftOut(result.doc), `${field}: ${String(value).slice(0, 9)}`).toEqual([])
        }
    },
    120_000,
  )

  it('a chart takes 1,000 categories and 255 series, and refuses one more', async () => {
    const chart = (rows: number, cols: number) => ({
      op: 'addChart',
      page: 0,
      type: 'line',
      categories: Array.from({ length: rows }, (_, i) => `c${i}`),
      series: Array.from({ length: cols }, (_, i) => ({
        name: `s${i}`,
        values: Array.from({ length: rows }, () => 1),
      })),
    })
    const doc = docs[0]!
    expect(await leftOut(apply(doc, [chart(LIMITS.chartCategories, 1)]))).toEqual([])
    expect(await leftOut(apply(doc, [chart(1, LIMITS.chartSeries)]))).toEqual([])
    expect(refusal(doc, chart(LIMITS.chartCategories + 1, 1))).toContain('categories')
    // a PowerPoint deck's longer chart saved as .glad: the save names it
    const long = apply(doc, [chart(2, 1)])
    const added = long.pages[0]!.elements.at(-1) as ChartElement
    added.chart.categories = Array.from({ length: 1500 }, (_, i) => `c${i}`)
    expect((await leftOut(long)).join()).toContain('categories')
    expect(refusal(doc, chart(1, LIMITS.chartSeries + 1))).toContain('series')
  })

  it('keeps the names fonts have, and refuses what is none', async () => {
    const set = (fontFamily: string) => ({ op: 'updateElement', id: 'text', set: { fontFamily } })
    for (const name of ['Rock & Roll', "Hoefler Text's", 'M+ 1p', 'Foo (Beta)', '@ＭＳ 明朝']) {
      const doc = apply(docs[0]!, [set(name)])
      expect(await leftOut(doc)).toEqual([])
      const read = await readGladEntries(await gladEntries(doc))
      expect((read.pages[0]!.elements[0] as TextElement).fontFamily).toBe(name)
    }
    for (const name of ['', 'a"b', 'a\\b', 'a;b', 'a<b', 'a:b', 'x'.repeat(101)])
      expect(refusal(docs[0]!, set(name)), name).toContain('a font name has 1 to 100 characters')
  })

  it('takes the first family of a list, and no colours past the last category', () => {
    const doc = apply(docs[0]!, [
      { op: 'updateElement', id: 'text', set: { fontFamily: '"Inter Tight", sans-serif' } },
      {
        op: 'addChart',
        page: 0,
        type: 'column',
        categories: ['a', 'b'],
        series: [{ name: 's', values: [1, 2], pointColors: ['#111111', null, '#222222'] }],
      },
    ])
    expect((doc.pages[0]!.elements[0] as TextElement).fontFamily).toBe('Inter Tight')
    const { chart } = doc.pages[0]!.elements.at(-1) as ChartElement
    expect(chart.series[0]!.pointColors).toEqual(['#111111', null])
  })

  it('writes a link as a file keeps it, and says when a text is too long for a QR code', () => {
    const doc = apply(docs[0]!, [
      { op: 'setLink', id: 'text', link: { url: 'https://a.com/<b>?q="x"' } },
    ])
    expect(doc.pages[0]!.elements[0]).toMatchObject({
      link: { url: 'https://a.com/%3Cb%3E?q=%22x%22' },
    })
    const qr = (text: string) => refusal(doc, { op: 'addQrCode', page: 0, text })
    expect(qr('春'.repeat(777))).toBeUndefined()
    expect(qr('春'.repeat(778))).toContain('too long for a QR code')
  })
})

describe('a save', () => {
  const doc = design('design')
  const text = doc.pages[0]!.elements[0] as TextElement

  it('names what the file cannot hold and writes a file that opens', async () => {
    const shape = { ...doc.pages[0]!.elements[1]!, softEdge: 501 }
    const pages = [{ ...doc.pages[0]!, elements: [{ ...text, columnGap: 2001 }, shape] }]
    expect(await leftOut({ ...doc, pages } as ArtboardDocument)).toEqual([
      'pages[0].elements[0].columnGap: 2001 was dropped',
      'pages[0].elements[1].softEdge: 501 was dropped',
    ])
  })

  it('leaves out an unknown field, names it and writes a file that opens', async () => {
    const group = { ...box, id: 'g', type: 'group', rotation: 0, opacity: 1 }
    const elements = [
      { ...text, fx: 3 },
      { ...group, children: [{ ...text, id: 'in', hole: 1 }] },
    ]
    const pages = [{ ...doc.pages[0]!, elements }]
    expect(await leftOut({ ...doc, pages } as unknown as ArtboardDocument)).toEqual([
      'pages[0].elements[0].fx: unknown field was dropped',
      'pages[0].elements[1].children[0].hole: unknown field was dropped',
    ])
    // the open document itself stays as it is
    expect(elements[0]).toHaveProperty('fx', 3)
  })

  it('says nothing of what is only tidied: a style equal to its text, an empty list', async () => {
    const runs = [{ text: 'One', fontWeight: text.fontWeight }]
    const tidied = {
      ...text,
      text: 'One',
      paragraphs: [{ align: text.align, runs }],
      animations: [],
    }
    const pages = [{ ...doc.pages[0]!, elements: [tidied] }]
    expect(await leftOut({ ...doc, pages } as ArtboardDocument)).toEqual([])
  })

  it("says nothing of a flat cap under SVG's name, which a template may have", async () => {
    const pages = doc.pages.map((page) => ({
      ...page,
      elements: page.elements.map((el) =>
        el.type === 'shape' ? { ...el, strokeCap: 'butt' as never } : el,
      ),
    }))
    expect(pages[0]!.elements.some((el) => 'strokeCap' in el)).toBe(true)
    expect(await leftOut({ ...doc, pages })).toEqual([])
    // the open document itself stays as it is
    expect(pages[0]!.elements.some((el) => 'strokeCap' in el)).toBe(true)
  })

  it("keeps a library picture's address, also when it resets something else", async () => {
    const picture = createImage({ src: 'asset:scene.webp' })
    for (const columnGap of [20, 2001]) {
      const pages = [{ ...doc.pages[0]!, elements: [{ ...text, columnGap }, picture] }]
      const resets: string[] = []
      const entries = await gladEntries({ ...doc, pages }, undefined, { resets })
      expect(resets).toHaveLength(columnGap > 2000 ? 1 : 0)
      const written = [...entries.values()].map((bytes) => new TextDecoder().decode(bytes))
      expect(written.join('')).toContain('"asset:scene.webp"')
    }
  })

  it('of a document its reader refuses is still written, and says why', async () => {
    const pages = [{ ...doc.pages[0]!, elements: [{ ...text, width: Number.NaN }] }]
    const resets: string[] = []
    const entries = await gladEntries({ ...doc, pages }, undefined, { resets })
    expect(resets).toEqual([expect.stringContaining('page 1, element "text"')])
    const written = [...entries.values()].map((bytes) => new TextDecoder().decode(bytes)).join('')
    expect(written).toContain(text.text)
  })
})
