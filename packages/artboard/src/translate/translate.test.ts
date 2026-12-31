// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Translate document in Slides and Design (docs/spec/translate-document.md).
import { describe, expect, it, vi } from 'vitest'
import { DocumentChangedError } from '@gladoffice/ai-web/translate-document'
import { applyDesignOps } from '../agent/design-ops'
import { diagramGroup } from '../smartart/element'
import { isDiagram } from '../smartart/find'
import type { ArtboardDocument, CanvasElement, ChartElement, TextElement } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { editor } from '../store/editorStore.svelte'
import { translateOpenDocument } from './run'
import { designTexts, writeDesignTexts } from './texts'

function deck(...elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.kind = 'deck'
  doc.pages[0]!.id = 'p'
  doc.pages[0]!.elements = elements
  return doc
}
const box = (text: string, more: Partial<TextElement> = {}) =>
  createText({
    id: 'box',
    text,
    width: 600,
    height: 60,
    fontFamily: 'Inter',
    fontSize: 30,
    ...more,
  })
const chart = (): ChartElement => ({
  id: 'chart',
  type: 'chart',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  chart: {
    type: 'column',
    categories: ['North', '2024'],
    series: [{ name: 'Sales', values: [1, 2] }],
    title: 'By region',
    legend: 'none',
    axisTitles: { value: 'Euros' },
  },
})

const shout = (doc: ArtboardDocument) =>
  Object.fromEntries(designTexts(doc).map(({ id, text }) => [id, text.toUpperCase()]))
const listed = (doc: ArtboardDocument) => designTexts(doc).map(({ place, text }) => [place, text])

