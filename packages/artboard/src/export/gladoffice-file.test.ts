// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, safeFileName, serializeDoc } from './gladoffice-file'
import { createDocument, createImage, createLine, createShape, createText } from '../utils/factory'
import { styleRange } from '../text/runs'
import type { ImageElement, LineElement, ShapeElement, TextElement } from '../types'

describe('.gladoffice round trip', () => {
  it('serializes and parses back an equivalent document', () => {
    const doc = createDocument({ name: 'My Poster', width: 800, height: 600 })
    doc.pages[0].elements.push(createText({ text: 'hi' }), createShape({}))
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.name).toBe('My Poster')
    expect(parsed.width).toBe(800)
    expect(parsed.pages[0].elements).toHaveLength(2)
  })

  it.each([
    ['garbage', 'not json at all'],
    ['wrong schema', JSON.stringify({ schema: 3, name: 'x', width: 1, height: 1, pages: [] })],
    ['no pages', JSON.stringify({ schema: 1, name: 'x', width: 100, height: 100, pages: [] })],
    [
      'bad element type',
      JSON.stringify({
        schema: 1,
        name: 'x',
        width: 100,
        height: 100,
        pages: [
          {
            id: 'p',
            background: '#fff',
            elements: [{ type: 'video', x: 0, y: 0, width: 1, height: 1 }],
          },
        ],
      }),
    ],
  ])('rejects %s', (_label, text) => {
    expect(() => parseGladOfficeFile(text)).toThrow('Not a valid .gladoffice design file')
  })
})

describe('safeFileName', () => {
  it('strips hostile characters and never returns empty', () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij')
    expect(safeFileName('   ')).toBe('design')
  })
})

describe('parseGladOfficeFile drops unsafe or malformed new fields', () => {
  it('keeps good links, drops script links, bad kinds and heights', () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0].elements = [
      createText({ id: 'ok', link: { url: 'https://example.com' } }),
      createText({ id: 'bad', link: { url: 'javascript:alert(1)' } }),
      createText({ id: 'page', link: { page: doc.pages[0].id } }),
    ]
    const raw = JSON.parse(serializeDoc(doc))
    raw.kind = 'evil'
    raw.pages[0].height = 'tall'
    raw.pages[0].elements[1].animation = { effect: 'boom' }
    const out = parseGladOfficeFile(JSON.stringify(raw))
    const [ok, bad, page] = out.pages[0].elements
    expect(ok.link).toEqual({ url: 'https://example.com' })
    expect(bad.link).toBeUndefined()
    expect(bad.animation).toBeUndefined()
    expect(page.link).toEqual({ page: doc.pages[0].id })
    expect(out.kind).toBeUndefined()
    expect(out.pages[0].height).toBeUndefined()
  })

  it('keeps an embedded background picture, drops a remote one', () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages.push({ ...doc.pages[0], id: 'second' })
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].backgroundImage = {
      src: 'data:image/png;base64,AA==',
      mode: 'tile',
      tile: { width: 40, height: 30 },
    }
    raw.pages[1].backgroundImage = { src: 'https://example.com/a.png', mode: 'stretch' }
    const out = parseGladOfficeFile(JSON.stringify(raw))
    expect(out.pages[0].backgroundImage).toEqual(raw.pages[0].backgroundImage)
    expect(out.pages[1].backgroundImage).toBeUndefined()
  })
})

describe('page comments in .gladoffice', () => {
  it('keeps well-formed comments and drops malformed or far-off ones', () => {
    const doc = createDocument({ name: 'c', width: 100, height: 100 })
    const ok = { id: 'a', author: 'Ada', text: 'hi', at: '2026-10-01T00:00:00Z', x: 10, y: 20 }
    doc.pages[0].comments = [ok]
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].comments).toEqual([ok])
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].comments = [ok, { ...ok, id: 'b', x: 1e9 }, { ...ok, id: 'c', text: 5 }]
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0].comments).toEqual([ok])
    raw.pages[0].comments = 'nope'
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0].comments).toBeUndefined()
  })

  it('keeps a well-formed connector and drops a malformed one', () => {
    const doc = createDocument({ name: 'c', width: 100, height: 100 })
    const connector = { kind: 'elbow', flipH: true, start: { id: 'a', site: 3 } } as const
    doc.pages[0].elements.push(createLine({ id: 'l', connector }))
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0] as LineElement
    expect(back.connector).toEqual(connector)
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].connector = { kind: '<script>', start: { id: 1, site: 'x' } }
    const bad = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as LineElement
    expect(bad.connector).toBeUndefined()
  })
})

