// SPDX-License-Identifier: Apache-2.0
// The alternative text of pictures, charts, groups and diagrams in a .pptx, and a table's header
// row (docs/spec/document-accessibility.md, Part D).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  createChart,
  createDocument,
  createImage,
  createShape,
  createTable,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
} from '@gladoffice/artboard/model'
import { checkDeck } from '@gladoffice/artboard/agent/accessibility'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const root = resolve(import.meta.dirname, '../../..')
const icon = readFileSync(resolve(root, 'apps/web/public/icon-192.png')).toString('base64')
const PNG = `data:image/png;base64,${icon}`
const LINES = 'Sales < costs\nin "May" & June'

const group = (children: CanvasElement[], alt?: string): GroupElement => ({
  ...{ id: 'group', type: 'group', x: 300, y: 600, width: 400, height: 200 },
  ...{ rotation: 0, opacity: 1, children, name: 'Two boxes' },
  ...(alt === undefined ? {} : { alt }),
})
const boxes = () => [
  createShape({ x: 0, y: 0, width: 100, height: 60 }),
  createShape({ x: 300, y: 140, width: 100, height: 60 }),
]
type Told = Extract<CanvasElement, { type: 'image' | 'chart' | 'group' }>
const told = (doc: ArtboardDocument) =>
  doc.pages[0]!.elements.filter((e): e is Told => /^(image|chart|group)$/.test(e.type))
const alts = (doc: ArtboardDocument) => told(doc).map((e) => [e.type, e.alt])

async function opened(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } }
}
async function valid(bytes: Uint8Array) {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}

it('alternative text of a picture, a chart and a group goes to PowerPoint and back, and is changed in place', async () => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = [
    createImage({ src: PNG, alt: '', x: 0, y: 0 }),
    { ...createChart({ x: 700 }), alt: LINES },
    group(boxes(), 'Two boxes apart'),
  ]
  const { bytes } = await exportPptx(doc)
  await valid(bytes)
  const first = await opened(bytes)
  const before = [
    ['image', ''],
    ['chart', LINES],
    ['group', 'Two boxes apart'],
  ]
  expect(alts(first.doc)).toEqual(before)

  const next = structuredClone(first.doc)
  const [image, chart, boxed] = told(next)
  image!.alt = 'The logo'
  chart!.alt = ''
  delete boxed!.alt
  const saved = await savePptxOnto(next, first.base)
  await valid(saved.bytes)
  expect(saved.notice).toEqual([])
  const again = await opened(saved.bytes)
  expect(alts(again.doc)).toEqual([
    ['image', 'The logo'],
    ['chart', ''],
    ['group', undefined],
  ])
  // only the slide itself was written: the picture, the chart and its workbook are the file's own
  const parts = (from: Uint8Array) =>
    Object.fromEntries(
      Object.entries(unzipSync(from)).filter(([name]) =>
        /^ppt\/(media|charts|embeddings)\//.test(name),
      ),
    )
  expect(parts(saved.bytes)).toEqual(parts(bytes))
})

it("a diagram's alternative text is its frame's", async () => {
  const file = new Uint8Array(readFileSync(resolve(root, 'fixtures/slides/06-smartart.pptx')))
  const { doc, base } = await opened(file)
  const all = (d: ArtboardDocument) =>
    d.pages.flatMap((p) =>
      p.elements.filter((e): e is GroupElement => e.type === 'group' && !!e.diagram),
    )
  const diagrams = all(doc)
  expect(diagrams.length).toBeGreaterThan(0)
  diagrams[0]!.alt = 'How it goes'
  const saved = await savePptxOnto(doc, base)
  await valid(saved.bytes)
  const back = (await opened(saved.bytes)).doc
  expect(all(back).map((d) => d.alt)).toEqual(diagrams.map((d) => d.alt))
  // written anew as SmartArt
  const { bytes } = await exportPptx(back)
  await valid(bytes)
  expect(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)).toContain('descr="How it goes"')
})

it("a table's Header row is PowerPoint's, also for one of our own styles", async () => {
  const doc = createDocument({ width: 1920, height: 1080 })
  const table = createTable({ rows: 3, cols: 2 })
  table.look = { style: 'none', header: true, banded: false }
  table.rows[0]!.cells[1]!.text = 'Year'
  doc.pages[0]!.elements = [table]
  const { bytes } = await exportPptx(doc)
  const { doc: back } = await opened(bytes)
  expect(back.pages[0]!.elements[0]).toMatchObject({ type: 'table', firstRow: true })
  expect(checkDeck(back).map((f) => f.rule)).toEqual(['no_slide_title'])
})
