// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A screen recording as the scenes of a video (docs/spec/video.md, 15, What lands).
import { expect, it } from 'vitest'
import { exportHtml } from '../export/html/bundle'
import { planAudio } from '../export/video/audio-plan'
import { frameCount, frameTime, planVideo, videoAt } from '../export/video/plan'
import { clipTime } from '../export/video/scene'
import { createMedia } from '../media/media'
import type { ArtboardDocument } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { duckEnvelope, sceneVoices } from './duck'
import { addScreenScenes, screenRoom } from './screen-scene'

const screen = (src = 'data:video/webm;base64,AAAA') =>
  createMedia({ kind: 'video', src, mimeType: 'video/webm', width: 960, height: 600 })
const take = {
  screen: screen(),
  from: 0,
  to: 8000,
  offset: 0,
  camera: [{ src: 'data:video/webm;base64,AQAA', at: 200, duration: 7800 }],
  voice: [{ src: 'data:audio/webm;base64,AgAA', at: 100, duration: 7900 }],
}
const MINUTE = 60_000
const CUT = 595_000
/** 12 minutes, cut at a key frame before the tenth */
const long = [
  {
    ...take,
    to: CUT,
    camera: [{ ...take.camera[0]!, duration: CUT - 200 }],
    voice: [{ ...take.voice[0]!, duration: CUT - 100 }],
  },
  {
    screen: screen('data:video/webm;base64,AwAA'),
    from: CUT,
    to: 12 * MINUTE,
    offset: 200,
    camera: [
      { src: 'data:video/webm;base64,BAAA', at: CUT, duration: 12 * MINUTE - CUT, offset: 800 },
    ],
    voice: [
      { src: 'data:audio/webm;base64,BQAA', at: CUT, duration: 12 * MINUTE - CUT, offset: 200 },
    ],
  },
]
function video(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages = [
    { ...createPage('#112233'), id: 'a', advanceAfter: 3000, elements: [createShape({})] },
    { ...createPage('#445566'), id: 'b', advanceAfter: 5000 },
  ]
  return doc
}

/** the recorded voices the whole video plays: what, and when on its clock */
const heard = (doc: ArtboardDocument) =>
  planAudio(doc, planVideo(doc, { perPage: 1000 }))
    .filter(({ lane }) => lane === 'voice')
    .map(({ src, start, duration, offset }) => ({ src, start, duration, offset }))

it('a recording fills an empty scene, with the camera over it and the voice in it', () => {
  const doc = video()
  const landed = addScreenScenes(doc, 'b', [take])
  expect(doc.pages).toHaveLength(2)
  const [, page] = doc.pages
  expect(landed).toEqual([{ page: 'b', el: page!.elements[0], from: 0, to: 8000 }])
  expect(page!.advanceAfter).toBe(8000)
  expect(page!.elements).toMatchObject([
    { x: 96, y: 0, width: 1728, height: 1080, duration: 8000 },
    { fit: 'cover', clip: { muted: true }, time: { start: 200 } },
    { kind: 'audio', clip: { voice: true }, time: { start: 100 } },
  ])
  // its player is beside the picture, not on it
  expect(page!.elements[2]!.x + page!.elements[2]!.width).toBeLessThanOrEqual(0)
  // the whole scene: no time of its own
  expect(page!.elements[0]).not.toHaveProperty('time')
  expect(page!.elements[0]).not.toHaveProperty('clip')
  expect(heard(doc)).toMatchObject([{ start: 3100, duration: 7900, offset: 0 }])
})

it('the voice of a scene goes, moves, is hidden and is cut with it', () => {
  const doc = video()
  addScreenScenes(doc, 'b', long)
  const [shape, one, two] = doc.pages
  const second = { src: long[1]!.voice[0]!.src, duration: 12 * MINUTE - CUT, offset: 200 }
  doc.pages = [shape!, two!]
  expect(heard(doc)).toEqual([{ ...second, start: 3000 }])
  doc.pages = [two!, shape!, one!]
  expect(heard(doc)).toMatchObject([{ ...second, start: 0 }, { start: 128_100 }])
  two!.hidden = true
  expect(heard(doc)).toMatchObject([{ src: long[0]!.voice[0]!.src, start: 3100 }])
  one!.advanceAfter = 2000
  expect(heard(doc)).toMatchObject([{ start: 3100, duration: 1900 }])
})

