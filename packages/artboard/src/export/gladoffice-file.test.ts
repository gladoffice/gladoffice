// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, safeFileName, serializeDoc } from './gladoffice-file'
import { pageToSvg } from './svg'
import {
  createDocument,
  createGroup,
  createImage,
  createLine,
  createPage,
  createShape,
  createText,
  docFromTemplate,
} from '../utils/factory'
import { takeTemplate } from '../utils/take-template'
import { createTable } from '../utils/table'
import { styleRange } from '../text/runs'
import { createMedia } from '../media/media'
import { KF_MAX_LENGTH, keyframesParam } from '../animation/effects/keyframes'
import { checkDesign } from '../agent/validate'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import type {
  ElementAnimation,
  GroupElement,
  ImageElement,
  LineElement,
  MediaElement,
  ShapeElement,
  TableElement,
  TextElement,
} from '../types'

/** an element's own fields, for a group or another type built in a test */
const box = () => {
  const { shapeId: _s, fill: _f, strokeWidth: _w, ...base } = createShape()
  return base
}
describe('.glad round trip', () => {
  it('serializes and parses back an equivalent document', () => {
    const doc = createDocument({ name: 'My Poster', width: 800, height: 600 })
    doc.pages[0].elements.push(createText({ text: 'hi' }), createShape({}))
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.name).toBe('My Poster')
    expect(parsed.width).toBe(800)
    expect(parsed.pages[0].elements).toHaveLength(2)
  })

  it('a video document round-trips kind, element times and audio clips', () => {
    const doc = createDocument({ name: 'Clip', width: 1920, height: 1080 })
    doc.kind = 'video'
    const timed = createShape({ time: { start: 1000, end: 2500 } })
    const child = createShape({ time: { end: 800 } })
    const group = { ...box(), type: 'group', children: [child] }
    const bad = createShape({ time: { start: 900, end: 900 } })
    doc.pages[0].elements.push(timed, group as never, bad)
    doc.pages[0].advanceAfter = 4000
    doc.audio = [
      {
        id: 'a',
        track: 'music',
        src: 'data:audio/ogg;base64,AAAA',
        name: 'Theme',
        start: 0,
        duration: 8000,
        volume: 0.6,
        fadeOut: 500,
        loop: true,
        piece: 'satie-gymnopedie-1',
      },
      { id: 'b', track: 'sfx', src: 'arrow', name: 'Arrow', start: 1200, duration: 600 },
      {
        id: 'c',
        track: 'voice',
        src: 'https://example.com/v.mp3',
        name: 'Remote',
        start: 0,
        duration: 100,
      },
    ]
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.kind).toBe('video')
    const [a, g, b] = parsed.pages[0].elements
    expect(a!.time).toEqual({ start: 1000, end: 2500 })
    expect(g!.type === 'group' && g.children[0]!.time).toEqual({ end: 800 })
    // a malformed time (an end not after its start) is dropped, the element kept
    expect(b!.time).toBeUndefined()
    expect(parsed.pages[0].advanceAfter).toBe(4000)
    // a clip from elsewhere than the file or the built-in sounds is dropped
    expect(parsed.audio).toEqual(doc.audio.slice(0, 2))
    // a design keeps the times it carries
    const design = parseGladOfficeFile(serializeDoc({ ...doc, kind: 'design' }))
    expect(design.pages[0].elements[0]!.time).toEqual({ start: 1000, end: 2500 })
  })

  it('a video document round-trips its captions; malformed cues are dropped', () => {
    const doc = createDocument({ name: 'Clip', width: 1920, height: 1080 })
    doc.kind = 'video'
    doc.captions = {
      cues: [
        { id: 'a', start: 0, end: 1500, text: 'First\nline' },
        { id: 'b', start: 1500, end: 4000, text: 'Second' },
      ],
      style: { size: 0.07, color: '#FFEE00', background: 'outline', position: 'top' },
    }
    expect(parseGladOfficeFile(serializeDoc(doc)).captions).toEqual(doc.captions)
    const raw = JSON.parse(serializeDoc(doc))
    raw.captions.cues.push({ id: 'c', start: 'soon', end: 9, text: 'bad' })
    raw.captions.style.position = 'middle'
    const parsed = parseGladOfficeFile(JSON.stringify(raw))
    expect(parsed.captions!.cues).toHaveLength(2)
    expect(parsed.captions!.style).toEqual({ size: 0.07, color: '#FFEE00', background: 'outline' })
    // other kinds keep the field
    expect(parseGladOfficeFile(serializeDoc({ ...doc, kind: 'design' })).captions).toEqual(
      doc.captions,
    )
  })

  it('a video document round-trips its media clips; malformed fields are dropped', () => {
    const doc = createDocument({ name: 'Clip', width: 1920, height: 1080 })
    doc.kind = 'video'
    const media = {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      duration: 8000,
      time: { start: 500, end: 3000 },
      clip: { offset: 1200, rate: 1.5, muted: true as const, fadeIn: 200, fadeOut: 400 },
    }
    doc.pages[0].elements.push(media)
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.pages[0].elements[0]).toMatchObject({
      duration: 8000,
      time: { start: 500, end: 3000 },
      clip: media.clip,
    })
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].clip = { rate: 'fast', offset: -5, muted: 'yes' }
    raw.pages[0].elements[0].duration = -1
    const bad = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as MediaElement
    expect(bad.clip).toBeUndefined()
    expect(bad.duration).toBeUndefined()
    // a design keeps the clip it carries
    const design = parseGladOfficeFile(serializeDoc({ ...doc, kind: 'design' }))
    expect((design.pages[0].elements[0] as MediaElement).clip).toEqual(media.clip)
  })

  it('every page transition, Morph included, survives saving and reopening', () => {
    const effects = [
      'fade',
      'push',
      'zoom',
      'wipe',
      'split',
      'circle',
      'cover',
      'uncover',
      'dissolve',
      'random',
      'morph',
    ] as const
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.pages = effects.map((effect, i) => ({
      ...structuredClone(doc.pages[0]),
      id: `p${i}`,
      transition: { effect, duration: 600 },
    }))
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.pages.map((p) => p.transition?.effect)).toEqual([...effects])
  })

  it.each([
    ['garbage', 'not json at all'],
    [
      'schema 3',
      JSON.stringify({
        schema: 3,
        name: 'x',
        width: 1,
        height: 1,
        pages: [{ id: 'p', background: '#fff', elements: [] }],
      }),
    ],
    ['no pages', JSON.stringify({ schema: 6, name: 'x', width: 100, height: 100, pages: [] })],
    [
      'an earlier schema',
      JSON.stringify({
        schema: 2,
        name: 'x',
        width: 100,
        height: 100,
        pages: [{ id: 'p', background: '#fff', elements: [] }],
      }),
    ],
    [
      'a non-string element type',
      JSON.stringify({
        schema: 6,
        name: 'x',
        width: 100,
        height: 100,
        pages: [
          {
            id: 'p',
            background: '#fff',
            elements: [{ type: 42, x: 0, y: 0, width: 1, height: 1 }],
          },
        ],
      }),
    ],
  ])('rejects %s', (_label, text) => {
    expect(() => parseGladOfficeFile(text)).toThrow('Not a valid .glad design file')
  })
})

