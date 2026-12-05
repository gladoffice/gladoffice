// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The timeline's transport and window keys (docs/spec/video.md, 3): Back to start, the
// timeline zoom, the fold, Space, and Esc for the preview and a selected audio clip.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import Timeline from './Timeline.svelte'
import { timeline } from './state.svelte'
import { templateMusicReady, waitForTemplateMusic } from '../template-music-wait.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(() => {
  timeline.stopPreview()
  timeline.clip = null
  document.body.replaceChildren()
})

const loadVideo = () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  editor.loadDoc(doc)
  timeline.collapsed = false
}

const space = (target: Element | Document = document.body) =>
  fireEvent.keyDown(target, { key: ' ', code: 'Space' })

it('Back to start puts the playhead at 0 and shows that frame', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  timeline.seek(4200)
  timeline.stopPreview()
  await fireEvent.click(view.getByRole('button', { name: 'Back to start' }))
  expect(timeline.playhead).toBe(0)
  expect(timeline.previewing).toBe(true)
  view.unmount()
})

it('the timeline zoom buttons multiply and divide the zoom by 1.5', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  timeline.setZoom(40)
  await fireEvent.click(view.getByRole('button', { name: 'Zoom timeline in' }))
  expect(timeline.zoom).toBeCloseTo(60)
  await fireEvent.click(view.getByRole('button', { name: 'Zoom timeline out' }))
  await fireEvent.click(view.getByRole('button', { name: 'Zoom timeline out' }))
  expect(timeline.zoom).toBeCloseTo(40 / 1.5)
  view.unmount()
})

it('Hide timeline folds the desktop tracks away and Show timeline brings them back', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  expect(view.container.querySelector('[data-ruler]')).toBeTruthy()
  await fireEvent.click(view.getByRole('button', { name: 'Hide timeline' }))
  expect(timeline.collapsed).toBe(true)
  expect(view.container.querySelector('[data-ruler]')).toBeNull()
  await fireEvent.click(view.getByRole('button', { name: 'Show timeline' }))
  expect(timeline.collapsed).toBe(false)
  expect(view.container.querySelector('[data-ruler]')).toBeTruthy()
  view.unmount()
})

it('Space plays and pauses, but not on a button or while typing', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  await space()
  expect(timeline.playing).toBe(true)
  expect(timeline.previewing).toBe(true)
  await space()
  expect(timeline.playing).toBe(false)
  // Space on a button presses the button
  await space(view.getByRole('button', { name: 'Back to start' }))
  expect(timeline.playing).toBe(false)
  // Space in a field types a space
  const field = view.getByRole('textbox', { name: 'Scene length (s)' })
  await space(field)
  expect(timeline.playing).toBe(false)
  view.unmount()
})

it('Play goes on into the next scene while the canvas measures it, and an edit stops it', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 1000
  const next = createPage('#ffffff')
  next.advanceAfter = 1000
  next.elements = [createShape({ id: 'box', x: 0, y: 0, width: 100, height: 100 })]
  doc.pages.push(next)
  editor.loadDoc(doc)
  timeline.collapsed = false
  const view = render(Timeline)
  flushSync()
  timeline.play()
  timeline.playhead = 1200
  flushSync()
  // the playhead's scene comes on the editing canvas under the stage...
  expect(editor.pageIndex).toBe(1)
  // ...which writes what it measures there (a text height, a picture's aspect): no edit
  editor.updateElements(['box'], (el) => void (el.height = 120), { noHistory: true })
  flushSync()
  expect(timeline.playing).toBe(true)
  expect(timeline.previewing).toBe(true)
  // the user's own edit returns to the editing canvas
  editor.updateElements(['box'], (el) => void (el.height = 140))
  flushSync()
  expect(timeline.playing).toBe(false)
  expect(timeline.previewing).toBe(false)
  view.unmount()
})

it('Esc leaves the preview for the editing canvas', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  timeline.seek(3000)
  expect(timeline.previewing).toBe(true)
  await fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(timeline.previewing).toBe(false)
  view.unmount()
})

it('Esc in the tracks drops the selected audio clip', async () => {
  loadVideo()
  editor.mapDocument(
    (d) =>
      void (d.audio = [
        {
          id: 'a1',
          track: 'music',
          name: 'Tune',
          src: 'data:audio/wav;base64,AA==',
          start: 0,
          duration: 4000,
        },
      ]),
  )
  const view = render(Timeline)
  flushSync()
  timeline.clip = 'a1'
  flushSync()
  const tracks = view.getByRole('group', { name: 'Tracks' })
  const clip = tracks.querySelector('[data-clip="a1"]')!
  expect(clip.getAttribute('aria-pressed')).toBe('true')
  await fireEvent.keyDown(tracks, { key: 'Escape' })
  expect(timeline.clip).toBeNull()
  expect(clip.getAttribute('aria-pressed')).toBe('false')
  expect(editor.doc.audio).toMatchObject([{ id: 'a1', start: 0, duration: 4000 }])
  view.unmount()
})

it("the timeline is audible for the shell's tab only with something to hear, a template's music on its way included", async () => {
  // docs/spec/shell.md, Playback control on the tab
  loadVideo()
  const view = render(Timeline)
  flushSync()
  expect(timeline.audible).toBe(false)
  const clip = {
    id: 'm1',
    track: 'music' as const,
    src: 'whoosh',
    name: 'Music',
    start: 0,
    duration: 4000,
  }
  let settle: () => void = () => {}
  waitForTemplateMusic(
    [clip],
    editor.doc,
    editor.past,
    new Promise<void>((done) => (settle = done)),
  )
  flushSync()
  expect(timeline.audible).toBe(true)
  settle()
  await templateMusicReady()
  flushSync()
  expect(timeline.audible).toBe(false)
  view.unmount()
})
