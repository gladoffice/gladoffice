// SPDX-License-Identifier: Apache-2.0
// What a clip's container says, read without decoding (docs/spec/video.md, 11, Clips from
// outside).
import { describe, expect, it, vi } from 'vitest'
import { probeMedia, probeSound } from './probe'

const container = vi.hoisted(() => ({
  video: null as { codec: string | null; displayWidth: number; displayHeight: number } | null,
  audio: null as { codec: string | null } | null,
  durations: 0,
}))
vi.mock('../export/video/media', () => ({
  BlobSource: class {},
  Input: class {
    getPrimaryVideoTrack = async () => container.video
    getPrimaryAudioTrack = async () => container.audio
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

describe('probeSound', () => {
  it('the sound track is read without the length', async () => {
    container.video = { codec: 'avc', displayWidth: 320, displayHeight: 240 }
    container.audio = { codec: 'aac' }
    container.durations = 0
    expect(await probeSound('data:video/mp4;base64,AQID')).toBe(true)
    expect(container.durations).toBe(0)
    // the length is read where it is asked for
    expect(await probeMedia('data:video/mp4;base64,AQID')).toMatchObject({ duration: 2000 })
    expect(container.durations).toBe(1)
  })
})
