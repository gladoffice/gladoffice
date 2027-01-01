// SPDX-License-Identifier: Apache-2.0
// measure_text, the image library tools and the fonts guide of the artboard agent
// (docs/spec/agent-editors.md, Design and Slides).
import { describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { PictureHit, PictureLibrary, TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, GroupElement, ImageElement } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'
import { dropVideoOps, registerVideoOps } from './video-ops'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const hit = (name: string, subject: string): PictureHit => ({
  name,
  subject,
  styles: ['flat-illustration'],
  aspect: 1.5,
  textSide: 'none',
  thumb: true,
})
const pictures: PictureLibrary = {
  choose: vi.fn(async () => []),
  candidates: vi.fn(async () => [hit('frame.jpg', 'business/desk-office')]),
  url: (name) => (name === 'coins.jpg' ? PNG : 'data:,missing'),
  search: vi.fn(async (query: string) =>
    ['coins.jpg', 'chart.jpg']
      .filter((name) => query.includes('finance') || query === name)
      .map((name) => hit(name, 'business/finance')),
  ),
}
const library: TemplateLibrary = {
  index: [],
  loadCategory: async () => [],
  load: async () => {
    throw new Error('no templates')
  },
  pictures,
}

function design(): ArtboardDocument {
  const doc = createDocument({ name: 'Poster', width: 1080, height: 1350 })
  doc.pages[0]!.elements = [
    Object.assign(createText({ text: 'Hello world', fontFamily: 'Inter', fontSize: 40 }), {
      id: 'title',
    }),
    Object.assign(createImage({ src: '', x: 0, y: 400, width: 600, height: 400 }), {
      id: 'photo',
    }),
  ]
  return doc
}

function open(withPictures = true) {
  editor.loadDoc(design())
  const agent = createArtboardAgentSurface(withPictures ? { templates: library } : {})
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  let n = 0
  const call = async (name: string, input: Record<string, unknown>) =>
    value(await agent.execute({ runId: 'r', call: { id: `c${++n}`, name, input } }))
  return { agent, value, call }
}
const out = (result: ToolExecution) => JSON.parse(result.output) as Record<string, any>

describe('artboard agent helpers for outside harnesses', () => {
  it("measure_text measures a text's lines and height at a width", async () => {
    const { agent, value, call } = open(false)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const one = out(await call('measure_text', { text: 'Quarterly review', fontSize: 40 }))
    expect(one.lines).toBe(1)
    expect(one.height).toBeGreaterThan(40)
    expect(one.width).toBeGreaterThan(100)
    const wrapped = out(
      await call('measure_text', { text: 'Quarterly review', fontSize: 40, width: one.width / 2 }),
    )
    expect(wrapped.lines).toBe(2)
    expect(wrapped.height).toBeGreaterThan(one.height)
    // an element's own style, with the text overridden
    const own = out(await call('measure_text', { id: 'title', text: 'Hi' }))
    expect(own).toMatchObject({ fontFamily: 'Inter', fontSize: 40, lines: 1 })
    const bad = await call('measure_text', { text: 'x', letterSpacing: 2 })
    expect(bad.isError).toBe(true)
    expect(out(bad).error).toMatch(/letterSpacing must be a number from -0.5 to 0.8 \(em\)/)
  })

  it("measure_text's natural width is the text's own advance, not the narrowest box", async () => {
    const { agent, value, call } = open(false)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    // one glyph, one unbreakable word: neither wraps, so line count cannot find their width
    const glyph = out(await call('measure_text', { text: 'A', fontSize: 40 }))
    expect(glyph.width).toBeGreaterThanOrEqual(20)
    const word = out(await call('measure_text', { text: 'Hello', fontSize: 40 }))
    expect(word.width).toBeGreaterThan(glyph.width * 3)
    expect(word.lines).toBe(1)
  })

  it('measure_text counts lines, not paragraph spacing or a larger run', async () => {
    const { agent, value, call } = open(false)
    const title = editor.doc.pages[0]!.elements.find((e) => e.id === 'title')!
    editor.updateElements([title.id], (el) => {
      if (el.type !== 'text') return
      el.paragraphs = [
        { runs: [{ text: 'Hello' }], spaceAfter: 40 },
        { runs: [{ text: 'there' }], spaceBefore: 40 },
      ]
    })
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const spaced = out(await call('measure_text', { id: 'title', width: 300 }))
    expect(spaced.lines).toBe(2)
    expect(spaced.height).toBeGreaterThanOrEqual(130)
    editor.updateElements([title.id], (el) => {
      if (el.type !== 'text') return
      el.paragraphs = [{ runs: [{ text: 'Big', fontSize: 120 }] }]
    })
    // the first answer after a change says so before its own words
    await call('measure_text', { id: 'title', width: 600 })
    expect(out(await call('measure_text', { id: 'title', width: 600 })).lines).toBe(1)
  })

  it('picture_search finds library pictures by subject and for a frame', async () => {
    const { agent, value, call } = open()
    const context = value(await agent.inspect({}))
    const names = context.manifest.tools.map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['picture_search', 'picture_replace']))
    expect(context.manifest.systemPrompt).toMatch(/picture_search/)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const found = out(await call('picture_search', { query: 'finance', id: 'photo' }))
    expect(found.pictures.map((p: PictureHit) => p.name)).toEqual(['coins.jpg', 'chart.jpg'])
    // with the interface language, whose lexicon the search reads first
    expect(pictures.search).toHaveBeenLastCalledWith('finance', {
      n: 8,
      lang: 'en',
      exclude: [],
      slot: { width: 600, height: 400 },
    })
    const framed = out(await call('picture_search', { id: 'photo', limit: 3 }))
    expect(framed.pictures[0].name).toBe('frame.jpg')
    expect((await call('picture_search', {})).isError).toBe(true)
    // without an image library the tools are not offered
    const plain = open(false)
    const tools = value(await plain.agent.inspect({})).manifest.tools.map((t) => t.name)
    expect(tools).not.toContain('picture_search')
  })

  it('picture_search keeps only pictures of the type', async () => {
    const { agent, value, call } = open()
    const context = value(await agent.inspect({}))
    const tool = context.manifest.tools.find((t) => t.name === 'picture_search')!
    const properties = tool.inputSchema.properties as Record<string, { enum?: string[] }>
    // the Type filter's choices, not the fine mediums
    expect(properties.type!.enum).toEqual([
      'photo',
      '3d',
      'illustration',
      'painted',
      'drawn',
      'print',
      'vector',
      'collage',
      'texture',
    ])
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    await call('picture_search', { query: 'finance', type: 'painted' })
    expect(pictures.search).toHaveBeenLastCalledWith('finance', {
      n: 8,
      lang: 'en',
      exclude: [],
      type: 'painted',
    })
    // an unknown type (a fine medium too), and a type without a query, are refused
    expect((await call('picture_search', { query: 'finance', type: 'watercolour' })).isError).toBe(
      true,
    )
    expect((await call('picture_search', { id: 'photo', type: 'photo' })).isError).toBe(true)
  })

  it('picture_replace puts a library picture into a frame', async () => {
    const { agent, value, call } = open()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const done = out(await call('picture_replace', { id: 'photo', name: 'coins.jpg' }))
    expect(done).toMatchObject({ applied: true, picture: 'coins.jpg' })
    const photo = editor.doc.pages[0]!.elements.find((e) => e.id === 'photo') as ImageElement
    expect(photo.src).toMatch(/^data:image\/png;base64,/)
    expect(photo).toMatchObject({ picture: 'coins.jpg', naturalAspect: 1.5, cropScale: 1 })
    expect(photo.custom).toContain('picture')
    // its text in the document's language (document-accessibility.md, Part G)
    expect(pictures.search).toHaveBeenLastCalledWith('coins.jpg', { n: 1, lang: 'en' })
    vi.mocked(pictures.search!).mockResolvedValueOnce([
      { ...hit('coins.jpg', 'business/finance'), alt: 'Coins in a jar' },
    ])
    await call('picture_replace', { id: 'photo', name: 'coins.jpg' })
    const described = editor.doc.pages[0]!.elements.find((e) => e.id === 'photo')
    expect(described).toMatchObject({ alt: 'Coins in a jar', custom: ['picture'] })
    const unknown = await call('picture_replace', { id: 'photo', name: 'nope.jpg' })
    expect(unknown.isError).toBe(true)
    expect((await call('picture_replace', { id: 'title', name: 'coins.jpg' })).isError).toBe(true)
  })

  it('picture_replace stopped while the picture loads changes nothing', async () => {
    const { agent, value } = open()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    const real = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      await held
      return real(url, init)
    })
    try {
      const before = editor.doc
      const pending = agent.execute({
        runId: 'r',
        call: { id: 'c1', name: 'picture_replace', input: { id: 'photo', name: 'coins.jpg' } },
      })
      await new Promise((r) => setTimeout(r, 0))
      const ended = agent.endRun({ runId: 'r' })
      release()
      const result = value(await pending)
      await ended
      expect(result.isError).toBe(true)
      expect(result.summary).toBe('Stopped')
      expect(result.output).toBe(
        JSON.stringify({ applied: false, error: 'the run was stopped: nothing changed' }),
      )
      expect(editor.doc).toBe(before)
    } finally {
      spy.mockRestore()
    }
  })

  it("the context names the document's fonts and guide fonts lists the families", async () => {
    const { agent, value, call } = open(false)
    const context = value(await agent.inspect({}))
    expect(context.document).toMatch(
      /Fonts in use: Inter \(other self-hosted families: guide fonts\)/,
    )
    expect(context.document).not.toMatch(/most used first/)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const guide = await call('guide', { topic: 'fonts' })
    expect(guide.output).toMatch(/^Chinese: .*Noto Sans SC/m)
    expect(guide.output).toMatch(/^Latin, sans: .*Inter/m)
  })
})