describe('the texts of a deck', () => {
  it("a deck's texts: boxes, groups, table cells, notes, alt text, charts and SmartArt", () => {
    const table = createTable({ rows: 1, cols: 2, x: 0, y: 400, width: 300, height: 60 })
    table.rows[0]!.cells[0]!.text = 'Cell'
    table.rows[0]!.cells[1]!.text = '7'
    const doc = deck(
      box('Two\nlines'),
      box('12:30', { id: 'time' }),
      box('From the master', { id: 'm', master: true }),
      table,
      { ...createImage(), id: 'image', alt: 'A cat' },
      chart(),
      diagramGroup(
        { layout: 'basic-process', nodes: [{ id: 'n', text: 'Step', level: 0 }] } as never,
        400,
        200,
      ),
    )
    doc.pages[0]!.notes = 'Say this\n\nand that'
    expect(listed(doc)).toEqual([
      ['text', 'Two'],
      ['text', 'lines'],
      ['table', 'Cell'],
      ['text', 'Step'],
      ['altText', 'A cat'],
      ['chart', 'By region'],
      ['chart', 'Euros'],
      ['chart', 'North'],
      ['chart', 'Sales'],
      ['notes', 'Say this'],
      ['notes', 'and that'],
    ])
    writeDesignTexts(doc, shout(doc), 'fr')
    expect(listed(doc).map(([, text]) => text)).toEqual([
      'TWO',
      'LINES',
      'CELL',
      'STEP',
      'A CAT',
      'BY REGION',
      'EUROS',
      'NORTH',
      'SALES',
      'SAY THIS',
      'AND THAT',
    ])
    expect(doc.pages[0]!.notes).toBe('SAY THIS\n\nAND THAT')
    const group = doc.pages[0]!.elements.at(-1)!
    expect(isDiagram(group) && group.diagram.nodes[0]!.text).toBe('STEP')
    expect((doc.pages[0]!.elements[2] as TextElement).text).toBe('From the master')
  })

  it('styled runs keep their style in the translation', () => {
    const doc = deck(
      box('Read this now', {
        paragraphs: [
          {
            runs: [
              { text: 'Read ' },
              { text: 'this', href: 'https://a.b' },
              { text: '\vnow', fontWeight: 700 },
            ],
          },
        ],
      }),
    )
    const [text] = designTexts(doc)
    expect(text!.text).toBe('<1>Read </1><2>this</2><3/><4>now</4>')
    writeDesignTexts(doc, { [text!.id]: '<2>Ceci</2><3/><4>vite</4><1> : lisez</1>' }, 'fr')
    const [paragraph] = (doc.pages[0]!.elements[0] as TextElement).paragraphs!
    expect(paragraph!.runs.map(({ text, href, fontWeight }) => [text, href, fontWeight])).toEqual([
      ['Ceci', 'https://a.b', undefined],
      ['\vvite', undefined, 700],
      [' : lisez', undefined, undefined],
    ])
  })

  it("Arabic sets each paragraph's direction and a font with the script", () => {
    const doc = deck(box('Hello\n2024', { align: 'left' }))
    writeDesignTexts(doc, { 'p/box/0': 'مرحبا' }, 'ar')
    const el = doc.pages[0]!.elements[0] as TextElement
    expect(el.paragraphs!.map(({ rtl, align }) => [rtl, align])).toEqual([
      [true, 'right'],
      [true, 'right'],
    ])
    expect(el.fontFamily).not.toBe('Inter')
    writeDesignTexts(doc, { 'p/box/0': 'Hello' }, 'en')
    expect(
      (doc.pages[0]!.elements[0] as TextElement).paragraphs?.some(({ rtl }) => rtl),
    ).toBeFalsy()
  })

  it('SmartArt runs from the right in Arabic, and from the left again in English', () => {
    const nodes = ['One', 'Two'].map((text, i) => ({ id: `n${i}`, text, level: 0 }))
    const doc = deck(diagramGroup({ layout: 'chevron-process', nodes, rtl: false }, 600, 200))
    const xs = () => {
      const group = doc.pages[0]!.elements[0]!
      if (!isDiagram(group)) throw new Error('not a diagram')
      return group.children.flatMap((c) => (c.type === 'text' ? [c.x] : []))
    }
    const was = xs()
    const put = (texts: string[], lang: string) =>
      writeDesignTexts(
        doc,
        Object.fromEntries(designTexts(doc).map(({ id }, i) => [id, texts[i]!])),
        lang,
      )
    put(['واحد', 'اثنان'], 'ar')
    expect(xs()[0]).toBeGreaterThan(xs()[1]!)
    put(['One', 'Two'], 'en')
    expect(xs()).toEqual(was)
  })

  it('boxes that still overflow are listed', () => {
    const long = 'a much longer text '.repeat(12)
    const doc = deck(
      box('Short', { id: 'fixed', autoHeight: false }),
      box('Short', { id: 'shrinks', autoHeight: false, autofit: 'shrink', height: 200 }),
      box('Short', { id: 'grows' }),
      box(long, { id: 'always', autoHeight: false }),
    )
    const over = writeDesignTexts(
      doc,
      { 'p/fixed/0': long, 'p/shrinks/0': long, 'p/grows/0': long },
      'fr',
    )
    expect(over.map(({ id, page }) => [id, page])).toEqual([['fixed', 1]])
    const [, shrinks, grows] = doc.pages[0]!.elements as TextElement[]
    expect(shrinks!.fontScale).toBeLessThan(1)
    expect(grows!.height).toBeGreaterThan(60)
  })

  /** a provider that answers in upper case */
  const askAi = async (ask: unknown) => {
    const { text } = ask as { text: string }
    const texts = JSON.parse(text) as { id: string; text: string }[]
    return JSON.stringify(texts.map((each) => ({ ...each, text: each.text.toUpperCase() })))
  }
  const progress = { signal: new AbortController().signal, onProgress: () => {} }

  it('replace is one undo step', async () => {
    editor.loadDoc(deck(box('Hello'), box('World', { id: 'second' })))
    const steps = editor.past.length
    const result = await translateOpenDocument(
      editor,
      { askAi },
      { lang: 'fr', terms: '', replace: true },
      progress,
    )
    expect(result).toMatchObject({ count: 2, failed: [], overflow: [] })
    expect(listed(editor.doc).map(([, text]) => text)).toEqual(['HELLO', 'WORLD'])
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    expect(listed(editor.doc).map(([, text]) => text)).toEqual(['Hello', 'World'])
  })

  it('a copy leaves the document as it was, and a change meanwhile stops a replacement', async () => {
    editor.loadDoc(deck(box('Hello')))
    const before = editor.doc
    const onCreateDocument = vi.fn()
    const choice = { lang: 'fr', terms: '', replace: false }
    const result = await translateOpenDocument(
      editor,
      { askAi, onCreateDocument },
      choice,
      progress,
    )
    expect(editor.doc).toBe(before)
    await result.open!()
    const [copy] = onCreateDocument.mock.calls[0]! as [ArtboardDocument]
    expect(copy.id).not.toBe(before.id)
    expect(copy.name).toBe(`${before.name}-fr`)
    expect(listed(copy)).toEqual([['text', 'HELLO']])

    // a deck opened from a PowerPoint file opens as one
    const onCreatePptx = vi.fn()
    const pptx = await translateOpenDocument(
      editor,
      { askAi, onCreateDocument, onCreatePptx },
      choice,
      progress,
    )
    await pptx.open!()
    expect(listed(onCreatePptx.mock.calls[0]![0])).toEqual([['text', 'HELLO']])
    expect(onCreateDocument).toHaveBeenCalledOnce()

    const changing = async (ask: unknown) => {
      editor.mapDocument((doc) => (doc.name = 'Changed'))
      return askAi(ask)
    }
    await expect(
      translateOpenDocument(editor, { askAi: changing }, { ...choice, replace: true }, progress),
    ).rejects.toBeInstanceOf(DocumentChangedError)
    expect(listed(editor.doc)).toEqual([['text', 'Hello']])
  })

  it('a box named notes and the speaker notes have ids of their own', () => {
    const doc = deck({ ...box('Shown'), id: 'notes' })
    doc.pages[0]!.notes = 'Said'
    const ids = designTexts(doc).map(({ id }) => id)
    expect(new Set(ids).size).toBe(2)
  })

  it('writeTexts is a design op, and refuses wrong marks and ids', () => {
    const doc = deck(box('Hello'))
    const write = (texts: Record<string, string>) =>
      applyDesignOps(doc, [{ op: 'writeTexts', texts, lang: 'fr' }])
    const done = write({ 'p/box/0': 'Bonjour' })
    if ('failure' in done) throw new Error(done.failure.error)
    expect((done.doc.pages[0]!.elements[0] as TextElement).text).toBe('Bonjour')
    const refused = write({ nope: 'x' })
    expect('failure' in refused && refused.failure.error).toMatch(/no text has the id nope/)
    expect('failure' in write({ 'p/box/0': '<1>Bonjour</1>' })).toBe(true)
  })
})
