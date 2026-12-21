// SPDX-License-Identifier: Apache-2.0
// The video viewer's controls (docs/spec/viewers.md, Video): seek, frame steps, the part,
// speed, sound, full screen and the frame grab, on the viewer with a stand-in <video> that
// behaves as the browser's does (jsdom plays nothing).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

/** a <video> of `duration` seconds, `width` × `height`, that fires the media events */
function fakeVideo(duration = 10, width = 64, height = 48) {
  const video = realCreate.call(document, 'video') as HTMLVideoElement
  const state = { time: 0, paused: true, rate: 1, volume: 1, muted: false }
  const fire = (type: string) => video.dispatchEvent(new Event(type))
  const prop = (name: string, get: () => unknown, set?: (v: never) => void) =>
    Object.defineProperty(video, name, { configurable: true, get, set })
  prop('duration', () => duration)
  prop('videoWidth', () => width)
  prop('videoHeight', () => height)
  prop('paused', () => state.paused)
  prop('ended', () => false)
  prop(
    'currentTime',
    () => state.time,
    (v: number) => {
      state.time = Math.min(duration, Math.max(0, v))
      fire('seeked')
    },
  )
  prop(
    'playbackRate',
    () => state.rate,
    (v: number) => {
      state.rate = v
      fire('ratechange')
    },
  )
  prop(
    'volume',
    () => state.volume,
    (v: number) => {
      state.volume = v
      fire('volumechange')
    },
  )
  prop(
    'muted',
    () => state.muted,
    (v: boolean) => {
      state.muted = v
      fire('volumechange')
    },
  )
  prop(
    'src',
    () => '',
    () => queueMicrotask(() => video.onloadedmetadata?.(new Event('loadedmetadata'))),
  )
  video.play = vi.fn(async () => {
    state.paused = false
    fire('play')
  })
  video.pause = vi.fn(() => {
    state.paused = true
    fire('pause')
  })
  video.load = () => {}
  return video
}

const realCreate = Document.prototype.createElement
const create = (tag: string) => realCreate.call(document, tag)
let video: HTMLVideoElement
let container: HTMLElement
beforeEach(() => {
  video = fakeVideo()
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'video' ? video : create(tag)) as typeof document.createElement)
  URL.createObjectURL = vi.fn(() => 'blob:clip')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.restoreAllMocks()
  container?.remove()
})

async function open(overrides: Partial<EditorContext> = {}) {
  const context: EditorContext = {
    file: {
      id: 'v',
      name: 'clip.webm',
      bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]),
      mimeType: 'video/webm',
      lastModified: 1,
    } as OfficeFile,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
    openNew: vi.fn(),
    ...overrides,
  }
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, context)
  flushSync()
  const control = <T extends HTMLElement>(label: string) =>
    container.querySelector<T>(`[aria-label="${label}"]`)!
  const button = (text: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === text,
    )!
  return { context, handle, control, button }
}

test('the position slider seeks the video and the clock follows', async () => {
  const { control } = await open()
  const slider = control<HTMLInputElement>('Position')
  slider.value = '3.5'
  slider.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(video.currentTime).toBe(3.5)
  expect(container.querySelector('[data-vv-time]')!.textContent).toBe('0:03.50 / 0:10.00')
})

test('Play plays the video and the same button then pauses it, saying which it does', async () => {
  await open()
  const play = container.querySelector<HTMLButtonElement>('[data-vv-play]')!
  expect(play.getAttribute('aria-label')).toBe('Play')
  play.click()
  await Promise.resolve()
  flushSync()
  expect(video.play).toHaveBeenCalledTimes(1)
  expect(video.paused).toBe(false)
  expect(play.getAttribute('aria-label')).toBe('Pause')
  play.click()
  flushSync()
  expect(video.pause).toHaveBeenCalledTimes(1)
  expect(video.paused).toBe(true)
  expect(play.getAttribute('aria-label')).toBe('Play')
  expect(play.title).toBe('Play')
})

test('the frame steps pause and move one frame, never past either end', async () => {
  const { control } = await open()
  await video.play()
  video.currentTime = 1
  control('Next frame').click()
  expect(video.pause).toHaveBeenCalled()
  expect(video.paused).toBe(true)
  expect(video.currentTime).toBeCloseTo(1 + 1 / 30, 9)
  control('Previous frame').click()
  control('Previous frame').click()
  expect(video.currentTime).toBeCloseTo(1 - 1 / 30, 9)
  video.currentTime = 0
  control('Previous frame').click()
  expect(video.currentTime).toBe(0)
})

