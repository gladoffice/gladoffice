// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { Reply } from '@gladoffice/platform'
import { parseDocx } from '@gladoffice/docx-engine'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { currentDocGeneration } from '../src/renderer/file-actions'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { captureDocsStores } from '../src/renderer/ai/document-stores'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
const disposals: Array<() => void> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(() => {
  disposals
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
})
const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
async function fixture() {
  const save = vi.fn(async () => null)
  const api = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      saveDocx: save,
      saveDocxAs: save,
      saveDocxNew: save,
      saveDocxTo: save,
      exportHtml: save,
      exportPdf: save,
      writeRecoveryCopy: save,
    } as unknown as DesktopApi,
    {
      get(target, key) {
        return key in target
          ? Reflect.get(target, key)
          : String(key).startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  let serialize!: () => Promise<{ bytes: Uint8Array; name: string }>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
      webHost: {
        pickComparisonFile: async () => null,
        onDirty: vi.fn(),
        requestSave: vi.fn(),
        register(fn) {
          serialize = fn
          return () => {}
        },
      },
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    dispose()
    target.remove()
  })
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.editor.setOptions({
    editorProps: { ...controller.editor.options.editorProps, handleScrollToSelection: () => true },
  })
  controller.editor.commands.setContent({
    type: 'doc',
    content: ['Alpha source.', 'Beta source.', 'Manual area.'].map((text, docxIndex) => ({
      type: 'docParagraph',
      attrs: { docxIndex },
      content: [{ type: 'text', text }],
    })),
  })
  flushSync()
  const stores = controller.agentStores
  const adapter = createDocsAgentSurface({
    getEditor: () => controller.editor,
    getSourceGeneration: () => currentDocGeneration(controller.editor),
    editable: () => !controller.isProtected && !controller.readMode,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores,
  })
  disposals.push(() => adapter.dispose())
  value(await adapter.surface.beginRun({ runId: 'run', attachmentIds: [] }))
  let n = 0
  const call = async (name: string, input: Record<string, unknown>) => {
    const result = value(
      await adapter.surface.execute({ runId: 'run', call: { id: `tool${++n}`, name, input } }),
    )
    expect(result.isError, result.output).not.toBe(true)
    flushSync()
    return result
  }
  const undo = async () => {
    value(await adapter.surface.endRun({ runId: 'run' }))
    return value(await adapter.surface.undoRun({ runId: 'run' }))
  }
  return { controller, stores, adapter, save, call, undo, serialize }
}

it('external store tools commit real controller state and one normal undo group', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const result = await f.call('insert_footnote', { text: 'A referenced fact.', blockIndex: 0 })
  expect(result.mutated).toBe(true)
  expect(f.controller.footnotes).toHaveLength(1)
  expect(f.controller.editor.getJSON()).toMatchObject({ type: 'doc' })
  expect(f.controller.editor.commands.undo()).toBe(true)
  flushSync()
  expect(f.controller.footnotes).toEqual(before.footnotes)
  expect(f.controller.editor.commands.redo()).toBe(true)
  flushSync()
  expect(f.controller.footnotes[0].text).toBe('A referenced fact.')
  expect(f.save).not.toHaveBeenCalled()
})

it('Undo run restores body comments notes header sections styles and watermarks together', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const body = f.controller.editor.getJSON()
  await f.call('replace_blocks', { startBlockIndex: 0, endBlockIndex: 0, html: '<p>AI body.</p>' })
  await f.call('add_comment', { blockIndex: 0, comment: 'AI review.' })
  await f.call('insert_footnote', { blockIndex: 0, text: 'AI footnote.' })
  await f.call('set_header_footer', { kind: 'header', view: 'first', text: 'AI header.' })
  await f.call('set_page_setup', { paper: 'A4' })
  await f.call('define_style', {
    styleId: 'AiStyle',
    name: 'AI style',
    paragraph: { align: 'center' },
  })
  await f.call('set_watermark', { text: 'AI draft', color: 'AABBCC' })
  const context = value(await f.adapter.surface.inspect({}))
  expect(context.document).toContain('AI review.')
  expect(context.document).toContain('AI footnote.')
  expect(context.document).toContain('AI header.')
  expect(context.document).toContain('AiStyle')
  expect(context.document).toContain('AI draft')
  expect(await f.undo()).toBe('undone')
  flushSync()
  expect(f.stores.capture()).toEqual(before)
  expect(f.controller.editor.getJSON()).toEqual(body)
  expect(f.save).not.toHaveBeenCalled()
})

