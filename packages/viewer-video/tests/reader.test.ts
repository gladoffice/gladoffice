// SPDX-License-Identifier: Apache-2.0
// The Video viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import { videoReader } from '../src/reader'

const meta = { name: 'clip.mp4', size: 123_456, duration: 12.5, width: 640, height: 360 }

test('the reader describes the file and reads each part', async () => {
  const reader = videoReader(meta, async () => ({
    frameRate: 30,
    tracks: [
      { type: 'video', codec: 'avc', width: 640, height: 360 },
      { type: 'audio', codec: 'aac', channels: 2, sampleRate: 48_000 },
    ],
  }))
  const info = {
    container: 'MP4',
    duration: 12.5,
    width: 640,
    height: 360,
    size: 123_456,
    frameRate: 30,
    tracks: [
      { type: 'video', codec: 'avc', width: 640, height: 360 },
      { type: 'audio', codec: 'aac', channels: 2, sampleRate: 48_000 },
    ],
  }
  expect(await reader.info()).toEqual({ ...info, parts: ['info'] })
  expect((await reader.read({ part: 'info', limit: 20_000 })).data).toEqual(info)
  await expect(reader.read({ part: 'frames', limit: 20_000 })).rejects.toThrow(/info/)

  // what the container does not tell is left out
  const plain = videoReader({ ...meta, name: 'clip.webm' }, async () => {
    throw new Error('unreadable')
  })
  expect(await plain.info()).toEqual({
    container: 'WebM',
    duration: 12.5,
    width: 640,
    height: 360,
    size: 123_456,
    parts: ['info'],
  })
})
