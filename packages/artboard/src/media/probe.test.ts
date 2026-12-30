// SPDX-License-Identifier: Apache-2.0
// What a clip's container says, read without decoding (docs/spec/video.md, 11, Clips from
// outside).
import { describe, expect, it, vi } from 'vitest'
import { probeCodecs, probeMedia, probeSound, probeSoundStart } from './probe'

const container = vi.hoisted(() => ({
  video: null as { codec: string | null; displayWidth: number; displayHeight: number } | null,
  audio: null as { codec: string | null; getFirstTimestamp?(): Promise<number> } | null,
  durations: 0,
}))
vi.mock('../export/video/media', () => ({
  BlobSource: class {},
  Input: class {
    getPrimaryVideoTrack = async () => container.video
    getPrimaryAudioTrack = async () => container.audio
    getFormat = async () => ({ mimeType: 'video/webm' })
    computeDuration = async () => {
      // an unindexed recording: reading its length scans to its end
      container.durations++
      return 2
    }
    dispose() {}
  },
  MATROSKA: {},
  MP3: {},
  MP4: {},
  OGG: {},
  QTFF: {},
  WAVE: {},
  WEBM: {},
}))

const clip = new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' })

describe('probeCodecs', () => {
  it('a picture track whose codec has no name is there, as unknown', async () => {
    container.video = { codec: null, displayWidth: 320, displayHeight: 240 }
    container.audio = { codec: 'aac' }
    expect(await probeCodecs(clip)).toMatchObject({ video: 'unknown', audio: 'aac' })
    container.video = null
    expect(await probeCodecs(clip)).toMatchObject({ video: null, audio: 'aac' })
  })

  it("names the container's own type, whatever the blob says", async () => {
    container.video = null
    container.audio = { codec: 'opus' }
    // a WebM handed over as `video/mp4` (its file named .mp4)
    expect((await probeCodecs(clip))?.container).toBe('video/webm')
  })

  it("a video's sound says when it starts; a sound file has no picture to be late for", async () => {
    container.audio = { codec: 'aac', getFirstTimestamp: async () => 0.478 }
    container.video = { codec: 'avc', displayWidth: 320, displayHeight: 240 }
    expect(await probeSoundStart('data:video/mp4;base64,AQID')).toBe(0.478)
    // AAC's priming samples lie before the start
    container.audio.getFirstTimestamp = async () => -0.021
    expect(await probeSoundStart('data:video/mp4;base64,AQID')).toBe(0)
    container.audio.getFirstTimestamp = async () => 0.478
    container.video = null
    expect(await probeSoundStart('data:video/mp4;base64,AQID')).toBe(0)
  })

  it('the codecs and the sound track are read without the length', async () => {
    container.video = { codec: 'avc', displayWidth: 320, displayHeight: 240 }
    container.audio = { codec: 'aac' }
    container.durations = 0
    await probeCodecs(clip)
    expect(await probeSound('data:video/mp4;base64,AQID')).toBe(true)
    expect(container.durations).toBe(0)
    // the length is read where it is asked for
    expect(await probeMedia('data:video/mp4;base64,AQID')).toMatchObject({ duration: 2000 })
    expect(container.durations).toBe(1)
  })
})
