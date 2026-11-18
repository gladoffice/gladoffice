// SPDX-License-Identifier: Apache-2.0
// Narration from text on a video's Voice lane (docs/spec/tts.md, 7).
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { fromBase64 } from '@gladoffice/platform/base64'
import { expect, it } from 'vitest'
import type { ArtboardDocument, AudioClip, CaptionCue } from '../types'
import { createDocument } from '../utils/factory'
import { MAX_CLIPS } from './model'
import { addNarration, overlappingCues, type NarrationCue } from './narration'

const video = (extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'video',
  ...extra,
})

/** 1.5 s of speech at 24 kHz, with the WAV file the speech engine writes */
const samples = new Float32Array(36_000).fill(0.25)
const speech = {
  audio: samples,
  sampleRate: 24_000,
  duration: 1.5,
  words: [],
  wav: writeWav([samples], 24_000, 16),
}

/** what `wordsToCues(words, 'en', 2000)` gives for "Hello there. Bye." */
const cues: NarrationCue[] = [
  {
    start: 2000,
    end: 2900,
    text: 'Hello there.',
    words: [
      { t0: 2000, t1: 2400, text: 'Hello' },
      { t0: 2450, t1: 2900, text: 'there.' },
    ],
  },
  { start: 3000, end: 3500, text: 'Bye.', words: [{ t0: 3000, t1: 3500, text: 'Bye.' }] },
]

const ok = (made: ReturnType<typeof addNarration>) => {
  if ('refusal' in made) throw new Error(made.refusal)
  return made
}

it('addNarration adds one voice clip at the playhead', () => {
  const { doc, clip } = ok(addNarration(video(), { speech, at: 2000, name: 'Hello there', cues }))
  expect(doc.audio).toEqual([clip])
  expect(clip).toMatchObject({ track: 'voice', name: 'Hello there', start: 2000, duration: 1500 })
  expect(clip.src).toMatch(/^data:audio\/wav;base64,/)
  const wav = readWav(fromBase64(clip.src.slice(clip.src.indexOf(',') + 1)))
  expect(wav.sampleRate).toBe(24_000)
  expect(wav.channels).toHaveLength(1)
  expect(wav.channels[0]!.length).toBe(36_000)
})

it("addNarration adds word-timed captions for the clip's span", () => {
  const { doc } = ok(addNarration(video(), { speech, at: 2000, name: 'n', cues }))
  const got = doc.captions!.cues
  expect(got.map(({ start, end, text }) => ({ start, end, text }))).toEqual([
    { start: 2000, end: 2900, text: 'Hello there.' },
    { start: 3000, end: 3500, text: 'Bye.' },
  ])
  expect((got[0] as NarrationCue).words).toEqual(cues[0]!.words)
  expect(got.every((c) => c.id)).toBe(true)
})

it('addNarration replaces overlapping captions', () => {
  const old: CaptionCue[] = [
    { id: 'before', start: 0, end: 1000, text: 'Kept before' },
    { id: 'over-start', start: 1500, end: 2200, text: 'Gone' },
    { id: 'inside', start: 2600, end: 3000, text: 'Gone too' },
    { id: 'over-end', start: 3400, end: 4000, text: 'Also gone' },
    { id: 'after', start: 3500, end: 5000, text: 'Kept after' },
  ]
  const doc = video({ captions: { cues: old, style: { position: 'top' } } })
  expect(overlappingCues(doc, 2000, 1500).map((c) => c.id)).toEqual([
    'over-start',
    'inside',
    'over-end',
  ])
  const made = ok(addNarration(doc, { speech, at: 2000, name: 'n', cues }))
  expect(made.doc.captions!.cues.map((c) => c.text)).toEqual([
    'Kept before',
    'Hello there.',
    'Bye.',
    'Kept after',
  ])
  expect(made.doc.captions!.style).toEqual({ position: 'top' })
})

it('addNarration refuses a full video and changes nothing', () => {
  const audio: AudioClip[] = Array.from({ length: MAX_CLIPS }, (_, i) => ({
    id: `c${i}`,
    track: 'sfx',
    src: 'pop',
    name: 'Pop',
    start: 0,
    duration: 150,
  }))
  const doc = video({ audio })
  expect(addNarration(doc, { speech, at: 0, name: 'n', cues })).toEqual({ refusal: 'too-many' })
  expect(doc.audio).toHaveLength(MAX_CLIPS)
  expect(doc.captions).toBeUndefined()
})
