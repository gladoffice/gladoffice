// SPDX-License-Identifier: Apache-2.0
// Save As MP4 through MediaRecorder (docs/spec/viewers.md, Video › Save As): Opus sound is
// told even when the recording ends with the video, when Chromium's `ended` has already
// taken the captured tracks away (jsdom plays nothing: the video and recorder are stand-ins).
import { afterEach, expect, test, vi } from 'vitest'
import { encodeRange } from '../src/encode'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('closing the viewer stops a MediaRecorder Save As and its hidden video', async () => {
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v) queueMicrotask(() => this.onloadeddata?.(new Event('loadeddata')))
  })
  vi.spyOn(proto, 'currentTime', 'get').mockReturnValue(0)
  vi.spyOn(proto, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(proto, 'ended', 'get').mockReturnValue(false)
  const pause = vi.spyOn(proto, 'pause').mockImplementation(() => {})
  const track = { stop: vi.fn() }
  ;(proto as unknown as { captureStream(): unknown }).captureStream = () => ({
    getAudioTracks: () => [track],
    getTracks: () => [track],
  })
  // a long part: playing never reaches its end on its own
  vi.spyOn(proto, 'play').mockImplementation(() => Promise.resolve())
  const recorders: { state: string }[] = []
  vi.stubGlobal(
    'MediaRecorder',
    class {
      state = 'inactive'
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      constructor() {
        recorders.push(this)
      }
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        this.onstop?.()
      }
    },
  )
  const closing = new AbortController()
  const saving = encodeRange(
    new Blob([]),
    'blob:clip',
    'mp4',
    { kind: 'recorder', mime: 'video/mp4;codecs=avc1,aac' },
    { start: 0, end: 600 },
    undefined,
    closing.signal,
  )
  await vi.waitFor(() => expect(recorders[0]?.state).toBe('recording'))
  closing.abort()
  await expect(saving).rejects.toThrow()
  expect(recorders[0]!.state).toBe('inactive')
  expect(track.stop).toHaveBeenCalled()
  expect(pause).toHaveBeenCalled()
  // closed while the hidden video still loads: no recording starts at all
  const early = new AbortController()
  const before = recorders.length
  const late = encodeRange(
    new Blob([]),
    'blob:clip',
    'mp4',
    { kind: 'recorder', mime: 'video/mp4;codecs=avc1,aac' },
    { start: 0, end: 600 },
    undefined,
    early.signal,
  )
  early.abort()
  await expect(late).rejects.toThrow()
  expect(recorders.slice(before).every((r) => r.state === 'inactive')).toBe(true)
})

test.each(['video', 'recorder'] as const)(
  'a %s that fails while recording ends the Save As, and no part of a file is written',
  async (which) => {
    const proto = HTMLMediaElement.prototype
    vi.spyOn(proto, 'load').mockImplementation(() => {})
    const src = Object.getOwnPropertyDescriptor(proto, 'src')!
    const setter = vi.spyOn(proto, 'src', 'set')
    const video = () => setter.mock.contexts.at(-1) as HTMLMediaElement
    setter.mockImplementation(function (this: HTMLMediaElement, v: string) {
      src.set!.call(this, v)
      if (v) queueMicrotask(() => this.onloadeddata?.(new Event('loadeddata')))
    })
    vi.spyOn(proto, 'currentTime', 'get').mockReturnValue(0)
    vi.spyOn(proto, 'readyState', 'get').mockReturnValue(4)
    let ended = false
    vi.spyOn(proto, 'ended', 'get').mockImplementation(() => ended)
    vi.spyOn(proto, 'pause').mockImplementation(() => {})
    vi.spyOn(proto, 'play').mockImplementation(() => Promise.resolve())
    ;(proto as unknown as { captureStream(): unknown }).captureStream = () => ({
      getAudioTracks: () => [],
      getTracks: () => [],
    })
    const recorders: { state: string; fail(): void }[] = []
    vi.stubGlobal(
      'MediaRecorder',
      class {
        state = 'inactive'
        ondataavailable: ((e: { data: Blob }) => void) | null = null
        onstop: (() => void) | null = null
        onerror: ((e: Event) => void) | null = null
        constructor() {
          recorders.push(this)
        }
        start() {
          this.state = 'recording'
        }
        stop() {
          this.state = 'inactive'
          this.onstop?.()
        }
        fail() {
          this.ondataavailable?.({ data: new Blob(['part']) })
          this.onerror?.(new Event('error'))
          this.stop()
        }
      },
    )
    const saving = encodeRange(
      new Blob([]),
      'blob:clip',
      'mp4',
      { kind: 'recorder', mime: 'video/mp4;codecs=avc1,aac' },
      { start: 0, end: 600 },
    )
    const settled = saving.then(
      () => 'written',
      () => 'failed',
    )
    await vi.waitFor(() => expect(recorders[0]?.state).toBe('recording'))
    if (which === 'video') video().onerror?.(new Event('error'))
    else {
      recorders[0]!.fail()
      ended = true
      video().onended?.(new Event('ended'))
    }
    const waited = new Promise((resolve) => setTimeout(() => resolve('still waiting'), 200))
    expect(await Promise.race([settled, waited])).toBe('failed')
    expect(recorders[0]!.state).toBe('inactive')
  },
)

