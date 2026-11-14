// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Play full screen, not Present, in a video (docs/spec/video.md, 2).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { DocKind } from '../../types'
import { createDocument } from '../../utils/factory'
import StatusBar from '../panels/StatusBar.svelte'
import TopBar from '../toolbar/TopBar.svelte'
import { pageItems } from '../canvas/contextMenu'
import { ui } from '../uiState.svelte'
import PlayFullScreen from './PlayFullScreen.svelte'
import { timeline } from './state.svelte'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({ prepare() {}, play() {}, close() {}, muted: false }),
  previewSound: vi.fn(),
}))
vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
vi.setConfig({ testTimeout: 30_000 })
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

afterEach(() => {
  ui.presenting = false
  timeline.stopPreview()
  document.body.replaceChildren()
})

const load = (kind: DocKind) => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind }
  doc.pages[0]!.advanceAfter = 4000
  editor.loadDoc(doc)
}

it("a video's Present reads Play full screen, a design's Present", () => {
  for (const kind of ['video', 'design'] as const) {
    load(kind)
    const name = kind === 'video' ? 'Play full screen' : 'Present'
    const top = render(TopBar)
    flushSync()
    const topButton = top.getByRole('button', { name })
    const status = render(StatusBar)
    flushSync()
    const title = `${name === 'Present' ? 'Present full screen' : name} (Ctrl+Alt+P)`
    expect(topButton.getAttribute('title')).toBe(title)
    expect(document.querySelector('[data-status-present]')?.getAttribute('aria-label')).toBe(name)
    const menu = pageItems().flatMap((i) => (i !== 'divider' && 'label' in i ? [i.label] : []))
    expect(menu).toContain(name)
    expect(menu).not.toContain(kind === 'video' ? 'Present' : 'Play full screen')
    top.unmount()
    status.unmount()
  }
})

it('Play full screen plays the video from the playhead over the window and Escape returns', () => {
  load('video')
  timeline.length = 4000
  timeline.seek(1500)
  timeline.stopPreview()
  ui.presenting = true
  const view = render(PlayFullScreen)
  flushSync()
  expect(timeline.playing).toBe(true)
  expect(timeline.fullscreen).toBe(true)
  expect(view.container.querySelector('[data-play-full-screen] [data-preview-stage]')).toBeTruthy()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(ui.presenting).toBe(false)
  expect(timeline.playing).toBe(false)
  view.unmount()
  expect(timeline.fullscreen).toBe(false)
})