it('music ducks under the voice of a scene, in the export and in the preview', () => {
  const doc = video()
  addScreenScenes(doc, 'b', [take])
  const music = { id: 'm', track: 'music' as const, src: 'chime', name: 'Music', start: 0 }
  doc.audio = [{ ...music, duration: 11_000 }]
  const dip = [3100 - 150, 3100, 11_000, 11_000 + 400]
  const planned = planAudio(doc, planVideo(doc, { perPage: 1000 })).find(({ id }) => id === 'm')
  expect(planned!.duck?.map(([at]) => at)).toEqual(dip)
  expect(duckEnvelope(doc.audio[0]!, sceneVoices(doc)).map(([at]) => at)).toEqual(dip)
  doc.pages[1]!.hidden = true
  expect(sceneVoices(doc)).toEqual([])
})

it('a scene that holds something stays, and the recording is the next one', () => {
  const doc = video()
  const [part] = addScreenScenes(doc, 'a', [{ ...take, camera: [], voice: [] }])
  expect(doc.pages.map((p) => p.id)).toEqual(['a', part!.page, 'b'])
  expect(doc.pages[1]).toMatchObject({ background: '#112233', advanceAfter: 8000 })
  expect(doc.pages[1]!.elements).toHaveLength(1)
  expect(doc).not.toHaveProperty('audio')
})

it('an empty scene that is hidden stays so, and the recording is the next one', () => {
  const doc = video()
  doc.pages[1]!.hidden = true
  const [part] = addScreenScenes(doc, 'b', [take])
  expect(doc.pages.map((p) => [p.id, !!p.hidden])).toEqual([
    ['a', false],
    ['b', true],
    [part!.page, false],
  ])
  expect(heard(doc)).toMatchObject([{ start: 3100 }])
})

it('a recording longer than a scene goes on in the next one, the camera and the voice too', () => {
  const doc = video()
  const parts = addScreenScenes(doc, 'a', long)
  expect(doc.pages.map((p) => p.id)).toEqual(['a', ...parts.map((p) => p.page), 'b'])
  expect(doc.pages.map((p) => p.advanceAfter)).toEqual([3000, CUT, 125_000, 5000])
  expect(doc.pages[2]!.elements).toMatchObject([
    { src: long[1]!.screen.src, duration: 125_200, clip: { offset: 200 } },
    { src: long[1]!.camera[0]!.src, duration: 125_800, clip: { muted: true, offset: 800 } },
    { src: long[1]!.voice[0]!.src, duration: 125_200, clip: { offset: 200 } },
  ])
  expect(doc.pages[2]!.elements[1]).not.toHaveProperty('time')
  expect(heard(doc)).toMatchObject([
    { start: 3100, duration: CUT - 100 },
    { start: 3000 + CUT, duration: 125_000, offset: 200 },
  ])
})

it('at the cut no frame is missing or shown twice, and the sound goes on', () => {
  const doc = video()
  const parts = addScreenScenes(doc, 'b', long)
  const plan = planVideo(doc, { perPage: 1000 })
  for (const fps of [24, 30, 60]) {
    expect(frameCount(plan, fps)).toBe(723 * fps)
    for (let n = 597 * fps; n < 599 * fps; n++) {
      const t = frameTime(n, fps)
      const { current } = videoAt(plan, t)
      const page = plan.pages[current]!
      const { el, from } = parts[current - 1]!
      const seconds = clipTime(page.timeline, page.clicks, el.id, t - page.start)
      expect(seconds).toBeCloseTo((t - 3000 - from + (el.clip?.offset ?? 0)) / 1000, 6)
    }
  }
  const [one, two] = planAudio(doc, plan).filter(({ role, lane }) => role === 'media' && !lane)
  expect(two!.start).toBe(one!.start + one!.duration!)
  expect(two!.offset).toBe(200)
})

// no two scenes' files hold the same picture: video/split-recording.test.ts
it('a deleted scene is not in the exported page', async () => {
  const doc = video()
  const [, second] = addScreenScenes(doc, 'b', long)
  doc.pages = doc.pages.filter(({ id }) => id !== second!.page)
  const html = await (await exportHtml(doc, 'deck', { format: 'single' })).text()
  const held = long.map((part) =>
    [part.screen, ...part.camera, ...part.voice].map(({ src }) => html.includes(src)),
  )
  expect(held).toEqual([
    [true, true, true],
    [false, false, false],
  ])
})

it('what is left of the 30 minutes counts the empty scene it fills', () => {
  const doc = video()
  expect(screenRoom(doc, 'b')).toBe(30 * MINUTE - 3000)
  expect(screenRoom(doc, 'a')).toBe(30 * MINUTE - 8000)
})
