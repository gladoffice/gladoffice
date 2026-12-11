// SPDX-License-Identifier: Apache-2.0
// The CLI's office page (esbuild, split chunks) entered the editor's modules at the lazy
// run-picture modules, which reach pictures.ts before the extensions index; the index then ran
// before pictures.ts had finished and its list held an undefined extension.
import { expect, it } from 'vitest'

it('the editor extensions load when the run-picture modules are imported first', async () => {
  await import('../src/editor/extensions/run-picture-handles')
  await import('../src/editor/extensions/run-picture-move')
  const { editorExtensions } = await import('../src/editor/extensions')
  expect(editorExtensions.every(Boolean)).toBe(true)
})
