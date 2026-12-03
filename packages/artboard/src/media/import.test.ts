// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video or audio file as a media element (docs/spec/editors.md, Video and audio).
import { afterEach, expect, it, vi } from 'vitest'
import { mediaFromFile } from './import'
import { clipFromAudio } from '../video/clips'

const codecs = vi.hoisted(() => ({
  value: null as { video: string | null; audio: string | null; container?: string } | null,
  /** what the container says of the length (a recording whose metadata says none) */
  duration: undefined as number | undefined,
}))
vi.mock('./probe', () => ({
  probeCodecs: async () => codecs.value,
  probeMedia: async () => ({ audio: true, duration: codecs.duration }),
}))

afterEach(() => vi.restoreAllMocks())

/** the browser reads every file and seeks, but shows no picture (videoWidth 0) */
function noPicture() {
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
}

it('an MP4 with sound and no picture is added as audio, not as a blank video', async () => {
  noPicture()
  codecs.value = { video: null, audio: 'aac', container: 'video/mp4' }
  const file = new File(['sound only'], 'interview.mp4', { type: 'video/mp4' })
  const media = await mediaFromFile(file, 1920)
  expect(media).toMatchObject({
    type: 'media',
    kind: 'audio',
    mimeType: 'audio/mp4',
    name: 'interview',
  })
  // an audio data URL, as the video's Music lane takes (video/clips.ts)
  expect(media!.src).toMatch(/^data:audio\/mp4;base64,/)
  // a WebM with sound only stays WebM (PowerPoint gets no .m4a of WebM bytes), by what its
  // container is, whatever its name says
  const webm = new File(['sound only'], 'interview.mp4', { type: 'video/webm' })
  codecs.value = { video: null, audio: 'opus', container: 'video/webm' }
  const voice = await mediaFromFile(webm, 1920)
  expect(voice).toMatchObject({ kind: 'audio', mimeType: 'audio/webm' })
  expect(voice!.src).toMatch(/^data:audio\/webm;base64,/)
})

it('an audio-only recording whose metadata has no length gets it from its container', async () => {
  // MediaRecorder's WebM: `duration` is Infinity until played through
  noPicture()
  vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(Infinity)
  codecs.value = { video: null, audio: 'opus', container: 'video/webm' }
  codecs.duration = 4000
  const file = new File(['sound only'], 'recording.webm', { type: 'video/webm' })
  const media = await mediaFromFile(file, 1920)
  codecs.duration = undefined
  expect(media).toMatchObject({ kind: 'audio', duration: 4000 })
  // the video's Music lane takes it (the timeline passes its length in seconds)
  const lane = clipFromAudio(
    {},
    { lane: 'music', name: 'recording', src: media!.src, seconds: media!.duration! / 1000, at: 0 },
  )
  expect(lane.ok).toBe(true)
})

it('a picture track the browser shows no picture of is refused, named or not', async () => {
  noPicture()
  const file = new File(['mp4v and aac'], 'old.mp4', { type: 'video/mp4' })
  // MPEG-4 Part 2, which Mediabunny does not name, and H.264 the browser cannot decode
  for (const video of ['unknown', 'avc']) {
    codecs.value = { video, audio: 'aac' }
    expect(await mediaFromFile(file, 1920)).toBeNull()
  }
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
