// SPDX-License-Identifier: Apache-2.0
// Browser Save asks the shell to save; the shell captures once (docs/spec/docs-browser-entry.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { testHost } from './helpers/docs-host'

const fileActions = vi.hoisted(() => ({ buildDocBytes: vi.fn() }))
vi.mock('../src/renderer/file-actions', async (original) => {
  const actual = await original<typeof import('../src/renderer/file-actions')>()
  fileActions.buildDocBytes.mockImplementation(actual.buildDocBytes)
  return { ...actual, buildDocBytes: fileActions.buildDocBytes }
})

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }

const disposals: (() => void)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.restoreAllMocks()
  fileActions.buildDocBytes.mockClear()
})

it('Docs browser Save asks the shell without serializing the document first', async () => {
  const requestSave = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: testHost({ requestSave }),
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
  flushSync()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.editor.commands.insertContent('Hello world')
  flushSync()

  controller.save(false)
  expect(requestSave).toHaveBeenLastCalledWith(false)
  controller.save(true)
  expect(requestSave).toHaveBeenLastCalledWith(true)
  expect(requestSave).toHaveBeenCalledTimes(2)
  expect(fileActions.buildDocBytes).not.toHaveBeenCalled()
  expect(controller.hasUnsavedChanges).toBe(true)
})
