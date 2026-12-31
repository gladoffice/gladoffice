// SPDX-License-Identifier: Apache-2.0
// Which encoder a video export uses, and the GIF writer (docs/spec/editors.md, Video and
// animated GIF export).
import { describe, expect, it } from 'vitest'
import {
  chooseAudioCodec,
  chooseEncoder,
  gifWriter,
  mp4FallbackNote,
  noH264Encoder,
  soundChunks,
  soundNote,
  type AudioCodecId,
  type EncoderEnv,
  type VideoCodecId,
} from './encoder'

const env = (codecs: VideoCodecId[], recorder?: string[]): EncoderEnv => ({
  webcodecs: true,
  canEncode: async (codec) => codecs.includes(codec),
  ...(recorder ? { recorder: (mime: string) => recorder.includes(mime) } : {}),
})

describe('noH264Encoder', () => {
  it('a size or frame rate the H.264 encoder refuses is not a missing H.264 encoder', async () => {
    const at720 = (yes: boolean): EncoderEnv => ({
      ...env(['vp9']),
      canEncodeAt720: async () => yes,
    })
    // 4K60 refused, 720p30 taken: the size, not the codec (no install advice)
    expect(await noH264Encoder(at720(true))).toBe(false)
    expect(await noH264Encoder(at720(false))).toBe(true)
    // a probe that throws, or none at all, counts as no encoder
    expect(
      await noH264Encoder({ ...env([]), canEncodeAt720: () => Promise.reject(new Error('no')) }),
    ).toBe(true)
    expect(await noH264Encoder(env([]))).toBe(true)
  })

  it('the note an MP4 that became WebM gets, on either route', async () => {
    // 4K60 refused by every WebCodecs codec, MediaRecorder writes WebM, 720p30 H.264 taken
    const sized: EncoderEnv = {
      ...env([], ['video/webm;codecs=vp9']),
      canEncodeAt720: async (codec) => codec === 'avc',
    }
    const recorded = await chooseEncoder('mp4', sized)
    expect(recorded).toMatchObject({ kind: 'recorder', container: 'webm', fallback: true })
    expect(await mp4FallbackNote('mp4', recorded!, sized)).toBe('mp4-size')
    // no H.264 at all, on either route: no size note
    const none: EncoderEnv = { ...env(['vp9']), canEncodeAt720: async () => false }
    const vp9 = await chooseEncoder('mp4', none)
    expect(await mp4FallbackNote('mp4', vp9!, none)).toBeNull()
    const noneRecorded = { ...none, webcodecs: false, recorder: () => true }
    const rec = await chooseEncoder('mp4', {
      ...noneRecorded,
      recorder: (m) => m.startsWith('video/webm'),
    })
    expect(await mp4FallbackNote('mp4', rec!, noneRecorded)).toBeNull()
    // an MP4 written as asked, or a WebM asked for: nothing
    expect(
      await mp4FallbackNote(
        'mp4',
        { kind: 'webcodecs', container: 'mp4', codec: 'avc', fallback: false },
        sized,
      ),
    ).toBeNull()
    expect(await mp4FallbackNote('webm', recorded!, sized)).toBeNull()
  })
})

describe('chooseEncoder', () => {
  it('the encoder is MP4 H.264 when supported, else WebM, else MediaRecorder, else none', async () => {
    expect(await chooseEncoder('mp4', env(['avc', 'vp9']))).toEqual({
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
    })
    expect(await chooseEncoder('mp4', env(['vp9', 'av1']))).toEqual({
      kind: 'webcodecs',
      container: 'webm',
      codec: 'vp9',
      fallback: true,
    })
    const recorder = {
      webcodecs: false,
      canEncode: async () => true,
      recorder: (m: string) => m === 'video/webm;codecs=vp8',
    }
    expect(await chooseEncoder('mp4', recorder)).toEqual({
      kind: 'recorder',
      container: 'webm',
      mime: 'video/webm;codecs=vp8',
      fallback: true,
    })
    expect(await chooseEncoder('mp4', { webcodecs: false, canEncode: async () => true })).toBeNull()
  })

  it('WebM tries VP9, AV1 and VP8, then MP4', async () => {
    expect(await chooseEncoder('webm', env(['avc', 'av1']))).toMatchObject({
      container: 'webm',
      codec: 'av1',
      fallback: false,
    })
    expect(await chooseEncoder('webm', env(['vp8']))).toMatchObject({ codec: 'vp8' })
    expect(await chooseEncoder('webm', env(['avc']))).toMatchObject({
      container: 'mp4',
      codec: 'avc',
      fallback: true,
    })
  })

  it('WebCodecs that can encode nothing falls back to the recorder', async () => {
    expect(await chooseEncoder('mp4', env([], ['video/mp4']))).toEqual({
      kind: 'recorder',
      container: 'mp4',
      mime: 'video/mp4',
      fallback: false,
    })
  })

  it('a GIF needs no browser encoder', async () => {
    expect(await chooseEncoder('gif', { webcodecs: false, canEncode: async () => false })).toEqual({
      kind: 'gif',
    })
  })
})

