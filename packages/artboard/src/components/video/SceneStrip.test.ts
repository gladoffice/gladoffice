// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The scene strip of the timeline (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { sceneBlocks } from '../../video/rows'
import { overlays } from '../overlays.svelte'
import SceneStrip from './SceneStrip.svelte'
import { timeline } from './state.svelte'

afterEach(() => document.body.replaceChildren())

it('Delete on a focused scene block deletes the scene, with Undo', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages.push(createPage(), createPage())
  editor.loadDoc(doc)
  const second = editor.doc.pages[1]!.id
  const strip = render(SceneStrip, { blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 10 })
  flushSync()
  await fireEvent.keyDown(strip.container.querySelector('[data-scene="1"]')!, { key: 'Delete' })
  expect(editor.doc.pages.map((p) => p.id)).not.toContain(second)
  expect(overlays.toast?.message).toBe('Scene deleted')
  overlays.toast!.action!.onClick()
  expect(editor.doc.pages[1]!.id).toBe(second)
  // the last scene stays
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  strip.unmount()
  const one = render(SceneStrip, { blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 10 })
  flushSync()
  await fireEvent.keyDown(one.container.querySelector('[data-scene="0"]')!, { key: 'Backspace' })
  expect(editor.doc.pages).toHaveLength(1)
  one.unmount()
})

const threeScenes = () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages.push(createPage(), createPage())
  for (const p of doc.pages) p.advanceAfter = 4000
  editor.loadDoc(doc)
  editor.setPageIndex(0)
}
/** 10 px a second on the strip */
const strip = () =>
  render(SceneStrip, { blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 100 })

it('a click or Enter on a scene block selects that scene and leaves the preview', async () => {
  threeScenes()
  const view = strip()
  flushSync()
  timeline.seek(500)
  const block = (i: number) => view.container.querySelector<HTMLElement>(`[data-scene="${i}"]`)!
  await fireEvent.pointerDown(block(2), { button: 0, pointerId: 1, clientX: 100 })
  await fireEvent.pointerUp(block(2), { pointerId: 1, clientX: 100 })
  expect(editor.pageIndex).toBe(2)
  expect(timeline.previewing).toBe(false)
  await fireEvent.keyDown(block(1), { key: 'Enter' })
  expect(editor.pageIndex).toBe(1)
  view.unmount()
})

it("the arrow keys on a scene's edge change its length by 0.1 s, Shift by 1 s", async () => {
  threeScenes()
  const view = strip()
  flushSync()
  const edge = view.container.querySelectorAll<HTMLElement>('[data-scene-edge]')[1]!
  await fireEvent.keyDown(edge, { key: 'ArrowRight' })
  expect(editor.doc.pages[1]!.advanceAfter).toBe(4100)
  // the timeline passes the blocks of the document as it is now
  await view.rerender({ blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 100 })
  await fireEvent.keyDown(edge, { key: 'ArrowLeft', shiftKey: true })
  expect(editor.doc.pages[1]!.advanceAfter).toBe(3100)
  // the other scenes keep their lengths
  expect(editor.doc.pages[0]!.advanceAfter).toBe(4000)
  view.unmount()
})

it('dragging a scene block past the next one reorders the scenes as one undo step', async () => {
  const raf = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = ((f: FrameRequestCallback) => (f(0), 1)) as never
  try {
    threeScenes()
    // 10 px a second, as the strip is drawn
    timeline.setZoom(10)
    const ids = editor.doc.pages.map((p) => p.id)
    const view = strip()
    flushSync()
    const first = view.container.querySelector<HTMLElement>('[data-scene="0"]')!
    // 40 px a block: its middle (20 px) dropped at 70 px lands between the second and third
    await fireEvent.pointerDown(first, { button: 0, pointerId: 1, clientX: 20 })
    await fireEvent.pointerMove(first, { pointerId: 1, clientX: 70 })
    await fireEvent.pointerUp(first, { pointerId: 1, clientX: 70 })
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[1], ids[0], ids[2]])
    editor.undo()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
    view.unmount()
  } finally {
    globalThis.requestAnimationFrame = raf
  }
})

it('Add scene adds a scene after the selected one', async () => {
  threeScenes()
  const ids = editor.doc.pages.map((p) => p.id)
  const view = strip()
  flushSync()
  await fireEvent.click(view.getByRole('button', { name: 'Add scene' }))
  expect(editor.doc.pages).toHaveLength(4)
  expect(editor.doc.pages[0]!.id).toBe(ids[0])
  expect(editor.doc.pages[2]!.id).toBe(ids[1])
  expect(ids).not.toContain(editor.doc.pages[1]!.id)
  // the new scene is shown and selected; one undo takes it away
  expect(editor.pageIndex).toBe(1)
  editor.undo()
  expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
  view.unmount()
})

it("a scene's transition wedge selects the scene and opens the Animate panel", async () => {
  threeScenes()
  editor.mapDocument((d) => void (d.pages[2]!.transition = { effect: 'fade', duration: 500 }))
  const view = strip()
  flushSync()
  const wedges = view.container.querySelectorAll<HTMLButtonElement>('[data-scene-transition]')
  expect(wedges).toHaveLength(1)
  await fireEvent.click(wedges[0]!)
  expect(editor.pageIndex).toBe(2)
  expect(editor.activePanel).toBe('animate')
  view.unmount()
})
