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

it('transcribeCaptions of one clip leaves the captions elsewhere', () => {
  const ops = [{ op: 'transcribeCaptions', from: 'clip-1' }]
  const [request] = transcribeRequests(ops)
  expect(request!.request).toEqual({ from: 'clip-1' })
  const doc = video()
  doc.captions!.cues.push({ id: 'under', start: 5500, end: 6500, text: 'Under the clip' })
  const result = applyDesignOps(doc, ops, {
    transcripts: new Map([
      [
        transcribeKey(request!.request),
        {
          ...TRANSCRIPT,
          cues: TRANSCRIPT.cues.map(({ words: _w, ...c }) => ({ ...c, start: 6000, end: 6900 })),
          within: { start: 5000, end: 7000 },
        },
      ],
    ]),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  expect(result.doc.captions!.cues.map((c) => c.text)).toEqual(['Old caption', 'Hello there.'])
})

it('transcribeCaptions that hears no speech keeps the captions and says so', () => {
  const ops = [{ op: 'transcribeCaptions' }]
  const doc = video()
  const result = applyDesignOps(doc, ops, {
    transcripts: new Map([
      [transcribeKey(transcribeRequests(ops)[0]!.request), { language: 'en', cues: [] }],
    ]),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  expect(result.doc.captions).toEqual(doc.captions)
  expect(result.records[0]).toMatchObject({ changed: 0 })
  expect(result.records[0]!.warnings?.[0]).toContain('no speech was heard')
})

it('transcribeCaptions takes Chinese by its script', () => {
  const asked = (language: string) =>
    transcribeRequests([{ op: 'transcribeCaptions', language }])[0]!.request
  expect(asked('zh-Hant')).toEqual({ language: 'zh', traditional: true })
  expect(asked('zh-Hans')).toEqual({ language: 'zh', traditional: false })
  expect(asked('fr')).toEqual({ language: 'fr' })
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
