// SPDX-License-Identifier: Apache-2.0
// Visual styles and the AI (docs/spec/agent-editors.md): the style brief in the system
// prompt, search_styles, write_content on a styled document and roles in design_read,
// with stand-ins for stylepick's engine and picker data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import { testPickerService, testStyleService } from '../stylepicker/test-picker'
import type { ArtboardDocument, Template, TemplateMeta, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'
import { BRIEF_CHARS } from './style-brief'
import { H, W, rolesTemplate } from './test-deck'

const sunrise = rolesTemplate('sunrise-pitch', 'Sunrise', '#ff7a00')
const meta = ({ pages, ...m }: Template): TemplateMeta => ({ ...m, pageCount: pages.length })
const library: TemplateLibrary = {
  index: [meta(sunrise)],
  loadCategory: async () => [meta(sunrise)],
  load: async () => structuredClone(sunrise),
}

const quiet = { loadFonts: async () => {}, measurer: async () => undefined }

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: W, height: H })
  doc.kind = 'deck'
  doc.pages[0]!.role = 'title'
  doc.pages[0]!.elements = [
    createText({ id: 't1', text: 'Quarterly review', role: 'title', width: 1200 }),
    createText({ id: 't2', text: 'Spring 2026', role: 'subtitle', y: 300, width: 1200 }),
  ]
  return doc
}

const brief = vi.fn(
  async (style: { id: string }, lang: string) => `Brief of ${style.id} in ${lang}.`,
)

function open(doc: ArtboardDocument, { styles = true } = {}) {
  editor.loadDoc(doc)
  if (styles) {
    editor.setStyleService(testStyleService(), quiet)
    editor.setStylePicker(testPickerService({ brief }))
  }
  const agent = createArtboardAgentSurface({ templates: library })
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
const texts = () =>
  editor.doc.pages.flatMap((p) => p.elements).filter((e): e is TextElement => e.type === 'text')

/** the document in a style, as the Style panel leaves it */
async function styledDeck(id = 'woodcut') {
  const doc = deck()
  const service = testStyleService()
  return (await service.apply(doc, await service.resolve(id))).doc
}

describe('visual styles and the AI', () => {
  // a function returned from a hook would run as its cleanup
  beforeEach(() => {
    brief.mockClear()
  })
  afterEach(() => {
    editor.setStyleService(null)
    editor.setStylePicker(null)
  })

  it("a styled document's system prompt carries its brief; an unstyled one none", async () => {
    const plain = (await open(deck()).begin('plain')).context.manifest.systemPrompt
    expect(plain).not.toMatch(/visual style is/)
    expect(brief).not.toHaveBeenCalled()
    const styled = (await open(await styledDeck()).begin('styled')).context.manifest.systemPrompt
    expect(styled).toContain('The document\'s visual style is "woodcut"')
    expect(styled).toContain('Brief of woodcut in en.')
    expect(brief).toHaveBeenCalledWith(expect.objectContaining({ id: 'woodcut' }), 'en')
    // the style tools are announced with the style service
    expect(styled).toMatch(/search_styles/)
  })

  it('a brief that fails to load leaves the system prompt as it was', async () => {
    const doc = await styledDeck()
    const without = (await open(doc).begin('a')).context.manifest.systemPrompt
    brief.mockRejectedValueOnce(new Error('offline'))
    const failed = (await open(doc).begin('b')).context.manifest.systemPrompt
    expect(failed).toBe(without.split("\nThe document's visual style")[0])
  })

  it('search_styles is offered only with a style service and picker data', async () => {
    const names = (await open(deck()).begin('on')).context.manifest.tools.map((t) => t.name)
    expect(names).toContain('search_styles')
    editor.setStyleService(null)
    editor.setStylePicker(null)
    const off = await open(deck(), { styles: false }).begin('off')
    expect(off.context.manifest.tools.map((t) => t.name)).not.toContain('search_styles')
    expect(off.context.manifest.systemPrompt).not.toMatch(/search_styles/)
    await expect(off.call('search_styles', { query: 'woodcut' })).rejects.toThrow(/unsupported/)
  })

  it('search_styles finds a style by a Chinese query, also from an English interface', async () => {
    const run = await open(deck()).begin('search')
    // the interface is English: the query's script points to Chinese
    const found = out(await run.call('search_styles', { query: '木刻' }))
    expect(found.styles[0]).toEqual({
      id: 'woodcut',
      name: 'Woodcut',
      category: expect.any(String),
    })
    expect(found.recommended).toBeUndefined()
    const english = out(await run.call('search_styles', { query: 'ink' }))
    expect(english.styles.map((s: { id: string }) => s.id)).toContain('ink-wash')
    const none = out(await run.call('search_styles', { query: 'zzzzqqq' }))
    expect(none.styles).toEqual([])
    expect(none.hint).toMatch(/no query/)
    expect((await run.call('search_styles', { limit: 50 })).isError).toBe(true)
  })

  it('search_styles without a query recommends styles for the document', async () => {
    const run = await open(await styledDeck('ink-wash')).begin('recommend')
    const found = out(await run.call('search_styles', { limit: 3 }))
    expect(found.recommended).toBe(true)
    expect(found.current).toBe('ink-wash')
    expect(found.styles).toHaveLength(3)
    // nearest the current style first (the picker's recommend)
    expect(found.styles[0].id).toBe('ink-wash')
    // the id goes to restyle_design
    const applied = out(await run.call('restyle_design', { style: found.styles[1].id }))
    expect(applied.style).toBe(found.styles[1].id)
  })

  it("write_content keeps the document's style in one undo step", async () => {
    const { begin, undo } = open(await styledDeck())
    const before = editor.doc
    const steps = editor.past.length
    const run = await begin('content')
    const written = out(
      await run.call('write_content', {
        template: 'sunrise-pitch',
        pages: [
          { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round' },
          { title: 'Why now', bullets: ['Panels are cheap'] },
        ],
      }),
    )
    expect(written.applied).toBe(true)
    expect(written.style).toBe('woodcut')
    expect(editor.doc.style?.id).toBe('woodcut')
    // the template's fonts gave way to the style's
    expect(texts().length).toBeGreaterThan(0)
    for (const text of texts()) expect(text.fontFamily).toMatch(/^woodcut /)
    await run.end()
    expect(editor.past.length).toBe(steps + 1)
    expect(await undo('content')).toBe('undone')
    expect(editor.doc).toBe(before)
  })

  it('the artboard manifest with visual styles stays within its byte budget', async () => {
    // a styled deck with the template and style tools and a brief at its longest
    brief.mockResolvedValueOnce('x'.repeat(BRIEF_CHARS))
    const { manifest } = (await open(await styledDeck()).begin('budget')).context
    const bytes = JSON.stringify(manifest).length
    // 14.9 KB, 2026-10-20: the unstyled budget's 13,500 plus the brief and the style tool
    expect(bytes).toBeLessThanOrEqual(15_500)
  })

  it('design_read shows page and element roles', async () => {
    const run = await open(deck(), { styles: false }).begin('read')
    const read = out(await run.call('design_read', {}))
    expect(read.pages[0].role).toBe('title')
    expect(read.pages[0].elements.map((e: { role?: string }) => e.role)).toEqual([
      'title',
      'subtitle',
    ])
  })
})
