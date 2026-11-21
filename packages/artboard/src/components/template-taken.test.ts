// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A template's music on its way (docs/spec/video.md, 1, Templates with sound and captions):
// the Music lane shows the clip at its place, loading, from the moment the template is
// applied until it joins the document; undoing the apply hides it.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import type { AudioClip } from '../types'
import { createDocument } from '../utils/factory'
import { templateApplied } from '../utils/template-sound'
import { audioLanes } from '../video/rows'
import { startTemplateMusic } from './template-taken'
import { templateMusicReady } from './template-music-wait.svelte'
import AudioLanes from './video/AudioLanes.svelte'

// the renderer, held until a test lets it finish
const held = vi.hoisted(() => ({ finish: null as null | (() => void) }))
vi.mock('../agent/video-audio', () => ({
  templatePieceAudio: () => (piece: string) =>
    new Promise((resolve) => {
      held.finish = () =>
        resolve({ src: 'data:audio/mpeg;base64,AA==', name: piece, duration: 30_000 })
    }),
}))
vi.mock('../video/preview-audio', async (load) => ({
  ...(await load<typeof import('../video/preview-audio')>()),
  clipSamples: vi.fn(async () => null),
}))

const raf = globalThis.requestAnimationFrame
beforeEach(() => {
  globalThis.requestAnimationFrame = ((f: FrameRequestCallback) => (f(0), 1)) as never
  held.finish = null
})
afterEach(() => {
  globalThis.requestAnimationFrame = raf
  document.body.replaceChildren()
})

const MUSIC: AudioClip = {
  id: 'music',
  track: 'music',
  src: '',
  piece: 'house-14',
  name: 'Voltage Sails',
  start: 2000,
  duration: 6000,
}

function video() {
  const doc = { ...createDocument({ width: 1080, height: 1920 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  editor.loadDoc(doc)
  const props = () => ({
    lanes: audioLanes(editor.doc),
    px: (ms: number) => ms / 10,
    label: 168,
    ends: [10_000],
    onAddClip: vi.fn(),
  })
  const view = render(AudioLanes, props())
  return { view, refresh: () => view.rerender(props()) }
}

const loading = () => document.querySelector<HTMLElement>('[data-clip-loading="music"]')

it('shows the template music clip loading in its lane at once, until it joins', async () => {
  const { refresh } = video()
  startTemplateMusic([MUSIC], { token: templateApplied(), base: editor.doc })
  flushSync()
  // at once, at its place on the Music lane, with its name, busy
  const block = loading()!
  expect(block.closest('[data-audio-lane]')?.getAttribute('data-audio-lane')).toBe('music')
  expect(block.style.left).toBe('200px')
  expect(block.style.width).toBe('600px')
  expect(block.getAttribute('aria-busy')).toBe('true')
  expect(block.textContent).toContain('Voltage Sails')
  expect(editor.doc.audio ?? []).toEqual([])
  let ready = false
  void templateMusicReady().then(() => (ready = true))
  await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'), { timeout: 20_000 })
  expect(ready).toBe(false)
  held.finish!()
  await templateMusicReady()
  await refresh()
  flushSync()
  // the clip is in the document and in its lane, and the loading block is gone
  expect(editor.doc.audio?.map((c) => c.id)).toEqual(['music'])
  expect(document.querySelector('[data-clip="music"]')).not.toBeNull()
  expect(loading()).toBeNull()
})

it('an undone apply shows no loading music', async () => {
  video()
  editor.mapDocument((d) => void (d.name = 'Applied'))
  startTemplateMusic([MUSIC], { token: templateApplied(), base: editor.doc })
  flushSync()
  expect(loading()).not.toBeNull()
  editor.undo()
  flushSync()
  expect(loading()).toBeNull()
  editor.redo()
  flushSync()
  expect(loading()).not.toBeNull()
  await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'), { timeout: 20_000 })
  held.finish!()
  await templateMusicReady()
})

it('a sync without an undo step keeps the music loading, a new step drops it', async () => {
  video()
  startTemplateMusic([MUSIC], { token: templateApplied(), base: editor.doc })
  // text measured after the first draw replaces the applied state without a step
  editor.mapDocument((d) => void (d.name = 'Measured'), { noHistory: true })
  flushSync()
  expect(loading()).not.toBeNull()
  // a step made since: the music would not join it (components/video/template-music.ts)
  editor.mapDocument((d) => void (d.name = 'Edited'))
  flushSync()
  expect(loading()).toBeNull()
  await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'), { timeout: 20_000 })
  held.finish!()
  await templateMusicReady()
})
