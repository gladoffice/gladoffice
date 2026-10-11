// SPDX-License-Identifier: Apache-2.0
// Browser Save asks the shell to save; the shell captures once (docs/spec/docs-browser-entry.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'

const fileActions = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('../src/renderer/file-actions', async (original) => {
  const actual = await original<typeof import('../src/renderer/file-actions')>()
  fileActions.save.mockImplementation(actual.save)
  return { ...actual, save: fileActions.save }
})

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }

const disposals: (() => void)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.restoreAllMocks()
  fileActions.save.mockClear()
})

it('Docs browser Save asks the shell without serializing the document first', async () => {
  const hostSave = vi.fn(async () => ({ ok: false }))
  const overrides: Partial<DesktopApi> = {
    consumePendingOpenDocx: async () => null,
    consumeNewBlankDoc: async () => true,
    consumeAiDocContent: async () => null,
    getSystemLocale: async () => 'en',
    saveDocx: hostSave as never,
    saveDocxNew: hostSave as never,
    saveDocxAs: hostSave as never,
  }
  const api = new Proxy(overrides as DesktopApi, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key)
      if (String(key).startsWith('on')) return () => () => {}
      return vi.fn(async () => null)
    },
  })
  const requestSave = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
      webHost: {
        pickComparisonFile: async () => null,
        onDirty: vi.fn(),
        register: () => () => {},
        requestSave,
      },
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

  expect(await controller.save(false)).toBe(false)
  expect(requestSave).toHaveBeenLastCalledWith(false)
  expect(await controller.save(true)).toBe(false)
  expect(requestSave).toHaveBeenLastCalledWith(true)
  // an automatic save is the shell's recovery, never a shell Save
  expect(await controller.save(false, true)).toBe(false)
  expect(requestSave).toHaveBeenCalledTimes(2)
  expect(fileActions.save).not.toHaveBeenCalled()
  expect(hostSave).not.toHaveBeenCalled()
  expect(controller.hasUnsavedChanges).toBe(true)
})