describe('.glad group nesting', () => {
  /** a page whose one element is `depth` groups around a text box (written without recursion) */
  const nested = (depth: number): string => {
    const doc = createDocument({ name: 'Deep', width: 100, height: 100 })
    const leaf = JSON.stringify(createText({ id: 'leaf', text: 'x' }))
    const group = (i: number) =>
      `{"id":"g${i}","type":"group","x":0,"y":0,"width":10,"height":10,"rotation":0,"opacity":1,"children":[`
    const elements =
      Array.from({ length: depth }, (_, i) => group(i)).join('') + leaf + ']}'.repeat(depth)
    return serializeDoc(doc).replace('"elements": []', `"elements": [${elements}]`)
  }

  it('opens groups nested 64 deep, as PowerPoint import keeps them', () => {
    expect(parseGladOfficeFile(nested(64)).pages[0].elements).toHaveLength(1)
  })

  it.each([65, 100_000])('rejects groups nested %i deep as not a design file', (depth) => {
    expect(() => parseGladOfficeFile(nested(depth))).toThrow('Not a valid .glad design file')
  })
})

describe('.glad refusal reasons', () => {
  const file = (elements: unknown[]) =>
    JSON.stringify({
      schema: 6,
      name: 'x',
      width: 100,
      height: 100,
      pages: [
        { id: 'p1', background: '#fff', elements: [] },
        { id: 'p2', background: '#fff', elements },
      ],
    })
  const box = { x: 0, y: 0, width: 10, height: 10 }

  it('a refused design file names the page, the element and the reason', () => {
    expect(() =>
      parseGladOfficeFile(
        file([{ id: 'rembed', type: 'embed', src: 'https://example.com/e', code: '', ...box }]),
      ),
    ).toThrow('Not a valid .glad design file: page 2, element "rembed" (embed) has no known kind')
    expect(() =>
      parseGladOfficeFile(
        file([
          {
            id: 'clip',
            type: 'media',
            kind: 'video',
            src: 'https://example.com/v.mp4',
            mimeType: 'video/mp4',
            ...box,
          },
        ]),
      ),
    ).toThrow(
      'Not a valid .glad design file: page 2, element "clip" (media) plays from outside the file; a design file carries its own video and audio and never loads a remote address',
    )
    expect(() => parseGladOfficeFile('{')).toThrow('Not a valid .glad design file: not JSON')
  })
})

