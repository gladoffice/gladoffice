// SPDX-License-Identifier: Apache-2.0
// Ducking, per-clip rate and loudness through the video ops (docs/spec/video.md, 4).
import { beforeAll, describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { registerVideoOps } from './video-ops'

beforeAll(() => registerVideoOps())

const MP3 = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA'

function video(): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
  }
  doc.pages[0]!.advanceAfter = 8000
  doc.audio = [
    { id: 'm', track: 'music', src: MP3, name: 'Music', start: 0, duration: 8000 },
    { id: 'v', track: 'voice', src: MP3, name: 'Voice', start: 1000, duration: 3000 },
  ]
  return doc
}
const apply = (doc: ArtboardDocument, ops: Record<string, unknown>[]) => {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r.doc
}
const refused = (doc: ArtboardDocument, op: Record<string, unknown>) => {
  const r = applyDesignOps(doc, [op])
  return 'failure' in r ? r.failure.error : null
}

describe('sound ops', () => {
  it('the audio ops set duck and rate and refuse them where they do not fit', () => {
    const doc = apply(video(), [
      { op: 'setAudioClip', id: 'm', duck: { amount: 10 } },
      { op: 'addAudioClip', sound: 'chime', start: 500, rate: 1.06, id: 'c' },
    ])
    expect(doc.audio!.find((c) => c.id === 'm')!.duck).toEqual({
      amount: 10,
      attack: 150,
      release: 400,
    })
    const chime = doc.audio!.find((c) => c.id === 'c')!
    expect(chime.rate).toBe(1.06)
    // design read shows them
    const read = describeDesign(doc) as {
      video: { audio: Record<string, { id: string; duck?: unknown; rate?: number }[]> }
    }
    const clips = Object.values(read.video.audio).flat()
    expect(clips.find((c) => c.id === 'm')!.duck).toEqual({ amount: 10, attack: 150, release: 400 })
    expect(clips.find((c) => c.id === 'c')!.rate).toBe(1.06)
    // null restores the default dip and playback speed
    const reset = apply(doc, [
      { op: 'setAudioClip', id: 'm', duck: null },
      { op: 'setAudioClip', id: 'c', rate: null },
    ])
    expect(reset.audio!.find((c) => c.id === 'm')!.duck).toBeUndefined()
    expect(reset.audio!.find((c) => c.id === 'c')!.rate).toBeUndefined()
    // only a music clip ducks; rates and amounts in range
    expect(refused(doc, { op: 'setAudioClip', id: 'v', duck: {} })).toMatch(/only a music clip/)
    expect(refused(doc, { op: 'addAudioClip', sound: 'chime', duck: {} })).toMatch(
      /only a music clip/,
    )
    expect(refused(doc, { op: 'setAudioClip', id: 'c', rate: 9 })).toMatch(/rate/)
    expect(refused(doc, { op: 'setAudioClip', id: 'm', duck: { amount: 80 } })).toMatch(/amount/)
  })

  it('setFilm sets and resets loudness', () => {
    const doc = apply(video(), [{ op: 'setFilm', loudness: -14 }])
    expect(doc.film).toEqual({ loudness: -14 })
    expect((describeDesign(doc) as { video: { film: unknown } }).video.film).toEqual({
      loudness: -14,
    })
    expect(apply(doc, [{ op: 'setFilm', loudness: null }]).film).toBeUndefined()
    expect(refused(video(), { op: 'setFilm', loudness: -3 })).toMatch(/loudness/)
  })
})
