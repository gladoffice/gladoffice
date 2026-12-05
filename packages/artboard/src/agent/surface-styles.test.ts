// SPDX-License-Identifier: Apache-2.0
// Design items and the AI (docs/spec/agent-editors.md): restyle_design with items,
// write_content on a document with design items, and design_read, with stand-ins for
// stylepick's engine and picker data.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import type { TemplateLibrary } from '../components/config'
import { locale } from '../i18n'
import { artboardTools } from './tools'
import { editor } from '../store/editorStore.svelte'
import { fakeDesignService, fontWidthMeasurer } from '../restyle/test-engine'
import { testPickerService } from '../stylepicker/test-picker'
import type { ArtboardDocument, Template, TemplateMeta, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { describeDesign } from './design-ops'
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
    locale.current = 'en'
  })

  it('style_prompt reads a localized AI prompt without changing the document', async () => {
    const session = open(deck())
    const prompt = vi.fn(async () => '# Woodcut\n\n## Palette\nInk on paper\n')
    editor.setStylePicker(testPickerService({ prompt }))
    const before = editor.doc
    const steps = editor.past.length
    const run = await session.begin('style-prompt')
    expect(run.context.manifest.tools.map((t) => t.name)).toContain('style_prompt')
    expect(artboardTools().styles[0]!.effect).toBe('read')
    locale.current = 'fr'
    const answer = await run.call('style_prompt', { style: 'woodcut', kind: 'poster' })
    expect(answer.output).toBe('# Woodcut\n\n## Palette\nInk on paper\n')
    expect(answer.isError).not.toBe(true)
    expect(answer.mutated).not.toBe(true)
    expect(prompt).toHaveBeenCalledWith('woodcut', { lang: 'fr', purpose: 'ai', kind: 'poster' })
    locale.current = 'de'
    await run.call('style_prompt', { style: 'woodcut' })
    expect(prompt).toHaveBeenLastCalledWith('woodcut', { lang: 'de', purpose: 'ai' })
    await run.end()
    expect(editor.doc).toBe(before)
    expect(editor.past.length).toBe(steps)
  })

  // the model guessed "vintage" and "retro", which are no style ids: name real ones
  it('style_prompt with an unknown style id lists the style ids that match it', async () => {
    const session = open(deck())
    const prompt = vi.fn(async (style: string) => {
      throw new Error(`no prompt for ${style}`)
    })
    editor.setStylePicker(testPickerService({ prompt }))
    const run = await session.begin('style-unknown')
    const answer = await run.call('style_prompt', { style: 'print' })
    expect(answer.isError).toBe(true)
    const error = out(answer).error as string
    expect(error).toContain('woodcut')
    expect(error).toContain('risograph')
    expect(error).not.toContain('ink-wash')
    await run.end()
  })

  it('style_prompt is offered only with picker data', async () => {
    const session = open(deck(), { design: false })
    const missing = await session.begin('no-picker')
    expect(missing.context.manifest.tools.map((t) => t.name)).not.toContain('style_prompt')
    await expect(missing.call('style_prompt', { style: 'woodcut' })).rejects.toThrow(/tool/i)
    await missing.end()
    editor.setStylePicker(testPickerService())
    const available = await session.begin('with-picker')
    expect(available.context.manifest.tools.map((t) => t.name)).toContain('style_prompt')
    await available.end()
  })

  it('style_prompt rejects invalid inputs and reports missing prompt data', async () => {
    const session = open(deck())
    const prompt = vi.fn().mockRejectedValue(new Error('no prompt for missing'))
    editor.setStylePicker(testPickerService({ prompt }))
    const before = editor.doc
    const run = await session.begin('bad-prompt')
    for (const input of [{}, { style: 42 }, { style: ' ' }, { style: 'woodcut', kind: 'app' }]) {
      expect((await run.call('style_prompt', input)).isError).toBe(true)
    }
    expect(prompt).not.toHaveBeenCalled()
    const missing = await run.call('style_prompt', { style: 'missing' })
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('no prompt for missing')
    expect(missing.output).toContain('try again')
    expect(editor.doc).toBe(before)
    await run.end()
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

  it("design_read shows the recorded design items and each page's texture and ornaments", async () => {
    const doc = deck()
    doc.design = { items: { colour: 'red' }, version: 1 }
    doc.pages[0]!.decor = { texture: 'paper', ornaments: 'dotted-rule' }
    const read = out(await (await open(doc).begin('read')).call('design_read', {}))
    expect(read.design).toEqual({ colour: 'red' })
    expect(read.pages[0].decor).toEqual({ texture: 'paper', ornaments: 'dotted-rule' })
    // the CLI and MCP design_read share the summary
    expect(describeDesign(doc).pages[0]!.decor).toEqual(doc.pages[0]!.decor)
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
