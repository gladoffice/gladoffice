// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, CanvasElement, ShapeElement, TextElement } from '../types'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import { checkDesign } from './validate'
import { createArtboardAgentSurface } from './surface'
import { applyDesignOps } from './design-ops'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import { createChart } from '../chart/data'
import { resolveLayout } from '../layout/resolve'
import { storedMeasure } from '../components/responsive/measure'
import { createTable } from '../utils/table'

function design(kind?: ArtboardDocument['kind']): ArtboardDocument {
  const doc = createDocument({ name: 'Poster', width: 1080, height: 1080 })
  if (kind) doc.kind = kind
  const title = createText({ text: 'Hello {{Name}}', width: 600, color: '#111111' })
  title.id = 'title'
  const box = createShape({ fill: '#ff0000' })
  box.id = 'box'
  doc.pages[0]!.elements = [box, title]
  return doc
}

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const layout = layoutsOf(doc).find((l) => l.id === 'title-slide')!
  doc.pages[0]!.elements = layoutElements(layout)
  doc.pages[0]!.layout = layout.id
  return doc
}

function open(doc: ArtboardDocument) {
  editor.loadDoc(doc)
  const agent = createArtboardAgentSurface()
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function begin(runId: string) {
    const context = value(await agent.inspect({}))
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    let op = 0
    return {
      context,
      call: (name: string, input: Record<string, unknown>) =>
        agent.execute({ runId, call: { id: `c${++op}`, name, input } }),
      end: async () => value(await agent.endRun({ runId })),
    }
  }
  const undo = async (runId: string) => value(await agent.undoRun({ runId }))
  return { agent, value, begin, undo }
}

const page = () => editor.doc.pages[editor.pageIndex]!
const byId = (id: string) => page().elements.find((el) => el.id === id)
const findEl = (id: string, list = page().elements): CanvasElement | undefined => {
  for (const el of list) {
    if (el.id === id) return el
    const hit = el.type === 'group' ? findEl(id, el.children) : undefined
    if (hit) return hit
  }
}