// docs/spec/agent-editors.md, design_read: a long multi-page site read whole fails
describe('design_read on a design too large to read at once', () => {
  it('gives the page in view in full and an index of the others', async () => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 1024 })
    doc.kind = 'site'
    const long = 'A sentence of website copy that fills the page. '.repeat(12)
    doc.pages = Array.from({ length: 6 }, (_, p) => ({
      ...structuredClone(doc.pages[0]!),
      id: `page-${p}`,
      name: `Page ${p}`,
      elements: Array.from({ length: 40 }, (_, i) =>
        Object.assign(createText({ text: long, fontFamily: 'Inter', fontSize: 18 }), {
          id: `t${p}-${i}`,
        }),
      ),
    }))
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_read', input: {} } }),
    )
    expect(result.isError).toBeFalsy()
    const read = out(result)
    expect(read.pages).toHaveLength(1)
    expect(read.pages[0].index).toBe(0)
    expect(read.pageIndex).toHaveLength(6)
    expect(read.pageIndex[5]).toMatchObject({ index: 5, name: 'Page 5', elements: 40 })
    expect(read.note).toMatch(/design_read \{ ?page/)
    expect(read.used).toBeUndefined()
    // a long deck is where what its pages use matters most (What the pages use)
    editor.loadDoc({ ...doc, kind: 'deck' })
    await agent.inspect({})
    const deck = out(
      value(await agent.execute({ runId: 'r', call: { id: 'd', name: 'design_read', input: {} } })),
    )
    expect(deck.pageIndex).toHaveLength(6)
    expect(deck.used.pages).toHaveLength(6)
    const texts = async (input: object) =>
      out(
        value(
          await agent.execute({
            runId: 'r',
            call: { id: 'c', name: 'design_read', input: { texts: true, ...input } },
          }),
        ),
      )
    expect((await texts({})).error).toMatch(/pass page \(0-5\)/)
    const page = await texts({ page: 5 })
    expect(page.texts).toHaveLength(40)
    expect(page.texts[0]).toMatchObject({ id: 'page-5/t5-0/0', page: 5 })
  })
})