it('a later manual store change makes Undo run not-latest without changing anything', async () => {
  const f = await fixture()
  await f.call('replace_blocks', { startBlockIndex: 0, endBlockIndex: 0, html: '<p>AI body.</p>' })
  await f.call('set_watermark', { text: 'AI draft' })
  f.controller.setWatermark('Manual watermark')
  flushSync()
  const before = captureDocsStores(f.controller.fileCtxRef.current)
  const body = f.controller.editor.getJSON()
  expect(await f.undo()).toBe('not-latest')
  expect(captureDocsStores(f.controller.fileCtxRef.current)).toEqual(before)
  expect(f.controller.editor.getJSON()).toEqual(body)
})

it('section break preparation never schedules the manual UI save route and serializes real section content', async () => {
  const f = await fixture()
  await f.call('insert_section_break', { afterBlockIndex: 0, type: 'continuous' })
  expect(f.controller.sections).toHaveLength(2)
  expect(f.controller.editor.state.doc.childCount).toBe(4)
  await new Promise((resolve) => setTimeout(resolve, 20))
  flushSync()
  expect(f.save).not.toHaveBeenCalled()
  const serialized = await f.serialize()
  const reopened = await parseDocx(serialized.bytes)
  expect(reopened.internal.documentXml).toContain('<w:sectPr')
  expect(reopened.internal.documentXml).toContain('continuous')
  expect(await f.undo()).toBe('undone')
  expect(f.controller.editor.state.doc.childCount).toBe(3)
})

it('normal external-store undo remains usable after adapter disposal', async () => {
  const f = await fixture()
  await f.call('set_watermark', { text: 'AI watermark' })
  f.adapter.dispose()
  expect(f.controller.editor.commands.undo()).toBe(true)
  flushSync()
  expect(f.controller.watermark).toBeNull()
  expect(f.controller.editor.commands.redo()).toBe(true)
  flushSync()
  expect(f.controller.watermark).toBe('AI watermark')
})

it('an external store edit during preparation refuses the call without partial state', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const pending = f.adapter.surface.execute({
    runId: 'run',
    call: {
      id: 'late',
      name: 'set_header_footer',
      input: { kind: 'header', view: 'first', text: 'Must not land.' },
    },
  })
  await Promise.resolve()
  f.controller.setWatermark('Manual')
  flushSync()
  expect(await pending).toMatchObject({ ok: false, code: 'stale' })
  expect(f.controller.titlePg).toBe(before.titlePg)
  expect(f.controller.sectionHfEdits).toEqual(before.sectionHfEdits)
})

it('real controller serialization retains AI comments notes headers and style definitions', async () => {
  const f = await fixture()
  await f.call('add_comment', { blockIndex: 0, comment: 'Saved AI comment.' })
  await f.call('insert_footnote', { blockIndex: 0, text: 'Saved AI note.' })
  await f.call('set_header_footer', { kind: 'header', text: 'Saved AI header.' })
  await f.call('define_style', {
    styleId: 'AiSavedStyle',
    name: 'AI saved style',
    paragraph: { align: 'center' },
  })
  const serialized = await f.serialize()
  const reopened = await parseDocx(serialized.bytes)
  expect(reopened.comments.some((comment) => comment.text === 'Saved AI comment.')).toBe(true)
  expect(reopened.footnotes.some((note) => note.text === 'Saved AI note.')).toBe(true)
  expect(reopened.headerText).toBe('Saved AI header.')
  expect(reopened.styles.get('AiSavedStyle')?.name).toBe('AI saved style')
  expect(f.save).not.toHaveBeenCalled()
})

it('a no-op external tool changes nothing and leaves nothing to undo', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const result = await f.call('set_watermark', { text: null })
  expect(result.mutated).toBe(false)
  expect(await f.undo()).toBe('gone')
  expect(f.stores.capture()).toEqual(before)
})
