// SPDX-License-Identifier: Apache-2.0
// Render image whose code cannot load (docs/spec/quality.md, Bad networks).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'
import { DEFAULTS, FakeDoc, FakeView, node } from './fake-doc'

vi.mock('../src/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core')>()),
  createDoc: () => new FakeDoc([node('box')]),
  createView: (_root: unknown, options: import('../src/core').ViewOptions) => new FakeView(options),
  primitiveDefaults: (shape: string) => DEFAULTS[shape] ?? {},
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)
const load = vi.hoisted(() => ({ tries: 0 }))
vi.mock('../src/render/dialog', () => ({
  openRenderDialog: () => {
    load.tries++
    throw new TypeError('Failed to fetch dynamically imported module')
  },
}))

it('Render image whose code cannot load says so and can be tried again', async () => {
  const { mountEditor } = await import('../src/index')
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    lang: 'en',
    platform: {},
    onDirty() {},
    onTitle() {},
    request() {},
    exportFile: async () => true,
  } as unknown as EditorContext)
  flushSync()
  const button = [...host.querySelectorAll('button')].find((b) =>
    [b.getAttribute('aria-label'), b.title, b.textContent?.trim()].includes('Render image'),
  )!
  button.click()
  await vi.waitFor(() => expect(host.textContent).toContain('Failed to fetch'))
  button.click()
  await vi.waitFor(() => expect(load.tries).toBe(2))
  handle.dispose()
})
