// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: an empty document saves in every format, Ogg Opus too.
import { afterEach, test, vi } from 'vitest'
import { encodeOpus } from '../src/encoders/opus'
import { expectEmptyOggOpus, stubOpusEncoder } from './opus-fake'

afterEach(() => vi.unstubAllGlobals())

test('an empty recording saves as a valid Ogg Opus of zero length', async () => {
  stubOpusEncoder()
  const empty = { left: new Float32Array(0), right: new Float32Array(0), sampleRate: 48000 }
  expectEmptyOggOpus(await encodeOpus(empty))
})
