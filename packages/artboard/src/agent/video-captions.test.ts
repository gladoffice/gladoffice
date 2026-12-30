// SPDX-License-Identifier: Apache-2.0
// Word-timed captions through the caption ops (docs/spec/video.md, 10, Word-timed captions).
import { beforeAll, describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { registerVideoOps } from './video-ops'

beforeAll(() => registerVideoOps())

const video = (): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'video',
})
const apply = (doc: ArtboardDocument, ops: Record<string, unknown>[]) => {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r.doc
}
const refused = (doc: ArtboardDocument, op: Record<string, unknown>) => {
  const r = applyDesignOps(doc, [op])
  return 'failure' in r ? r.failure.error : null
}
const words = [
  { t0: 0, t1: 400, text: 'Hello' },
  { t0: 500, t1: 900, text: 'world' },
]

describe('word-timed caption ops', () => {
  it('the caption ops take words and refuse a broken word table', () => {
    const doc = apply(video(), [
      { op: 'setCaptions', cues: [{ start: 0, end: 1000, text: 'Hello, world.', words }] },
      {
        op: 'addCaption',
        id: 'two',
        start: 2000,
        end: 3000,
        text: '彩虹。',
        words: [{ t0: 2100, t1: 2600, text: '彩虹' }],
      },
      { op: 'setCaptionStyle', readColor: '#FFD400', unreadColor: '#FFFFFF' },
    ])
    const [one, two] = doc.captions!.cues
    expect(one!.words).toEqual(words)
    expect(two!.words).toEqual([{ t0: 2100, t1: 2600, text: '彩虹' }])
    expect(doc.captions!.style).toEqual({ readColor: '#FFD400', unreadColor: '#FFFFFF' })
    // design read shows the words and the colours
    const read = describeDesign(doc) as {
      video: { captions: { cues: { words?: unknown }[]; style: unknown } }
    }
    expect(read.video.captions.cues[0]!.words).toEqual(words)
    expect(read.video.captions.style).toEqual(doc.captions!.style)
    // setCaption moves the words with the cue; words null removes them; null resets a colour
    const moved = apply(doc, [{ op: 'setCaption', id: 'two', start: 4000, end: 5000 }])
    expect(moved.captions!.cues[1]!.words).toEqual([{ t0: 4100, t1: 4600, text: '彩虹' }])
    const bare = apply(doc, [
      { op: 'setCaption', id: 'two', words: null },
      { op: 'setCaptionStyle', unreadColor: null },
    ])
    expect(bare.captions!.cues[1]!.words).toBeUndefined()
    expect(bare.captions!.style).toEqual({ readColor: '#FFD400' })
    // the refusals name the cue and the rule
    expect(
      refused(video(), {
        op: 'setCaptions',
        cues: [{ start: 0, end: 800, text: 'Hello world', words }],
      }),
    ).toMatch(/cue 0: word 1 ends after the cue \(end 800 ms\)/)
    expect(
      refused(video(), {
        op: 'addCaption',
        start: 0,
        end: 1000,
        text: 'Goodbye world',
        words,
      }),
    ).toMatch(/do not spell/)
    expect(refused(doc, { op: 'setCaption', id: 'two', text: 'Rainbow', words: [] })).toMatch(
      /at least one word/,
    )
    expect(refused(doc, { op: 'setCaptionStyle', readColor: 'gold' })).not.toBeNull()
  })
})

it('repeating setCaptions keeps the cue addressable by its original id', () => {
  const op = { op: 'setCaptions', cues: [{ start: 0, end: 1000, text: 'Hello world', words }] }
  const first = apply(video(), [op])
  const id = first.captions!.cues[0]!.id
  const again = apply(first, [op])
  expect(apply(again, [{ op: 'setCaption', id, text: 'Welcome' }]).captions!.cues[0]!.text).toBe(
    'Welcome',
  )
})
