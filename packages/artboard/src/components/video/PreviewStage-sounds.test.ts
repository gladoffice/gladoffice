// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A scene's sounds in the preview (docs/spec/video.md, 11): a scene the playhead plays into
// sounds from its start, even when the playhead's step lands past it (behind its tab the
// playhead moves ten times a second; docs/spec/shell.md, Background tabs rest); and a Voice
// recording's preview sounds nothing (video.md, 3, Audio rows).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { planVideo } from '../../export/video/plan'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip, MediaElement } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { addClipMenu } from './addClip'
import PreviewStage from './PreviewStage.svelte'
import { syncStageMedia } from './stage-media'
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
const clipsStarted = vi.hoisted(() => [] as number[])
vi.mock('../../video/preview-audio', () => ({
  previewAudio: () => ({
    start: (_clips: unknown, at: number) => void clipsStarted.push(at),
    join: (_clips: unknown, at: number) => void clipsStarted.push(at),
    stop() {},
    close() {},
  }),
}))
const menu = vi.hoisted(() => ({
  options: null as null | { onRecordStart?(at: number): void; onRecordStop?(): void },
}))
vi.mock('./audio/open', () => ({
  openAddClip: (_lane: string, options: typeof menu.options) => {
    menu.options = options
    return () => {}
  },
}))
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  played.length = 0
  clipsStarted.length = 0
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

it("a clip at another speed plays with the speed's pitch, as the export writes it", () => {
  const clip = {
    ...{ id: 'clip', type: 'media', kind: 'video', src: '', mimeType: 'video/mp4' },
    ...{ x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, clip: { rate: 2 } },
  } as MediaElement
  const page = { ...createPage(), advanceAfter: 2000, elements: [clip] }
  const doc = {
    ...createDocument({ width: 1000, height: 500 }),
    kind: 'video' as const,
    pages: [page],
  }
  const root = document.createElement('div')
  root.innerHTML = '<div data-el-id="clip"><video></video></div>'
  const player = root.querySelector('video')!
  vi.stubGlobal('CSS', { escape: (s: string) => s })
  const scene = planVideo(doc, { pages: [0], perPage: 2000 }).pages[0]!.timeline
  syncStageMedia(root, page, scene, 0, { playing: false, muted: false })
  expect([player.playbackRate, player.preservesPitch]).toEqual([2, false])
})

it('a Voice recording plays the preview muted: no clips, effect sounds or media sound', async () => {
  const video = {
    id: 'clip',
    type: 'media',
    kind: 'video',
    src: 'data:video/mp4;base64,AAAA',
    mimeType: 'video/mp4',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    opacity: 1,
  } as MediaElement
  const music = { id: 'm', track: 'music', name: 'Music', src: 'data:audio/wav;base64,' }
  const doc = {
    ...createDocument({ width: 1000, height: 500 }),
    kind: 'video' as const,
    audio: [{ ...music, start: 0, duration: 4000 }] as AudioClip[],
  }
  doc.pages = [0, 1].map((n) => ({
    ...createPage(),
    advanceAfter: 2000,
    elements: n === 0 ? [video] : [createShape({ x: 10, y: 10 })],
    ...(n === 1 ? { transitionSound: 'coin' as const } : {}),
  }))
  editor.loadDoc(doc)
  timeline.length = 4000
  render(PreviewStage, { full: true })
  // the timeline's own wiring of the Voice lane's Record (addClip.ts)
  addClipMenu('voice')
  await vi.waitFor(() => expect(menu.options?.onRecordStart).toBeDefined())
  menu.options!.onRecordStart!(1000)
  flushSync()
  expect([timeline.playing, timeline.muted, timeline.playhead]).toEqual([true, true, 1000])
  // jsdom's stage draws no live <video>; its clips go through syncStageMedia with the
  // timeline's muted flag (StageScene), so that call is checked on a player of its own
  const player = document.createElement('video')
  const root = document.createElement('div')
  const holder = root.appendChild(document.createElement('div'))
  holder.dataset.elId = 'clip'
  holder.append(player)
  vi.spyOn(player, 'play').mockResolvedValue(undefined)
  // jsdom has no CSS.escape
  vi.stubGlobal('CSS', { escape: (s: string) => s })
  const scene = planVideo(editor.doc, { pages: [0, 1], perPage: 2000 }).pages[0]!.timeline
  syncStageMedia(root, editor.doc.pages[0]!, scene, 0, {
    playing: timeline.playing,
    muted: timeline.muted,
  })
  expect(player.muted).toBe(true)
  timeline.playhead = 2070
  flushSync()
  expect(played).toEqual([])
  expect(clipsStarted).toEqual([])
  menu.options!.onRecordStop!()
  flushSync()
  expect(timeline.playing).toBe(false)
  // the same preview played as usual sounds
  timeline.seek(1970)
  timeline.play()
  flushSync()
  expect(clipsStarted).toEqual([1970])
  timeline.playhead = 2070
  flushSync()
  expect(played).toEqual(['coin'])
})
