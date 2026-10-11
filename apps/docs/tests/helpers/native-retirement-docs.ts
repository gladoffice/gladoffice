// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import Docs from '../../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../../src/renderer/document-controller.svelte'

const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('Unexpected network request'))),
  )
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  setActiveSubEditor(null)
  expect(fetch).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** `desktop` mounts without a browser web host, so Save runs the desktop host save. */
export async function nativeRetirementDocs({ desktop = false } = {}) {
  const saveNew = vi.fn<DesktopApi['saveDocxNew']>(async () => ({
    ok: true,
    path: 'Saved.docx',
  }))
  const saveExisting = vi.fn<DesktopApi['saveDocx']>(async () => ({ ok: true }))
  const host = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      getRecentFiles: async () => [],
      getAutoSaveDefault: async () => ({ on: false, updatedAt: 1 }),
      getAiSettings: async () => null,
      saveDocxNew: saveNew,
      saveDocx: saveExisting,
    } as unknown as DesktopApi,
    {
      get(target, key) {
        if (key in target) return Reflect.get(target, key)
        return String(key).startsWith('on') ? () => () => {} : vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: {
      host,
      lang: 'en',
      aiAvailable: false,
      ...(desktop
        ? {}
        : {
            webHost: {
              register: () => () => {},
              onDirty: vi.fn(),
              pickComparisonFile: async () => null,
              requestSave: vi.fn(),
            },
          }),
      onReady: (value: DocumentController) => {
        controller = value
      },
    },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0))
  flushSync()
  function key(
    code: string,
    value: string,
    modifiers: KeyboardEventInit,
    eventTarget: HTMLElement = controller.editor.view.dom,
  ) {
    if (eventTarget === controller.editor.view.dom) controller.editor.view.focus()
    else eventTarget.focus()
    const event = new KeyboardEvent('keydown', {
      code,
      key: value,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    })
    eventTarget.dispatchEvent(event)
    flushSync()
    return event
  }
  return { target, controller, key, saveNew, saveExisting }
}