// real-model showcase 2026-11-05: every template picture was a design_check error, so the
// model deleted them (05) or kept off-topic ones and the same photo on every slide (03, 04)
describe('design_check and the pictures a template brought', () => {
  it("design_check accepts the template's pictures and lists those still in place", async () => {
    const doc = design()
    const picture = (id: string, y: number) =>
      Object.assign(
        createImage({
          src: 'https://tmpl0.gladoffice.com/img/boat.webp',
          x: 0,
          y,
          width: 300,
          height: 200,
        }),
        { id, picture: 'boat.webp', pictureOrigin: 'boat.webp' },
      )
    doc.pages[0]!.elements.push(picture('boat1', 900))
    doc.pages.push({
      ...structuredClone(doc.pages[0]!),
      id: 'p2',
      elements: [picture('boat2', 100)],
    })
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const check = out(
      value(
        await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_check', input: {} } }),
      ),
    )
    expect(check.errors.filter((e: string) => /image src/.test(e))).toEqual([])
    expect(check.templatePictures).toMatchObject({
      pictures: [{ picture: 'boat.webp', ids: ['boat1', 'boat2'], pages: [0, 1] }],
    })
    expect(check.templatePictures.hint).toMatch(/picture_replace/)
  })
})

// slides t05 (2026-11-05): "make this deck look more modern" put new cards over the text
describe('design_apply and text it hides', () => {
  it('design_apply names the texts a new element hides', async () => {
    editor.loadDoc(design())
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const title = editor.doc.pages[0]!.elements.find((e) => e.id === 'title')!
    const card = {
      type: 'shape',
      id: 'card',
      x: title.x - 20,
      y: title.y - 20,
      width: title.width + 40,
      height: title.height + 40,
      fill: '#ffffff',
    }
    const result = out(
      value(
        await agent.execute({
          runId: 'r',
          call: {
            id: 'c',
            name: 'design_apply',
            input: { ops: [{ op: 'addElement', page: 0, element: card }] },
          },
        }),
      ),
    )
    expect(result.hidden).toEqual([{ page: 0, id: 'title', under: 'card' }])
    expect(result.hiddenHint).toMatch(/reorderElement/)
  })
})

