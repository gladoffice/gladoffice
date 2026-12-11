// SPDX-License-Identifier: Apache-2.0
// The template tools of the artboard agent (docs/spec/ai.md, Content first and template
// tools), with a fake library and a mocked decision.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { destructiveDesignCall } from './destructive'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, Template, TemplateMeta } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { takeTemplate } from '../utils/take-template'
import { forgetTemplate } from '../gallery/templateCache'
import { createArtboardAgentSurface, type Decider } from './surface'
import { H, W, posterTemplate, rolesTemplate, siteTemplate, textsOf } from './test-deck'

// a video template's library music is rendered by the editor's own path (template-music.ts)
const music = vi.hoisted(() => ({ added: [] as unknown[] }))
vi.mock('../components/video/template-music', () => ({
  addTemplateMusic: async (clips: unknown[]) => void music.added.push(...clips),
}))

const sunrise = rolesTemplate('sunrise-pitch', 'Sunrise', '#ff7a00')
const forest = rolesTemplate('forest-pitch', 'Forest', '#0b6e4f')
const poster: Template = {
  id: 'garden-poster',
  name: 'Garden poster',
  category: 'poster',
  tags: ['poster', 'garden'],
  width: 1080,
  height: 1350,
  palette: ['#225522'],
  pages: [
    {
      id: 'pp',
      background: '#ffffff',
      elements: [createText({ text: 'Garden party', role: 'title' })],
    },
  ],
}
const jazz = posterTemplate('jazz-poster', 'Jazz poster', '#aa3300')
const bakery = siteTemplate('bakery-site', 'Bakery website', '#7a4b00')
const harbour = siteTemplate('harbour-site', 'Harbour website', '#003366')
const reel: Template = {
  id: 'morning-reel',
  name: 'Morning reel',
  category: 'mobile-video',
  tags: ['video'],
  width: 1080,
  height: 1920,
  palette: ['#000000'],
  pages: [
    {
      id: 'vp',
      background: '#000000',
      elements: [createText({ text: 'Good morning', role: 'title', time: { start: 500 } })],
    },
  ],
  audio: [
    {
      id: 'm',
      track: 'music',
      src: '',
      piece: 'game-jingles-08',
      name: 'Jingle',
      start: 0,
      duration: 4000,
    },
    { id: 's', track: 'sfx', src: 'whoosh', name: 'Whoosh', start: 500, duration: 600 },
  ],
  captions: { cues: [{ id: 'c', start: 0, end: 2000, text: 'Good morning' }] },
}
const all = [sunrise, forest, poster, jazz, bakery, harbour, reel]
const meta = ({ pages, ...m }: Template): TemplateMeta => ({ ...m, pageCount: pages.length })
const library: TemplateLibrary = {
  index: all.map(meta),
  loadCategory: vi.fn(async (category: string) =>
    all.filter((m) => m.category === category).map(meta),
  ),
  load: async (id) => structuredClone(all.find((t) => t.id === id)!) as Template,
}

const fills = (doc: ArtboardDocument) =>
  doc.pages.flatMap((p) => p.elements.flatMap((e) => (e.type === 'shape' ? [e.fill] : [])))

function blankDeck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: W, height: H })
  doc.kind = 'deck'
  return doc
}

function deckWithContent(): ArtboardDocument {
  const doc = blankDeck()
  doc.pages[0]!.elements = [
    createText({ text: 'Quarterly review', role: 'title', x: 100, y: 100, width: 1200 }),
    createText({ text: 'Spring 2026', role: 'subtitle', x: 100, y: 300, width: 1200 }),
  ]
  return doc
}

function open(doc: ArtboardDocument, decide?: Decider) {
  editor.loadDoc(doc)
  const agent = createArtboardAgentSurface({ templates: library, ...(decide ? { decide } : {}) })
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function begin(runId: string, outside = false) {
    const context = value(await agent.inspect({}))
    value(await agent.beginRun({ runId, attachmentIds: [], ...(outside ? { outside } : {}) }))
    let op = 0
    return {
      context,
      call: async (name: string, input: Record<string, unknown>) =>
        value(await agent.execute({ runId, call: { id: `c${++op}`, name, input } })),
      end: async () => value(await agent.endRun({ runId })),
    }
  }
  const undo = async (runId: string) => value(await agent.undoRun({ runId }))
  return { begin, undo }
}

const out = (result: ToolExecution) => JSON.parse(result.output) as Record<string, any>