describe('pictures in .gladoffice', () => {
  it('a picture loads only from the file itself or our origin, never from another site', () => {
    const kept = ['', 'data:image/png;base64,AAAA', 'blob:http://x/1', '/templates/a.webp']
    const dropped = [
      'https://tracker.example/pixel.png',
      'http://x/y.png',
      '//tracker.example/p.png',
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      42,
    ]
    const doc = createDocument({ name: 'p', width: 100, height: 100 })
    doc.pages[0].elements = [...kept, ...dropped].map((src) => createImage({ src: src as string }))
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ImageElement[]
    expect(back.map((el) => el.src)).toEqual([...kept, ...dropped.map(() => '')])
  })
})

describe('.gladoffice schema 2 (text runs)', () => {
  const v1 = (text: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      schema: 1,
      name: 'old',
      width: 100,
      height: 100,
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [{ ...createText({ id: 't', text }), ...extra }],
        },
      ],
    })

  it('schema 1 documents load as schema 2 with the same text', () => {
    const doc = parseGladOfficeFile(v1('Hello\nworld'))
    expect(doc.schema).toBe(3)
    const el = doc.pages[0].elements[0] as TextElement
    expect(el.text).toBe('Hello\nworld')
    expect(el.paragraphs).toBeUndefined()
    expect(JSON.parse(serializeDoc(doc)).schema).toBe(3)
  })

  it('a shape path survives save; anything but path commands is dropped', () => {
    const doc = createDocument({ name: 'paths', width: 100, height: 100 })
    const arrow = createShape({ path: 'M0 30H60V0L100 50L60 100V70H0Z', fillRule: 'evenodd' })
    const junk = createShape({ path: 'M0 0<script>' })
    const huge = createShape({ path: 'M0 0' + 'L1 1'.repeat(6000) })
    doc.pages[0].elements.push(arrow, junk, huge)
    const [a, j, h] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ShapeElement[]
    expect(a).toMatchObject({ path: arrow.path, fillRule: 'evenodd' })
    expect(j.path).toBeUndefined()
    expect(h.path).toBeUndefined()
  })

  it('a pattern fill and a bevel survive save; malformed ones are dropped', () => {
    const doc = createDocument({ name: 'fills', width: 100, height: 100 })
    const good = createShape({
      fillPattern: { preset: 'pct50', fg: '#000000', bg: '#ffffff' },
      bevel: { width: 6, height: 6, preset: 'circle' },
    })
    const bad = createShape({
      fillPattern: { preset: '<x>', fg: 'url(evil)', bg: '#fff' },
      bevel: { width: -1, height: 6, preset: 'circle' },
    })
    doc.pages[0].elements.push(good, bad)
    const [g, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ShapeElement[]
    expect(g).toMatchObject({ fillPattern: good.fillPattern, bevel: good.bevel })
    expect([b.fillPattern, b.bevel]).toEqual([undefined, undefined])
  })

  it('gladoffice schema 3 migrates 1 and 2', () => {
    for (const schema of [1, 2]) {
      const doc = parseGladOfficeFile(v1('Title').replace('"schema":1', `"schema":${schema}`))
      expect(doc.schema).toBe(3)
      expect(doc.pages[0].hidden).toBeUndefined()
      expect((doc.pages[0].elements[0] as TextElement).verticalAlign).toBeUndefined()
    }
    const doc = createDocument({ name: 'deck', width: 1920, height: 1080 })
    doc.pages[0].hidden = true
    doc.pages[0].elements.push(createText({ text: 'Centred', verticalAlign: 'middle' }))
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0].hidden).toBe(true)
    expect((back.pages[0].elements[0] as TextElement).verticalAlign).toBe('middle')
    // malformed values are dropped
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].hidden = 'yes'
    raw.pages[0].elements[0].verticalAlign = 'baseline'
    const cleaned = parseGladOfficeFile(JSON.stringify(raw))
    expect(cleaned.pages[0].hidden).toBeUndefined()
    expect((cleaned.pages[0].elements[0] as TextElement).verticalAlign).toBeUndefined()
  })

  it('per-run text styles survive save and export', () => {
    const doc = createDocument({ name: 'runs', width: 100, height: 100 })
    const el = createText({ text: 'Hello world' })
    styleRange(el, 6, 11, { fontWeight: 700, color: '#ff0000', fontFamily: 'Lora' })
    doc.pages[0].elements.push(el)
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0] as TextElement
    expect(back.text).toBe('Hello world')
    expect(back.paragraphs).toEqual(el.paragraphs)
  })

  it('runs that do not match the text are discarded on load', () => {
    const doc = parseGladOfficeFile(
      v1('edited by a tool', { paragraphs: [{ runs: [{ text: 'old', fontWeight: 700 }] }] }),
    )
    const el = doc.pages[0].elements[0] as TextElement
    expect(el.text).toBe('edited by a tool')
    expect(el.paragraphs).toBeUndefined()
  })
})
