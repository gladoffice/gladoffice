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
    sessionId: 'store-session',
    getEditor: () => controller.editor,
    getSourceGeneration: () => currentDocGeneration(controller.editor),
    getPolicy: () => ({ revision: 1, editable: !controller.isProtected && !controller.readMode }),
    getExternalRevision: () => stores.revision(),
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores,
  })
  disposals.push(() => adapter.dispose())
  let n = 0
  const request = () => ({ requestId: `r${++n}`, sessionId: 'store-session' })
  let stamp = value(await adapter.surface.inspect(request())).stamp
  const context = value(await adapter.surface.inspect(request()))
  value(await adapter.surface.setAccess({ generation: 1, available: true }))
  value(
    await adapter.surface.beginRun({
      ...request(),
      runId: 'run',
      contextId: context.contextId,
      expected: stamp,
      policyRevision: 1,
      accessGeneration: 1,
      attachmentIds: [],
    }),
  )
  const call = async (name: string, input: Record<string, unknown>) => {
    const result = value(
      await adapter.surface.execute({
        ...request(),
        runId: 'run',
        operationId: `op${n}`,
        expected: stamp,
        call: { id: `tool${n}`, name, input },
      }),
    )
    expect(result.execution.isError, result.execution.output).not.toBe(true)
    stamp = result.current
    flushSync()
    return result
  }
  const undo = async () => {
    const current = value(await adapter.surface.inspect(request()))
    return value(
      await adapter.surface.undo({
        ...request(),
        target: { runId: 'run' },
        expected: current.stamp,
      }),
    )
  }
  return { controller, stores, adapter, save, call, undo, request, serialize }
}

it('external store tools commit real controller state and one normal undo group', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const result = await f.call('insert_footnote', { text: 'A referenced fact.', blockIndex: 0 })
  expect(result.execution.mutated).toBe(true)
  expect(result.receipts).toHaveLength(1)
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

it('whole-run undo restores body comments notes header sections styles and watermarks while retaining later manual work', async () => {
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
  const context = value(await f.adapter.surface.inspect(f.request()))
  expect(context.document).toContain('AI review.')
  expect(context.document).toContain('AI footnote.')
  expect(context.document).toContain('AI header.')
  expect(context.document).toContain('AiStyle')
  expect(context.document).toContain('AI draft')
  f.controller.editor.commands.insertContentAt(
    f.controller.editor.state.doc.content.size - 1,
    ' Manual addition.',
  )
  flushSync()
  expect((await f.undo()).status).toBe('undone')
  flushSync()
  expect(f.stores.capture()).toEqual(before)
  expect(f.controller.editor.state.doc.child(0).textContent).toBe('Alpha source.')
  expect(f.controller.editor.state.doc.child(2).textContent).toBe('Manual area. Manual addition.')
  expect(f.controller.editor.getJSON()).not.toEqual(body)
  expect(f.save).not.toHaveBeenCalled()
})

it('an external overlap conflicts atomically without undoing earlier body tools', async () => {
  const f = await fixture()
  await f.call('replace_blocks', { startBlockIndex: 0, endBlockIndex: 0, html: '<p>AI body.</p>' })
  await f.call('set_watermark', { text: 'AI draft' })
  f.controller.setWatermark('Manual watermark')
  flushSync()
  const before = captureDocsStores(f.controller.fileCtxRef.current)
  const body = f.controller.editor.getJSON()
  expect((await f.undo()).status).toBe('conflict')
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
  expect((await f.undo()).status).toBe('undone')
  expect(f.controller.editor.state.doc.childCount).toBe(3)
})

it('unrelated later notes and styles survive selective undo with dirty metadata intact', async () => {
  const f = await fixture()
  await f.call('insert_footnote', { blockIndex: 0, text: 'AI footnote.' })
  await f.call('define_style', {
    styleId: 'AiStyle',
    name: 'AI style',
    paragraph: { align: 'center' },
  })
  f.controller.setFootnotes([...f.controller.footnotes, { id: '2', text: 'Manual footnote.' }])
  f.controller.setNotesDirty(true)
  f.controller.setStyleUpserts({
    ...f.controller.styleUpserts,
    ManualStyle: { styleId: 'ManualStyle', name: 'Manual style' },
  })
  flushSync()
  expect((await f.undo()).status).toBe('undone')
  flushSync()
  expect(f.controller.footnotes).toEqual([{ id: '2', text: 'Manual footnote.' }])
  expect(f.controller.notesDirty).toBe(true)
  expect(f.controller.styleUpserts).toEqual({
    ManualStyle: { styleId: 'ManualStyle', name: 'Manual style' },
  })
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

it.each(['external edit', 'Forget'] as const)(
  '%s rejects a prepared external-store mutation without partial state',
  async (mode) => {
    const f = await fixture()
    const before = f.stores.capture()
    const context = value(await f.adapter.surface.inspect(f.request()))
    const pending = f.adapter.surface.execute({
      ...f.request(),
      runId: 'run',
      operationId: 'late-store',
      expected: context.stamp,
      call: {
        id: 'late',
        name: 'set_header_footer',
        input: { kind: 'header', view: 'first', text: 'Must not land.' },
      },
    })
    await Promise.resolve()
    if (mode === 'Forget') void f.adapter.surface.setAccess({ generation: 2, available: false })
    else {
      f.controller.setWatermark('Manual')
      flushSync()
    }
    expect(await pending).toMatchObject({
      ok: false,
      code: mode === 'Forget' ? 'aborted' : 'stale',
    })
    expect(f.controller.titlePg).toBe(before.titlePg)
    expect(f.controller.sectionHfEdits).toEqual(before.sectionHfEdits)
  },
)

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

it('a no-op external tool does not create a receipt or change dirty metadata', async () => {
  const f = await fixture()
  const before = f.stores.capture()
  const result = await f.call('set_watermark', { text: null })
  expect(result.execution.mutated).toBe(false)
  expect(result.receipts).toEqual([])
  expect(f.stores.capture()).toEqual(before)
})
