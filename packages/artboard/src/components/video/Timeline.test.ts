// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The timeline panel (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import Timeline from './Timeline.svelte'
import { timeline } from './state.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
// bind:clientHeight measures with it
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

afterEach(() => {
  timeline.stopPreview()
  document.body.replaceChildren()
})

const loadVideo = () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  editor.loadDoc(doc)
  timeline.collapsed = false
}

it('the ruler takes the focus on a press and moves the playhead with arrows, Home and End', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  const ruler = view.container.querySelector<HTMLElement>('[data-ruler]')!
  expect(ruler.tabIndex).toBe(0)
  await fireEvent.pointerDown(ruler, { button: 0, pointerId: 1, clientX: 0 })
  await fireEvent.pointerUp(ruler, { pointerId: 1, clientX: 0 })
  expect(document.activeElement).toBe(ruler)
  timeline.seek(2000)
  await fireEvent.keyDown(ruler, { key: 'ArrowRight' })
  expect(timeline.playhead).toBe(2100)
  await fireEvent.keyDown(ruler, { key: 'ArrowLeft', shiftKey: true })
  expect(timeline.playhead).toBe(1100)
  await fireEvent.keyDown(ruler, { key: 'End' })
  expect(timeline.playhead).toBe(10_000)
  await fireEvent.keyDown(ruler, { key: 'Home' })
  expect(timeline.playhead).toBe(0)
  view.unmount()
})

it('Enter in the Scene length field leaves it, so Ctrl+Z undoes the edit', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  const field = view.getByRole('textbox', { name: 'Scene length (s)' }) as HTMLInputElement
  field.focus()
  await fireEvent.input(field, { target: { value: '4' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(editor.doc.pages[0]!.advanceAfter).toBe(4000)
  expect(document.activeElement).not.toBe(field)
  view.unmount()
})

it('the timeline zoom buttons are named apart from the canvas zoom', () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  expect(view.getByRole('button', { name: 'Zoom timeline in' })).toBeTruthy()
  expect(view.getByRole('button', { name: 'Zoom timeline out' })).toBeTruthy()
  expect(view.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  view.unmount()
})
