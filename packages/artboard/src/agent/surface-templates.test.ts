// SPDX-License-Identifier: Apache-2.0
// The template tools of the artboard agent (docs/spec/ai.md, Content first and template
// tools), with a fake library and a mocked decision.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, Template, TemplateMeta } from '../types'
import { createDocument, createText } from '../utils/factory'
import { takeTemplate } from '../utils/take-template'
import { createArtboardAgentSurface, type Decider } from './surface'
import { H, W, rolesTemplate, textsOf } from './test-deck'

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
const meta = ({ pages, ...m }: Template): TemplateMeta => ({ ...m, pageCount: pages.length })
const library: TemplateLibrary = {
  index: [sunrise, forest, poster].map(meta),
  load: async (id) =>
    structuredClone([sunrise, forest, poster].find((t) => t.id === id)!) as Template,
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
  async function begin(runId: string) {
    const context = value(await agent.inspect({}))
    value(await agent.beginRun({ runId, attachmentIds: [] }))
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

    const found = out(await run.call('template_search', { query: 'pitch', kind: 'deck' }))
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

  it('apply_template refuses to keep content outside a presentation', async () => {
    const doc = createDocument({ name: 'Flyer', width: 1080, height: 1350 })
    doc.pages[0]!.elements = [createText({ text: 'Bake sale' })]
    const { begin } = open(doc)
    const run = await begin('refuse')
    expect(run.context.manifest.tools.map((t) => t.name)).not.toContain('write_content')
    const refused = await run.call('apply_template', { id: 'garden-poster' })
    expect(refused.isError).toBe(true)
    expect(out(refused).error).toMatch(/sampleContent/)
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual(['Bake sale'])
    const taken = await run.call('apply_template', { id: 'garden-poster', sampleContent: true })
    expect(out(taken)).toMatchObject({ applied: true, keptContent: false })
    expect(textsOf(editor.doc.pages[0]!).map((t) => t.text)).toEqual(['Garden party'])
    const unknown = await run.call('apply_template', { id: 'no-such-template' })
    expect(unknown.isError).toBe(true)
  })
})