describe('soundChunks', () => {
  // WebKitGTK stamps each packet with its sample's time (docs/spec/video.md, MP4 sound is AAC)
  it('the sound goes to the encoder one codec frame at a time', () => {
    expect(soundChunks('aac', 0, 3000)).toEqual([
      [0, 1024],
      [1024, 1024],
      [2048, 952],
    ])
    expect(soundChunks('opus', 960, 2880)).toEqual([
      [960, 960],
      [1920, 960],
    ])
    expect(soundChunks('aac', 5, 5)).toEqual([])
    // a feed that stopped off the grid continues to the next frame boundary first
    expect(soundChunks('aac', 300, 2100)).toEqual([
      [300, 724],
      [1024, 1024],
      [2048, 52],
    ])
    // a second of sound: 47 samples, every start later than the one before
    const second = soundChunks('aac', 0, 48_000)
    expect(second).toHaveLength(47)
    expect(second.every(([at, n], i) => n <= 1024 && (i === 0 || at > second[i - 1]![0]))).toBe(
      true,
    )
  })
})

describe('chooseAudioCodec', () => {
  const audio = (codecs: AudioCodecId[]): Pick<EncoderEnv, 'canEncodeAudio'> => ({
    canEncodeAudio: async (codec) => codecs.includes(codec),
  })

  it('the audio codec is AAC in MP4 when supported, else Opus, else none with a notice', async () => {
    expect(await chooseAudioCodec('mp4', audio(['aac', 'opus']))).toBe('aac')
    expect(await chooseAudioCodec('mp4', audio(['opus']))).toBe('opus')
    // WebM holds Opus only
    expect(await chooseAudioCodec('webm', audio(['aac', 'opus']))).toBe('opus')
    expect(await chooseAudioCodec('webm', audio(['aac']))).toBeNull()
    expect(await chooseAudioCodec('mp4', audio([]))).toBeNull()
    expect(await chooseAudioCodec('mp4', {})).toBeNull()
    // none: the video is written without sound and the notice says so
    const choice = { kind: 'webcodecs', container: 'mp4', codec: 'avc', fallback: false } as const
    expect(soundNote(choice, null)).toBe('no-sound')
    expect(soundNote(choice, 'aac')).toBeNull()
    expect(
      soundNote({ kind: 'recorder', container: 'webm', mime: 'video/webm', fallback: false }, null),
    ).toBe('no-sound')
    expect(soundNote({ kind: 'gif' }, null)).toBe('gif-no-sound')
  })
})

/** the frames of a GIF: each image's delay (cs), and whether it loops forever */
function readGif(bytes: Uint8Array) {
  expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a')
  let i = 13
  const packed = bytes[10]!
  if (packed & 0x80) i += 3 * (1 << ((packed & 7) + 1))
  const delays: number[] = []
  let loops = false
  let delay = 0
  const skipBlocks = () => {
    while (bytes[i] !== 0) i += bytes[i]! + 1
    i++
  }
  while (i < bytes.length) {
    const b = bytes[i++]!
    if (b === 0x3b) break
    if (b === 0x21) {
      const label = bytes[i++]!
      if (label === 0xf9) delay = bytes[i + 2]! | (bytes[i + 3]! << 8)
      if (label === 0xff && String.fromCharCode(...bytes.slice(i + 1, i + 12)) === 'NETSCAPE2.0')
        loops = bytes[i + 14]! === 0 && bytes[i + 15]! === 0
      skipBlocks()
    } else if (b === 0x2c) {
      const flags = bytes[i + 8]!
      i += 9
      if (flags & 0x80) i += 3 * (1 << ((flags & 7) + 1))
      i++ // LZW minimum code size
      skipBlocks()
      delays.push(delay)
    } else throw new Error(`bad block ${b}`)
  }
  return { delays, loops }
}

describe('gifWriter', () => {
  const frame = (r: number) => {
    const px = new Uint8ClampedArray(4 * 4 * 4)
    for (let p = 0; p < 16; p++) px.set([r, 40, 200, 255], p * 4)
    return px
  }

  it('a GIF merges identical frames and loops', () => {
    const gif = gifWriter(4, 4, 15)
    for (const r of [0, 0, 0, 128, 255, 255]) gif.add(frame(r))
    const { delays, loops } = readGif(gif.finish())
    expect(loops).toBe(true)
    // 15 fps: frames of 7, 6, 7 … cs; the three still frames are one of 20 cs
    expect(delays).toEqual([20, 7, 13])
    expect(delays.reduce((a, b) => a + b)).toBe(40)
  })

  it('a GIF frame held longer than a delay holds is written again', () => {
    const gif = gifWriter(4, 4, 1)
    for (let n = 0; n < 700; n++) gif.add(frame(0))
    expect(readGif(gif.finish()).delays).toEqual([0xffff, 70_000 - 0xffff])
  })

  it('a GIF that plays once has no loop block', () => {
    const gif = gifWriter(4, 4, 15, false)
    for (const r of [0, 255]) gif.add(frame(r))
    const { delays, loops } = readGif(gif.finish())
    expect(loops).toBe(false)
    expect(delays).toHaveLength(2)
  })
})
