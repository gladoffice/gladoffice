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
  vi.stubGlobal(
    'MediaRecorder',
    class {
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start() {}
      stop() {
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1])]) })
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
})
