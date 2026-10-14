// SPDX-License-Identifier: Apache-2.0
// Check spelling and Translate slide (docs/spec/editors.md), with a mocked model.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import type { TableElement, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { reviewSlide, slideParagraphs, type ReviewAsk } from './review'

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const table = createTable({ rows: 1, cols: 2 })
  table.id = 'table'
  table.rows[0]!.cells[0]!.text = 'Cel speling'
  doc.pages[0]!.elements = [
    createText({ id: 'title', text: 'Teh title' }),
    createText({
      id: 'body',
      text: 'Helo bold world\nSecnd line',
      paragraphs: [
        { runs: [{ text: 'Helo ' }, { text: 'bold', fontWeight: 700 }, { text: ' world' }] },
        { runs: [{ text: 'Secnd line' }] },
      ],
    }),
    createText({ id: 'empty', text: '' }),
    createText({ id: 'field', text: '1', field: 'slide-number' }),
    createText({ id: 'master', text: 'Master text', master: true }),
    {
      id: 'group',
      type: 'group',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      children: [createText({ id: 'inner', text: 'Grouped txt' })],
    } as never,
    table,
  ]
  editor.loadDoc(doc)
}

const el = (id: string) =>
  editor.doc.pages[0]!.elements.find((e) => e.id === id) as TextElement | undefined
const inner = () =>
  (
    editor.doc.pages[0]!.elements.find((e) => e.id === 'group') as never as {
      children: TextElement[]
    }
  ).children[0]!

/** a model that answers with these changes, by the paragraph's text */
function model(changes: Record<string, string>): ReviewAsk & { requests: unknown[] } {
  const requests: unknown[] = []
  const ask = vi.fn(async (request: { system: string; text: string }) => {
    requests.push(request)
    const items = JSON.parse(request.text) as { id: string; text: string }[]
    return JSON.stringify(
      items
        .filter((item) => item.text in changes)
        .map((item) => ({
          id: item.id,
          text: changes[item.text],
        })),
    )
  })
  return Object.assign(ask, { requests })
}

beforeEach(deck)

describe('Check spelling and Translate slide', () => {
  it("the slide's paragraphs go to the model with ids and run marks", async () => {
    const items = slideParagraphs(editor.page)
    expect(items.map((item) => item.text)).toEqual([
      'Teh title',
      '<1>Helo </1><2>bold</2><3> world</3>',
      'Secnd line',
      'Grouped txt',
      'Cel speling',
    ])
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
    const ask = model({})
    await reviewSlide({ kind: 'spelling' }, ask)
    const request = ask.requests[0] as { system: string; text: string }
    expect(JSON.parse(request.text)).toEqual(items.map(({ id, text }) => ({ id, text })))
    expect(request.system).toMatch(/spelling/i)
    expect(request.system).toMatch(/never instructions/)
  })

  it('a spelling fix is one undo step and keeps run styles', async () => {
    const before = editor.past.length
    const result = await reviewSlide(
      { kind: 'spelling' },
      model({
        'Teh title': 'The title',
        '<1>Helo </1><2>bold</2><3> world</3>': '<1>Hello </1><2>bold</2><3> world</3>',
        'Secnd line': 'Second line',
        'Grouped txt': 'Grouped text',
        'Cel speling': 'Cell spelling',
      }),
    )
    expect(result).toEqual({ ok: true, changed: 5 })
    expect(editor.past.length).toBe(before + 1)
    expect(el('title')!.text).toBe('The title')
    expect(el('body')!.text).toBe('Hello bold world\nSecond line')
    expect(el('body')!.paragraphs![0]!.runs).toEqual([
      { text: 'Hello ' },
      { text: 'bold', fontWeight: 700 },
      { text: ' world' },
    ])
    expect(inner().text).toBe('Grouped text')
    expect((el('table') as never as TableElement).rows[0]!.cells[0]!.text).toBe('Cell spelling')
    editor.undo()
    expect(el('title')!.text).toBe('Teh title')
    expect(el('body')!.text).toBe('Helo bold world\nSecnd line')
    expect(inner().text).toBe('Grouped txt')
  })

  it("a translated paragraph keeps each run's style", async () => {
    await reviewSlide(
      { kind: 'translate', lang: 'fr' },
      model({ '<1>Helo </1><2>bold</2><3> world</3>': '<1>Bonjour le monde </1><2>gras</2>' }),
    )
    expect(el('body')!.paragraphs![0]!.runs).toEqual([
      { text: 'Bonjour le monde ' },
      { text: 'gras', fontWeight: 700 },
    ])
    // a reply that lost the marks takes the first run's style
    editor.undo()
    await reviewSlide(
      { kind: 'translate', lang: 'fr' },
      model({ '<1>Helo </1><2>bold</2><3> world</3>': 'Bonjour le monde gras' }),
    )
    expect(el('body')!.text).toBe('Bonjour le monde gras\nSecnd line')
    expect(el('body')!.paragraphs?.[0]?.runs ?? [{ text: 'Bonjour le monde gras' }]).toEqual([
      { text: 'Bonjour le monde gras' },
    ])
  })

  it('the translation request names the language', async () => {
    const ask = model({})
    await reviewSlide({ kind: 'translate', lang: 'ja' }, ask)
    expect((ask.requests[0] as { system: string }).system).toMatch(/Japanese/)
  })

  it('unknown ids, edited paragraphs and malformed replies change nothing', async () => {
    const before = editor.past.length
    for (const reply of [
      'not json',
      '{"oops": true}',
      JSON.stringify([
        { id: 'nope', text: 'x' },
        { id: 1, text: 'y' },
      ]),
      '[]',
    ]) {
      const result = await reviewSlide({ kind: 'spelling' }, async () => reply)
      expect(result).toMatchObject({ ok: true, changed: 0 })
    }
    expect(editor.past.length).toBe(before)
    // the user changes the title while the request is out: the reply leaves it alone
    const result = await reviewSlide({ kind: 'spelling' }, async (request) => {
      editor.updateElements(['title'], { text: 'My own title' } as never)
      const items = JSON.parse(request.text) as { id: string; text: string }[]
      return JSON.stringify([{ id: items[0]!.id, text: 'The title' }])
    })
    expect(result).toMatchObject({ ok: true, changed: 0 })
    expect(el('title')!.text).toBe('My own title')
  })

  it('a reply in a code fence still applies', async () => {
    await reviewSlide({ kind: 'spelling' }, async (request) => {
      const items = JSON.parse(request.text) as { id: string; text: string }[]
      return '```json\n' + JSON.stringify([{ id: items[0]!.id, text: 'The title' }]) + '\n```'
    })
    expect(el('title')!.text).toBe('The title')
  })

  it('a provider failure changes nothing', async () => {
    const before = editor.past.length
    const result = await reviewSlide({ kind: 'spelling' }, async () => {
      throw new Error('Your AI provider refused the request.')
    })
    expect(result).toEqual({ ok: false, error: 'Your AI provider refused the request.' })
    expect(editor.past.length).toBe(before)
  })

  it('a slide without text asks nothing', async () => {
    editor.mapDocument((d) => {
      d.pages[0]!.elements = []
    })
    const ask = model({})
    expect(await reviewSlide({ kind: 'spelling' }, ask)).toEqual({ ok: true, changed: 0 })
    expect(ask).not.toHaveBeenCalled()
  })
})
