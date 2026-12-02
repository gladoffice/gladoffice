// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video or audio file as a media element (docs/spec/editors.md, Video and audio).
import { afterEach, expect, it, vi } from 'vitest'
import { mediaFromFile } from './import'

const codecs = vi.hoisted(() => ({
  value: null as { video: string | null; audio: string | null } | null,
}))
vi.mock('./probe', () => ({ probeCodecs: async () => codecs.value }))

afterEach(() => vi.restoreAllMocks())

it('an MP4 with sound and no picture is added as audio, not as a blank video', async () => {
  // the browser reads it and seeks, but there is no picture (videoWidth 0)
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v)
      queueMicrotask(() => {
        this.onloadedmetadata?.(new Event('loadedmetadata'))
        this.onseeked?.(new Event('seeked'))
      })
  })
  vi.spyOn(proto, 'currentTime', 'set').mockImplementation(() => {})
  codecs.value = { video: null, audio: 'aac' }
  const file = new File(['sound only'], 'interview.mp4', { type: 'video/mp4' })
  expect(await mediaFromFile(file, 1920)).toMatchObject({
    type: 'media',
    kind: 'audio',
    mimeType: 'audio/mp4',
    name: 'interview',
  })
  // a picture track the browser shows no picture of stays a video, as before
  codecs.value = { video: 'avc', audio: 'aac' }
  expect(await mediaFromFile(file, 1920)).toMatchObject({ kind: 'video' })
})

it('a video file that cannot be decoded is not a video', async () => {
  // the browser fails to read it: the element reports an error once given its source
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v) queueMicrotask(() => this.onerror?.(new Event('error')))
  })
  const file = new File(['not a video at all'], 'fake.mp4', { type: 'video/mp4' })
  expect(await mediaFromFile(file, 1920)).toBeNull()
})
