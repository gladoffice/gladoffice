// SPDX-License-Identifier: Apache-2.0
// Why a video does not open, and a picture the browser cannot decode (docs/spec/viewers.md,
// Video): the container reader (Mediabunny, mocked here) tells a damaged file from a browser
// limit; the browser's <video> is a stand-in that loads or fails as told (jsdom plays nothing).
import type { EditorContext, EditorHandle, OfficeFile, Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

/** what the mocked reader finds: tracks, or a throw for a file it cannot read */
const reader: { tracks: { type: 'video' | 'audio' }[] | 'unreadable' } = { tracks: [] }
vi.mock('../src/media', () => ({
  BlobSource: class {},
  MP4: {},
  QTFF: {},
  WEBM: {},
  MATROSKA: {},
  Input: class {
    async getTracks() {
      if (reader.tracks === 'unreadable') throw new Error('unrecognizable format')
      return reader.tracks.map((t) => ({
        type: t.type,
        isVideoTrack: () => t.type === 'video',
        isAudioTrack: () => t.type === 'audio',
      }))
    }
    dispose() {}
  },
}))

/** the stop signals Save As conversions were given, each answered only when stopped */
const conversions: AbortSignal[] = []
/** the routes they were given (a GIF's carries its width and rate) */
const routes: unknown[] = []
vi.mock('../src/encode', () => ({
  encodeRange: (...args: unknown[]) => {
    const signal = args.at(-1) as AbortSignal
    conversions.push(signal)
    routes.push(args[3])
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(new Error('cancelled'))),
    )
  },
}))

/** a <video> that fires `loadedmetadata` (with this width) or `error` once given a source */
function stubVideo(outcome: 'load' | 'error', width = 64) {
  const video = realCreate.call(document, 'video') as HTMLVideoElement
  Object.defineProperty(video, 'duration', { configurable: true, get: () => 4 })
  Object.defineProperty(video, 'videoWidth', { configurable: true, get: () => width })
  Object.defineProperty(video, 'videoHeight', { configurable: true, get: () => (width ? 48 : 0) })
  Object.defineProperty(video, 'src', {
    configurable: true,
    get: () => '',
    set: () =>
      queueMicrotask(() =>
        outcome === 'load'
          ? video.onloadedmetadata?.(new Event('loadedmetadata'))
          : video.onerror?.(new Event('error')),
      ),
  })
  video.pause = () => {}
  video.load = () => {}
  return video
}

const realCreate = Document.prototype.createElement
let video: HTMLVideoElement
let container: HTMLElement
beforeEach(() => {
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'video' ? video : realCreate.call(document, tag)) as typeof document.createElement)
  URL.createObjectURL = vi.fn(() => 'blob:clip')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.restoreAllMocks()
  container?.remove()
})

async function open() {
  const context: EditorContext = {
    file: {
      id: 'v',
      name: 'clip.mp4',
      bytes: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      mimeType: 'video/mp4',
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
  }
  container = document.createElement('div')
  document.body.append(container)
  let handle: EditorHandle | null = null
  const opened = await mountEditor(container, context).then(
    (h) => ((handle = h), true),
    () => false,
  )
  flushSync()
  return { context, opened, handle: handle as EditorHandle | null }
}

test('closing the viewer cancels a Save As in progress', async () => {
  reader.tracks = [{ type: 'video' }, { type: 'audio' }]
  video = stubVideo('load', 64)
  const { handle } = await open()
  // jsdom encodes nothing, so GIF is the format offered; Save As hears the viewer's stop,
  // which cancels a WebM or MP4 conversion (encode.ts); an AI's save asks no options
  const saving = handle!.save({ format: 'gif', agent: true }).catch(() => 'stopped')
  await vi.waitFor(() => expect(conversions).toHaveLength(1))
  expect(conversions[0]!.aborted).toBe(false)
  handle!.dispose()
  expect(conversions[0]!.aborted).toBe(true)
  expect(await saving).toBe('stopped')
})

test('Save As GIF asks the width and frame rate; Cancel writes nothing; an AI save takes the last', async () => {
  reader.tracks = [{ type: 'video' }]
  video = stubVideo('load', 64)
  const { handle } = await open()
  const dialog = () =>
    vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-vv-gif]')
      expect(found).not.toBeNull()
      return found!
    })
  const before = routes.length
  const cancelled = handle!.save({ format: 'gif' })
  const asked = await dialog()
  expect(asked.textContent).toContain('Width')
  expect(asked.textContent).toContain('Frame rate')
  asked
    .querySelector<HTMLButtonElement>('.gladoffice-dialog-actions button[type="button"]')!
    .click()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  expect(routes).toHaveLength(before)
  expect(container.querySelector('[data-vv-gif]')).toBeNull()

  // 720 px at 24 fps, picked in the shared Selects
  void handle!.save({ format: 'gif' }).catch(() => {})
  const shown = await dialog()
  for (const [field, value] of [
    ['[data-vv-gif-width]', '720'],
    ['[data-vv-gif-fps]', '24'],
  ] as const) {
    shown.querySelector<HTMLElement>(field)!.click()
    flushSync()
    document.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)!.click()
    flushSync()
  }
  shown.querySelector<HTMLButtonElement>('[data-vv-gif-save]')!.click()
  await vi.waitFor(() => expect(routes).toHaveLength(before + 1))
  expect(routes.at(-1)).toEqual({ kind: 'gif', width: 720, fps: 24 })
  // an AI's save asks nothing and takes the values chosen last
  void handle!.save({ format: 'gif', agent: true }).catch(() => {})
  await vi.waitFor(() => expect(routes).toHaveLength(before + 2))
  expect(container.querySelector('[data-vv-gif]')).toBeNull()
  expect(routes.at(-1)).toEqual({ kind: 'gif', width: 720, fps: 24 })
  handle!.dispose()
  // the dialog's chunk and the shared Select compile on first use
}, 60_000)