const slides = [
  { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round' },
  { title: 'Why now', bullets: ['Panels are cheap', 'Installers are idle'] },
  { title: 'Thank you', body: 'hello@sunroof.example' },
]

describe('artboard agent template tools', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  it('the agent searches templates and applies one keeping the content', async () => {
    const decide = vi.fn<Decider>(async () => ({
      template: { type: 'choice', choice: 'forest-pitch' },
    }))
    const { begin, undo } = open(deckWithContent(), decide)
    const run = await begin('search-apply')
    const names = run.context.manifest.tools.map((t) => t.name)
    expect(names).toContain('template_search')
    expect(names).toContain('apply_template')
    expect(names).toContain('write_content')

    vi.mocked(library.loadCategory).mockClear()
    const found = out(await run.call('template_search', { query: 'pitch', kind: 'deck' }))
    expect(
      vi.mocked(library.loadCategory).mock.calls.every(([category]) => category === 'presentation'),
    ).toBe(true)
    expect(found.hits.map((h: { id: string }) => h.id).sort()).toEqual([
      'forest-pitch',
      'sunrise-pitch',
    ])
    expect(found.hits[0].pageRoles).toEqual(['title', 'content', 'stats', 'closing'])
    expect(found.recommended).toBe('forest-pitch')
    expect(decide).toHaveBeenCalledOnce()

    const history = editor.past.length
    const applied = await run.call('apply_template', { id: 'forest-pitch' })
    expect(applied.mutated).toBe(true)
    expect(out(applied)).toMatchObject({ applied: true, keptContent: true, moved: 0 })
    expect(editor.past.length).toBe(history + 1)
    expect(fills(editor.doc)).toContain('#0b6e4f')
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual([
      'Quarterly review',
      'Spring 2026',
    ])
    await run.end()
    expect(await undo('search-apply')).toBe('undone')
    expect(fills(editor.doc)).not.toContain('#0b6e4f')
  })

  it('a run an outside AI began never asks the user’s provider', async () => {
    const decide = vi.fn<Decider>(async () => ({
      template: { type: 'choice', choice: 'forest-pitch' },
    }))
    const { begin } = open(deckWithContent(), decide)
    const run = await begin('outside', true)
    const found = out(await run.call('template_search', { query: 'pitch', kind: 'deck' }))
    // decided locally, as without a provider
    expect(found.hits).toHaveLength(2)
    expect(decide).not.toHaveBeenCalled()
    await run.end()
  })

  // showcase 06 (2026-11-05): a SaaS landing page written into a four-page site template
  it('a landing-page search steers to write_design instead of a multi-page site template', async () => {
    const decide = vi.fn<Decider>(async () => ({
      template: { type: 'choice', choice: 'harbour-site' },
    }))
    const site = createDocument({ name: 'Site', width: 1440, height: 900 })
    site.kind = 'site'
    const { begin } = open(site, decide)
    const run = await begin('landing')
    for (const query of ['bakery landing page', 'one-page website for a bakery', '面包店落地页']) {
      const found = out(await run.call('template_search', { query, kind: 'site' }))
      expect(found.recommended).toBeUndefined()
      expect(found.hint).toMatch(/write_design/)
    }
    expect(decide).not.toHaveBeenCalled()
    // a site search that is not for one page is decided as before, and the decision sees page counts
    const found = out(await run.call('template_search', { query: 'website', kind: 'site' }))
    expect(found.hint).toBeUndefined()
    expect(found.recommended).toBe('harbour-site')
    const question = decide.mock.calls[0]![1].template as { criteria: Record<string, string> }
    expect(Object.values(question.criteria).every((c) => /\d+ pages?/.test(c))).toBe(true)
    await run.end()
  })

  it("apply_template keeping content takes the template's style, not the old design items", async () => {
    // docs/spec/ai.md, apply_template (owner decision, 2026-10-25)
    const doc = deckWithContent()
    doc.design = { items: { colour: 'ocean' }, version: 1 }
    doc.theme = {
      colors: Object.fromEntries(
        [
          'dk1',
          'lt1',
          'dk2',
          'lt2',
          'accent1',
          'accent2',
          'accent3',
          'accent4',
          'accent5',
          'accent6',
          'hlink',
          'folHlink',
        ].map((slot) => [slot, '#123456']),
      ) as never,
      fonts: { major: 'Inter', minor: 'Inter' },
    }
    const { begin, undo } = open(doc)
    const run = await begin('restyle')
    const applied = await run.call('apply_template', { id: 'forest-pitch' })
    expect(out(applied)).toMatchObject({ applied: true, keptContent: true })
    expect(editor.doc.design).toBeUndefined()
    expect(editor.doc.theme).toBeUndefined()
    expect(editor.doc.template).toBe('forest-pitch')
    await run.end()
    expect(await undo('restyle')).toBe('undone')
    expect(editor.doc.design).toEqual({ items: { colour: 'ocean' }, version: 1 })
  })

  it('a deck generated from a topic is content applied to a template', async () => {
    const decide = vi.fn<Decider>(async () => ({
      template: { type: 'choice', choice: 'sunrise-pitch' },
      slide1: { type: 'choice', choice: 'content' },
      slide2: { type: 'choice', choice: 'closing' },
    }))
    const { begin, undo } = open(blankDeck(), decide)
    const run = await begin('write')
    const history = editor.past.length
    const result = await run.call('write_content', { topic: 'solar pitch', pages: slides })
    expect(result.isError).toBeFalsy()
    expect(out(result)).toMatchObject({
      applied: true,
      template: 'sunrise-pitch',
      roles: ['title', 'content', 'closing'],
      moved: 0,
    })
    // one decision call for the template and the slides without a role
    expect(decide).toHaveBeenCalledOnce()
    expect(Object.keys(decide.mock.calls[0]![1]).sort()).toEqual(['slide1', 'slide2', 'template'])
    expect(editor.past.length).toBe(history + 1)
    const doc = editor.doc
    expect(doc.pages.length).toBe(3)
    expect(fills(doc)).toContain('#ff7a00')
    expect(textsOf(doc.pages[0]!).map((t) => t.text)).toEqual([
      'Solar for every roof',
      'Seed round',
    ])
    expect(textsOf(doc.pages[0]!)[0]!.fontFamily).toBe('Fraunces')
    expect(textsOf(doc.pages[1]!).map((t) => t.text)).toEqual([
      'Why now',
      'Panels are cheap\nInstallers are idle',
    ])
    await run.end()
    expect(await undo('write')).toBe('undone')
    expect(editor.doc.pages.length).toBe(1)
  })

  it("write_content without a template uses the open deck's design", async () => {
    const decide = vi.fn<Decider>(async () => null)
    const doc = blankDeck()
    takeTemplate(doc, structuredClone(forest))
    const { begin } = open(doc, decide)
    const run = await begin('own-design')
    const result = await run.call('write_content', {
      pages: [
        { role: 'title', title: 'Forest walks' },
        { role: 'closing', title: 'Bye' },
      ],
    })
    expect(out(result)).toMatchObject({ applied: true, template: null })
    expect(decide).not.toHaveBeenCalled()
    expect(fills(editor.doc)).toContain('#0b6e4f')
    expect(textsOf(editor.doc.pages[1]!).map((t) => t.text)).toEqual(['Bye'])
  })

  it('write_content picks a template by decision and falls back to the rules', async () => {
    // no answer: the first hit of the search for the topic
    const { begin } = open(blankDeck(), async () => null)
    const run = await begin('fallback')
    const search = out(await run.call('template_search', { query: 'forest', kind: 'deck' }))
    expect(search.hits[0].id).toBe('forest-pitch')
    const result = await run.call('write_content', { topic: 'forest', pages: slides })
    expect(out(result)).toMatchObject({
      template: 'forest-pitch',
      roles: ['title', 'content', 'closing'],
    })
    expect(fills(editor.doc)).toContain('#0b6e4f')
    await run.end()
    // a failing decision is the same as none
    const failing = open(blankDeck(), async () => {
      throw new Error('offline')
    })
    const again = await failing.begin('failing')
    const picked = out(await again.call('write_content', { topic: 'forest', pages: slides }))
    expect(picked.template).toBe('forest-pitch')
  })

  it('a slide without a role gets one by decision or by the rules', async () => {
    const decide = vi.fn<Decider>(async () => ({ slide1: { type: 'choice', choice: 'agenda' } }))
    const { begin } = open(blankDeck(), decide)
    const run = await begin('roles')
    const result = out(
      await run.call('write_content', {
        template: 'sunrise-pitch',
        pages: [...slides.slice(0, 2), { title: 'Questions?' }],
      }),
    )
    // slide 1 decided, slide 2 by the rules (the decision left it out)
    expect(result.roles).toEqual(['title', 'agenda', 'closing'])
    const poster = await run.call('write_content', { template: 'garden-poster', pages: slides })
    expect(poster.isError).toBe(true)
  })

  it('apply_template on an empty document lists the sample text it brought in', async () => {
    const { begin } = open(blankDeck())
    const run = await begin('sample')
    const result = out(await run.call('apply_template', { id: 'sunrise-pitch' }))
    expect(result).toMatchObject({ applied: true, keptContent: false })
    expect(result.sampleText.count).toBeGreaterThan(3)
    expect(result.sampleText.texts[0]).toMatchObject({ page: 0, text: 'Sample deck title' })
    expect(typeof result.sampleText.texts[0].id).toBe('string')
    expect(result.next).toMatch(/write_content/)
    expect(result.next).toMatch(/one template/)
  })

  it("the agent's apply_template brings a video template's library music", async () => {
    const video = createDocument({ name: 'Reel', width: 1080, height: 1920 })
    video.kind = 'video'
    const { begin, undo } = open(video)
    const run = await begin('reel')
    music.added.length = 0
    expect(out(await run.call('apply_template', { id: 'morning-reel' }))).toMatchObject({
      applied: true,
      keptContent: false,
    })
    await run.end()
    // the sound effect and the captions at once; the piece goes to the editor's renderer
    expect(editor.doc.audio?.map((c) => c.src)).toEqual(['whoosh'])
    expect(editor.doc.captions?.cues.map((c) => c.text)).toEqual(['Good morning'])
    // the music path loads on use (template-taken.ts): a cold import of several seconds under
    // Vitest, as in template-taken.test.ts
    await vi.waitFor(() => expect(music.added).toHaveLength(1), { timeout: 20_000 })
    expect(music.added[0]).toMatchObject({ piece: 'game-jingles-08', src: '', start: 0 })
    // the template is one undoable step, as before
    await undo('reel')
    expect(editor.doc.audio).toBeUndefined()
  })

  it('apply_template takes a template whole into a video with content', async () => {
    const video = createDocument({ name: 'Reel', width: 1080, height: 1920 })
    video.kind = 'video'
    video.pages[0]!.elements = [createText({ text: 'My own reel' })]
    // replacing the user's video is asked about first
    expect(destructiveDesignCall('apply_template', { id: 'morning-reel' }, video)).toEqual({
      kind: 'replace-document',
    })
    const { begin } = open(video)
    const run = await begin('reel-whole')
    expect(out(await run.call('apply_template', { id: 'morning-reel' }))).toMatchObject({
      applied: true,
      keptContent: false,
    })
    await run.end()
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual(['Good morning'])
  })

  it('a second template on an untouched sample document replaces it', async () => {
    const { begin } = open(blankDeck())
    const run = await begin('second')
    await run.call('apply_template', { id: 'sunrise-pitch' })
    const second = out(await run.call('apply_template', { id: 'forest-pitch' }))
    // the first template's sample text is not the user's content
    expect(second).toMatchObject({ applied: true, keptContent: false })
    expect(second.sampleText.count).toBeGreaterThan(0)
    expect(fills(editor.doc)).toContain('#0b6e4f')
    expect(fills(editor.doc)).not.toContain('#ff7a00')
    // an edit since makes it content again
    const title = textsOf(editor.doc.pages[0]!)[0]!
    await run.call('design_apply', {
      ops: [{ op: 'setText', id: title.id, text: 'Harbor Notes' }],
    })
    const third = out(await run.call('apply_template', { id: 'sunrise-pitch' }))
    expect(third).toMatchObject({ applied: true, keptContent: true })
  })

  it('write_content after apply_template leaves no sample text', async () => {
    const { begin } = open(blankDeck(), async () => null)
    const run = await begin('fill')
    const applied = out(await run.call('apply_template', { id: 'sunrise-pitch' }))
    const samples = new Set(
      sunrise.pages.flatMap((p) => textsOf(p).map((t) => t.text.trim())).filter(Boolean),
    )
    expect(applied.sampleText.count).toBeGreaterThan(0)
    const written = out(await run.call('write_content', { pages: slides }))
    expect(written).toMatchObject({ applied: true })
    expect(written.sampleText).toBeUndefined()
    // the user's own words may equal a sample ('Thank you'); every other sample is gone
    const own = new Set(slides.flatMap((s) => Object.values(s).flat()))
    const left = editor.doc.pages.flatMap((p) =>
      textsOf(p)
        .map((t) => t.text.trim())
        .filter((t) => samples.has(t) && !own.has(t)),
    )
    expect(left).toEqual([])
  })

  it("apply_template keeps content only with a template of the document's kind", async () => {
    const doc = createDocument({ name: 'Flyer', width: 1080, height: 1350 })
    doc.pages[0]!.elements = [createText({ text: 'Bake sale' })]
    const { begin } = open(doc)
    const run = await begin('refuse')
    expect(run.context.manifest.tools.map((t) => t.name)).toContain('write_content')
    const refused = await run.call('apply_template', { id: 'bakery-site' })
    expect(refused.isError).toBe(true)
    expect(out(refused).error).toMatch(/sampleContent/)
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual(['Bake sale'])
    const taken = await run.call('apply_template', { id: 'garden-poster', sampleContent: true })
    expect(out(taken)).toMatchObject({ applied: true, keptContent: false })
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual(['Garden party'])
    const unknown = await run.call('apply_template', { id: 'no-such-template' })
    expect(unknown.isError).toBe(true)
  })

  it("apply_template takes the whole document in, so it comes up with its kind's fit", async () => {
    // a deck at the size of the template it takes: only the replaced content brings the fit
    const { begin } = open(deckWithContent())
    const run = await begin('opened')
    const before = editor.opened
    const taken = out(await run.call('apply_template', { id: 'forest-pitch', sampleContent: true }))
    expect(taken).toMatchObject({ applied: true, keptContent: false })
    expect(editor.opened).toBe(before + 1)
    // an edit makes it the user's content: keeping it in another template's design replaces
    // the whole design too
    const title = textsOf(editor.doc.pages[0]!)[0]!
    await run.call('design_apply', { ops: [{ op: 'setText', id: title.id, text: 'Harbor' }] })
    const kept = out(await run.call('apply_template', { id: 'sunrise-pitch' }))
    expect(kept).toMatchObject({ applied: true, keptContent: true })
    expect(editor.opened).toBe(before + 2)
    // undo and redo count no whole document: at the same size they keep the zoom
    editor.undo()
    editor.redo()
    expect(editor.opened).toBe(before + 2)
  })

  it("apply_template keeps a design's content", async () => {
    const doc = createDocument({ name: 'Flyer', width: 1080, height: 1350 })
    doc.pages[0]!.elements = [
      createText({ text: 'Bake sale', fontSize: 90 }),
      createText({
        text: 'Saturday at the school hall, cakes and bread for the roof fund.',
        y: 500,
      }),
      createText({ role: 'quote', text: 'Best scones in town', y: 900 }),
    ]
    const { begin, undo } = open(doc)
    const run = await begin('keep-design')
    const history = editor.past.length
    const applied = await run.call('apply_template', { id: 'jazz-poster' })
    // one short left-out text makes no page of its own: it is reported
    expect(out(applied)).toMatchObject({
      applied: true,
      keptContent: true,
      added: 0,
      moved: 1,
      unplaced: [{ texts: ['Best scones in town'] }],
    })
    expect(editor.past.length).toBe(history + 1)
    expect(editor.doc.pages).toHaveLength(1)
    expect(editor.doc.pages[0]!.background).toBe('#fdf6e3')
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual([
      'Bake sale',
      'Saturday at the school hall, cakes and bread for the roof fund.',
    ])
    expect(editor.doc.pages[0]!.notes).toBe('Best scones in town')
    await run.end()
    expect(await undo('keep-design')).toBe('undone')
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toContain('Best scones in town')
  })

  it('a website generated from a topic is content applied to a website template', async () => {
    const decide = vi.fn<Decider>(async () => ({
      template: { type: 'choice', choice: 'harbour-site' },
    }))
    const site = {
      ...createDocument({ name: 'Site', width: 1440, height: 900 }),
      kind: 'site' as const,
    }
    const { begin, undo } = open(site, decide)
    const run = await begin('site')
    expect(run.context.manifest.tools.map((t) => t.name)).toContain('write_content')
    const result = await run.call('write_content', {
      topic: 'website',
      pages: [
        { role: 'home', brand: 'Bright', title: 'Bright Bakery', subtitle: 'Bread at dawn' },
        { title: 'Visit us', body: 'Open daily.', contact: 'hello@bright.example' },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(out(result)).toMatchObject({
      applied: true,
      template: 'harbour-site',
      roles: ['home', 'contact'],
      added: 0,
    })
    // the template among websites only, with the page without a role, in one decision
    expect(decide).toHaveBeenCalledOnce()
    const [, questions] = decide.mock.calls[0]!
    expect(Object.keys(questions).sort()).toEqual(['page1', 'template'])
    expect(Object.keys((questions.template as { criteria: object }).criteria).sort()).toEqual([
      'bakery-site',
      'harbour-site',
    ])
    const doc = editor.doc
    expect(doc.kind).toBe('site')
    expect(doc.pages.map((p) => p.role)).toEqual(['home', 'contact'])
    expect(textsOf(doc.pages[1]!).map((t) => t.text)).toEqual([
      'Bright',
      'Visit us',
      'Open daily.',
      'hello@bright.example',
    ])
    await run.end()
    expect(await undo('site')).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
  })

  it('a site page without a role gets one by decision or by the rules', async () => {
    const decide = vi.fn<Decider>(async () => ({ page1: { type: 'choice', choice: 'events' } }))
    const site = {
      ...createDocument({ name: 'Site', width: 1440, height: 900 }),
      kind: 'site' as const,
    }
    const { begin } = open(site, decide)
    const run = await begin('site-roles')
    const result = out(
      await run.call('write_content', {
        template: 'bakery-site',
        pages: [
          { title: 'Bright Bakery' },
          { title: 'Loaves', body: 'Rye and spelt' },
          { title: 'Write to us', contact: 'hello@bright.example' },
        ],
      }),
    )
    expect(result.roles).toEqual(['home', 'events', 'contact'])
    // a presentation template is no website template
    const deck = await run.call('write_content', { template: 'sunrise-pitch', pages: slides })
    expect(deck.isError).toBe(true)
  })

  it('the artboard manifest stays within its byte budget', async () => {
    // a deck with the template tools: the largest artboard catalog (docs/spec/agent-editors.md)
    const { manifest } = (await open(deckWithContent()).begin('budget')).context
    // what the model is sent: the dock keeps the read-tool list (readTools) to itself
    const { readTools: _readTools, ...sent } = manifest
    const bytes = new TextEncoder().encode(JSON.stringify(sent)).byteLength
    // 13,460 UTF-8 bytes with the creation brief and local-edit rules (2026-10-20);
    // 14,186 with measure_text, arrange, renameDocument and the shorter fonts line (2026-10-23);
    // 14,527 with fixPositions (2026-11-01); 14,644 with the sample-text rule (2026-11-05);
    // 15,045 with the real-model review rules: check rounds, placeholders, slide text
    // sizes, left-out content, topic pictures (2026-11-05); 15,218 with one-page sites
    // written by write_design and 6 look rounds once written (2026-11-05, showcase);
    // 17,505 with the shared design rules and the pointer to guide design (2026-11-08,
    // owner: rules always on, the full guide on demand); 33,582 with the full design guide
    // in the prompt (2026-11-08, owner: the guide by default; providers cache the prefix);
    // 37,228 with the style prompts' guide merged into it (2026-11-08); 40,654 with the
    // ideas from open-design's prompts and the edit rule (2026-11-08); 41,894 with the review
    // sheet as the guide's section 11 and the language rule (2026-11-09, owner decisions);
    // 42,493 with real charts in the review sheet, duplicated wording trimmed (2026-11-09);
    // 37,767 with the design bench's P2 guide (2026-11-09, owner decision after r34/r35);
    // 39,290 with setGrain and setSiteSettings, design_apply's repeat of the guide-first rule
    // dropped (the system prompt and the guide tool state it) (2026-11-19); 39,642 with the
    // people-set rule in svg_asset_search (owner, 2026-11-21), then 39,287 with the input
    // fields' repeats of their schemas and of the tool text dropped (2026-11-22); 39,312 with
    // addModel3d offered without the 3D switch (owner approval, 2026-11-25, fly-through.md 3.2);
    // 39,324 with the merged website page roles (events, article, archive; owner, 2026-11-27);
    // 39,336 with the not-found page role (a converted Page not found, website-app.md).
    // 39,759 with the clean-room design guide (2026-11-28), back to 39,264 by dropping prompt and
    // tool wording the tool texts already say (2026-11-29); the budget is unchanged.
    // 40,151 with the comment, picture, paragraph, table-size, form control and layout ops
    // (AI gap items 8, 13, 14; owner decision, 2026-11-30), then 38,993 with design_apply's op
    // enum dropped: its description already names every op by guide topic (2026-12-01). The
    // budget stays 39,336, as before those ops; the masters group and design_read's masters
    // flag (2026-12-02) fit under it. 39,502 with the parity ops (duplicateElement, autoAnimate,
    // setWordArt, addSmartArt, setCamera) and the effects topic (AI parity, 2026-12-07): their
    // names and one topic line, the group summaries shortened first. 39,874 with svg_asset_search's
    // style and category filters (2026-12-08), back to 39,327 by dropping prompt and parameter
    // wording the tool texts already say; the budget is unchanged. 39,557 with the maps group's
    // eleven op names (owner decision, 2026-12-11, map-element.md 5), its summary shortened first.
    expect(bytes, `${bytes} UTF-8 bytes`).toBeLessThanOrEqual(39_557)
  })
})

// real-model showcase 2026-11-05: a thank-you slide kept the template's e-mail link (01),
// fashion photos stayed on a launch deck (03) and one boat photo on every slide (04)
describe('the sample content a template leaves', () => {
  it("write_content and apply_template report the template's contacts and pictures left", async () => {
    const { sampleTextOf } = await import('./surface')
    const { createImage } = await import('../utils/factory')
    const tpl = createDocument({ width: W, height: H })
    tpl.pages[0]!.elements = [
      createText({ text: 'Book at www.atelier.example or +44 20 7946 0000' }),
      Object.assign(createText({ text: 'Write to us' }), {
        link: { url: 'mailto:hi@atelier.example' },
      }),
    ]
    const doc = createDocument({ width: W, height: H })
    const photo = (id: string) =>
      Object.assign(createImage({ src: 'https://tmpl0.gladoffice.com/img/coat.webp' }), {
        id,
        picture: 'coat.webp',
        pictureOrigin: 'coat.webp',
      })
    doc.pages[0]!.elements = [
      Object.assign(createText({ text: 'Join the beta: www.atelier.example' }), { id: 'cta' }),
      Object.assign(createText({ text: 'Thank you' }), {
        id: 'thanks',
        link: { url: 'mailto:hi@atelier.example' },
      }),
      Object.assign(createText({ text: 'Call +1 206 555 0142' }), { id: 'own' }),
      photo('coat'),
    ]
    const left = sampleTextOf(doc, tpl, new Set(['Call +1 206 555 0142']))
    expect(left.templateContacts!.contacts).toEqual([
      { page: 0, id: 'cta', contact: 'www.atelier.example' },
      { page: 0, id: 'thanks', contact: 'hi@atelier.example' },
    ])
    expect(left.templatePictures!.pictures).toEqual([
      { picture: 'coat.webp', ids: ['coat'], pages: [0] },
    ])
  })
})

// docs/spec/agent-editors.md, One template page
describe('one template page', () => {
  const words = (i: number) => textsOf(editor.doc.pages[i]!).map((t) => t.text)

  it('a Stop while one template page loads installs nothing', async () => {
    const { begin } = open(deckWithContent())
    const before = editor.doc
    const run = await begin('one-page-stop')
    // the template arrives only after the user pressed Stop
    forgetTemplate('forest-pitch')
    const load = library.load
    let arrive!: () => void
    library.load = (id) => new Promise((done) => (arrive = () => done(load(id))))
    const applying = run
      .call('apply_template', { id: 'forest-pitch', templatePage: 2 })
      .catch(() => null)
    await vi.waitFor(() => expect(arrive).toBeDefined())
    const ending = run.end()
    arrive()
    await ending
    await applying
    library.load = load
    expect(editor.doc).toBe(before)
  })

  it('apply_template with templatePage adds that page after a page or lays one out, one undo step each', async () => {
    const { begin, undo } = open(deckWithContent())
    const before = editor.doc
    const run = await begin('one-page')
    // page 2 of the template, with its sample content, after slide 0
    const added = out(await run.call('apply_template', { id: 'forest-pitch', templatePage: 2 }))
    expect(added).toMatchObject({ applied: true, added: 'after', page: 1 })
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.doc.pages[0]).toBe(before.pages[0])
    expect(words(1)).toContain('Sample content title')
    // page 1's layout on slide 0, keeping its words
    const laid = out(
      await run.call('apply_template', {
        id: 'forest-pitch',
        templatePage: 1,
        page: 0,
        layout: true,
      }),
    )
    expect(laid).toMatchObject({ applied: true, layout: true, page: 0 })
    expect(words(0)).toEqual(expect.arrayContaining(['Quarterly review', 'Spring 2026']))
    expect(words(0)).not.toContain('Sample deck title')
    // a page the template has not: refused with the range
    const wrong = await run.call('apply_template', { id: 'forest-pitch', templatePage: 9 })
    expect(out(wrong).error).toBe('templatePage: the template has pages 1 to 4')
    await run.end()
    await undo('one-page')
    expect(editor.doc).toBe(before)
  })

  it("a template page from the agent has its pictures inlined, as the editor's Add this page", async () => {
    // a hosted picture on the template's first page (loaded templates are cached by id)
    const { cachedTemplate } = await import('../gallery/templateCache')
    const photo = createImage({ src: '/hosted/photo.webp' })
    const withPhoto = (t: Template) => void t.pages[0]!.elements.push(structuredClone(photo))
    const cached = cachedTemplate('forest-pitch')
    if (cached) withPhoto(cached)
    const load = library.load
    library.load = async (id) => {
      const t = await load(id)
      withPhoto(t)
      return t
    }
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return new Response(new Uint8Array([1, 2, 3]))
    })
    try {
      const { begin } = open(deckWithContent())
      const run = await begin('page-pictures')
      out(await run.call('apply_template', { id: 'forest-pitch', templatePage: 1 }))
      await run.end()
    } finally {
      library.load = load
      if (cached) cached.pages[0]!.elements.pop()
      vi.unstubAllGlobals()
    }
    // only that page's pictures, kept in the document as data (a saved file keeps them)
    expect(fetched).toEqual(['/hosted/photo.webp'])
    const picture = editor.doc.pages[1]!.elements.find((e) => e.type === 'image')
    expect(picture?.type === 'image' ? picture.src : '').toMatch(/^data:/)
  })

  it('a template picture that did not load is named in the answer, never a silent success', async () => {
    const { cachedTemplate } = await import('../gallery/templateCache')
    const photo = createImage({ src: '/hosted/missing.webp' })
    const withPhoto = (t: Template) => void t.pages[0]!.elements.push(structuredClone(photo))
    const cached = cachedTemplate('forest-pitch')
    if (cached) withPhoto(cached)
    const load = library.load
    library.load = async (id) => {
      const t = await load(id)
      withPhoto(t)
      return t
    }
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
    let answer: unknown
    try {
      const { begin } = open(deckWithContent())
      const run = await begin('page-missing')
      answer = await run.call('apply_template', { id: 'forest-pitch', templatePage: 1 })
      await run.end()
    } finally {
      library.load = load
      if (cached) cached.pages[0]!.elements.pop()
      vi.unstubAllGlobals()
    }
    expect(JSON.stringify(answer)).toContain('/hosted/missing.webp')
    expect(JSON.stringify(answer)).toMatch(/missingPictures/)
  })

  it('the agent ends a text edit before it plans, and answers with the page it really made', async () => {
    // slide one's only text box emptied, its caret still in it; slide two has content
    const doc = deckWithContent()
    const box = createText({ text: '' })
    const second = { ...doc.pages[0]!, id: 'second' }
    doc.pages = [{ ...doc.pages[0]!, id: 'first', elements: [box] }, second]
    const { begin } = open(doc)
    editor.setPageIndex(0)
    editor.startTextEdit(box.id)
    const run = await begin('page-caret')
    const answer = out(await run.call('apply_template', { id: 'forest-pitch', templatePage: 1 }))
    await run.end()
    // ending the edit removed the empty box: slide one was empty, so it was replaced
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.doc.pages[1]!.id).toBe('second')
    expect(answer).toMatchObject({ added: 'replaced', page: 0 })
    expect(editor.pageIndex).toBe(0)
  })

  it("a crop left open never swallows the agent's template page undo step", async () => {
    const doc = deckWithContent()
    const photo = createImage({ src: 'data:image/png;base64,iVBORw0KGgo=' })
    doc.pages[0]!.elements.push(photo)
    const { begin } = open(doc)
    editor.startCrop(photo.id)
    const before = editor.doc.pages.length
    const run = await begin('page-crop')
    out(await run.call('apply_template', { id: 'forest-pitch', templatePage: 1 }))
    await run.end()
    expect(editor.croppingId).toBeNull()
    expect(editor.doc.pages).toHaveLength(before + 1)
    editor.undo()
    expect(editor.doc.pages).toHaveLength(before)
  })

  it('an empty slide is replaced by the template page, and one template page never asks first', async () => {
    expect(
      destructiveDesignCall(
        'apply_template',
        { id: 'forest-pitch', templatePage: 1, sampleContent: true },
        deckWithContent(),
      ),
    ).toBeNull()
    const { begin } = open(blankDeck())
    const run = await begin('empty-page')
    const result = out(await run.call('apply_template', { id: 'forest-pitch', templatePage: 1 }))
    expect(result).toMatchObject({ added: 'replaced', page: 0 })
    expect(editor.doc.pages).toHaveLength(1)
    expect(words(0)).toContain('Sample deck title')
    await run.end()
  })
})
