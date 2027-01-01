// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'
import { registerArtboardCapabilities, type SlideNarration } from '../host/capabilities'
import type { ArtboardDocument } from '../types'
import type { TalkRecording } from '../types-show'
import { createDocument, createPage } from '../utils/factory'
import { withNarration } from './narration'

const mp4 = vi.hoisted(() => vi.fn())
const encoded = vi.hoisted(() => vi.fn())
vi.mock('./to-mp4', () => ({ toMp4: mp4 }))
// a clip's sound is its number, a sample for every ms
vi.mock('../export/video/audio-decode', () => ({
  decodeAudio: async (src: string) => {
    if (src === 'broken') throw new Error('no sound')
    return { channels: [new Float32Array(48 * 20_000).fill(Number(src))], sampleRate: 48_000 }
  },
}))
vi.mock('@gladoffice/audio-core/encoders/encode', () => ({ encodeAudio: encoded }))

let written: SlideNarration[]
beforeEach(() => {
  written = []
  mp4.mockReset().mockImplementation(async () => ({ bytes: new Uint8Array([4]), aspect: 16 / 9 }))
  encoded.mockReset().mockImplementation(async () => new Uint8Array([3]))
  registerArtboardCapabilities({
    pptx: async () =>
      ({
        writeNarration: async (bytes: Uint8Array, talk: SlideNarration[]) => {
          written = talk
          return bytes
        },
      }) as never,
  })
})

const page = (id: string) => ({ ...createPage(), id })
const deck = (recording: TalkRecording): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages: [page('a'), page('b'), page('c')],
  recording,
})
const file = { bytes: new Uint8Array([1]) }

it('the voice is cut where the slides change, and each slide goes on when the talk did', async () => {
  const { recordingLosses } = await withNarration(
    file,
    deck({
      duration: 9000,
      voice: [
        { src: '0.25', at: 0, duration: 5000 },
        { src: '0.5', at: 5000, duration: 4000 },
      ],
      slides: [
        { page: 'a', at: 0 },
        { page: 'b', at: 4000 },
      ],
    }),
  )
  expect(recordingLosses).toEqual([])
  expect(written.map((s) => [s.slide, s.advance, s.voice?.duration])).toEqual([
    [0, 4000, 4000],
    [1, 5000, 5000],
  ])
  const [first, second] = encoded.mock.calls.map(([channels]) => channels as Float32Array[])
  expect(first).toHaveLength(1)
  expect(first![0]).toHaveLength(4000 * 48)
  expect([second![0]![999 * 48], second![0]![1001 * 48]]).toEqual([0.25, 0.5])
})

it("the camera's clips are placed on their slides, and stay off a hidden one", async () => {
  await withNarration(
    file,
    deck({
      duration: 9000,
      camera: {
        clips: [
          { src: 'cam', at: 100, duration: 5960 },
          { src: 'last', at: 6060, duration: 2940 },
        ],
        shape: 'round',
        hidden: ['b'],
      },
      slides: [
        { page: 'a', at: 0 },
        { page: 'b', at: 4000 },
        { page: 'c', at: 6000 },
      ],
    }),
  )
  expect(mp4.mock.calls).toEqual([
    ['cam', 0, 3900],
    ['last', 0, 2940],
  ])
  const [first, hidden, last] = written.map((s) => s.pictures)
  expect(first).toMatchObject([
    { at: 100, duration: 3900, shape: 'round', crop: { x: 0.21875, y: 0 } },
  ])
  expect(first![0]!.box.x + first![0]!.box.width).toBeCloseTo(0.98)
  expect(hidden).toEqual([])
  // not the 60 ms the clip before ran on
  expect(last).toMatchObject([{ at: 60, duration: 2940 }])
})

