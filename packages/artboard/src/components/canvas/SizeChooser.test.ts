// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The first screen of a new design or video: its size chooser (docs/spec/editors/presentation.md,
// New-document sizes; docs/spec/video.md, 1, The first screen).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import SizeChooser from './SizeChooser.svelte'

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const newVideo = () =>
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const })
const newDesign = () =>
  editor.loadDoc({ ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const })
const offered = (view: { container: HTMLElement }) =>
  [...view.container.querySelectorAll('[data-size]')].map((b) => b.getAttribute('data-size'))
const chosen = (view: { container: HTMLElement }) =>
  [...view.container.querySelectorAll('button[aria-pressed="true"]')].map((b) =>
    b.getAttribute('data-size'),
  )

it('a new video offers 16:9, 9:16 and 1:1 with 16:9 chosen', () => {
  newVideo()
  const view = render(SizeChooser)
  flushSync()
  expect(view.getByRole('group', { name: 'Video size' })).toBeTruthy()
  expect(offered(view)).toEqual(['16:9', '9:16', '1:1'])
  expect(chosen(view)).toEqual(['16:9'])
  view.unmount()
})

it('choosing 9:16 makes the video vertical in one undo step', async () => {
  newVideo()
  const view = render(SizeChooser)
  flushSync()
  await fireEvent.click(view.container.querySelector('[data-size="9:16"]')!)
  expect([editor.doc.width, editor.doc.height]).toEqual([1080, 1920])
  flushSync()
  expect(chosen(view)).toEqual(['9:16'])
  editor.undo()
  expect([editor.doc.width, editor.doc.height]).toEqual([1920, 1080])
  // a size the chooser does not hold has none chosen
  editor.resizeDoc(1080, 1350, true)
  flushSync()
  expect(chosen(view)).toEqual([])
  view.unmount()
})

it('a new design offers A4 portrait, A4 landscape and Square with A4 portrait chosen', async () => {
  newDesign()
  const view = render(SizeChooser)
  flushSync()
  expect(view.getByRole('group', { name: 'Design size' })).toBeTruthy()
  expect(offered(view)).toEqual(['a4-portrait', 'a4-landscape', 'square'])
  expect(chosen(view)).toEqual(['a4-portrait'])
  await fireEvent.click(view.container.querySelector('[data-size="a4-landscape"]')!)
  expect([editor.doc.width, editor.doc.height]).toEqual([1123, 794])
  view.unmount()
})

it('More opens the Resize dialog', async () => {
  for (const load of [newDesign, newVideo]) {
    load()
    const view = render(SizeChooser)
    flushSync()
    await fireEvent.click(view.getByRole('button', { name: 'More' }))
    expect(ui.dialog).toBe('resize')
    ui.dialog = null
    view.unmount()
  }
})