describe('.glad dash lines', () => {
  const read = (strokeDash: unknown) => {
    const doc = createDocument({ name: 'x', width: 100, height: 100 })
    const line = { ...createLine({ strokeWidth: 4 }), strokeDash }
    doc.pages[0].elements.push(line as unknown as LineElement)
    return (parseGladOfficeFile(JSON.stringify(doc)).pages[0].elements[0] as LineElement).strokeDash
  }

  it('a dash named by a string reads as the object form, a user file never crashes the canvas', () => {
    expect(read('dash')).toEqual({ preset: 'dash', values: [4, 3] })
    expect(read('sysDot')).toEqual({ preset: 'sysDot', values: [1, 1] })
    // a name the editor does not know is the plain dash
    expect(read('wavy')).toEqual({ preset: 'dash', values: [4, 3] })
    // PowerPoint's "solid" is no dash
    expect(read('solid')).toBeUndefined()
  })

  it('a well-formed dash stays as written; anything else is dropped', () => {
    expect(read({ preset: 'lgDash', values: [8, 3] })).toEqual({ preset: 'lgDash', values: [8, 3] })
    for (const bad of [7, [4, 3], { preset: 'dash' }, { preset: 'dash', values: [4, -1] }, null])
      expect(read(bad), JSON.stringify(bad)).toBeUndefined()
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

  it('the file validator keeps a filled background', () => {
    const doc = createDocument({ width: 100, height: 100 })
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].backgroundImage = { src: 'data:image/png;base64,AA==', mode: 'fill' }
    raw.pages[0].elements = [
      {
        ...JSON.parse(JSON.stringify(createShape({ id: 's' }))),
        fillImage: raw.pages[0].backgroundImage,
      },
    ]
    const out = parseGladOfficeFile(JSON.stringify(raw))
    expect(out.pages[0].backgroundImage).toEqual({
      src: 'data:image/png;base64,AA==',
      mode: 'fill',
    })
    expect(out.pages[0].elements[0]).toMatchObject({ fillImage: { mode: 'fill' } })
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

describe('page comments in .glad', () => {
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

describe('pictures in .glad', () => {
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

describe('.glad text runs', () => {
  const textDoc = (text: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      schema: 6,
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

  it('a text box without runs loads with the same text', () => {
    const doc = parseGladOfficeFile(textDoc('Hello\nworld'))
    expect(doc.schema).toBe(6)
    const el = doc.pages[0].elements[0] as TextElement
    expect(el.text).toBe('Hello\nworld')
    expect(el.paragraphs).toBeUndefined()
    expect(JSON.parse(serializeDoc(doc)).schema).toBe(6)
  })

  it('a shape path survives save; anything but path commands is dropped', () => {
    const doc = createDocument({ name: 'paths', width: 100, height: 100 })
    const arrow = createShape({ path: 'M0 30H60V0L100 50L60 100V70H0Z', fillRule: 'evenodd' })
    const junk = createShape({ path: 'M0 0<script>' })
    const huge = createShape({ path: 'M0 0' + 'L1 1'.repeat(130000) })
    doc.pages[0].elements.push(arrow, junk, huge)
    const [a, j, h] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ShapeElement[]
    expect(a).toMatchObject({ path: arrow.path, fillRule: 'evenodd' })
    expect(j.path).toBeUndefined()
    expect(h.path).toBeUndefined()
  })

  it('a shape path keeps 500,000 characters, in a map or out of one', () => {
    const doc = createDocument({ name: 'paths', width: 100, height: 100 })
    const path = (n: number) => 'M0 0' + 'L1 1'.repeat(n)
    // 500,000 characters exactly is kept, one more is dropped; a map's land taken out of its
    // map (Ungroup) keeps its path as it did inside
    const fits = createShape({ path: path(124999) })
    const over = createShape({ path: path(124999) + '1' })
    const long = path(30000)
    const land = createShape({ name: 'Land', path: long })
    const map = createGroup({
      map: { region: 'world' },
      children: [createShape({ name: 'Land', path: long }), createShape({ path: path(130000) })],
    })
    doc.pages[0].elements.push(fits, over, land, map)
    expect(fits.path!.length).toBe(500000)
    const [f, o, l, m] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as [
      ShapeElement,
      ShapeElement,
      ShapeElement,
      GroupElement,
    ]
    expect(f.path).toBe(fits.path)
    expect(o.path).toBeUndefined()
    expect(l.path).toBe(long)
    expect((m.children[0] as ShapeElement).path).toBe(long)
    expect((m.children[1] as ShapeElement).path).toBeUndefined()
  })

  it('a hand-drawn fill keeps a key it does not define; a malformed one is dropped', () => {
    const doc = createDocument({ name: 'sketch', width: 100, height: 100 })
    const noted = createShape({ fillSketch: { style: 'dots', note: 'proof' } as never })
    const bad = createShape({ fillSketch: { style: 'scribble' } as never })
    doc.pages[0].elements.push(noted, bad)
    const [n, x] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ShapeElement[]
    expect(n.fillSketch).toEqual({ style: 'dots', note: 'proof' })
    expect(x.fillSketch).toBeUndefined()
  })

  it('a .glad file keeps a known mask and drops an unknown one', () => {
    const doc = createDocument({ name: 'masks', width: 100, height: 100 })
    const known = { ...createImage({ src: '' }), mask: 'blob-1' }
    const unknown = { ...createImage({ src: '' }), mask: 'url(evil)' }
    doc.pages[0].elements.push(known, unknown)
    const [k, u] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ImageElement[]
    expect(k.mask).toBe('blob-1')
    expect(u.mask).toBeUndefined()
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

  it('gladoffice schema 3 keeps hidden slides and vertical alignment', () => {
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
      textDoc('edited by a tool', { paragraphs: [{ runs: [{ text: 'old', fontWeight: 700 }] }] }),
    )
    const el = doc.pages[0].elements[0] as TextElement
    expect(el.text).toBe('edited by a tool')
    expect(el.paragraphs).toBeUndefined()
  })
})

describe('untrusted .glad values that reach markup', () => {
  const evil = '400"/><script>alert(1)</script><x a="'
  const fileWith = (elements: unknown[], extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      schema: 6,
      name: 'x',
      width: 400,
      height: 300,
      pages: [{ id: 'p', background: '#fff', elements }],
      ...extra,
    })

  it('a crafted font weight in a .glad file cannot inject markup into the SVG export', () => {
    const text = { ...createText({ id: 't', text: 'hi' }), fontWeight: evil }
    const table = { ...createTable({ rows: 1, cols: 1 }), fontWeight: evil }
    const layouts = [
      {
        id: 'l',
        name: 'L',
        placeholders: [
          { role: 'title', x: 0, y: 0, width: 10, height: 10, fontSize: 20, fontWeight: evil },
        ],
      },
    ]
    const doc = parseGladOfficeFile(fileWith([text, table], { layouts }))
    const [t, tb] = doc.pages[0].elements as [TextElement, TableElement]
    expect(t.fontWeight).toBe(400)
    expect(tb.fontWeight).toBe(400)
    expect(doc.layouts?.[0]?.placeholders[0]?.fontWeight).toBeUndefined()
    expect(pageToSvg(doc, 0)).not.toContain('<script')
    // a fractional or out-of-range weight is not a weight either
    for (const w of [0, 1001, 450.5, '700']) {
      const back = parseGladOfficeFile(fileWith([{ ...text, fontWeight: w }]))
      expect((back.pages[0].elements[0] as TextElement).fontWeight).toBe(400)
    }
  })

  it('crafted picture filters in a .glad file cannot inject markup into the SVG export', () => {
    const image = createImage({ id: 'i', src: 'data:image/png;base64,AAAA' })
    const filters = { ...image.filters, brightness: '1%" onload="alert(2)', blur: Infinity }
    const doc = parseGladOfficeFile(fileWith([{ ...image, filters }]))
    const el = doc.pages[0].elements[0] as ImageElement
    expect(el.filters).toMatchObject({ brightness: 100, blur: 0 })
    expect(pageToSvg(doc, 0)).not.toContain('onload')
    const junk = parseGladOfficeFile(fileWith([{ ...image, filters: 'none' }]))
    expect((junk.pages[0].elements[0] as ImageElement).filters).toEqual(image.filters)
  })

  it('a crafted font family in a .glad file is not a family', () => {
    const family =
      "x', sans-serif; } body { background: url(https://evil.example/t.png) } :root { --z: 'y"
    const runs = [{ text: 'a', fontFamily: 'url(https://evil.example/f)' }, { text: 'b' }]
    const text = {
      ...createText({ id: 't', text: 'ab' }),
      fontFamily: family,
      paragraphs: [{ runs }],
    }
    const table = { ...createTable({ rows: 1, cols: 1 }), fontFamily: family }
    const kept = createText({ id: 'k', text: 'k', fontFamily: 'Noto Sans SC' })
    const cjk = createText({ id: 'c', text: 'c', fontFamily: '微软雅黑' })
    const doc = parseGladOfficeFile(fileWith([text, table, kept, cjk]))
    const [t, tb, k, c] = doc.pages[0].elements as [
      TextElement,
      TableElement,
      TextElement,
      TextElement,
    ]
    expect(t.fontFamily).toBe('Inter')
    expect(t.paragraphs).toBeUndefined()
    expect(tb.fontFamily).toBe('Inter')
    expect(k.fontFamily).toBe('Noto Sans SC')
    expect(c.fontFamily).toBe('微软雅黑')
  })

  it('a picture path with a tab or a newline cannot load from another site', () => {
    const srcs = [
      '/\t/evil.example/pixel.png',
      '/\n/evil.example/p.png',
      '/\r\\evil.example/p.png',
      'data:image/png;base64,A\tA',
    ]
    const doc = parseGladOfficeFile(fileWith(srcs.map((src) => createImage({ src }))))
    expect((doc.pages[0].elements as ImageElement[]).map((el) => el.src)).toEqual(['', '', '', ''])
  })

  it('crafted text metrics, alignment and picture corners in a .glad file cannot break out of a style', () => {
    const css = 'left;background:url(https://evil.example/t.png)'
    const text = {
      ...createText({ id: 't', text: 'x' }),
      align: css,
      textTransform: css,
      fontSize: css,
      lineHeight: css,
      letterSpacing: css,
      shadow: { x: css, y: 1, blur: 2, color: '#000000' },
    }
    const table = { ...createTable({ rows: 1, cols: 1 }), align: css, fontSize: css }
    const image = { ...createImage({ id: 'i' }), radius: css, cropX: css, cropScale: css }
    const doc = parseGladOfficeFile(
      fileWith([text, table, image], {
        defaultShape: { fill: 'url(https://evil.example/f.png)', strokeWidth: css },
        guides: [
          { orient: 'v', pos: css },
          { orient: 'h', pos: 10 },
        ],
      }),
    )
    expect(JSON.stringify(doc)).not.toContain('evil.example')
    const [t, tb, i] = doc.pages[0].elements as [TextElement, TableElement, ImageElement]
    expect(t).toMatchObject({ align: 'left', fontSize: 24, lineHeight: 1.25, letterSpacing: 0 })
    expect([t.textTransform, t.shadow]).toEqual([undefined, undefined])
    expect(tb).toMatchObject({ align: 'left', fontSize: 24 })
    expect(i).toMatchObject({ radius: 0, cropX: 0.5, cropScale: 1 })
    expect(doc.defaultShape).toBeUndefined()
    expect(doc.guides).toEqual([{ orient: 'h', pos: 10 }])
  })

  it('every colour from a .glad file is a plain colour: a url() never reaches a style', () => {
    const url = 'url(https://evil.example/t.png)'
    const gradient = (color: string) => ({
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#000000', offset: 0 },
        { color, offset: 1 },
      ],
    })
    const text = {
      ...createText({ id: 't', text: 'ab' }),
      color: url,
      backgroundColor: url,
      strokeColor: url,
      shadow: { x: 1, y: 1, blur: 2, color: url },
      paragraphs: [
        {
          runs: [
            { text: 'a', highlight: url },
            { text: 'b', color: url, italic: true },
          ],
        },
      ],
    }
    const shape = createShape({ id: 's', fill: url, stroke: url })
    const gradientShape = {
      ...createShape({ id: 'g' }),
      fill: gradient(url),
      strokeGradient: gradient(url),
    }
    const line = { ...createLine({ id: 'l' }), stroke: url }
    const image = { ...createImage({ id: 'i' }), borderColor: url }
    const table = { ...createTable({ rows: 1, cols: 1 }), color: url }
    table.rows[0].cells[0] = {
      text: 'c',
      paragraphs: [{ runs: [{ text: 'c', color: url, highlight: url }] }],
    }
    const masters = [
      {
        id: 'm',
        name: 'Master',
        kind: 'master',
        page: { id: 'mp', background: gradient(url), elements: [] },
      },
    ]
    const raw = JSON.parse(fileWith([text, shape, gradientShape, line, image, table], { masters }))
    raw.pages.push({ id: 'p2', background: url, elements: [] })
    const back = parseGladOfficeFile(JSON.stringify(raw))
    expect(JSON.stringify(back)).not.toContain('evil.example')
    const [t, s, g, l, i, tb] = back.pages[0].elements as [
      TextElement,
      ShapeElement,
      ShapeElement,
      LineElement,
      ImageElement,
      TableElement,
    ]
    // required colours take a default, optional ones go
    expect(t).toMatchObject({ color: '#000000', text: 'ab' })
    expect([t.backgroundColor, t.strokeColor, t.shadow]).toEqual([undefined, undefined, undefined])
    expect(t.paragraphs?.[0]?.runs).toEqual([{ text: 'a' }, { text: 'b', italic: true }])
    expect(s.fill).toBe('transparent')
    expect(s.stroke).toBeUndefined()
    expect(g.fill).toBe('transparent')
    expect(g.strokeGradient).toBeUndefined()
    expect(l.stroke).toBe('#1f232d')
    expect(i.borderColor).toBeUndefined()
    expect(tb.color).toBe('#000000')
    expect(back.pages[1].background).toBe('#ffffff')
    expect(back.masters?.[0]?.page.background).toBe('#ffffff')
    // plain colours and gradients of plain colours stay
    const good = createDocument({ name: 'ok', width: 100, height: 100 })
    good.pages[0].background = gradient('rgba(0, 0, 0, 0.5)') as never
    good.pages[0].elements.push(createShape({ fill: 'transparent', stroke: '#abc' }))
    expect(parseGladOfficeFile(serializeDoc(good)).pages).toEqual(good.pages)
  })
})

describe('roles (template-semantics.md)', () => {
  it('roles and sections survive saving; malformed values are dropped', () => {
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    const page = doc.pages[0]
    page.role = 'title'
    const title = createText({ text: 'Hello', role: 'title' })
    const pic = createImage({ role: 'picture' })
    const band = {
      ...box(),
      type: 'group' as const,
      role: 'section' as const,
      section: 'hero' as const,
      children: [createText({ role: 'body' })],
    }
    page.elements.push(title, pic, band as never)
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0].role).toBe('title')
    expect(back.pages[0].elements.map((e) => [e.role, e.section])).toEqual([
      ['title', undefined],
      ['picture', undefined],
      ['section', 'hero'],
    ])
    expect((back.pages[0].elements[2] as { children: TextElement[] }).children[0].role).toBe('body')

    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].role = 'co ver'
    raw.pages[0].elements[0].role = '<h1>'
    raw.pages[0].elements[1].role = 7
    raw.pages[0].elements[1].section = 'hero'
    raw.pages[0].elements[2].section = 'side bar'
    const bad = parseGladOfficeFile(JSON.stringify(raw))
    expect(bad.pages[0].role).toBeUndefined()
    expect(bad.pages[0].elements.map((e) => [e.role, e.section])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
      ['section', undefined],
    ])
  })
})

describe('visual style fields (template-semantics.md, Visual styles)', () => {
  const params = { wobble: 0.4, pressure: 0.6, grain: 0.2, taper: 0.5, segment: 0 }

  it('deco, ornament kinds, custom properties, drawn lines and the design survive saving', () => {
    const doc = createDocument({ name: 'Styled', width: 1920, height: 1080 })
    doc.design = {
      items: { colour: 'ink-paper', fonts: 'serif-classic' },
      version: 1,
      photoColour: true,
    }
    const page = doc.pages[0]
    page.transition = { effect: 'fade', duration: 600 }
    page.custom = ['transition']
    page.elements.push(
      createShape({ deco: 'ground' }),
      createShape({
        deco: 'ornament',
        ornamentKind: 'corner',
        strokeKind: 'stitch',
        strokeParams: params,
        custom: ['fill', 'strokeWidth'],
      }),
      createLine({
        deco: 'divider',
        strokeCompound: 'dbl',
        strokeKind: 'yarn',
        strokeParams: params,
      }),
      createText({ text: 'Hi', role: 'title', custom: ['fontFamily', 'runs'] }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.design).toEqual(doc.design)
    expect(back.pages).toEqual(doc.pages)
  })

  it("the style's hover and press numbers survive saving, and numbers out of range are dropped", () => {
    const doc = createDocument({ name: 'States', width: 1200, height: 800 })
    const states = {
      hover: {
        tint: 0.14,
        lift: 5,
        shadow: 18,
        duration: 260,
        easing: 'cubic-bezier(.34,1.56,.64,1)',
      },
      press: { tint: 0.22, lift: -1, shadow: 0, duration: 90, easing: 'steps(1,end)' },
    }
    doc.design = { items: { motion: 'spring-pop' }, version: 2, states }
    expect(parseGladOfficeFile(serializeDoc(doc)).design?.states).toEqual(states)
    const css = { ...states, hover: { ...states.hover, easing: 'ease}a{color:red' } }
    doc.design = { items: { motion: 'spring-pop' }, version: 2, states: css }
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.design?.states).toBeUndefined()
    expect(back.design?.items).toEqual({ motion: 'spring-pop' })
  })

  it("a plate's template corners survive saving, and malformed ones are dropped", () => {
    const doc = createDocument({ name: 'Plates', width: 800, height: 600 })
    doc.pages[0].elements.push(
      createShape({
        id: 'a',
        deco: 'accent',
        plateCorners: { shapeId: 'rounded-rect', adj: 30000 },
      }),
      createShape({ id: 'b', deco: 'accent', plateCorners: { shapeId: 'pill' } }),
      createShape({ id: 'c', plateCorners: { shapeId: 'star' } as never }),
      createShape({ id: 'd', plateCorners: { shapeId: 'rect', adj: 90000 } }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ShapeElement[]
    expect(back.map((e) => e.plateCorners)).toEqual([
      { shapeId: 'rounded-rect', adj: 30000 },
      { shapeId: 'pill' },
      undefined,
      undefined,
    ])
  })

  it('a library picture name survives saving and a malformed one is dropped', () => {
    const doc = createDocument({ name: 'Pictures', width: 800, height: 600 })
    doc.pages[0].elements.push(
      createImage({ src: 'data:image/png;base64,AAAA', picture: 'woodcut--still.webp' }),
      createImage({ src: 'data:image/png;base64,AAAA' }),
    )
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[1].picture = '../evil.webp'
    const [kept, dropped] = parseGladOfficeFile(JSON.stringify(raw)).pages[0]
      .elements as ImageElement[]
    expect(kept!.picture).toBe('woodcut--still.webp')
    expect(dropped!.picture).toBeUndefined()
  })

  it('a document made from a template records its id', () => {
    const template = {
      id: 'poster-bold',
      name: 'Bold poster',
      category: 'poster',
      tags: [],
      palette: [],
      width: 800,
      height: 1000,
      pages: [{ id: 'p', background: '#fff', elements: [createText({ text: 'Hi' })] }],
    }
    const doc = docFromTemplate(template)
    expect(doc.template).toBe('poster-bold')
    // a .glad file keeps it and drops a malformed one
    expect(parseGladOfficeFile(serializeDoc(doc)).template).toBe('poster-bold')
    const raw = JSON.parse(serializeDoc(doc))
    raw.template = 3
    expect(parseGladOfficeFile(JSON.stringify(raw)).template).toBeUndefined()
    raw.template = ''
    expect(parseGladOfficeFile(JSON.stringify(raw)).template).toBeUndefined()
    // taking a template whole records it too
    const blank = createDocument({ width: 800, height: 1000 })
    takeTemplate(blank, { ...template, id: 'poster-calm' })
    expect(blank.template).toBe('poster-calm')
  })

  it('malformed style fields are dropped on load', () => {
    const doc = createDocument({ name: 'Styled', width: 1920, height: 1080 })
    doc.pages[0].elements.push(
      createShape({}),
      createShape({}),
      createLine({}),
      createText({ text: 'Hi', role: 'title' }),
    )
    const raw = JSON.parse(serializeDoc(doc))
    raw.design = { items: { colour: 3 }, version: 1 }
    const [shape, ornament, line, text] = raw.pages[0].elements
    Object.assign(shape, { deco: 'wall paper', ornamentKind: 'corner', custom: 'fill' })
    Object.assign(ornament, {
      deco: 'ornament',
      ornamentKind: 'flour ish',
      strokeKind: 'neon',
      strokeParams: { ...params, grain: 2 },
      custom: ['fill', 'fill', 3, '<b>'],
    })
    Object.assign(line, { strokeCompound: 'quad', strokeParams: { wobble: 0.5 } })
    Object.assign(text, { deco: 'accent', custom: [] })
    raw.pages[0].custom = 'transition'
    const back = parseGladOfficeFile(JSON.stringify(raw))
    expect(back.design).toBeUndefined()
    expect(back.pages[0].custom).toBeUndefined()
    const [s, o, l, t] = back.pages[0].elements as [
      ShapeElement,
      ShapeElement,
      LineElement,
      TextElement,
    ]
    expect([s.deco, s.ornamentKind, s.custom]).toEqual([undefined, undefined, undefined])
    expect([o.deco, o.ornamentKind, o.strokeKind, o.strokeParams, o.custom]).toEqual([
      'ornament',
      undefined,
      undefined,
      undefined,
      ['fill'],
    ])
    expect([l.strokeCompound, l.strokeParams]).toEqual([undefined, undefined])
    // a content element is no decoration
    expect([t.role, t.deco, t.custom]).toEqual(['title', undefined, undefined])
  })
})

describe('motion fields (docs/spec/motion.md, 1.9)', () => {
  it('documents without the new fields open, play and save unchanged', () => {
    const doc = createDocument({ name: 'Plain', width: 800, height: 600 })
    doc.pages[0].elements.push(
      createText({
        text: 'hi',
        animation: { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 0 },
      }),
    )
    const text = serializeDoc(doc)
    expect(serializeDoc(parseGladOfficeFile(text))).toBe(text)
  })

  it('the motion fields survive saving and reopening; malformed ones are dropped', () => {
    const doc = createDocument({ name: 'Moving', width: 1440, height: 900 })
    doc.motion = { seed: 'abc', family: 'photo', palette: ['rise', 'drift'], version: 1 }
    doc.pages[0].camera = { move: 'drift', amount: 0.01, duration: 6000, direction: 'up' }
    const picture = createImage({
      depth: -0.5,
      animation: {
        effect: 'scroll-parallax',
        duration: 1000,
        delay: 0,
        trigger: 'scroll',
        order: 0,
        params: { strength: 0.3 },
      },
      animations: [
        {
          effect: 'pulse',
          duration: 1200,
          delay: 0,
          trigger: 'loop',
          order: 1,
          easing: 'spring-gentle',
        },
      ],
    })
    doc.pages[0].elements.push(picture)
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.motion).toEqual(doc.motion)
    expect(back.pages[0].camera).toEqual(doc.pages[0].camera)
    expect(back.pages[0].elements[0]).toMatchObject({
      depth: -0.5,
      animation: picture.animation,
      animations: picture.animations,
    })

    const bad = JSON.parse(serializeDoc(doc))
    bad.motion = 'x'
    bad.pages[0].camera = { move: 'or bit' }
    bad.pages[0].elements[0].depth = 4
    bad.pages[0].elements[0].animation.easing = 'wob bly'
    bad.pages[0].elements[0].animations[0].trigger = 'whenever'
    const cleaned = parseGladOfficeFile(JSON.stringify(bad))
    expect(cleaned.motion).toBeUndefined()
    expect(cleaned.pages[0].camera).toBeUndefined()
    expect(cleaned.pages[0].elements[0].depth).toBeUndefined()
    // an easing it cannot play is dropped, the step kept (as the validator reports it)
    expect(cleaned.pages[0].elements[0].animation).toEqual({
      ...picture.animation,
      easing: undefined,
    })
    expect(cleaned.pages[0].elements[0].animations).toBeUndefined()
  })

  it("a step's easing may be a cubic-bezier, as a keyframe's", () => {
    const doc = createDocument({ name: 'Bezier', width: 1920, height: 1080 })
    const shape = Object.assign(createShape(), {
      animation: {
        effect: 'fade',
        duration: 600,
        delay: 0,
        trigger: 'auto' as const,
        order: 0,
        easing: 'cubic-bezier(0.3, 0, 0.6, 1)' as const,
      },
    })
    doc.pages[0]!.elements.push(shape)
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0]!.elements[0]!.animation).toEqual(shape.animation)
  })

  it('a file without a motion policy reads as system and saves without one (docs/spec/motion.md, 9.27)', () => {
    const doc = {
      ...createDocument({ name: 'Site', width: 1440, height: 900 }),
      kind: 'site' as const,
    }
    doc.motion = { seed: 'abc' }
    const text = serializeDoc(doc)
    const back = parseGladOfficeFile(text)
    expect(back.motion?.policy).toBeUndefined()
    expect(serializeDoc(back)).toBe(text)
  })

  it('the parser keeps a valid motion policy and drops another (docs/spec/motion.md, 9.27)', () => {
    for (const policy of ['never', 'hover-only', 'system', 'always'] as const) {
      const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
      doc.motion = { policy }
      expect(parseGladOfficeFile(serializeDoc(doc)).motion).toEqual({ policy })
    }
    const bad = JSON.parse(serializeDoc(createDocument({ name: 'Site', width: 1440, height: 900 })))
    bad.motion = { seed: 'abc', policy: 'sometimes' }
    expect(parseGladOfficeFile(JSON.stringify(bad)).motion).toEqual({ seed: 'abc' })
    bad.motion = { policy: 3 }
    expect(parseGladOfficeFile(JSON.stringify(bad)).motion).toBeUndefined()
  })

  it('a glad file keeps transition and effect sounds and drops malformed ones', () => {
    const doc = createDocument({ name: 'Sounds', width: 800, height: 600 })
    const box = createShape({})
    const wav = 'data:audio/wav;base64,UklGRg=='
    box.animation = {
      effect: 'fade',
      duration: 500,
      delay: 0,
      trigger: 'auto',
      order: 0,
      sound: 'applause',
    }
    box.animations = [
      {
        effect: 'pulse',
        duration: 500,
        delay: 0,
        trigger: 'click',
        order: 1,
        sound: { name: 'ding.wav', src: wav },
      },
    ]
    doc.pages[0].elements.push(box)
    doc.pages[0].transitionSound = 'coin'
    doc.pages.push({ ...createPage(), transitionSound: { name: 'old.wav', src: wav } })
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0].transitionSound).toBe('coin')
    expect(back.pages[1].transitionSound).toEqual({ name: 'old.wav', src: wav })
    expect(back.pages[0].elements[0].animation?.sound).toBe('applause')
    expect(back.pages[0].elements[0].animations?.[0].sound).toEqual({ name: 'ding.wav', src: wav })

    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].transitionSound = 'explo sion'
    raw.pages[1].transitionSound = { name: 'x.wav', src: 'https://example.com/x.wav' }
    raw.pages[0].elements[0].animation.sound = 42
    raw.pages[0].elements[0].animations[0].sound = { name: '', src: wav }
    const bad = parseGladOfficeFile(JSON.stringify(raw))
    expect(bad.pages[0].transitionSound).toBeUndefined()
    expect(bad.pages[1].transitionSound).toBeUndefined()
    // the effects stay; only their sounds go
    expect(bad.pages[0].elements[0].animation).toMatchObject({ effect: 'fade' })
    expect(bad.pages[0].elements[0].animation?.sound).toBeUndefined()
    expect(bad.pages[0].elements[0].animations?.[0]).toMatchObject({ effect: 'pulse' })
    expect(bad.pages[0].elements[0].animations?.[0].sound).toBeUndefined()
  })

  it('transition params survive the parser; malformed ones are dropped (docs/spec/motion.md, 9.12)', () => {
    const doc = createDocument({ name: 'Screens', width: 400, height: 800 })
    doc.pages[0].transition = { effect: 'shared-axis', duration: 300, params: { axis: 'y' } }
    doc.pages[0].elements.push(
      createImage({
        animation: { effect: 'tap-press', duration: 120, delay: 0, trigger: 'hover', order: 0 },
      }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0].transition).toEqual(doc.pages[0].transition)
    expect(back.pages[0].elements[0].animation?.effect).toBe('tap-press')
    const bad = JSON.parse(serializeDoc(doc))
    bad.pages[0].transition.params = { axis: { deep: 1 } }
    expect(parseGladOfficeFile(JSON.stringify(bad)).pages[0].transition).toEqual({
      effect: 'shared-axis',
      duration: 300,
    })
  })

  it('link transitions survive the parser; malformed ones are dropped (docs/spec/motion.md, 9.20)', () => {
    const doc = createDocument({ name: 'Screens', width: 400, height: 800 })
    doc.pages.push(createPage())
    const to = doc.pages[1].id
    const carried = { effect: 'shared-axis', duration: 250, params: { axis: 'z' } } as const
    doc.pages[0].elements.push(
      createShape({ link: { page: to, transition: carried } }),
      createShape({ link: { page: to, transition: { effect: 'fade-through' } } }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0].elements.map((e) => e.link)).toEqual([
      { page: to, transition: carried },
      { page: to, transition: { effect: 'fade-through' } },
    ])
    const bad = JSON.parse(serializeDoc(doc))
    bad.pages[0].elements[0].link.transition = { effect: 'warp speed' }
    bad.pages[0].elements[1].link = { url: 'https://example.com', transition: carried }
    const cleaned = parseGladOfficeFile(JSON.stringify(bad)).pages[0].elements
    expect(cleaned[0].link).toEqual({ page: to })
    expect(cleaned[1].link).toEqual({ url: 'https://example.com' })
  })

  it('a text effect keeps its `split`; an unknown one is dropped (docs/spec/motion.md, 9.7)', () => {
    const doc = createDocument({ name: 'Words', width: 1440, height: 900 })
    const a = { effect: 'text-rise', duration: 800, delay: 0, trigger: 'auto', order: 0 } as const
    doc.pages[0].elements.push(
      createText({ text: 'One two', animation: { ...a, split: 'word' } }),
      createText({ text: 'Three', animation: { ...a, effect: 'odometer' } }),
    )
    const raw = JSON.parse(serializeDoc(doc))
    expect(
      parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements.map((e) => e.animation),
    ).toEqual([
      { ...a, split: 'word' },
      { ...a, effect: 'odometer' },
    ])
    raw.pages[0].elements[0].animation.split = 'syllable'
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0].animation).toBeUndefined()
  })
})

