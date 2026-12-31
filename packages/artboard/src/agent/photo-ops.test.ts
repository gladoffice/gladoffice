// SPDX-License-Identifier: Apache-2.0
// The addPhotos op (docs/spec/photo-film.md).
import { expect, it } from 'vitest'
import type { PhotoRead } from '../photos/read'
import type { ArtboardDocument, DocKind, ImageElement } from '../types'
import { createDocument } from '../utils/factory'
import { beatGrid } from '../video/beats'
import { videoLength } from '../video/model'
import { applyDesignOps } from './design-ops'
import type { OpContext } from './op-common'
import { photoSources } from './photo-ops'
import { audioRequests } from './video-ops'

const read = (aspect: number): PhotoRead => ({
  aspect,
  inks: [{ hex: '#305080', share: 1 }],
  columns: Array(32).fill(1),
  rows: Array(32).fill(1),
})
const [WIDE, TALL] = ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB']
const MP3 = 'data:audio/mpeg;base64,AAAA'
const context: OpContext = {
  photos: new Map([
    [WIDE, read(1.7)],
    [TALL, read(0.7)],
  ]),
  audio: new Map([
    ['piece:sunny', { src: MP3, name: 'Sunny', duration: 90_000, bpm: 120, beatsPerBar: 4 }],
    ['file:walk.wav', { src: MP3, name: 'walk', duration: 90_000 }],
  ]),
}
const doc = (kind: DocKind): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind,
})
const photos = [{ src: WIDE, alt: 'The pier' }, { src: TALL }, { src: TALL }, { src: WIDE }]
const apply = (kind: DocKind, op: Record<string, unknown>) =>
  applyDesignOps(doc(kind), [{ op: 'addPhotos', photos, ...op }], context)
const failure = (result: ReturnType<typeof apply>) =>
  'failure' in result ? result.failure.error : 'applied'

it("addPhotos makes a film cut on the piece's beat", () => {
  const result = apply('video', { piece: 'sunny', title: 'By the sea' })
  if ('failure' in result) throw new Error(result.failure.error)
  const made = result.doc
  expect(made.pages).toHaveLength(3)
  expect(result.records[0]).toMatchObject({ ids: made.pages.map((p) => p.id), bpm: 120 })
  expect(result.records[0]!.warnings).toBeUndefined()
  expect(made.audio).toEqual([
    expect.objectContaining({ track: 'music', piece: 'sunny', duration: videoLength(made) }),
  ])
  expect(beatGrid(made)!.bpm).toBe(120)
  expect(made.pages[0]!.advanceAfter! % 1000).toBe(0)
  const [first] = made.pages[0]!.elements as ImageElement[]
  expect(first).toMatchObject({ src: WIDE, alt: 'The pier' })
})

it('addPhotos says when the photos follow no beat', () => {
  const result = apply('video', { file: 'walk.wav' })
  if ('failure' in result) throw new Error(result.failure.error)
  expect(result.records[0]!.bpm).toBeUndefined()
  expect(result.records[0]!.warnings).toEqual([
    expect.stringContaining('no music with a steady beat'),
  ])
})

const withMusic = (bpm?: number): ArtboardDocument => ({
  ...doc('video'),
  audio: [{ id: 'mine', track: 'music', src: MP3, name: 'Mine', start: 0, duration: 4000, bpm }],
})

it("addPhotos is cut to the beat heard in the video's own music", () => {
  const ops = [{ op: 'addPhotos', photos }]
  const [request] = audioRequests(ops, withMusic())
  expect(request).toMatchObject({ key: 'clip:mine', clip: { src: MP3 }, heard: true })
  // a tempo it has is not looked for again
  expect(audioRequests(ops, withMusic(90))).toEqual([])
  const heard = {
    src: MP3,
    name: 'Mine',
    duration: 60_000,
    bpm: 120,
    beatsPerBar: 4,
    pieceStart: 0,
  }
  const result = applyDesignOps(withMusic(), ops, {
    ...context,
    audio: new Map([['clip:mine', heard]]),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  expect(result.records[0]).toMatchObject({ bpm: 120 })
  expect(result.doc.audio).toEqual([
    expect.objectContaining({ id: 'mine', bpm: 120, duration: videoLength(result.doc) }),
  ])
})

it('addPhotos refuses a second piece of music', () => {
  for (const op of [{ piece: 'sunny' }, { file: 'walk.wav' }])
    expect(
      failure(applyDesignOps(withMusic(100), [{ op: 'addPhotos', photos, ...op }], context)),
    ).toContain('the video has music')
})

it('addPhotos refuses what it cannot do', () => {
  expect(failure(apply('site', {}))).toContain('a design, a presentation or a video')
  expect(failure(apply('deck', { piece: 'sunny' }))).toContain('are for a video')
  expect(failure(apply('video', { piece: 'sunny', file: 'walk.wav' }))).toContain('not both')
  expect(failure(apply('video', { piece: 'gone' }))).toContain('"gone" could not be read')
  expect(failure(apply('deck', { photos: [{ src: 'https://a.test/x.png' }] }))).toContain(
    'photo 0 could not be read',
  )
  expect(failure(apply('deck', {}))).toBe('applied')
})

it('the host reads only pictures in the batch, each once, and hears a file', () => {
  const op = { op: 'addPhotos', photos: [...photos, { src: 'https://a.test/x.png' }, null] }
  expect(photoSources([op, { op: 'addPage' }, null])).toEqual([WIDE, TALL])
  expect(audioRequests([{ ...op, file: 'walk.wav' }])).toEqual([
    { index: 0, op: 'addPhotos', key: 'file:walk.wav', file: 'walk.wav', heard: true },
  ])
})
