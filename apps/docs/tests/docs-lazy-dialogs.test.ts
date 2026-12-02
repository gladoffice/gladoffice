// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import type { DocsHost } from '../src/web/host'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import Docs from '../src/web-svelte/Docs.svelte'
import { docsDialogs } from '../src/web-svelte/docs-dialogs'

// editors.md (Docs, First open): dialogs load when they first open.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const dialogFiles = [
  ...source('../src/web-svelte/docs-dialogs.ts').matchAll(
    /lazyPart\(\(\) => import\('([^']+)'\)\)/g,
  ),
].map((match) => match[1]!)

const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  setModuleLang('en')
  localStorage.clear()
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
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('a dialog loads when it first opens and shows the same content once loaded', async () => {
  expect(docsDialogs.shortcuts.component).toBeUndefined()
  const host = {
    initialFile: null,
    ready: () => () => {},
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    requestSave: vi.fn(),
    requestOpen: vi.fn(),
    requestNew: vi.fn(),
    openCopy: vi.fn(async () => {}),
    exportFile: vi.fn(async () => true),
    pickComparisonFile: async () => null,
    pickImage: async () => null,
    saveImageAs: async () => ({ ok: false }),
  } satisfies DocsHost
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: { host, lang: 'en', onReady: (value: DocumentController) => (controller = value) },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0), {
    timeout: 15_000,
  })
  const dialog = () => target.querySelector('[data-shortcuts-dialog]')?.outerHTML
  controller.setShowShortcuts(true)
  flushSync()
  // not in the first open: it comes on the first open of the dialog
  expect(dialog()).toBeUndefined()
  await vi.waitFor(() => expect(dialog()).toBeDefined(), { timeout: 15_000 })
  expect(docsDialogs.shortcuts.component).toBeDefined()
  const first = dialog()
  controller.setShowShortcuts(false)
  flushSync()
  expect(dialog()).toBeUndefined()
  // a second open shows it at once, the same
  controller.setShowShortcuts(true)
  flushSync()
  expect(dialog()).toBe(first)
}, 60_000)

// after the test above, which needs the dialogs not yet loaded
it('no first-open module imports a dialog statically', () => {
  expect(dialogFiles.length).toBe(Object.keys(docsDialogs).length)
  for (const file of [
    '../src/web-svelte/Docs.svelte',
    '../src/web-svelte/DocsDialogs.svelte',
    '../src/web-svelte/Ribbon.svelte',
    '../src/web-svelte/Clipboard.svelte',
    '../src/web-svelte/StyleMenu.svelte',
    '../src/web/mount.ts',
  ]) {
    const text = source(file)
    for (const dialog of dialogFiles)
      expect(text, `${file} imports ${dialog}`).not.toMatch(
        new RegExp(`^\\s*import (?!type ).+ from '${dialog.replaceAll('.', '\\.')}'`, 'm'),
      )
    expect(text).not.toMatch(/^import .* from '\.\/open-password'/m)
  }
})

it('each dialog loads as the very component it was before', async () => {
  for (const [key, part] of Object.entries(docsDialogs)) {
    const file = dialogFiles[Object.keys(docsDialogs).indexOf(key)]!
    const path = file.endsWith('.svelte') ? file : `${file}.ts`
    const module = (await import(/* @vite-ignore */ `../src/web-svelte/${path}`)) as {
      default: unknown
    }
    expect(await part.load(), key).toBe(module.default)
    expect(part.component, key).toBe(module.default)
  }
})