describe('.glad auto layout (docs/spec/auto-layout.md)', () => {
  const autoLayout = {
    direction: 'row',
    gap: 24,
    padding: { t: 8, r: 8, b: 8, l: 8 },
    align: 'start',
    justify: 'space-between',
  }
  const withGroup = (group: Record<string, unknown>) => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements.push({
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 600,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [{ ...createShape({}), id: 's', layout: { width: 'fill', grow: 2 } }],
      ...group,
    })
    return raw
  }

  it('auto layout survives a save and load', () => {
    const raw = withGroup({
      autoLayout,
      responsive: { phone: { autoLayout: { direction: 'column' }, collapse: true } },
    })
    raw.pages[0].autoLayout = { ...autoLayout, direction: 'column' }
    const doc = parseGladOfficeFile(JSON.stringify(raw))
    const back = parseGladOfficeFile(serializeDoc(doc))
    const g = back.pages[0].elements.find((e) => e.id === 'g') as unknown as Record<
      string,
      unknown
    > & { children: { layout?: unknown }[] }
    expect(g.autoLayout).toEqual(autoLayout)
    expect(g.responsive).toEqual({ phone: { autoLayout: { direction: 'column' }, collapse: true } })
    expect(g.children[0]!.layout).toEqual({ width: 'fill', grow: 2 })
    expect(back.pages[0].autoLayout?.direction).toBe('column')
  })

  it('invalid auto layout is dropped and the group stays absolute', () => {
    const raw = withGroup({ autoLayout: { ...autoLayout, gap: -1 } })
    const g = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements.find(
      (e) => e.id === 'g',
    ) as unknown as Record<string, unknown>
    expect(g.autoLayout).toBeUndefined()
    expect([g.width, g.height]).toEqual([600, 100])
  })

  it('unknown override keys are dropped', () => {
    const raw = withGroup({
      autoLayout,
      layout: { width: 'stretchy', grow: 1 },
      responsive: {
        phone: { hidden: true, colour: 'red', fontSize: -3 },
        desktop: { hidden: true },
      },
    })
    const g = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements.find(
      (e) => e.id === 'g',
    ) as unknown as Record<string, unknown>
    expect(g.responsive).toEqual({ phone: { hidden: true } })
    expect(g.layout).toEqual({ grow: 1 })
  })
})