it('a slide too short to be shown leaves none of a hidden picture in the one before', async () => {
  const doc = deck({
    duration: 6000,
    camera: { clips: [{ src: 'cam', at: 0, duration: 6000 }], hidden: ['b'] },
    slides: [
      { page: 'a', at: 0 },
      { page: 'b', at: 3000 },
      { page: 'c', at: 3400 },
    ],
  })
  const { recordingLosses } = await withNarration(file, doc)
  expect(mp4.mock.calls).toEqual([
    ['cam', 0, 3000],
    ['cam', 3400, 2600],
  ])
  // PowerPoint stops at the slide the talk passed over
  expect(recordingLosses).toEqual(['Order of the slides'])
  doc.pages[1]!.hidden = true
  expect((await withNarration(file, doc)).recordingLosses).toEqual([])
})

it('two saves at once leave nothing that failed for the next', async () => {
  mp4.mockRejectedValueOnce(new Error('offline'))
  const doc = deck({
    duration: 4000,
    camera: { clips: [{ src: 'cam', at: 0, duration: 4000 }] },
    slides: [{ page: 'a', at: 0 }],
  })
  await Promise.all([withNarration(file, doc), withNarration(file, doc)])
  expect((await withNarration(file, doc)).recordingLosses).toEqual([])
})

it('a slide shown twice has both times one after another, and what is not kept is named', async () => {
  mp4.mockRejectedValue(new Error('no H.264'))
  const { recordingLosses } = await withNarration(
    file,
    deck({
      duration: 9000,
      voice: [{ src: 'broken', at: 0, duration: 9000 }],
      camera: { clips: [{ src: 'cam', at: 0, duration: 9000 }] },
      slides: [
        { page: 'a', at: 0, clicks: [500] },
        { page: 'b', at: 4000 },
        { page: 'a', at: 6000, back: true },
      ],
      screens: [{ at: 100, end: 200, color: 'black' }],
      ink: [{ page: 'a', at: 0, end: 10, d: 'M0 0 L1 1' }],
      laser: [
        [
          [3990, 960, 540],
          [6010, 1920, 0],
        ],
      ],
    }),
  )
  expect(written.map((s) => [s.slide, s.advance])).toEqual([
    [0, 7000],
    [1, 2000],
  ])
  expect(written[0]!.laser).toEqual([[[3990, 0.5, 0.5]], [[4010, 1, 0]]])
  expect(recordingLosses).toEqual([
    'Voice recording',
    'Camera picture',
    'Ink',
    'Black screen',
    'Times of the clicks',
    'Order of the slides',
  ])
})

it('a slide deleted since takes its voice, and what was done on it is not named', async () => {
  const doc = deck({
    duration: 9000,
    voice: [
      { src: '0.25', at: 0, duration: 2000 },
      { src: '0.5', at: 2000, duration: 3000 },
      { src: '0.75', at: 5000, duration: 4000 },
    ],
    slides: [
      { page: 'a', at: 0 },
      { page: 'b', at: 2000, clicks: [3000] },
      { page: 'c', at: 5000 },
    ],
    // until the very moment the next slide came
    screens: [{ at: 2500, end: 5000, color: 'white' }],
    ink: [{ page: 'b', at: 4000, end: 4100, d: 'M0 0 L1 1' }],
  })
  expect((await withNarration(file, doc)).recordingLosses).toHaveLength(3)
  doc.pages.splice(1, 1)
  encoded.mockClear()
  expect((await withNarration(file, doc)).recordingLosses).toEqual([])
  expect(written.map((s) => [s.slide, s.advance, s.voice?.duration])).toEqual([
    [0, 2000, 2000],
    [1, 4000, 4000],
  ])
  // the slides that stayed have what was made for them before
  expect(encoded).not.toHaveBeenCalled()
})

it('a second save makes nothing again, but tries again what failed', async () => {
  mp4.mockRejectedValueOnce(new Error('offline'))
  const doc = deck({
    duration: 4000,
    voice: [{ src: '0.25', at: 0, duration: 4000 }],
    camera: { clips: [{ src: 'another', at: 0, duration: 4000 }] },
    slides: [{ page: 'a', at: 0 }],
  })
  await withNarration(file, doc)
  expect((await withNarration(file, structuredClone(doc))).recordingLosses).toEqual([])
  expect([encoded.mock.calls.length, mp4.mock.calls.length]).toEqual([1, 2])
})
