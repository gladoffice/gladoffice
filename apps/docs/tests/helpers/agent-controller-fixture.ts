// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { JSONContent } from '@tiptap/core'
import type { Reply } from '@gladoffice/platform'
import { parseDocx } from '@gladoffice/docx-engine'
import { runtimeRoot } from '../document-runtime-harness.svelte'
import { createDocumentController } from '../../src/renderer/document-controller.svelte'
import { currentDocGeneration } from '../../src/renderer/file-actions'
import { createDocsAgentSurface, type DocsAgentOptions } from '../../src/renderer/ai/agent-surface'
import { testHost } from './docs-host'

/**
 * The real Docs controller behind the shared agent surface, with its external stores
 * (shared-agent-stores.test.ts): a run that never saves or exports.
 */
;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
export const disposals: Array<() => void> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(() => {
  disposals
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
})
export const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
const PARAGRAPHS: JSONContent[] = ['Alpha source.', 'Beta source.', 'Manual area.'].map(
  (text, docxIndex) => ({
    type: 'docParagraph',
    attrs: { docxIndex },
    content: [{ type: 'text', text }],
  }),
)

/** `input`: the paragraphs to start from, or a docx to open: its bytes, or its name in fixtures/docs */
export async function fixture(
  input: JSONContent[] | string | Uint8Array = PARAGRAPHS,
  options: Partial<DocsAgentOptions> = {},
) {
  // an AI run never saves or exports the document
  const save = vi.fn()
  const api = testHost({
    requestSave: save,
    exportFile: async (file) => {
      save(file)
      return true
    },
  })
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    dispose()
    target.remove()
  })
  await vi.waitFor(() => expect(controller.doc).not.toBeNull(), 20_000)
  controller.editor.setOptions({
    editorProps: { ...controller.editor.options.editorProps, handleScrollToSelection: () => true },
  })
  if (typeof input === 'string' || input instanceof Uint8Array) {
    const name = typeof input === 'string' ? input : 'test.docx'
    const docxBytes =
      typeof input === 'string'
        ? new Uint8Array(
            readFileSync(join(import.meta.dirname, '../../../../fixtures/docs', input)),
          )
        : input
    await controller.initializeDocument({
      file: { id: name, name },
      docxBytes,
      parsed: await parseDocx(docxBytes),
    })
  } else controller.editor.commands.setContent({ type: 'doc', content: input })
  flushSync()
  const stores = controller.agentStores
  const adapter = createDocsAgentSurface({
    getEditor: () => controller.editor,
    getSourceGeneration: () => currentDocGeneration(controller.editor),
    edits: controller.edits,
    editable: () => !controller.isProtected && !controller.readMode,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores,
    ...options,
  })
  disposals.push(() => adapter.dispose())
  await adapter.surface.inspect({})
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
  const serialize = () => controller.serializeDocument()
  return { controller, stores, adapter, save, call, undo, serialize }
}
