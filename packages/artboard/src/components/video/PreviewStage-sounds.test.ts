// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A scene's sounds in the preview (docs/spec/video.md, 11): a scene the playhead plays into
// sounds from its start, even when the playhead's step lands past it (behind its tab the
// playhead moves ten times a second; docs/spec/shell.md, Background tabs rest).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import PreviewStage from './PreviewStage.svelte'
import { timeline } from './state.svelte'

const played = vi.hoisted(() => [] as unknown[])
vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    prepare() {},
    play: (sound: unknown) => played.push(sound),
    close() {},
    muted: false,
  }),
  previewSound: vi.fn(),
}))
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  played.length = 0
  // the playhead moves only where the test puts it
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  timeline.stopPreview()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it("a scene played into sounds its transition, though the playhead's step lands past its start", () => {
  const doc = { ...createDocument({ width: 1000, height: 500 }), kind: 'video' as const }
  doc.pages = [0, 1].map((n) => ({
    ...createPage(),
    advanceAfter: 2000,
    elements: [createShape({ x: 10, y: 10 })],
    ...(n === 1 ? { transitionSound: 'coin' as const } : {}),
  }))
  editor.loadDoc(doc)
  timeline.length = 4000
  render(PreviewStage, { full: true })
  timeline.seek(1970)
  timeline.play()
  flushSync()
  expect(played).toEqual([])
  timeline.playhead = 2070
  flushSync()
  expect(played).toEqual(['coin'])

  // a seek into a scene while playing (the tab's slider) sounds from where it lands
  timeline.seek(1000)
  timeline.play()
  flushSync()
  timeline.seek(2500)
  timeline.play()
  flushSync()
  expect(played).toEqual(['coin'])
})
