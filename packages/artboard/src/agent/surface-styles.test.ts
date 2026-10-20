// SPDX-License-Identifier: Apache-2.0
// Design items and the AI (docs/spec/agent-editors.md): restyle_design with items,
// write_content on a document with design items, and design_read, with stand-ins for
// stylepick's engine and picker data.
import { afterEach, describe, expect, it } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import { fakeDesignService, fontWidthMeasurer } from '../restyle/test-engine'
import { testPickerService } from '../stylepicker/test-picker'
import type { ArtboardDocument, Template, TemplateMeta, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'
import { H, W, rolesTemplate } from './test-deck'

const sunrise = rolesTemplate('sunrise-pitch', 'Sunrise', '#ff7a00')
const meta = ({ pages, ...m }: Template): TemplateMeta => ({ ...m, pageCount: pages.length })
const library: TemplateLibrary = {
  index: [meta(sunrise)],
  loadCategory: async () => [meta(sunrise)],
  load: async () => structuredClone(sunrise),
}

const quiet = { loadFonts: async () => {}, measurer: async () => fontWidthMeasurer }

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

function open(doc: ArtboardDocument, { design = true } = {}) {
  editor.loadDoc(doc)
  if (design) {
    editor.setDesignService(fakeDesignService(), quiet)
    editor.setStylePicker(testPickerService())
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

describe('design items and the AI', () => {
  afterEach(() => {
    editor.setDesignService(null)
    editor.setStylePicker(null)
  })

  it('restyle_design with items changes them in one undo step', async () => {
    const { begin, undo } = open(deck())
    const before = editor.doc
    const run = await begin('items')
    const steps = editor.past.length
    const changed = out(await run.call('restyle_design', { items: { fonts: 'wide' } }))
    expect(changed).toMatchObject({ applied: true, items: { fonts: 'wide' } })
    expect(editor.past.length).toBe(steps + 1)
    expect(editor.doc.design?.items).toEqual({ fonts: 'wide' })
    expect(texts()[0]!.fontFamily).toBe('Wide Sans')
    // a second item keeps the first
    await run.call('restyle_design', { items: { colour: 'red' }, mode: 'accents' })
    expect(editor.doc.design?.items).toEqual({ fonts: 'wide', colour: 'red' })
    await run.end()
    expect(await undo('items')).toBe('undone')
    expect(editor.doc).toBe(before)
  })

  it('an unknown item is rejected with the list of items', async () => {
    const run = await open(deck()).begin('bad-item')
    const bad = await run.call('restyle_design', { items: { texture: 'linen' } })
    expect(bad.isError).toBe(true)
    expect(out(bad).error).toMatch(/not a design item \(colour, fonts, lines/)
    // the old style field is no input any more
    expect((await run.call('restyle_design', { style: 'woodcut' })).isError).toBe(true)
  })

  it("an unknown option is rejected with the item's options", async () => {
    const run = await open(deck()).begin('bad-option')
    const before = editor.doc
    const bad = await run.call('restyle_design', { items: { fonts: 'no-such-pairing' } })
    expect(bad.isError).toBe(true)
    const answer = out(bad)
    expect(answer.error).toBe('unknown fonts option no-such-pairing')
    expect(answer.options.fonts[0]).toEqual({ id: 'fonts-a', name: 'fonts A' })
    expect(editor.doc).toBe(before)
  })

  it('restyle_design with items is rejected without a design service', async () => {
    const run = await open(deck(), { design: false }).begin('none')
    const before = editor.doc
    const reply = await run.call('restyle_design', { items: { fonts: 'wide' } })
    expect(reply.isError).toBe(true)
    expect(reply.output).toContain('not available')
    expect(editor.doc).toBe(before)
  })

  it('the system prompt carries no style brief', async () => {
    const { context } = await open(deck()).begin('prompt')
    expect(context.manifest.systemPrompt).not.toMatch(/visual style is|search_styles/)
    expect(context.manifest.tools.map((t) => t.name)).not.toContain('search_styles')
  })

  it('design_read shows the recorded design items', async () => {
    const doc = deck()
    doc.design = { items: { colour: 'red' }, version: 1 }
    const read = out(await (await open(doc).begin('read')).call('design_read', {}))
    expect(read.design).toEqual({ colour: 'red' })
  })

  it("write_content keeps the document's design items in one undo step", async () => {
    const doc = deck()
    doc.design = { items: { fonts: 'narrow' }, version: 1 }
    const { begin, undo } = open(doc)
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
    expect(written.design).toEqual({ fonts: 'narrow' })
    // the template's fonts gave way to the recorded pairing
    expect(texts().length).toBeGreaterThan(0)
    for (const text of texts()) expect(text.fontFamily).toBe('Narrow Sans')
    await run.end()
    expect(editor.past.length).toBe(steps + 1)
    expect(await undo('content')).toBe('undone')
    expect(editor.doc).toBe(before)
  })

  it('design_read shows page and element roles', async () => {
    const run = await open(deck(), { design: false }).begin('roles')
    const read = out(await run.call('design_read', {}))
    expect(read.pages[0].role).toBe('title')
    expect(read.pages[0].elements.map((e: { role?: string }) => e.role)).toEqual([
      'title',
      'subtitle',
    ])
  })
})