test('a file the reader cannot read or that has no track fails as damaged, not as a browser limit', async () => {
  for (const tracks of ['unreadable', []] as (typeof reader)['tracks'][]) {
    reader.tracks = tracks
    video = stubVideo('error')
    const { context, opened } = await open()
    expect(opened).toBe(false)
    expect(context.onOpenFailed).toHaveBeenCalledWith(
      'This file looks damaged or is not a video',
      false,
    )
    container.remove()
  }
})

test('a readable video the browser cannot play fails as a browser limit', async () => {
  reader.tracks = [{ type: 'video' }, { type: 'audio' }]
  video = stubVideo('error')
  const { context, opened } = await open()
  expect(opened).toBe(false)
  expect(context.onOpenFailed).toHaveBeenCalledWith(
    'This video cannot be played in this browser',
    true,
  )
})

test('the frame grab is off while the picture cannot be decoded, on when it shows', async () => {
  const grabs = () =>
    ['Save frame as PNG', 'Edit frame in Image'].map(
      (label) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.disabled,
    )
  reader.tracks = [{ type: 'video' }, { type: 'audio' }]
  video = stubVideo('load', 0)
  await open()
  expect(grabs()).toEqual([true, true])
  container.remove()
  video = stubVideo('load', 64)
  await open()
  expect(grabs()).toEqual([false, false])
})

test('a video whose picture the browser cannot decode opens with a note on the stage and its controls', async () => {
  const note = () => container.querySelector('[data-vv-note]')?.textContent?.trim()
  // HEVC with sound: the sound still plays
  reader.tracks = [{ type: 'video' }, { type: 'audio' }]
  video = stubVideo('load', 0)
  const { context, opened } = await open()
  expect(opened).toBe(true)
  expect(context.onOpenFailed).not.toHaveBeenCalled()
  await vi.waitFor(() =>
    expect(note()).toBe("This browser cannot show this video's picture; the sound still plays"),
  )
  expect(container.querySelector('[data-vv-note]')!.getAttribute('role')).toBe('status')
  expect(container.querySelector('[aria-label="Play"]')).not.toBeNull()
  container.remove()
  // no sound track
  reader.tracks = [{ type: 'video' }]
  video = stubVideo('load', 0)
  await open()
  await vi.waitFor(() => expect(note()).toBe("This browser cannot show this video's picture"))
  container.remove()
  // sound alone in an MP4, and a picture the browser draws: no note
  for (const [tracks, width] of [
    [[{ type: 'audio' }], 0],
    [[{ type: 'video' }, { type: 'audio' }], 64],
  ] as const) {
    reader.tracks = [...tracks]
    video = stubVideo('load', width)
    await open()
    await new Promise((r) => setTimeout(r, 20))
    flushSync()
    expect(note()).toBeUndefined()
    container.remove()
  }
})

test("the video reports its playback to the tab and takes the tab's commands", async () => {
  reader.tracks = [{ type: 'video' }, { type: 'audio' }]
  video = stubVideo('load', 64)
  // jsdom plays nothing: play and pause change the state and send their events
  let paused = true
  let time = 0
  Object.defineProperty(video, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(video, 'currentTime', {
    configurable: true,
    get: () => time,
    set: (value: number) => {
      time = value
      video.dispatchEvent(new Event('seeked'))
    },
  })
  video.play = async () => {
    paused = false
    video.dispatchEvent(new Event('play'))
  }
  video.pause = () => {
    paused = true
    video.dispatchEvent(new Event('pause'))
  }
  const { context, handle } = await openHandle()
  await video.play()
  expect(context.onPlaying).toHaveBeenLastCalledWith(true, {
    paused: false,
    position: 0,
    length: 4,
    seekable: true,
  })
  handle.playback!({ action: 'pause' })
  expect(context.onPlaying).toHaveBeenLastCalledWith(
    false,
    expect.objectContaining({ paused: true }),
  )
  handle.playback!({ action: 'seek', position: 3 })
  expect(time).toBe(3)
  handle.playback!({ action: 'play' })
  await Promise.resolve()
  expect(paused).toBe(false)
  handle.playback!({ action: 'stop' })
  expect(paused).toBe(true)
  expect(time).toBe(0)
  expect(context.onPlaying).toHaveBeenLastCalledWith(false)
  handle.dispose()
})

async function openHandle() {
  const context: EditorContext = {
    file: {
      id: 'v',
      name: 'clip.mp4',
      bytes: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      mimeType: 'video/mp4',
      lastModified: 1,
    } as OfficeFile,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onPlaying: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
  }
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, context)
  flushSync()
  return { context, handle }
}
