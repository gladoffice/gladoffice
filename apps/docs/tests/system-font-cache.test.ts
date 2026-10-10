// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import FontDialog from '../src/web-svelte/FontDialog.svelte'

const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})

it('local font cache retries a rejected query and shares only successful results', async () => {
  vi.resetModules()
  const query = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Gesture required', 'SecurityError'))
    .mockResolvedValueOnce([{ family: 'B' }, { family: 'A' }, { family: 'B' }])
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  const cache = await import('../src/renderer/system-font-cache')
  await expect(cache.loadSystemFontFamilies()).resolves.toEqual([])
  expect(cache.cachedSystemFontFamilies()).toEqual([])
  const first = cache.loadSystemFontFamilies(),
    second = cache.loadSystemFontFamilies()
  expect(second).toBe(first)
  await expect(first).resolves.toEqual(['A', 'B'])
  expect(query).toHaveBeenCalledTimes(2)
  expect(cache.cachedSystemFontFamilies()).toEqual(['A', 'B'])
  await expect(cache.loadSystemFontFamilies()).resolves.toEqual(['A', 'B'])
  expect(query).toHaveBeenCalledTimes(2)
})

it('Font dialog waits for a font-picker gesture before querying local fonts', async () => {
  const query = vi.fn().mockResolvedValue([{ family: 'Gesture Font' }])
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Target' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  const target = document.body.appendChild(document.createElement('div'))
  const view = flushSync(() =>
    mount(FontDialog, { target, props: { editor, onClose: vi.fn(), lang: 'en' } }),
  )
  disposers.push(() => unmount(view))
  expect(query).not.toHaveBeenCalled()
  const picker = target.querySelector<HTMLButtonElement>('.gs-dd-btn')!
  flushSync(() => picker.click())
  expect(query).toHaveBeenCalledOnce()
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('[data-value="Gesture Font"]')).not.toBeNull()
  })
})
