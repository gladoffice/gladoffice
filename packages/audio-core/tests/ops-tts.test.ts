// SPDX-License-Identifier: Apache-2.0
// The tts op (docs/spec/tts.md, 9): speech made by the host before the batch, inserted at
// the cursor as one undo step.
import { expect, it, vi } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps, applyAudioOpsSync, type Spoken } from '../src/ops'
import { audioOpCatalogBody } from '../src/ops-catalog'
import { sine } from './helpers'

const RATE = 8000
/** half a second of a ramp at 24 kHz with two words */
const spoken = (): Spoken => ({
  audio: Float32Array.from({ length: 12000 }, (_, i) => i / 12000),
  sampleRate: 24000,
  words: [
    { t0: 0, t1: 0.2, text: 'Hello' },
    { t0: 0.25, t1: 0.5, text: 'there' },
  ],
})

it('tts inserts the speech at the cursor as one undo step', async () => {
  const d = AudioDoc.fromChannels([sine(440, 2, RATE), sine(440, 2, RATE)], RATE, 'Voice')
  const id = d.tracks[0]!.id
  const before = d.tracks
  const speak = vi.fn(async () => spoken())
  const result = await applyAudioOps(
    d,
    [{ op: 'tts', text: 'Hello there.', voice: 'af_maple', speed: 1.2 }],
    { selection: { track: id, start: RATE, end: RATE }, speak },
  )
  expect('failure' in result ? result.failure : null).toBeNull()
  expect(speak).toHaveBeenCalledWith({ text: 'Hello there.', voice: 'af_maple', speed: 1.2 })
  // resampled from 24 kHz to the document's 8 kHz: half a second is 4000 frames
  expect(d.trackEnd(id)).toBe(2 * RATE + RATE / 2)
  if (!('failure' in result)) {
    expect(result.selection).toEqual({ track: id, start: RATE, end: RATE + RATE / 2 })
    // word times on the document's clock
    expect(result.summary[0]).toContain('"t0":1.25')
  }
  // heard on both channels
  const out = d.renderTrack(id, RATE, RATE + RATE / 2)
  expect(out).toHaveLength(2)
  expect(out[1]![RATE / 4]).toBeCloseTo(0.5, 1)
  expect(d.undo()).toBe(true)
  expect(d.tracks).toBe(before)
})

it('tts without a speech engine is refused and changes nothing', async () => {
  const d = AudioDoc.fromChannels([sine(440, 1, RATE)], RATE, 'Voice')
  const none = await applyAudioOps(d, [{ op: 'tts', text: 'Hi' }])
  expect(none).toMatchObject({ failure: { index: 0, op: 'tts' } })
  const failing = await applyAudioOps(
    d,
    [
      { op: 'gain', db: -3 },
      { op: 'tts', text: 'Hi' },
    ],
    {
      speak: async () => {
        throw new Error('the speech files are not downloaded')
      },
    },
  )
  expect(failing).toMatchObject({ failure: { index: 1, op: 'tts' } })
  if ('failure' in failing) expect(failing.failure.error).toContain('not downloaded')
  // the sync runner without the speech made
  expect(applyAudioOpsSync(d, [{ op: 'tts', text: 'Hi' }])).toMatchObject({
    failure: { index: 0, op: 'tts' },
  })
  expect(d.canUndo).toBe(false)
})

it('tts on a document without tracks makes a Speech track', async () => {
  const empty = new AudioDoc(RATE, 1, [])
  const result = await applyAudioOps(empty, [{ op: 'tts', text: 'Hi', at: 0.5 }], {
    speak: async () => spoken(),
  })
  expect('failure' in result).toBe(false)
  expect(empty.tracks[0]!.name).toBe('Speech')
  expect(empty.tracks[0]!.clips[0]).toMatchObject({ at: RATE / 2, length: RATE / 2 })
  // the catalogue lists the voices only when its caller passes them
  const voice = (body: ReturnType<typeof audioOpCatalogBody>) =>
    body.ops.find((e) => e.op === 'tts')!.schema!.properties!.voice!
  expect(voice(audioOpCatalogBody()).enum).toBeUndefined()
  expect(voice(audioOpCatalogBody([], ['zf_001'])).enum).toEqual(['zf_001'])
})