test('closing the viewer stops a GIF Save As between frames', async () => {
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v) queueMicrotask(() => this.onloadeddata?.(new Event('loadeddata')))
  })
  vi.spyOn(proto, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(proto, 'duration', 'get').mockReturnValue(600)
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(64)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(48)
  let seeks = 0
  // each seek takes a few ms, as a real one does: the 9,000 frames of the part take long
  vi.spyOn(proto, 'currentTime', 'set').mockImplementation(function (this: HTMLMediaElement) {
    seeks++
    setTimeout(() => this.dispatchEvent(new Event('seeked')), 5)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  } as unknown as RenderingContext)
  const closing = new AbortController()
  const saving = encodeRange(
    new Blob([]),
    'blob:clip',
    'gif',
    { kind: 'gif' },
    { start: 0, end: 600 },
    undefined,
    closing.signal,
  )
  await vi.waitFor(() => expect(seeks).toBeGreaterThan(2))
  closing.abort()
  await expect(saving).rejects.toThrow()
  const after = seeks
  await new Promise((r) => setTimeout(r, 20))
  expect(seeks).toBe(after)
})

test('the recorder tells Opus sound when the part ends with the video', async () => {
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v) queueMicrotask(() => this.onloadeddata?.(new Event('loadeddata')))
  })
  vi.spyOn(proto, 'currentTime', 'get').mockReturnValue(0)
  vi.spyOn(proto, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(proto, 'ended', 'get').mockReturnValue(true)
  vi.spyOn(proto, 'pause').mockImplementation(() => {})
  let audio: MediaStreamTrack[] = [{ stop() {} } as MediaStreamTrack]
  const stream = {
    getAudioTracks: () => audio,
    getTracks: () => audio,
  }
  ;(proto as unknown as { captureStream(): unknown }).captureStream = () => stream
  vi.spyOn(proto, 'play').mockImplementation(function (this: HTMLMediaElement) {
    // the whole file plays to its end; Chromium's `ended` removes the captured tracks
    queueMicrotask(() => {
      audio = []
      this.onended?.(new Event('ended'))
    })
    return Promise.resolve()
  })
  // Chromium's recording: moov > mvhd (version 0) with the clock in its two times
  const moov = Buffer.alloc(28)
  moov.writeUInt32BE(28, 0)
  moov.write('moov', 4)
  moov.writeUInt32BE(20, 8)
  moov.write('mvhd', 12)
  moov.writeUInt32BE(0xe5000000, 20)
  moov.writeUInt32BE(0xe5000001, 24)
  vi.stubGlobal(
    'MediaRecorder',
    class {
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start() {}
      stop() {
        this.ondataavailable?.({ data: new Blob([moov]) })
        this.onstop?.()
      }
    },
  )
  const out = await encodeRange(
    new Blob([]),
    'blob:clip',
    'mp4',
    { kind: 'recorder', mime: 'video/mp4;codecs=avc1,opus' },
    { start: 0, end: 5 },
  )
  expect(out.notices).toEqual([{ key: 'opusSound', params: {} }])
  // no export time (video.md, 4, No export time in the MP4)
  expect(Buffer.from(out.bytes).readBigUInt64BE(20)).toBe(0n)
})