// showcase 07 (2026-11-05): a site built element by element on a blank page ran off its
// 1024 px and the model tried to resize the page as an element
describe('a website page and what is placed below it', () => {
  it("design_apply grows a website's page to hold what it places below its end", async () => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 1024 })
    doc.kind = 'site'
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const element = {
      type: 'shape',
      id: 'band',
      x: 0,
      y: 1800,
      width: 1440,
      height: 600,
      fill: '#eeeeee',
    }
    value(
      await agent.execute({
        runId: 'r',
        call: {
          id: 'c',
          name: 'design_apply',
          input: { ops: [{ op: 'addElement', page: 0, element }] },
        },
      }),
    )
    expect(editor.doc.pages[0]!.height).toBe(2400)
  })
})

// t06 (2026-11-05): "add an FAQ at the bottom" stacked a navy band, a rule and six texts
// as separate layout blocks after the footer of an auto-layout website page
describe('new elements on a page laid out automatically', () => {
  const section = (id: string, y: number, height: number, footer = false): GroupElement => ({
    id,
    type: 'group',
    role: 'section',
    ...(footer ? { section: 'footer' } : {}),
    x: 0,
    y,
    width: 1440,
    height,
    rotation: 0,
    opacity: 1,
    autoLayout: {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    },
    layout: { width: 'fill', height: 'hug', minHeight: height },
    children: [
      Object.assign(createText({ text: `${id} text`, x: 40, y: 20, width: 600 }), {
        id: `${id}-text`,
      }),
    ],
  })
  async function site(ops: unknown[]) {
    const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
    doc.kind = 'site'
    doc.pages[0]!.height = 1400
    doc.pages[0]!.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    doc.pages[0]!.elements = [
      section('hero', 0, 600),
      section('body', 600, 500),
      section('footer', 1100, 300, true),
    ]
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    return JSON.parse(result.output) as Record<string, unknown>
  }

  it("design_apply adds a page's new elements as one section in reading order, before the footer", async () => {
    const out = await site([
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'shape',
          id: 'faqBand',
          x: 0,
          y: 1400,
          width: 1440,
          height: 400,
          fill: '#233B4B',
        },
      },
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'faqTitle',
          x: 70,
          y: 1430,
          width: 600,
          text: 'Quick answers',
        },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'text', id: 'faqQ1', x: 70, y: 1520, width: 600, text: 'Is it free?' },
      },
    ])
    const elements = editor.doc.pages[0]!.elements
    expect(elements.map((el) => el.id).slice(0, 2)).toEqual(['hero', 'body'])
    expect(elements.at(-1)!.id).toBe('footer')
    expect(elements).toHaveLength(4)
    const added = elements[2] as GroupElement
    expect(added.type).toBe('group')
    expect(added.role).toBe('section')
    expect(added.children.map((el) => [el.id, el.y])).toEqual([
      ['faqBand', 0],
      ['faqTitle', 30],
      ['faqQ1', 120],
    ])
    expect(out.sectioned).toEqual([
      { page: 0, section: added.id, ids: ['faqBand', 'faqTitle', 'faqQ1'], before: 'footer' },
    ])
  })

  it('an element placed inside a section joins it, out of its layout', async () => {
    await site([
      {
        op: 'addElement',
        page: 0,
        element: { type: 'text', id: 'note', x: 900, y: 650, width: 300, text: 'Free entry' },
      },
    ])
    const body = editor.doc.pages[0]!.elements.find((el) => el.id === 'body') as GroupElement
    expect(editor.doc.pages[0]!.elements).toHaveLength(3)
    const note = body.children.find((el) => el.id === 'note')!
    expect([note.x, note.y, note.layout?.absolute]).toEqual([900, 50, true])
  })
})

it('design_apply keeps a music trim made after a longer scene in the same batch', async () => {
  const doc: ArtboardDocument = { ...createDocument({ name: 'V', width: 1920, height: 1080 }) }
  doc.kind = 'video'
  doc.pages[0]!.advanceAfter = 5000
  doc.audio = [
    { id: 'm', track: 'music', src: '', name: 'T', start: 0, duration: 5000, loop: true },
  ]
  editor.loadDoc(doc)
  const agent = createArtboardAgentSurface({})
  await agent.inspect({})
  await agent.beginRun({ runId: 'v', attachmentIds: [] })
  const ops = [
    { op: 'setSceneLength', page: 0, length: 8000 },
    { op: 'setAudioClip', id: 'm', duration: 2000 },
  ]
  registerVideoOps()
  const reply = await agent
    .execute({ runId: 'v', call: { id: 'c', name: 'design_apply', input: { ops } } })
    .finally(dropVideoOps)
  expect(reply.ok && JSON.parse(reply.value.output)).toMatchObject({ applied: true })
  expect(editor.doc.audio![0]!.duration).toBe(2000)
})