test('Clear part forgets the marked part, so Save As writes the whole video again', async () => {
  const { button } = await open()
  video.currentTime = 2
  container.querySelector<HTMLButtonElement>('[data-vv-mark="start"]')!.click()
  video.currentTime = 4
  container.querySelector<HTMLButtonElement>('[data-vv-mark="end"]')!.click()
  flushSync()
  expect(container.querySelector('[data-vv-part-label]')!.textContent).toBe(
    'Part 0:02.00 – 0:04.00',
  )
  const part = container.querySelector<HTMLElement>('[data-vv-part]')!
  expect(part.style.left).toBe('20%')
  expect(part.style.width).toBe('20%')
  button('Clear part').click()
  flushSync()
  expect(container.querySelector('[data-vv-part]')).toBeNull()
  expect(container.querySelector('[data-vv-part-label]')).toBeNull()
  expect(button('Clear part')).toBeUndefined()
})

test('Speed, Mute and Volume set the video', async () => {
  const { control } = await open()
  // the shared Select: open its list, click the row
  control('Speed').click()
  flushSync()
  container.querySelector<HTMLElement>('[role="option"][data-value="1.5"]')!.click()
  flushSync()
  expect(video.playbackRate).toBe(1.5)
  control('Mute').click()
  flushSync()
  expect(video.muted).toBe(true)
  // the slider shows no sound while muted; the button now unmutes
  expect(control<HTMLInputElement>('Volume').value).toBe('0')
  control('Unmute').click()
  flushSync()
  expect(video.muted).toBe(false)
  const volume = control<HTMLInputElement>('Volume')
  volume.value = '0.35'
  volume.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(video.volume).toBe(0.35)
  expect(video.muted).toBe(false)
  // all the way down is muted
  volume.value = '0'
  volume.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(video.muted).toBe(true)
  expect(container.querySelector('[aria-label="Unmute"]')).not.toBeNull()
})

test('Full screen puts the picture full screen and the button then leaves it', async () => {
  const { control } = await open()
  const stage = container.querySelector<HTMLElement>('.vv-stage')!
  let full: Element | null = null
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full })
  stage.requestFullscreen = vi.fn(async () => {
    full = stage
    document.dispatchEvent(new Event('fullscreenchange'))
  })
  document.exitFullscreen = vi.fn(async () => {
    full = null
    document.dispatchEvent(new Event('fullscreenchange'))
  })
  control('Full screen').click()
  await Promise.resolve()
  flushSync()
  expect(stage.requestFullscreen).toHaveBeenCalledTimes(1)
  expect(document.fullscreenElement).toBe(stage)
  expect(container.querySelector('[aria-label="Full screen"]')).toBeNull()
  control('Exit full screen').click()
  await Promise.resolve()
  flushSync()
  expect(document.exitFullscreen).toHaveBeenCalledTimes(1)
  expect(document.fullscreenElement).toBeNull()
  expect(control('Full screen').getAttribute('aria-label')).toBe('Full screen')
  delete (document as { fullscreenElement?: unknown }).fullscreenElement
})

test('the frame grab saves the picture on screen as a PNG, or opens it in Image', async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const drawn: unknown[] = []
  const canvas = create('canvas') as HTMLCanvasElement
  canvas.getContext = (() => ({
    drawImage: (...args: unknown[]) => drawn.push(args),
  })) as never
  canvas.toBlob = (done: BlobCallback, type?: string) => {
    expect(type).toBe('image/png')
    done(new Blob([png]))
  }
  vi.mocked(document.createElement).mockImplementation(((tag: string) =>
    tag === 'canvas' ? canvas : tag === 'video' ? video : create(tag)) as never)
  const { context, control } = await open()
  video.currentTime = 1.5
  control('Save frame as PNG').click()
  // the grab loads the encoder module on first use
  await vi.waitFor(() => expect(context.exportFile).toHaveBeenCalled(), { timeout: 10_000 })
  const saved = vi.mocked(context.exportFile).mock.calls[0]![0]
  expect(saved).toMatchObject({ name: 'clip-1_50s.png', mimeType: 'image/png' })
  expect([...saved.bytes]).toEqual([...png])
  // the canvas is the video's size and the frame is drawn at its corner
  expect([canvas.width, canvas.height]).toEqual([64, 48])
  expect(drawn).toEqual([[video, 0, 0]])
  control('Edit frame in Image').click()
  await vi.waitFor(() => expect(context.openNew).toHaveBeenCalled())
  expect(context.openNew).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'clip-1_50s.png', mimeType: 'image/png' }),
  )
  expect(context.exportFile).toHaveBeenCalledTimes(1)
  // a frame that cannot be saved says why, until the next one
  const alert = () => container.querySelector('[role="alert"]')?.textContent
  vi.mocked(context.exportFile).mockRejectedValueOnce(new Error('The disk is full'))
  control('Save frame as PNG').click()
  await vi.waitFor(() => expect(alert()).toBe('The disk is full'))
  control('Save frame as PNG').click()
  await vi.waitFor(() => expect(alert()).toBeUndefined())
})

test('without a way to open tabs there is no Edit frame button', async () => {
  const { control } = await open({ openNew: undefined })
  expect(control('Edit frame in Image')).toBeNull()
  expect(control('Save frame as PNG')).not.toBeNull()
})
