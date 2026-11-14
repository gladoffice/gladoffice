// SPDX-License-Identifier: Apache-2.0
// The video export's formats (docs/spec/scene3d.md, Phase 2: video export): only what this
// browser encodes, probed with WebCodecs as the Video viewer probes them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GIF_MAX_SECONDS, exportFormats, evenSize, videoEnv } from '../src/video/plan'

/** a browser whose VideoEncoder accepts the codec strings that start with `accepted` */
function fakeEncoder(...accepted: string[]) {
  const probed: { codec: string; width: number; height: number }[] = []
  vi.stubGlobal('VideoEncoder', {
    isConfigSupported: async (config: { codec: string; width: number; height: number }) => {
      probed.push(config)
      return { supported: accepted.some((c) => config.codec.startsWith(c)) }
    },
  })
  return probed
}

afterEach(() => vi.unstubAllGlobals())

const ids = async (seconds: number, width = 1920, height = 1080) =>
  (await exportFormats(videoEnv(width, height), seconds)).map((f) => f.id)

describe('video formats', () => {
  it('export lists only the formats this browser encodes', async () => {
    // VP9 and H.264: WebM, MP4 and, for a short clip, GIF
    const probed = fakeEncoder('vp09', 'avc1')
    expect(await ids(2)).toEqual(['webm', 'mp4', 'gif'])
    expect(probed[0]).toMatchObject({ width: 1920, height: 1080 })
    // only VP8: WebM
    fakeEncoder('vp8')
    expect(await ids(2)).toEqual(['webm', 'gif'])
    // only H.264: MP4
    fakeEncoder('avc1')
    expect(await ids(2)).toEqual(['mp4', 'gif'])
    // a long clip is no GIF
    fakeEncoder('vp09')
    expect(await ids(GIF_MAX_SECONDS + 1)).toEqual(['webm'])
    // an encoder that accepts nothing, or no WebCodecs at all: GIF for a short clip, else none
    fakeEncoder()
    expect(await ids(2)).toEqual(['gif'])
    vi.unstubAllGlobals()
    expect(typeof (globalThis as { VideoEncoder?: unknown }).VideoEncoder).toBe('undefined')
    expect(await ids(2)).toEqual(['gif'])
    expect(await ids(GIF_MAX_SECONDS + 1)).toEqual([])
    // MediaRecorder records in real time, so it never writes rendered frames
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true })
    expect(await ids(GIF_MAX_SECONDS + 1)).toEqual([])
  })

  it('each format has its type and extension', async () => {
    fakeEncoder('vp09', 'avc1')
    expect(await exportFormats(videoEnv(640, 480), 1)).toEqual([
      { id: 'webm', mimeType: 'video/webm', extension: 'webm' },
      { id: 'mp4', mimeType: 'video/mp4', extension: 'mp4' },
      { id: 'gif', mimeType: 'image/gif', extension: 'gif' },
    ])
  })

  it('video sides are even', () => {
    expect(evenSize(1920, 1080)).toEqual({ width: 1920, height: 1080 })
    expect(evenSize(1081, 17)).toEqual({ width: 1082, height: 18 })
  })
})
