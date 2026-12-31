// SPDX-License-Identifier: Apache-2.0
// A screen recording as the scenes of a video (docs/spec/video.md, 15, What lands).
import { expect, it } from 'vitest'
import { planAudio } from '../export/video/audio-plan'
import { frameCount, frameTime, planVideo, videoAt } from '../export/video/plan'
import { clipTime } from '../export/video/scene'
import { readGlad, writeGlad } from '../export/glad-package'
import { createMedia } from '../media/media'
import { unpackPackage } from '@gladoffice/platform/package-folder'
import type { ArtboardDocument } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { addScreenScenes, screenRoom } from './screen-scene'

const take = {
  screen: createMedia({
    kind: 'video',
    src: 'data:video/webm;base64,AAAA',
    mimeType: 'video/webm',
    width: 960,
    height: 600,
  }),
  duration: 8000,
  camera: [{ src: 'data:video/webm;base64,AQAA', at: 200, duration: 7800 }],
  voice: [{ src: 'data:audio/webm;base64,AgAA', at: 100, duration: 7900 }],
}
const MINUTE = 60_000
/** `take`, `duration` ms long */
const long = (duration: number) => ({
  ...take,
  duration,
  camera: [{ ...take.camera[0]!, duration: duration - 200 }],
  voice: [{ ...take.voice[0]!, duration: duration - 100 }],
})
function video(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages = [
    { ...createPage('#112233'), id: 'a', advanceAfter: 3000, elements: [createShape({})] },
    { ...createPage('#445566'), id: 'b', advanceAfter: 5000 },
  ]
  return doc
}

it('a recording fills an empty scene, with the camera over it and the voice on its lane', () => {
  const doc = video()
  expect(addScreenScenes(doc, 'b', take)).toEqual([
    { page: 'b', id: take.screen.id, from: 0, to: 8000 },
  ])
  expect(doc.pages).toHaveLength(2)
  const [, page] = doc.pages
  expect(page!.advanceAfter).toBe(8000)
  expect(page!.elements).toMatchObject([
    { x: 96, y: 0, width: 1728, height: 1080, duration: 8000 },
    { fit: 'cover', clip: { muted: true }, time: { start: 200 } },
  ])
  // the whole scene: no time of its own
  expect(page!.elements[0]).not.toHaveProperty('time')
  expect(page!.elements[0]).not.toHaveProperty('clip')
  expect(doc.audio).toMatchObject([{ track: 'voice', start: 3100, duration: 7900 }])
})

it('a scene that holds something stays, and the recording is the next one', () => {
  const doc = video()
  const [part] = addScreenScenes(doc, 'a', { ...take, camera: [], voice: [] })
  expect(doc.pages.map((p) => p.id)).toEqual(['a', part!.page, 'b'])
  expect(doc.pages[1]).toMatchObject({ background: '#112233', advanceAfter: 8000 })
  expect(doc.pages[1]!.elements).toHaveLength(1)
  expect(doc).not.toHaveProperty('audio')
})

it('an empty scene that is hidden stays so, and the recording is the next one', () => {
  const doc = video()
  doc.pages[1]!.hidden = true
  const [part] = addScreenScenes(doc, 'b', take)
  expect(doc.pages.map((p) => [p.id, !!p.hidden])).toEqual([
    ['a', false],
    ['b', true],
    [part!.page, false],
  ])
  expect(doc.audio).toMatchObject([{ start: 3100 }])
})

it('a recording longer than a scene goes on in the next ones, the camera too, under one voice', () => {
  const doc = video()
  const parts = addScreenScenes(doc, 'a', long(25 * MINUTE))
  expect(parts.map(({ from, to }) => [from, to])).toEqual([
    [0, 10 * MINUTE],
    [10 * MINUTE, 20 * MINUTE],
    [20 * MINUTE, 25 * MINUTE],
  ])
  expect(doc.pages.map((p) => p.id)).toEqual(['a', ...parts.map((p) => p.page), 'b'])
  expect(doc.pages.map((p) => p.advanceAfter)).toEqual([3000, 600_000, 600_000, 300_000, 5000])
  const shown = doc.pages.slice(1, 4).map((page) => page.elements)
  expect(shown.map(([screen]) => screen)).toMatchObject([
    { duration: 25 * MINUTE },
    { clip: { offset: 10 * MINUTE }, duration: 25 * MINUTE },
    { clip: { offset: 20 * MINUTE }, duration: 25 * MINUTE },
  ])
  // its own clock began 200 ms after the screen's
  expect(shown.map(([, camera]) => camera)).toMatchObject([
    { clip: { muted: true }, time: { start: 200 } },
    { clip: { muted: true, offset: 10 * MINUTE - 200 } },
    { clip: { muted: true, offset: 20 * MINUTE - 200 } },
  ])
  expect(new Set(shown.flat().map((el) => el.id)).size).toBe(6)
  expect(doc.audio).toMatchObject([{ start: 3100, duration: 25 * MINUTE - 100 }])
})

it('a rest too short for a scene takes some of the one before', () => {
  const doc = video()
  const parts = addScreenScenes(doc, 'b', long(10 * MINUTE + 200))
  expect(parts.map(({ to }) => to)).toEqual([599_700, 600_200])
  expect(doc.pages.slice(1).map((p) => p.advanceAfter)).toEqual([599_700, 500])
})

it('at the cut no frame is missing or shown twice, and the sound goes on', () => {
  const doc = video()
  const parts = addScreenScenes(doc, 'b', long(10 * MINUTE + 200))
  const plan = planVideo(doc, { perPage: 1000 })
  for (const fps of [24, 30, 60]) {
    expect(frameCount(plan, fps)).toBe(Math.round((603.2 * fps * 1000) / 1000))
    for (let n = Math.ceil(602 * fps); n < 603.2 * fps; n++) {
      const t = frameTime(n, fps)
      const { current } = videoAt(plan, t)
      const page = plan.pages[current]!
      const seconds = clipTime(page.timeline, page.clicks, parts[current - 1]!.id, t - page.start)
      expect(seconds).toBeCloseTo((t - 3000) / 1000, 6)
    }
  }
  const [one, two] = planAudio(doc, plan).filter(({ role }) => role === 'media')
  expect(two!.start).toBe(one!.start + one!.duration!)
  expect(two!.offset).toBe(one!.offset + one!.duration!)
})

it('the file holds a long recording once, and it opens as it was', async () => {
  const doc = video()
  addScreenScenes(doc, 'a', long(25 * MINUTE))
  const bytes = await writeGlad(doc)
  const media = [...unpackPackage(bytes).keys()].filter((name) => name.startsWith('media/'))
  expect(media.map((name) => name.split('.')[1]).sort()).toEqual(['weba', 'webm', 'webm'])
  const read = await readGlad(bytes)
  expect(read.pages.map((page) => page.elements.map((el) => 'clip' in el && el.clip))).toEqual(
    doc.pages.map((page) => page.elements.map((el) => 'clip' in el && el.clip)),
  )
})

it('what is left of the 30 minutes counts the empty scene it fills', () => {
  const doc = video()
  expect(screenRoom(doc, 'b')).toBe(30 * MINUTE - 3000)
  expect(screenRoom(doc, 'a')).toBe(30 * MINUTE - 8000)
})
