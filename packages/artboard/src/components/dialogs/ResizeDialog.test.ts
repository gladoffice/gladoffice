// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Resize dialog's sizes and orientation switch (docs/spec/editors/presentation.md, Size presets).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import ResizeDialog from './ResizeDialog.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({}) }))

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const settled = async () => {
  flushSync()
  await tick()
  flushSync()
}
const preset = (id: string) => document.querySelector<HTMLButtonElement>(`[data-preset="${id}"]`)!
const sizeOf = (id: string) => preset(id).querySelector('.preset-size')!.textContent!.trim()
const segment = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.segment')].find(
    (b) => b.textContent!.trim() === label,
  )!

it('the orientation switch turns every size and the chosen one', async () => {
  editor.loadDoc({ ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const })
  ui.dialog = 'resize'
  const view = render(ResizeDialog)
  await settled()
  // a portrait document starts on Portrait; A4 is one entry with its uses under it
  expect(segment('Portrait').getAttribute('aria-pressed')).toBe('true')
  expect(sizeOf('a4')).toBe('794 × 1123 px')
  expect(preset('a4').textContent).toContain('Flyer, document, menu, certificate')
  expect(document.querySelector('[data-preset^="video"]')).toBeNull()
  await fireEvent.click(preset('a4'))
  await fireEvent.click(segment('Landscape'))
  await settled()
  expect(sizeOf('a4')).toBe('1123 × 794 px')
  expect(preset('a4').classList.contains('selected')).toBe(true)
  // a size with its size in the name turns it too
  expect(preset('presentation-16-9').querySelector('.preset-name')!.textContent).toBe(
    '16:9 presentation',
  )
  await fireEvent.click(segment('Portrait'))
  await settled()
  expect(preset('presentation-16-9').querySelector('.preset-name')!.textContent).toBe(
    '9:16 presentation',
  )
  await fireEvent.click(segment('Landscape'))
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!)
  expect([editor.doc.width, editor.doc.height]).toEqual([1123, 794])
  view.unmount()
})
