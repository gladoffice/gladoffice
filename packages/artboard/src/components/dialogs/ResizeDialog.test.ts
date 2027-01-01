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

it('the Design resize dialog is large, Slides and Video keep the small one', async () => {
  for (const [kind, large] of [
    ['design', true],
    ['deck', false],
    ['video', false],
  ] as const) {
    editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind })
    ui.dialog = 'resize'
    const view = render(ResizeDialog)
    await settled()
    const dialog = document.querySelector('dialog')!
    expect(dialog.classList.contains('modal-large'), kind).toBe(large)
    // the large dialog keeps the size fields and actions out of the scrolling list
    expect(dialog.querySelector('.modal-footer .gladoffice-dialog-primary') !== null, kind).toBe(
      large,
    )
    view.unmount()
    ui.dialog = null
    document.body.replaceChildren()
  }
})

it("a deck's size typed in inches is the deck's inch, 144 px", async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
  ui.dialog = 'resize'
  const view = render(ResizeDialog)
  await settled()
  const width = document.querySelector<HTMLInputElement>('[data-command="dialog.resize.W"]')!
  width.value = '10in'
  await fireEvent.input(width)
  await fireEvent.keyDown(width, { key: 'Enter' })
  await settled()
  expect(width.value).toBe('1440')
  view.unmount()
})

it('the fold is chosen where the size is, and one undo takes both back', async () => {
  const doc = { ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const }
  doc.pages.push({ ...doc.pages[0]!, id: 'inside' })
  editor.loadDoc(doc)
  ui.dialog = 'resize'
  const view = render(ResizeDialog)
  await settled()
  const row = document.querySelector<HTMLElement>('[data-fold-row]')!
  const pick = async (label: string) => {
    await fireEvent.click(row.querySelector('[data-command="dialog.resize.Fold"]')!)
    await settled()
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent!.trim() === label,
    )!
    await fireEvent.click(option)
    await settled()
  }
  expect(row.querySelector('.segment')).toBeNull()
  await fireEvent.click(segment('Landscape'))
  await fireEvent.click(preset('a4'))
  await pick('Accordion fold')
  expect(row.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Fold')
  await fireEvent.click(segment('Horizontal'))
  const panels = row.querySelector<HTMLInputElement>('input')!
  expect(panels.value).toBe('4')
  await fireEvent.input(panels, { target: { value: '5' } })
  await fireEvent.keyDown(panels, { key: 'Enter' })
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!)
  const fold = { type: 'accordion', direction: 'horizontal', panels: [1, 1, 1, 1, 1] }
  expect(editor.doc.width).toBe(1123)
  expect(editor.doc.pages.map((p) => p.fold)).toEqual([fold, { ...fold, side: 'inside' }])
  editor.undo()
  expect(editor.doc.width).toBe(794)
  expect(editor.doc.pages[0]).not.toHaveProperty('fold')
  view.unmount()
})
