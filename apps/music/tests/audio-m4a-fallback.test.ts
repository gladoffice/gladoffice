// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
/// <reference types="node" />
// M4A export where the browser has no AAC encoder (docs/spec/music/interchange.md, M4A):
// the bundled fdk-aac-free encoder writes it through the same Mediabunny path. A file of its
// own: audio-m4a.test.ts registers a stand-in encoder with Mediabunny for every AAC.
import { readFileSync } from 'node:fs'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { registerAacFallback } from '@gladoffice/audio-core/encoders/aac-fallback'
import { encodeM4a } from '../src/aac-encode'

afterEach(() => vi.unstubAllGlobals())

it('music m4a uses the bundled AAC encoder where the browser has none', async () => {
  vi.stubGlobal('AudioEncoder', undefined)
  // Node cannot fetch the encoder's URL: its bytes are handed over once, as the CLI would
  await registerAacFallback({
    wasm: readFileSync(
      new URL('../../../packages/audio-core/src/encoders/fdk_aac.wasm', import.meta.url),
    ),
  })
  // 0.5 s at 44.1 kHz, the synthesizer's rate, which AAC takes as it is
  const n = 22050
  const left = new Float32Array(n).map((_, i) => Math.sin(i / 10) * 0.5)
  const shares: number[] = []
  const bytes = await encodeM4a({ left, right: left.slice(), sampleRate: 44100 }, (s) =>
    shares.push(s),
  )
  expect(shares.at(-1)).toBe(1)
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
  const track = (await input.getPrimaryAudioTrack())!
  expect(track.codec).toBe('aac')
  expect((await track.getDecoderConfig())?.codec).toBe('mp4a.40.2')
  expect(await track.getSampleRate()).toBe(44100)
  // the priming is hidden: the track lasts as long as the song
  expect(await track.computeDuration()).toBeCloseTo(n / 44100, 3)
  input.dispose()
})
