// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A recorded talk's camera picture on the preview stage (docs/spec/video.md, 11, Still).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import PreviewStage from './PreviewStage.svelte'
import { timeline } from './state.svelte'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const sizes = { clientWidth: 1000, clientHeight: 500 }
beforeEach(() => {
  // jsdom lays nothing out
  for (const [key, value] of Object.entries(sizes))
    Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => value })
})
afterEach(() => {
  for (const key of Object.keys(sizes))
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key]
  timeline.stopPreview()
  vi.unstubAllGlobals()
})

it("the camera's picture is drawn once more above the moving scene, and only while it moves", () => {
  // jsdom has no CSS.escape
  vi.stubGlobal('CSS', { escape: (s: string) => s })
  const picture = (id: string) => ({
    ...createMedia({ kind: 'video', src: 'data:video/webm;base64,AA==', mimeType: 'video/webm' }),
    id,
    clip: { muted: true as const, still: true as const },
  })
  const pages = ['one', 'two'].map((id) => ({
    ...createPage(),
    advanceAfter: 2000,
    elements: [createShape({ width: 10, height: 10 }), picture(id)],
  }))
  pages[1]!.transition = { effect: 'push', duration: 500 }
  editor.loadDoc({ ...createDocument({ width: 1000, height: 500 }), kind: 'video', pages })
  timeline.length = 4000
  const view = render(PreviewStage, { full: true })
  const drawn = () =>
    [...view.container.querySelectorAll<HTMLElement>('[data-el-id="two"]')].map(
      (el) => el.dataset.drawnAbove === undefined,
    )
  timeline.seek(2200)
  flushSync()
  expect(drawn()).toEqual([false, true])
  timeline.seek(3000)
  flushSync()
  expect(drawn()).toEqual([true])
  // a black screen of the talk lies over it: it stays under that, on the scene
  const black = createShape({ width: 1000, height: 500, time: { end: 1000 } })
  const covered = [pages[0]!, { ...pages[1]!, elements: [...pages[1]!.elements, black] }]
  editor.loadDoc({ ...editor.doc, pages: structuredClone(covered) })
  timeline.length = 4000
  timeline.seek(2200)
  flushSync()
  expect(drawn()).toEqual([true])
})
