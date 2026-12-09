// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The keyboard on the timeline's element rows (docs/spec/video.md, 3): a time bar's arrows,
// Alt+arrows and Enter, an effect step's arrows and Enter, and the menu key on a clip.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { CanvasElement } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import { createMedia } from '../../media/media'
import { sceneRows } from '../../video/rows'
import ElementRows from './ElementRows.svelte'
import { timeline } from './state.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(() => document.body.replaceChildren())

/** a 5 s scene holding `elements`, the rows rendered at 10 ms a px */
function scene(elements: CanvasElement[]) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 5000
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
  editor.clearSelection()
  timeline.snap = false
  timeline.setZoom(100)
  const props = () => ({
    rows: sceneRows(editor.page, 5000),
    offset: 0,
    scene: 5000,
    px: (ms: number) => ms / 10,
    label: 168,
  })
  const view = render(ElementRows, props())
  flushSync()
  /** the timeline passes the rows of the document as it is now */
  const refresh = () => view.rerender(props())
  return { view, refresh }
}

const time = (id: string) => editor.page.elements.find((e) => e.id === id)!.time

it("a time bar's arrows move it by 0.1 s (Shift: 1 s), Alt+arrows trim its end, Enter selects it", async () => {
  const { view, refresh } = scene([createShape({ id: 'box', time: { start: 1000, end: 3000 } })])
  const bar = () => view.container.querySelector<HTMLElement>('[data-time-bar="box"]')!
  await fireEvent.keyDown(bar(), { key: 'Enter' })
  expect(editor.selection).toEqual(['box'])
  await fireEvent.keyDown(bar(), { key: 'ArrowRight' })
  expect(time('box')).toEqual({ start: 1100, end: 3100 })
  await refresh()
  await fireEvent.keyDown(bar(), { key: 'ArrowLeft', shiftKey: true })
  expect(time('box')).toEqual({ start: 100, end: 2100 })
  await refresh()
  await fireEvent.keyDown(bar(), { key: 'ArrowRight', altKey: true })
  expect(time('box')).toEqual({ start: 100, end: 2200 })
  view.unmount()
})

it("an effect step's arrows move its start, Alt+arrows change its length, Enter opens it", async () => {
  const { view, refresh } = scene([
    createShape({
      id: 'box',
      time: { start: 0, end: 4000 },
      animations: [{ effect: 'fade', duration: 600, delay: 0, trigger: 'auto', order: 0, at: 500 }],
    }),
  ])
  const step = () => sceneRows(editor.page, 5000)[0]!.segments[0]!
  const seg = () => view.container.querySelector<HTMLElement>('[data-segment="box:0"]')!
  expect([step().start, step().end]).toEqual([500, 1100])
  await fireEvent.keyDown(seg(), { key: 'ArrowRight' })
  expect([step().start, step().end]).toEqual([600, 1200])
  await refresh()
  await fireEvent.keyDown(seg(), { key: 'ArrowRight', altKey: true })
  expect([step().start, step().end]).toEqual([600, 1300])
  // the element's own time is not moved by its step's keys
  expect(time('box')).toEqual({ start: 0, end: 4000 })
  await fireEvent.keyDown(seg(), { key: 'Enter' })
  expect(editor.selection).toEqual(['box'])
  expect(editor.activePanel).toBe('animate')
  view.unmount()
})

it("the menu key or Shift+F10 on a clip's bar opens its clip menu; on a shape it does not", async () => {
  const clip = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
    id: 'clip',
    time: { start: 0, end: 3000 },
  }
  const { view } = scene([clip, createShape({ id: 'box', time: { start: 0, end: 2000 } })])
  const bar = (id: string) => view.container.querySelector<HTMLElement>(`[data-time-bar="${id}"]`)!
  await fireEvent.keyDown(bar('box'), { key: 'ContextMenu' })
  expect(document.querySelector('[data-clip-menu]')).toBeNull()
  await fireEvent.keyDown(bar('clip'), { key: 'ContextMenu' })
  expect(document.querySelector('[data-clip-menu]')).toBeTruthy()
  expect(editor.selection).toEqual(['clip'])
  await fireEvent.keyDown(document.querySelector('[data-clip-menu]')!, { key: 'Escape' })
  flushSync()
  await fireEvent.keyDown(bar('clip'), { key: 'F10', shiftKey: true })
  expect(document.querySelector('[data-clip-menu]')).toBeTruthy()
  view.unmount()
})

it("an effect over a clip's bar opens the clip menu, and a loop's arrows move the bar", async () => {
  const clip: CanvasElement = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
    id: 'clip',
    time: { start: 0, end: 3000 },
    animations: [{ effect: 'pulse', duration: 800, delay: 0, trigger: 'loop', order: 0 }],
  }
  const { view } = scene([clip])
  const seg = () => view.container.querySelector<HTMLElement>('[data-segment="clip:0"]')!
  await fireEvent.keyDown(seg(), { key: 'ArrowRight' })
  expect(time('clip')).toEqual({ start: 100, end: 3100 })
  await fireEvent.keyDown(seg(), { key: 'ContextMenu' })
  expect(document.querySelector('[data-clip-menu]')).toBeTruthy()
  await fireEvent.keyDown(document.querySelector('[data-clip-menu]')!, { key: 'Escape' })
  flushSync()
  expect(document.querySelector('[data-clip-menu]')).toBeNull()
  await fireEvent.contextMenu(seg(), { clientX: 40, clientY: 20 })
  expect(document.querySelector('[data-clip-menu]')).toBeTruthy()
  view.unmount()
})