describe('artboard agent surface', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  // "make this shorter" with the title selected rewrote every text (t03, 2026-11-05)
  it('the context names the selected elements and scopes "this" to them', async () => {
    const { agent, value } = open(design())
    const none = value(await agent.inspect({}))
    expect(none.document).not.toMatch(/^Selected/m)
    editor.select(['title'])
    const context = value(await agent.inspect({}))
    expect(context.selection?.summary).toContain('Hello {{Name}}')
    const line = context.document.split('\n').find((l) => l.startsWith('Selected'))
    expect(line).toContain('title')
    expect(line).toContain('Hello {{Name}}')
    expect(line).toMatch(/"this"/)
    expect(line).toMatch(/only/)
  })

  it('design surface applies catalog ops and undoes the run as one step', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run-1')
    expect(run.context.manifest.domain).toBe('artboard')
    expect(run.context.manifest.tools.map((t) => t.name)).toEqual([
      'guide',
      'design_read',
      'design_check',
      'design_apply',
      'write_design',
      'restyle_design',
      'measure_text',
      'render',
      'svg_asset_search',
      'svg_asset_insert',
    ])
    expect(run.context.document).toContain('Design "Poster" (design, 1080x1080 px, 1 pages)')
    // the ops are advertised by name; their fields are read on demand
    const guide = await run.call('guide', { topic: 'elements' })
    expect(guide.ok && guide.value.output).toContain('setText: ')
    expect(guide.ok && guide.value.output).toContain('Element fields by type')
    const read = await run.call('design_read', {})
    expect(read.ok && JSON.parse(read.value.output).fields).toEqual(['Name'])
    const historyBefore = editor.past.length
    const applied = await run.call('design_apply', {
      ops: [
        { op: 'setText', id: 'title', text: 'Spring sale' },
        { op: 'move', id: 'box', x: 40, y: 50 },
      ],
    })
    expect(applied.ok && applied.value.mutated).toBe(true)
    expect(editor.past.length).toBe(historyBefore + 1)
    expect((byId('title') as TextElement).text).toBe('Spring sale')
    // an invalid batch changes nothing
    const bad = await run.call('design_apply', {
      ops: [
        { op: 'setText', id: 'title', text: 'Lost' },
        { op: 'removeElement', id: 'missing' },
      ],
    })
    expect(bad.ok && bad.value.isError).toBe(true)
    expect(bad.ok && bad.value.mutated).toBeFalsy()
    expect((byId('title') as TextElement).text).toBe('Spring sale')
    expect(editor.past.length).toBe(historyBefore + 1)
    await run.call('design_apply', { ops: [{ op: 'move', id: 'title', x: 10, y: 10 }] })
    expect(editor.past.length).toBe(historyBefore + 2)
    await run.end()
    // the run's two steps are one history entry now
    expect(editor.past.length).toBe(historyBefore + 1)
    expect(await undo('run-1')).toBe('undone')
    expect(editor.past.length).toBe(historyBefore)
    expect((byId('title') as TextElement).text).toBe('Hello {{Name}}')
    expect((byId('box') as ShapeElement).x).not.toBe(40)
  })

  it('AI design generation produces a schema-valid document', async () => {
    const { begin, undo } = open(design())
    const run = await begin('describe')
    const result = await run.call('write_design', {
      document: {
        name: 'Launch',
        pages: [
          {
            background: '#0b1f3a',
            elements: [
              { type: 'shape', x: 0, y: 0, width: 1080, height: 300, fill: '#1d4ed8' },
              {
                type: 'text',
                x: 80,
                y: 80,
                width: 900,
                height: 120,
                text: 'Launch day',
                fontSize: 72,
                color: '#ffffff',
              },
              { type: 'image', x: 80, y: 400, width: 400, height: 400, src: 'https://x/y.png' },
            ],
          },
          { elements: [{ type: 'text', text: 'Thank you', color: '#111111' }] },
        ],
      },
    })
    expect(result.ok && result.value.isError).toBeFalsy()
    expect(result.ok && result.value.mutated).toBe(true)
    expect(editor.doc.name).toBe('Launch')
    expect(editor.doc.pages).toHaveLength(2)
    expect(checkDesign(editor.doc).errors).toEqual([])
    // images stay placeholders: nothing is fetched
    const image = editor.doc.pages[0]!.elements.find((el) => el.type === 'image')
    expect(image && image.type === 'image' && image.src).toBe('')
    await run.end()
    expect(await undo('describe')).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
    expect(editor.doc.name).toBe('Poster')
  })

  // live check 2026-11-07: the step row read "Described design (1 pages)"
  it('a one-page write_design step says 1 page', async () => {
    const { begin } = open(design())
    const run = await begin('one')
    const one = await run.call('write_design', {
      document: { pages: [{ elements: [{ type: 'text', text: 'Hello', color: '#111111' }] }] },
    })
    expect(one.ok && one.value.summary).toBe('Described design (1 page)')
    const two = await run.call('write_design', {
      document: { pages: [{ elements: [] }, { elements: [] }] },
    })
    expect(two.ok && two.value.summary).toBe('Described design (2 pages)')
  })

  // the model named its elements, then edited "heroTrack" and got "no element heroTrack"
  it('write_design keeps the ids the model gave its elements', async () => {
    const { begin } = open(design())
    const run = await begin('ids')
    const result = await run.call('write_design', {
      document: {
        pages: [
          {
            elements: [
              { type: 'text', id: 'heroTitle', text: 'Hello', color: '#111111' },
              { type: 'text', id: 'heroTitle', text: 'Twice', color: '#111111' },
              { type: 'shape', id: 'bad id!', x: 0, y: 0, width: 10, height: 10 },
            ],
          },
        ],
      },
    })
    expect(result.ok && result.value.isError).toBeFalsy()
    const ids = editor.doc.pages[0]!.elements.map((el) => el.id)
    expect(ids[0]).toBe('heroTitle')
    // a repeated or unusable id gets the editor's own
    expect(ids[1]).not.toBe('heroTitle')
    expect(ids[2]).not.toBe('bad id!')
    expect(new Set(ids).size).toBe(3)
    // Latin Inter for Chinese text takes a family that draws Chinese
    const zh = await run.call('write_design', {
      document: {
        pages: [{ elements: [{ type: 'text', text: '山间小筑', fontFamily: 'Inter' }] }],
      },
    })
    expect(zh.ok && JSON.parse(zh.value.output)).toMatchObject({ fonts: [{ from: 'Inter' }] })
    expect((editor.doc.pages[0]!.elements[0] as TextElement).fontFamily).not.toBe('Inter')
    await run.end()
  })

  // AI-written websites exported as the 1440 px page shrunk on a phone: the export
  // reflows only auto-layout pages (responsive-web.md)
  it('write_design lays a website out as auto layout, as templates are', async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 1024 })
    site.kind = 'site'
    const { begin } = open(site)
    const run = await begin('site')
    const text = (id: string, y: number) => ({
      type: 'text',
      id,
      x: 100,
      y,
      width: 600,
      height: 80,
      text: `Text ${id}`,
      fontSize: 40,
      color: '#111111',
    })
    const result = await run.call('write_design', {
      document: { pages: [{ elements: [text('a', 100), text('b', 300)] }] },
    })
    expect(result.ok && JSON.parse(result.value.output).responsive).toMatch(/every screen width/)
    expect(editor.doc.pages[0]!.autoLayout).toBeTruthy()
    await run.end()
  })

  it('write_design keeps website semantics in responsive pages', async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 1200 })
    site.kind = 'site'
    const { begin } = open(site)
    const run = await begin('semantics')
    const text = (id: string, role: string, label: string, fontSize: number) => ({
      type: 'text',
      id,
      role,
      text: label,
      fontSize,
      x: 80,
      y: 20,
      width: 600,
      height: 80,
    })
    const band = (section: string, y: number, height: number, children: object[]) => ({
      type: 'group',
      id: section,
      role: 'section',
      section,
      x: 0,
      y,
      width: 1440,
      height,
      children,
    })
    const result = await run.call('write_design', {
      document: {
        pages: [
          {
            name: 'Home',
            role: 'home',
            elements: [
              band('nav', 0, 120, [text('brand', 'brand', 'Harbour', 24)]),
              band('hero', 120, 900, [
                text('title', 'title', 'Visit the coast', 48),
                {
                  type: 'image',
                  id: 'photo',
                  role: 'picture',
                  alt: 'A boat in the harbour',
                  x: 80,
                  y: 140,
                  width: 600,
                  height: 400,
                },
              ]),
              band('footer', 1020, 180, [text('legal', 'legal', 'Harbour Studio', 20)]),
            ],
          },
        ],
      },
    })
    expect(result.ok && !result.value.isError, result.ok ? result.value.output : '').toBe(true)
    expect(editor.doc.pages[0]).toMatchObject({ role: 'home', autoLayout: expect.any(Object) })
    const read = await run.call('design_read', {})
    expect(read.ok).toBe(true)
    const page = read.ok && JSON.parse(read.value.output).pages[0]
    expect(page.elements).toMatchObject([
      { id: 'nav', role: 'section', section: 'nav' },
      { id: 'hero', role: 'section', section: 'hero' },
      { id: 'footer', role: 'section', section: 'footer' },
    ])
    expect(JSON.stringify(page.elements)).toContain('"alt":"A boat in the harbour"')
    await run.end()
  })

  // live check 2026-11-07: moves of a text in a written website said "applied" and changed
  // nothing, so the model moved the same overlapping text again and again
  it('a move inside an auto layout shifts the element by its margin', async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 1024 })
    site.kind = 'site'
    const { begin } = open(site)
    const run = await begin('move')
    const text = (id: string, y: number) => ({
      type: 'text',
      id,
      x: 100,
      y,
      width: 600,
      height: 80,
      text: `Text ${id}`,
      fontSize: 40,
      color: '#111111',
    })
    await run.call('write_design', {
      document: { pages: [{ elements: [text('a', 100), text('b', 300), text('c', 500)] }] },
    })
    const box = (id: string) =>
      resolveLayout(editor.doc.pages[0]!, 1440, storedMeasure).boxes.get(id)!
    const [b, c] = [box('b'), box('c')]
    const moved = await run.call('design_apply', { ops: [{ op: 'move', id: 'b', dy: 40, dx: 30 }] })
    expect(moved.ok && moved.value.isError).toBeFalsy()
    expect(box('b')).toMatchObject({ x: b.x + 30, y: b.y + 40 })
    // what comes after it in the flow never moves up
    const c2 = box('c')
    expect(c2.y).toBeGreaterThanOrEqual(c.y)
    // x/y count from the stored position, as on a free page
    await run.call('design_apply', { ops: [{ op: 'move', id: 'c', y: findEl('c')!.y - 20 }] })
    expect(box('c')).toMatchObject({ x: c.x, y: c2.y - 20 })
    await run.end()
  })

  // live check 2026-11-07, run D: nine reorderElement edits refused as "inside a group"
  it('reorderElement orders an element inside an auto layout without moving the layout', async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 1024 })
    site.kind = 'site'
    const { begin } = open(site)
    const run = await begin('reorder')
    const text = (id: string, y: number) => ({
      type: 'text',
      id,
      x: 140,
      y,
      width: 600,
      height: 60,
      text: `Text ${id}`,
      fontSize: 40,
      color: '#111111',
    })
    await run.call('write_design', {
      document: {
        pages: [
          {
            elements: [
              { type: 'shape', id: 'band', x: 0, y: 0, width: 1440, height: 700, fill: '#eeeeee' },
              text('a', 100),
              {
                type: 'shape',
                id: 'card',
                x: 100,
                y: 260,
                width: 700,
                height: 300,
                fill: '#ffffff',
              },
              text('b', 300),
              text('c', 420),
            ],
          },
        ],
      },
    })
    const boxes = () =>
      [...resolveLayout(editor.doc.pages[0]!, 1440, storedMeasure).boxes.entries()].sort()
    const before = boxes()
    const siblingsOf = (id: string): CanvasElement[] => {
      const walk = (list: CanvasElement[]): CanvasElement[] | undefined => {
        if (list.some((e) => e.id === id)) return list
        for (const e of list)
          if (e.type === 'group') {
            const hit = walk(e.children)
            if (hit) return hit
          }
      }
      return walk(page().elements)!
    }
    expect(siblingsOf('b')).not.toBe(page().elements)
    for (const [id, dir] of [
      ['b', 'front'],
      ['card', 'back'],
      ['a', 'forward'],
      ['c', 'backward'],
      ['card', 'front'],
    ] as const) {
      const r = await run.call('design_apply', { ops: [{ op: 'reorderElement', ids: [id], dir }] })
      expect(r.ok && !r.value.isError, `${id} ${dir}: ${JSON.stringify(r)}`).toBe(true)
      expect(boxes()).toEqual(before)
    }
    // the card, out of the flow, is now drawn last among its siblings
    expect(siblingsOf('card').at(-1)!.id).toBe('card')
    await run.end()
  })

  it('generated design is schema-valid or rejected with a message', async () => {
    const { begin } = open(design())
    const run = await begin('bad')
    const before = editor.doc
    const result = await run.call('write_design', {
      document: {
        pages: [
          {
            elements: [
              { type: 'text', text: 'x', fontFamily: 'Comic Sans MS' },
              { type: 'shape', shapeId: 'no-such-shape' },
              { type: 'video' },
            ],
          },
        ],
      },
    })
    expect(result.ok && result.value.isError).toBe(true)
    const output = result.ok ? JSON.parse(result.value.output) : {}
    expect(output.errors.join('\n')).toContain('type must be text, shape, image, line or group')
    expect(editor.doc).toBe(before)
    // a device font is a warning, not an error: the design applies
    const fonts = await run.call('write_design', {
      document: {
        pages: [{ elements: [{ type: 'text', text: 'x', fontFamily: 'Comic Sans MS' }] }],
      },
    })
    expect(fonts.ok && fonts.value.isError).toBeFalsy()
    const fontWarnings = fonts.ok ? JSON.parse(fonts.value.output).warnings : []
    expect(fontWarnings.join('\n')).toContain('"Comic Sans MS" is not a GladOffice font')
  })

  it('design_apply refuses ops that leave the design invalid, such as a remote picture or a CSS fill', async () => {
    const doc = design()
    const img = createImage({ src: '' })
    img.id = 'img'
    doc.pages[0]!.elements.push(img)
    // an error the design already had (on its second page) does not block other edits
    const old = createText({ text: 'legacy', color: 'reddish' })
    old.id = 'old'
    doc.pages.push({ ...createPage(), elements: [old] })
    const { begin } = open(doc)
    const run = await begin('evil')
    const before = editor.doc
    for (const op of [
      { op: 'setFill', id: 'title', fill: 'red;background-image:url(https://attacker.example/x)' },
      { op: 'setFill', page: 0, fill: 'url(https://attacker.example/bg.png)' },
      { op: 'updateElement', id: 'img', set: { src: 'https://attacker.example/x.png' } },
    ]) {
      const result = await run.call('design_apply', { ops: [op] })
      expect(result.ok && result.value.isError).toBe(true)
      expect(editor.doc).toBe(before)
    }
    const fine = await run.call('design_apply', {
      ops: [{ op: 'setFill', id: 'box', fill: '#00aa88' }],
    })
    expect(fine.ok && fine.value.mutated).toBe(true)
    // removing the first page renumbers the old error's page: it is still not new
    const removed = await run.call('design_apply', { ops: [{ op: 'removePage', page: 0 }] })
    expect(removed.ok && removed.value.mutated).toBe(true)
    await run.end()
  })

  it('the in-app design apply accepts the same aliases', async () => {
    const slides = deck()
    slides.pages.push(createPage(), createPage())
    const { agent, value, begin } = open(slides)
    const run = await begin('alias')
    const assess = async (input: Record<string, unknown>) =>
      value(await agent.assess!({ runId: 'alias', call: { id: 'a', name: 'design_apply', input } }))
    // the slides word and another casing are confirmed as the removal they stand for
    expect(
      await assess({
        ops: [
          { op: 'deleteSlide', page: 1 },
          { op: 'remove_page', page: 2 },
        ],
      }),
    ).toEqual({ kind: 'delete-slides', count: 2 })
    const removed = await run.call('design_apply', { ops: [{ op: 'deleteSlide', page: 2 }] })
    expect(removed.ok && removed.value.mutated).toBe(true)
    expect(removed.ok && removed.value.output).toContain('"op":"removePage"')
    expect(editor.doc.pages).toHaveLength(2)
    await run.end()
  })

  it('every edit after the user added a page is refused, with the page, then goes through', async () => {
    const slides = deck()
    slides.pages.push(createPage())
    const { agent, begin } = open(slides)
    await begin('pages')
    let turn = 0
    const call = (name: string, input: Record<string, unknown>) =>
      agent.execute({ runId: 'pages', call: { id: `c${++turn}`, name, input, turn } })
    const mine = createText({ text: 'My own slide', width: 400, color: '#111111' })
    for (const [name, input] of [
      ['design_apply', { ops: [{ op: 'deleteSlide', page: 1 }] }],
      ['set_slide_notes', { page: 1, text: 'Wrong slide' }],
      // a rewrite of every page would take the new one away
      ['write_design', { document: {} }],
    ] as const) {
      editor.mapDocument((d) => void d.pages.unshift({ ...createPage(), elements: [mine] }))
      const now = editor.doc
      const refused = await call(name, input)
      expect(refused).toMatchObject({ ok: false, code: 'stale' })
      expect(!refused.ok && refused.message).toContain('My own slide')
      expect(editor.doc).toBe(now)
      expect(
        await call('design_apply', {
          ops: [{ op: 'setFill', page: 0, fill: `#0000a${turn % 10}` }],
        }),
      ).toMatchObject({ ok: true, value: { mutated: true } })
    }
    // the numbers of the document as it was named
    expect(await call('set_slide_notes', { page: 4, text: 'Second' })).toMatchObject({ ok: true })
    expect(editor.doc.pages[4]!.notes).toBe('Second')
  })

  it('a deck built after the first look is no trap: a read opens it, and its rewrite goes through', async () => {
    const { agent, begin } = open(deck())
    await agent.inspect({})
    editor.mapDocument((d) => {
      for (let page = 0; page < 24; page++) {
        const lines = Array.from({ length: 12 }, (_, line) =>
          createText({
            text: `My own line ${page}.${line} with some words`,
            width: 400,
            color: '#111111',
          }),
        )
        d.pages.push({ ...createPage(), elements: lines })
      }
    })
    const run = await begin('rewrite')
    const text = { type: 'text', text: 'New', x: 0, y: 0, width: 200, height: 40 }
    const document = { kind: 'deck', width: 1920, height: 1080, pages: [{ elements: [text] }] }
    expect(await run.call('write_design', { document })).toMatchObject({ ok: true })
  })

  it("a website's generated pages are no edit of the user's", async () => {
    const doc = design()
    doc.kind = 'site'
    doc.pages.push(createPage())
    const { begin } = open(doc)
    const run = await begin('site')
    const on = await run.call('design_apply', {
      ops: [{ op: 'setSiteSettings', standardPages: { article: true, lists: true } }],
    })
    expect(on).toMatchObject({ ok: true, value: { mutated: true } })
    // made after the edit that switched them on
    await vi.waitFor(() => expect(editor.doc.pages.length).toBeGreaterThan(2), { timeout: 20_000 })
    expect(
      await run.call('design_apply', { ops: [{ op: 'setPage', page: 1, role: 'about' }] }),
    ).toMatchObject({ ok: true })
    await run.end()
  })

  it('an edit the editor refuses is never reported as applied', async () => {
    const doc = design()
    doc.kind = 'site'
    doc.site = { standardPages: { article: true } }
    const { begin } = open(doc)
    await vi.waitFor(() => expect(editor.doc.pages.length).toBeGreaterThan(1), { timeout: 20_000 })
    const before = editor.doc
    const run = await begin('refused')
    const generated = { op: 'setPage', page: 1, role: 'about' }
    expect(await run.call('design_apply', { ops: [generated] })).toMatchObject({
      ok: false,
      message: expect.stringContaining('auto-generated'),
    })
    expect(editor.doc).toBe(before)
    // beside a change that lands, the answer says what stayed
    const both = await run.call('design_apply', {
      ops: [generated, { op: 'setPage', page: 0, role: 'home' }],
    })
    expect(both).toMatchObject({
      ok: true,
      value: { mutated: true, output: expect.stringContaining('"generatedPages":') },
    })
    expect(editor.doc.pages[0]!.role).toBe('home')
    expect(editor.doc.pages[1]).toBe(before.pages[1])
    // these pages follow a restyle when they are made again: no part of it failed
    const restyled = await run.call('restyle_design', { font: 'Lora' })
    expect(restyled).toMatchObject({
      ok: true,
      value: { mutated: true, output: expect.stringContaining('when they are made again') },
    })
    await run.end()
  })

  it("a website's only generated page stays: removing it is refused, a restore keeps it", async () => {
    const doc = design()
    doc.kind = 'site'
    doc.site = { standardPages: { lists: true } }
    const { begin } = open(doc)
    await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2), { timeout: 20_000 })
    const blog = editor.doc.pages[1]
    const run = await begin('only')
    const remove = { op: 'removePage', page: 1 }
    expect(await run.call('design_apply', { ops: [remove] })).toMatchObject({
      ok: false,
      message: expect.stringContaining('auto-generated'),
    })
    await run.call('design_check', { snapshot: true })
    expect(await run.call('design_check', { restore: true })).toMatchObject({
      value: { output: expect.stringContaining('"unchanged"') },
    })
    const text = { op: 'setText', id: 'title', text: 'Third' }
    const both = await run.call('design_apply', { ops: [remove, text] })
    expect(both).toMatchObject({ value: { output: expect.stringContaining('"generatedPages":') } })
    const back = await run.call('design_check', { restore: true })
    expect(back).toMatchObject({ ok: true, value: { mutated: true } })
    expect(back.ok && back.value.output).not.toContain('generatedPages')
    expect(byId('title')).toMatchObject({ text: 'Hello {{Name}}' })
    expect(editor.doc.pages[1]).toBe(blog)
    await run.end()
  })

  it('an edit that finds everything as asked says that nothing changed', async () => {
    const { begin } = open(design('site'))
    const run = await begin('same')
    const ops = [{ op: 'setPage', page: 0, role: 'home' }]
    expect(await run.call('design_apply', { ops })).toMatchObject({ value: { mutated: true } })
    const past = editor.past.length
    const again = await run.call('design_apply', { ops })
    expect(again).toMatchObject({ ok: true, value: { summary: 'Nothing changed' } })
    if (!again.ok) return
    expect(again.value.mutated).toBeUndefined()
    expect(JSON.parse(again.value.output)).toMatchObject({ changed: false })
    expect(editor.past).toHaveLength(past)
    await run.end()
  })

  it('marks removing slides or pages and replacing a design with content for the dock to confirm', async () => {
    const slides = deck()
    slides.pages.push(createPage(), createPage())
    const { agent, value, begin } = open(slides)
    const run = await begin('assess')
    const assess = async (name: string, input: Record<string, unknown>) =>
      value(await agent.assess!({ runId: 'assess', call: { id: 'a', name, input } }))
    expect(
      await assess('design_apply', {
        ops: [
          { op: 'removePage', page: 1 },
          { op: 'removePage', page: 2 },
        ],
      }),
    ).toEqual({ kind: 'delete-slides', count: 2 })
    // empty placeholders are no content to replace
    expect(await assess('write_design', { document: {} })).toBeNull()
    // an ordinary edit and notes are not asked about; assessing changed nothing
    expect(
      await assess('design_apply', { ops: [{ op: 'setFill', page: 0, fill: '#00aa88' }] }),
    ).toBeNull()
    expect(await assess('set_slide_notes', { page: 0, text: 'Hi' })).toBeNull()
    expect(editor.doc.pages).toHaveLength(3)
    await run.end()
    const poster = design()
    const other = open(poster)
    const second = await other.begin('assess-2')
    expect(
      other.value(
        await other.agent.assess!({
          runId: 'assess-2',
          call: { id: 'b', name: 'design_apply', input: { ops: [{ op: 'removePage', page: 0 }] } },
        }),
      ),
    ).toEqual({ kind: 'delete-pages', count: 1 })
    expect(
      other.value(
        await other.agent.assess!({
          runId: 'assess-2',
          call: { id: 'c', name: 'write_design', input: { document: {} } },
        }),
      ),
    ).toEqual({ kind: 'replace-document' })
    await second.end()
  })

  // real-model re-test 2026-11-05: "Replace all content" during a build on a blank
  // document, "Delete … (items: 11)" while adding an FAQ, asks about unknown ids
  it("the run's own output and calls that name nothing are not asked about", async () => {
    const doc = design()
    const { agent, value, begin } = open(doc)
    const run = await begin('own')
    const assess = async (name: string, input: Record<string, unknown>) =>
      value(await agent.assess!({ runId: 'own', call: { id: 'a', name, input } }))
    // the user's poster: replacing it is asked about
    expect(await assess('write_design', { document: {} })).toEqual({ kind: 'replace-document' })
    // removing ids that do not exist is refused by the tool, never asked about
    const ghosts = Array.from({ length: 12 }, (_, i) => ({ op: 'removeElement', id: `ghost${i}` }))
    expect(await assess('design_apply', { ops: ghosts })).toBeNull()
    // the run replaces the poster; what it wrote is its own, so writing again is not asked
    const replaced = await run.call('write_design', {
      document: {
        pages: [
          {
            elements: [{ type: 'text', text: 'Fresh start', x: 10, y: 10, width: 400, height: 60 }],
          },
        ],
      },
    })
    expect(replaced.ok && replaced.value.isError).toBeFalsy()
    expect(await assess('write_design', { document: {} })).toBeNull()
    const added = Array.from({ length: 12 }, (_, i) => ({
      op: 'addElement',
      page: 0,
      element: {
        type: 'text',
        id: `n${i}`,
        text: `Line ${i}`,
        x: 10,
        y: 100 + i * 40,
        width: 300,
        height: 30,
      },
    }))
    expect((await run.call('design_apply', { ops: added })).ok).toBe(true)
    const removeOwn = added.map((op) => ({ op: 'removeElement', id: op.element.id }))
    expect(await assess('design_apply', { ops: removeOwn })).toBeNull()
    await run.end()
    // the next run did not make them: now they are the user's
    const next = await begin('later')
    expect(
      value(
        await agent.assess!({
          runId: 'later',
          call: { id: 'b', name: 'design_apply', input: { ops: removeOwn } },
        }),
      ),
    ).toEqual({ kind: 'delete-content', count: 12, unit: 'elements' })
    await next.end()
  })

  it('design ops take plain colours only: a url() fill is rejected by the op schema', () => {
    const doc = design()
    const url = 'url(https://attacker.example/bg.png)'
    for (const op of [
      { op: 'setFill', page: 0, fill: url },
      {
        op: 'setFill',
        id: 'box',
        fill: {
          type: 'linear',
          angle: 0,
          stops: [
            { color: url, offset: 0 },
            { color: '#000', offset: 1 },
          ],
        },
      },
      { op: 'addElement', page: 0, element: { type: 'text', text: 'x', color: url } },
      { op: 'setRichText', id: 'title', paragraphs: [{ runs: [{ text: 'x', color: url }] }] },
    ]) {
      const out = applyDesignOps(doc, [op])
      expect('failure' in out && out.failure.reason, JSON.stringify(op)).toBe('op_rejected')
    }
    expect(
      'failure' in applyDesignOps(doc, [{ op: 'setFill', id: 'box', fill: 'rgba(0, 0, 0, 0.5)' }]),
    ).toBe(false)
  })

  it('design validation rejects invalid edits even when IDs or values contain warning text', async () => {
    for (const id of ['off-page', 'likely overflows', 'is not a GladOffice font']) {
      const doc = design()
      doc.pages[0]!.elements[0]!.id = id
      const { begin } = open(doc)
      const run = await begin(`invalid-${id}`)
      const before = serializeDoc(editor.doc)
      const result = await run.call('design_apply', {
        ops: [{ op: 'updateElement', id, set: { x: 'invalid' } }],
      })
      expect(result.ok && result.value.isError, id).toBe(true)
      // the op schema checks the value before the validator sees it
      expect(result.ok && result.value.output).toMatch(/set\.x: .*expected number/)
      expect(serializeDoc(editor.doc)).toBe(before)
      expect(parseGladOfficeFile(serializeDoc(editor.doc)).pages[0]!.elements[0]!.x).toBeTypeOf(
        'number',
      )
      await run.end()
    }
    const { begin } = open(design())
    const run = await begin('invalid-color')
    const result = await run.call('design_apply', {
      ops: [{ op: 'updateElement', id: 'box', set: { fill: 'off-page' } }],
    })
    expect(result.ok && result.value.isError).toBe(true)
    expect((byId('box') as ShapeElement).fill).toBe('#ff0000')
    await run.end()
  })

  it('design_apply rejects remote picture fills and unsafe optional rendering styles', async () => {
    const doc = design()
    doc.pages[0]!.elements.push(
      { ...createChart(), id: 'chart' },
      { ...createTable({ rows: 1, cols: 1, x: 0, y: 0, width: 200, height: 100 }), id: 'table' },
    )
    const { begin } = open(doc)
    const run = await begin('unsafe-styles')
    const before = serializeDoc(editor.doc)
    const url = 'https://outside.example/track.svg'
    const unsafeColor = `red;background-image:url(${url})`
    const chart = doc.pages[0]!.elements.find((el) => el.type === 'chart')!
    for (const [id, set] of [
      ['box', { fillImage: { src: url, mode: 'stretch' } }],
      ['title', { backgroundColor: unsafeColor }],
      ['title', { strokeColor: unsafeColor }],
      ['box', { fillPattern: { preset: 'pct50', fg: unsafeColor, bg: '#fff' } }],
      ['box', { shadow: { x: 0, y: 0, blur: 5, color: unsafeColor } }],
      ['chart', { chart: { ...chart.chart, background: unsafeColor } }],
      [
        'chart',
        { chart: { ...chart.chart, series: [{ name: 'A', values: [1], color: unsafeColor }] } },
      ],
      [
        'table',
        {
          rows: [
            {
              height: 100,
              cells: [{ text: 'A', borders: { top: { width: 1, color: unsafeColor } } }],
            },
          ],
        },
      ],
      [
        'table',
        {
          rows: [
            {
              height: 100,
              cells: [{ text: 'A', paragraphs: [{ runs: [{ text: 'A', color: unsafeColor }] }] }],
            },
          ],
        },
      ],
    ] as const) {
      const result = await run.call('design_apply', { ops: [{ op: 'updateElement', id, set }] })
      expect(result.ok && result.value.isError, JSON.stringify(set)).toBe(true)
      expect(serializeDoc(editor.doc)).toBe(before)
    }
    await run.end()
  })

  it('design setFill replaces picture and pattern fills in the rendered and saved shape', async () => {
    const doc = design()
    doc.pages[0]!.elements = [
      createShape({
        id: 'picture',
        fillImage: { src: 'data:image/png;base64,AA==', mode: 'stretch' },
      }),
      createShape({
        id: 'pattern',
        fillPattern: { preset: 'pct50', fg: '#000000', bg: '#ffffff' },
      }),
    ]
    const { begin, undo } = open(doc)
    const run = await begin('fill')
    const result = await run.call('design_apply', {
      ops: ['picture', 'pattern'].map((id) => ({ op: 'setFill', id, fill: '#ff2222' })),
    })
    expect(result.ok && result.value.mutated).toBe(true)
    const back = parseGladOfficeFile(serializeDoc(editor.doc))
    const svg = pageToSvg(back, 0)
    expect(svg).not.toContain('<image')
    expect(svg).not.toContain('<pattern')
    expect(svg.match(/fill="#ff2222"/g)).toHaveLength(2)
    await run.end()
    expect(await undo('fill')).toBe('undone')
    expect((byId('picture') as ShapeElement).fillImage).toBeDefined()
    expect((byId('pattern') as ShapeElement).fillPattern).toBeDefined()
  })

  it('design surface restyles and fills content', async () => {
    const { begin, undo } = open(design())
    const run = await begin('style')
    const restyled = await run.call('restyle_design', {
      palette: ['#14213d', '#fca311', '#e5e5e5'],
      mode: 'accents',
      font: 'Lora',
    })
    expect(restyled.ok && restyled.value.mutated).toBe(true)
    expect((byId('box') as ShapeElement).fill).not.toBe('#ff0000')
    expect((byId('title') as TextElement).fontFamily).toBe('Lora')
    const unknownFont = await run.call('restyle_design', { font: 'Nope Sans' })
    expect(unknownFont.ok && unknownFont.value.isError).toBe(true)
    const filled = await run.call('design_apply', {
      ops: [{ op: 'fillFields', values: { name: 'Ada' } }],
    })
    expect(filled.ok && filled.value.mutated).toBe(true)
    expect((byId('title') as TextElement).text).toBe('Hello Ada')
    await run.end()
    expect(await undo('style')).toBe('undone')
    expect((byId('box') as ShapeElement).fill).toBe('#ff0000')
    expect((byId('title') as TextElement).fontFamily).toBe('Inter')
  })

  it('run undo answers not-latest after a later manual edit', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run')
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text' }] })
    await run.end()
    editor.updateElements(['box'], { x: 5 })
    expect(await undo('run')).toBe('not-latest')
    expect((byId('title') as TextElement).text).toBe('AI text')
    // the user undoes their own edit first; then the run undoes
    editor.undo()
    expect(await undo('run')).toBe('undone')
    expect((byId('title') as TextElement).text).toBe('Hello {{Name}}')
  })

  it('run undo answers not-latest once the user undid it and made another edit', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run')
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text' }] })
    await run.end()
    editor.undo()
    editor.updateElements(['box'], { x: 5 })
    expect(await undo('run')).toBe('not-latest')
    expect(byId('box')!.x).toBe(5)
  })

  it('run undo answers not-latest once the user undid it and edited a master', async () => {
    const { begin, undo } = open(deck())
    const run = await begin('run')
    const store0 = editor.doc
    await run.call('set_slide_notes', { page: 0, text: 'AI notes' })
    await run.end()
    editor.undo()
    editor.enterMasterView()
    editor.updateElements([editor.page.elements[0]!.id], { x: 7 })
    editor.closeMasterView()
    const edited = editor.doc
    expect(editor.past.at(-1)).toBe(store0)
    expect(await undo('run')).toBe('not-latest')
    expect(editor.doc).toBe(edited)
  })

  it('a run whose history is gone is forgotten', async () => {
    const { begin, undo } = open(design())
    const run = await begin('old')
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text' }] })
    await run.end()
    // another document: the run's steps are no longer in any history
    editor.loadDoc(design())
    const next = await begin('new')
    await next.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'Later' }] })
    await next.end()
    expect(await undo('old')).toBe('gone')
    expect(await undo('new')).toBe('undone')
  })

  it('run undo still undoes after a display-only change such as a measured text height', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run')
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text' }] })
    // the canvas measures the new text and grows its box, outside the history
    editor.updateElements(['title'], { height: 140 }, { noHistory: true })
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text 2' }] })
    editor.updateElements(['title'], { height: 160 }, { noHistory: true })
    await run.end()
    expect(await undo('run')).toBe('undone')
    expect((byId('title') as TextElement).text).toBe('Hello {{Name}}')
  })

  it('sound_search gives the ids a slide or a clip plays', async () => {
    const run = await open(deck()).begin('sounds')
    const found = await run.call('sound_search', { query: 'applause' })
    expect(found.ok && found.value.output).toMatch(/^applause: Applause, people, /)
    const wrong = await run.call('design_apply', {
      ops: [{ op: 'setTransition', page: 0, effect: 'fade', sound: 'aplause' }],
    })
    expect(wrong.ok && wrong.value.output).toMatch(/did you mean \\?"applause/)
    await run.end()
  })

  it('slides surface adds a slide from a layout and writes notes', async () => {
    const { begin, undo } = open(deck())
    const run = await begin('slides')
    expect(run.context.manifest.tools.map((t) => t.name)).toContain('add_slide')
    expect(run.context.manifest.systemPrompt).toContain('presentation')
    const read = await run.call('design_read', {})
    const summary = read.ok ? JSON.parse(read.value.output) : {}
    expect(summary.slides[0].layout).toBe('title-slide')
    expect(summary.layouts.map((l: { id: string }) => l.id)).toContain('title-content')
    const added = await run.call('add_slide', { layout: 'Title and Content' })
    const output = added.ok ? JSON.parse(added.value.output) : {}
    expect(output.page).toBe(1)
    expect(editor.doc.pages[1]!.layout).toBe('title-content')
    const title = output.placeholders[0]
    const text = await run.call('design_apply', {
      ops: [{ op: 'setText', id: title, text: 'Agenda' }],
    })
    expect(text.ok && text.value.mutated).toBe(true)
    await run.call('set_slide_notes', { page: 1, text: 'Say hello' })
    expect(editor.doc.pages[1]!.notes).toBe('Say hello')
    expect(
      editor.doc.pages[1]!.elements.find((el) => el.id === title)?.type === 'text' &&
        (editor.doc.pages[1]!.elements.find((el) => el.id === title) as TextElement).text,
    ).toBe('Agenda')
    await run.end()
    expect(await undo('slides')).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
  })

  // AI evaluation 2026-11-05 (slides t04): Redo after Undo run did not give the run's deck back
  it('Redo after Undo run restores exactly what the run left', async () => {
    const { begin, undo } = open(deck())
    const run = await begin('closing')
    await run.call('add_slide', { layout: 'Title and Content' })
    const title = editor.doc.pages[1]!.elements.find((el) => el.type === 'text')!.id
    await run.call('design_apply', { ops: [{ op: 'setText', id: title, text: 'Thank you' }] })
    await run.call('design_apply', { ops: [{ op: 'move', id: title, x: 20, y: 30 }] })
    await run.end()
    const after = editor.doc
    const shown = editor.pageIndex
    expect(await undo('closing')).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
    editor.redo()
    expect(editor.doc).toBe(after)
    expect(editor.pageIndex).toBe(shown)
    expect(editor.future).toHaveLength(0)
  })

  it('design surface refuses edits in Slide Master view', async () => {
    const { agent, value } = open(deck())
    editor.enterMasterView()
    const context = value(await agent.inspect({}))
    expect(context.manifest.tools.map((t) => t.name)).toEqual([
      'guide',
      'design_read',
      'design_check',
      'measure_text',
      'render',
      'svg_asset_search',
      'sound_search',
    ])
    expect(context.document).toContain('Slide Master view is open')
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'master', attachmentIds: [] }))
    const refused = await agent.execute({
      runId: 'master',
      call: { id: 'x', name: 'set_slide_notes', input: { page: 0, text: 'x' } },
    })
    expect(refused).toMatchObject({ ok: false, code: 'forbidden' })
    await agent.endRun({ runId: 'master' })
    editor.closeMasterView()
    agent.dispose()
    expect(await agent.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  })
})
