// SPDX-License-Identifier: Apache-2.0
// The video tts op (docs/spec/tts.md, 9): speech made by the host before the batch goes on
// the Voice lane with word-timed captions.
import { beforeAll, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps } from './design-ops'
import { registerVideoOps } from './video-ops'
import { speechKey, speechRequests } from './video-speech'

beforeAll(() => registerVideoOps())

const video = (): ArtboardDocument => ({
  ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
  kind: 'video',
})

const SPEECH = {
  audio: new Float32Array(24000).fill(0.1),
  sampleRate: 24000,
  duration: 1,
  wav: new Uint8Array(44),
  words: [
    { t0: 0, t1: 0.4, text: 'Hello' },
    { t0: 0.5, t1: 0.9, text: 'there.' },
  ],
}

it('tts puts the speech on the Voice lane with word-timed captions', () => {
  const ops = [{ op: 'tts', text: 'Hello there.', voice: 'af_maple', at: 1000 }]
  const [request] = speechRequests(ops)
  expect(request).toMatchObject({ index: 0, request: { text: 'Hello there.', voice: 'af_maple' } })
  const result = applyDesignOps(video(), ops, {
    speech: new Map([[speechKey(request!.request), SPEECH]]),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  const clip = result.doc.audio!.find((c) => c.track === 'voice')!
  expect(clip).toMatchObject({ start: 1000, duration: 1000, name: 'Hello there.' })
  expect(clip.src.startsWith('data:audio/wav;base64,')).toBe(true)
  expect(result.records[0]).toMatchObject({ op: 'tts', id: clip.id, duration: 1000 })
  const cue = result.doc.captions!.cues[0]!
  expect(cue).toMatchObject({ start: 1000, text: 'Hello there.' })
  expect(cue.words?.[1]).toMatchObject({ t0: 1500, t1: 1900 })
})

it('tts without the speech made is refused and a design refuses it', () => {
  expect(applyDesignOps(video(), [{ op: 'tts', text: 'Hi' }])).toMatchObject({
    failure: { index: 0, op: 'tts' },
  })
  const design = createDocument({ name: 'Poster', width: 800, height: 600 })
  expect(applyDesignOps(design, [{ op: 'tts', text: 'Hi' }])).toMatchObject({
    failure: { index: 0, op: 'tts' },
  })
})