describe('long keyframes and absolute starts (docs/spec/video.md, 1 and 5)', () => {
  const maximal = () => {
    const n = -0.0000012345678901234567
    const k = {
      offset: 0.0000012345678901234567,
      x: n,
      y: n,
      scale: 0.0000012345678901234567,
      rotate: n,
      opacity: 0.0000012345678901234567,
      blur: 0.0000012345678901234567,
      skewX: n,
      skewY: n,
      inset: [n, n, n, n].map(Math.abs) as [number, number, number, number],
      ease: 'cubic-bezier(0.1234567890123, -0.1234567890123, 0.1234567890123, -0.12345678)',
    }
    return keyframesParam(Array.from({ length: 64 }, () => k))
  }
  const withSteps = (...animations: ElementAnimation[]) => {
    const doc = createDocument({ name: 'Motion', width: 1920, height: 1080 })
    const [first, ...more] = animations
    doc.pages[0].elements.push(
      createShape({ id: 's', animation: first, ...(more.length ? { animations: more } : {}) }),
    )
    return doc
  }
  const step = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
    effect: 'keyframes',
    duration: 1000,
    delay: 0,
    trigger: 'auto',
    order: 0,
    ...over,
  })

  it('64 maximal keyframes survive save and reopen byte for byte', () => {
    const kf = maximal()
    expect(kf.length).toBeGreaterThan(200)
    const text = serializeDoc(withSteps(step({ params: { kf } })))
    const back = parseGladOfficeFile(text)
    expect(back.pages[0].elements[0]!.animation!.params!.kf).toBe(kf)
    expect(serializeDoc(back)).toBe(text)
  })

  it('a kf over the limit drops its step and keeps the file', () => {
    const long = `[${' '.repeat(KF_MAX_LENGTH)}]`
    const doc = withSteps(step({ effect: 'fade' }), step({ order: 1, params: { kf: long } }))
    // another parameter string stays at 200 characters
    doc.pages[0].elements.push(
      createShape({
        id: 't',
        animation: step({ effect: 'fade', params: { from: 'x'.repeat(201) } }),
      }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc))
    const [s, t] = back.pages[0].elements
    expect(s!.animation!.effect).toBe('fade')
    expect(s!.animations).toBeUndefined()
    expect(t!.animation).toBeUndefined()
  })

  it('at survives save and reopen', () => {
    const doc = withSteps(step({ at: 1250 }), step({ order: 1, at: 0 }))
    const back = parseGladOfficeFile(serializeDoc(doc))
    const el = back.pages[0].elements[0]!
    expect(el.animation!.at).toBe(1250)
    expect(el.animations![0]!.at).toBe(0)
  })

  it('a malformed at or one on another trigger is dropped and the step kept', () => {
    const doc = withSteps(
      step({ at: -5 }),
      step({ order: 1, at: 2_000_000 }),
      step({ order: 2, at: Number.NaN }),
      step({ order: 3, trigger: 'click', at: 500 }),
      step({ order: 4, trigger: 'loop', effect: 'pulse', at: 500 }),
      step({ order: 5, at: 1_800_000 }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc))
    const el = back.pages[0].elements[0]!
    const all = [el.animation!, ...el.animations!]
    expect(all).toHaveLength(6)
    expect(all.map((a) => a.at)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      1_800_000,
    ])
  })
})

