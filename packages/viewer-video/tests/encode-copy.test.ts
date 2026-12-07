// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// Save As MP4 of an MP4 with AAC sound where the browser has no AAC encoder (docs/spec/
// viewers.md, Video › Save As; video.md, 4 › The bundled AAC encoder). Node has no WebCodecs
// encoder at all, so the file is written only if both tracks are copied: the AAC priming
// packet before zero is within the copy rule, and the sound is kept.
import { readFileSync } from 'node:fs'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import { expect, test } from 'vitest'
import { encodeRange } from '../src/encode'

const clip = readFileSync(
  new URL('../../../e2e/fixtures/conversion-matrix/viewers/clip.mp4', import.meta.url),
)

test('Save As MP4 of an AAC MP4 keeps its sound where no AAC encoder runs', async () => {
  const { bytes, notices } = await encodeRange(
    new Blob([clip]),
    '',
    'mp4',
    { kind: 'webcodecs' },
    { start: 0, end: 1 },
  )
  expect(notices).toEqual([])
  // no export time (video.md, 4, No export time in the MP4): version 0 times after version and flags
  const file = Buffer.from(bytes)
  // each track's tkhd and mdhd, the sound's as well as the picture's
  for (const box of ['mvhd', 'tkhd', 'mdhd'])
    for (let at = file.indexOf(box); at >= 0; at = file.indexOf(box, at + 4))
      expect(file.readBigUInt64BE(at + 8), box).toBe(0n)
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
  try {
    const sound = (await input.getPrimaryAudioTrack())!
    expect(sound.codec).toBe('aac')
    expect(await sound.computeDuration()).toBeGreaterThan(0.9)
    expect((await input.getPrimaryVideoTrack())?.codec).toBe('avc')
  } finally {
    input.dispose()
  }
})
