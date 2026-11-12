// SPDX-License-Identifier: Apache-2.0
// Saving and opening through the real `SceneDoc` (docs/spec/scene3d.md, The editor); only
// the WebGL view is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { FakeView } from './fake-doc'

vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})

const { mountEditor } = await import('../src/index')

const handles: EditorHandle[] = []
async function open(file?: OfficeFile) {
  const host = document.body.appendChild(document.createElement('div'))
  const context: EditorContext = {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const handle = await mountEditor(host, context)
  handles.push(handle)
  flushSync()
  return { host, handle }
}
const tree = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((row) => [
    row.dataset.id,
    row.getAttribute('aria-level'),
    row.textContent?.trim(),
  ])

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  for (const handle of handles.splice(0)) handle.dispose()
  document.body.replaceChildren()
})

describe('saving', () => {
  it('a new scene saves as GLB and opens again with the same tree', async () => {
    const { host, handle } = await open()
    const click = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)!
        .click()
    for (const entry of ['Cube', 'Sunlight', 'Camera']) {
      click('Add')
      flushSync()
      click(entry)
      await vi.waitFor(() => expect(tree(host).some((row) => row[2] === entry)).toBe(true))
    }
    const file = await handle.save()
    expect(file.name).toBe('Untitled.glb')
    expect(new TextDecoder().decode(file.bytes.subarray(0, 4))).toBe('glTF')
    const again = await open(file)
    expect(tree(again.host)).toEqual(tree(host))
  })
})