describe('element masks and blends in the file (docs/spec/motion/masks-blend.md, 10.6)', () => {
  it('clipShape and blend survive save and reopen; malformed ones are dropped', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const group = {
      id: 'g',
      type: 'group' as const,
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [createShape({ id: 'in' })],
      clipShape: { circle: [30, 20, 80] as [number, number, number] },
      blend: 'screen' as const,
    }
    doc.pages[0].elements.push(
      createShape({ id: 'a', clipShape: { inset: [0, 10, 0, 10], round: 12 }, blend: 'multiply' }),
      createShape({ id: 'b', clipShape: { polygon: [0, 0, 60, 0, 40, 100, 0, 100] } }),
      createShape({ id: 'c', clipShape: { circle: [30, 50] } as never, blend: 'plus' as never }),
      createShape({ id: 'd', clipShape: { ellipse: [10, 10, 50, 50], extra: 1 } as never }),
      group as never,
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements
    const by = (id: string) => back.find((el) => el.id === id)!
    expect(by('a')).toMatchObject({
      clipShape: { inset: [0, 10, 0, 10], round: 12 },
      blend: 'multiply',
    })
    expect(by('b').clipShape).toEqual({ polygon: [0, 0, 60, 0, 40, 100, 0, 100] })
    // a malformed shape or an unknown blend goes, the element stays
    expect(by('c').clipShape).toBeUndefined()
    expect(by('c').blend).toBeUndefined()
    expect(by('d').clipShape).toBeUndefined()
    // a group keeps its clip and drops a blend
    expect(by('g').clipShape).toEqual({ circle: [30, 20, 80] })
    expect(by('g').blend).toBeUndefined()
  })

  // docs/spec/video.md, 11, Slots
  it('the reader keeps a slot only on an image', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const video = createMedia({
      kind: 'video',
      src: 'data:video/mp4;base64,AA',
      mimeType: 'video/mp4',
    })
    doc.pages[0].elements.push(
      createImage({ id: 'slot', src: '', slot: 'screenshot' }),
      createImage({ id: 'full', src: 'data:image/png;base64,AA', slot: 'video' }),
      createImage({ id: 'odd', src: '', slot: 'clip' as never }),
      { ...video, id: 'cover', fit: 'cover' },
      { ...video, id: 'fill', fit: 'fill' as never },
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements
    const by = (id: string) => back.find((el) => el.id === id) as unknown as Record<string, unknown>
    expect(by('slot').slot).toBe('screenshot')
    expect(by('full').slot).toBe('video')
    expect(by('odd')).not.toHaveProperty('slot')
    expect(by('cover').fit).toBe('cover')
    expect(by('fill')).not.toHaveProperty('fit')
  })
})

