// SPDX-License-Identifier: Apache-2.0
// The CLI's office page (esbuild, split chunks) entered the editor's modules at the lazy
// run-picture modules, which reach pictures.ts before the extensions index; the index then ran
// before pictures.ts had finished and its list held an undefined extension.
import { expect, it, vi } from 'vitest'

it('the editor extensions load when the run-picture modules are imported first', async () => {
  await import('../src/editor/extensions/run-picture-handles')
  await import('../src/editor/extensions/run-picture-move')
  const { editorExtensions } = await import('../src/editor/extensions')
  expect(editorExtensions.every(Boolean)).toBe(true)
})

// the text box list once held the run-picture extension itself, so entering at the plugin ran
// that list while the plugin's module was still loading ("reading 'extend'")
it('the editor and sub-editor extensions load when the run-picture plugin is imported first', async () => {
  vi.resetModules()
  await import('../src/editor/extensions/run-picture-plugin')
  const { editorExtensions, textboxSubExtensions } = await import('../src/editor/extensions')
  const { hfSubExtensions } = await import('../src/editor/hf-editor')
  expect([...editorExtensions, ...textboxSubExtensions, ...hfSubExtensions].every(Boolean)).toBe(
    true,
  )
})
