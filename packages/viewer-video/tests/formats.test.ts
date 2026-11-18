// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { videoFormats, type EncodeEnv, type VideoCodec } from '../src/formats'

/** a browser that encodes `codecs` with WebCodecs and records `recorded` with MediaRecorder */
const env = (codecs: VideoCodec[], recorded: string[] = []): EncodeEnv => ({
  webcodecs: codecs.length > 0,
  canEncode: async (codec) => codecs.includes(codec),
  ...(recorded.length ? { recorder: (mime: string) => recorded.includes(mime) } : {}),
})

const ids = async (e: EncodeEnv) => (await videoFormats(e)).map((f) => f.id)

describe('Save As formats', () => {
  test('Save As lists only the formats this browser encodes', async () => {
    // WebM and MP4 with WebCodecs, in the spec's order, GIF always
    expect(await ids(env(['vp9', 'avc']))).toEqual(['webm', 'mp4', 'gif'])
    // no H.264 encoder: no MP4
    expect(await ids(env(['vp8']))).toEqual(['webm', 'gif'])
    // no WebCodecs: MediaRecorder's types decide
    expect(await ids(env([], ['video/mp4;codecs=avc1,mp4a.40.2']))).toEqual(['mp4', 'gif'])
    // H.264 with Opus only where the recorder has no AAC; a bare video/mp4 names no codecs
    expect(await ids(env([], ['video/mp4;codecs=avc1,opus']))).toEqual(['mp4', 'gif'])
    expect(await ids(env([], ['video/mp4']))).toEqual(['gif'])
    // nothing encodes video: GIF only
    expect(await ids(env([]))).toEqual(['gif'])
    // a probe that throws counts as no
    const throwing: EncodeEnv = {
      webcodecs: true,
      canEncode: async () => Promise.reject(new Error('no')),
    }
    expect(await ids(throwing)).toEqual(['gif'])
  })

  test('MediaRecorder writes MP4 with AAC where it can, else with Opus', async () => {
    const both = env([], ['video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1,mp4a.40.2'])
    expect((await videoFormats(both)).find((f) => f.id === 'mp4')?.route).toEqual({
      kind: 'recorder',
      mime: 'video/mp4;codecs=avc1,mp4a.40.2',
    })
    const opus = env([], ['video/mp4;codecs=avc1,opus'])
    expect((await videoFormats(opus)).find((f) => f.id === 'mp4')?.route).toEqual({
      kind: 'recorder',
      mime: 'video/mp4;codecs=avc1,opus',
    })
  })

  test('each format says how it is written', async () => {
    const formats = await videoFormats(env(['avc'], ['video/webm;codecs=vp8']))
    expect(formats.find((f) => f.id === 'mp4')?.route).toEqual({ kind: 'webcodecs' })
    expect(formats.find((f) => f.id === 'webm')?.route).toEqual({
      kind: 'recorder',
      mime: 'video/webm;codecs=vp8',
    })
    expect(formats.find((f) => f.id === 'gif')?.route).toEqual({ kind: 'gif' })
    expect(formats.map((f) => f.extensions[0])).toEqual(['webm', 'mp4', 'gif'])
  })
})