describe('Living Photo in .glad (docs/spec/living-photo.md, 2)', () => {
  const living = {
    v: 1 as const,
    seed: 7,
    layers: [
      {
        kind: 'water' as const,
        mode: 'ripples' as const,
        amount: 0.4,
        speed: 2,
        scale: 1,
        angle: 0,
      },
      { kind: 'clouds' as const, amount: 0.6, speed: 1, drift: 0 },
    ],
    horizon: 0.42,
    sun: [0.7, 0.2] as [number, number],
  }
  const clock: ElementAnimation = {
    effect: 'living-photo',
    trigger: 'loop',
    duration: 15000,
    delay: 0,
    order: 0,
    params: { still: 0 },
  }
  const livingDoc = () => {
    const doc = createDocument({ name: 'Sea', width: 800, height: 600 })
    const img = createImage({ src: 'data:image/png;base64,iVBORw0KGgo=' }) as ImageElement
    img.living = structuredClone(living)
    img.animation = { ...clock }
    doc.pages[0].elements.push(img)
    return doc
  }

  it('living survives save and reopen', () => {
    const img = parseGladOfficeFile(serializeDoc(livingDoc())).pages[0].elements[0] as ImageElement
    expect(img.living).toEqual(living)
    expect(img.animation?.effect).toBe('living-photo')
  })

  it('a document with living opens and saves unchanged with the switch off', () => {
    // Vitest runs with FEATURE_LIVING off (its default)
    expect(FEATURE_LIVING).toBe(false)
    const text = serializeDoc(livingDoc())
    expect(serializeDoc(parseGladOfficeFile(text))).toBe(text)
  })

  it('a malformed living is cleaned or dropped when the file opens', () => {
    const doc = livingDoc()
    const img = doc.pages[0].elements[0] as ImageElement
    ;(img.living as unknown as Record<string, unknown>).layers = [
      { kind: 'glow', amount: 9 },
      { kind: 'lava', amount: 1 },
    ]
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0] as ImageElement
    expect(back.living?.layers).toEqual([{ kind: 'glow', amount: 1 }])
    ;(img as unknown as Record<string, unknown>).living = { v: 2, layers: [] }
    const gone = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0] as ImageElement
    expect(gone.living).toBeUndefined()
  })

  it('the validator accepts living-photo on images only', () => {
    const doc = livingDoc()
    expect(checkDesign(doc).errors).toEqual([])
    const shape = createShape({})
    shape.animation = { ...clock }
    doc.pages[0].elements.push(shape)
    expect(checkDesign(doc).errors.join('\n')).toMatch(/living-photo|animation/)
    expect(checkDesign(doc).errors).toHaveLength(1)
  })
})
