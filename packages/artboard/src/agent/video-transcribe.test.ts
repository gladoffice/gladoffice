// SPDX-License-Identifier: Apache-2.0
// The video transcribeCaptions op (docs/spec/stt.md, 5): the host's transcript replaces the
// captions, word times kept.
import { beforeAll, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps } from './design-ops'
import { registerVideoOps } from './video-ops'
import { transcribeKey, transcribeRequests } from './video-transcribe'

beforeAll(() => registerVideoOps())

const video = (): ArtboardDocument => ({
  ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
  kind: 'video',
  captions: { cues: [{ id: 'old', start: 0, end: 5000, text: 'Old caption' }] },
})

const TRANSCRIPT = {
  language: 'en',
  cues: [
    {
      start: 1000,
      end: 1900,
      text: 'Hello there.',
      words: [
        { t0: 1000, t1: 1400, text: 'Hello' },
        { t0: 1500, t1: 1900, text: 'there.' },
      ],
    },
  ],
}

it('transcribeCaptions replaces captions with the transcript', () => {
  const ops = [{ op: 'transcribeCaptions', language: 'en' }]
  const [request] = transcribeRequests(ops)
  expect(request).toMatchObject({ index: 0, request: { language: 'en' } })
  const result = applyDesignOps(video(), ops, {
    transcripts: new Map([[transcribeKey(request!.request), TRANSCRIPT]]),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  const cues = result.doc.captions!.cues
  expect(cues).toHaveLength(1)
  expect(cues[0]).toMatchObject({ start: 1000, end: 1900, text: 'Hello there.' })
  expect(cues[0]!.words?.[1]).toMatchObject({ t0: 1500, t1: 1900 })
  expect(result.records[0]).toMatchObject({ op: 'transcribeCaptions', changed: 1, language: 'en' })
})

it('transcribeCaptions without a transcript is refused, and a design refuses it', () => {
  expect(applyDesignOps(video(), [{ op: 'transcribeCaptions' }])).toMatchObject({
    failure: { index: 0, op: 'transcribeCaptions' },
  })
  const design = createDocument({ name: 'Poster', width: 800, height: 600 })
  expect(applyDesignOps(design, [{ op: 'transcribeCaptions' }])).toMatchObject({
    failure: { index: 0 },
  })
  expect(applyDesignOps(video(), [{ op: 'transcribeCaptions', model: 'huge' }])).toMatchObject({
    failure: { index: 0 },
  })
})
