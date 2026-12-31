// SPDX-License-Identifier: Apache-2.0
// A screen recording as a scene of a video (docs/spec/video.md, 15, What lands).
import { expect, it } from 'vitest'
import { createMedia } from '../media/media'
import type { ArtboardDocument } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { addScreenScene } from './screen-scene'

const take = {
  screen: createMedia({
    kind: 'video',
    src: 'data:video/webm;base64,AA==',
    mimeType: 'video/webm',
    width: 960,
    height: 600,
  }),
  duration: 8000,
  camera: [{ src: 'data:video/webm;base64,AQ==', at: 200, duration: 7800 }],
  voice: [{ src: 'data:audio/webm;base64,Ag==', at: 100, duration: 7900 }],
}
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
  expect(addScreenScene(doc, 'b', take)).toBe('b')
  expect(doc.pages).toHaveLength(2)
  const [, page] = doc.pages
  expect(page!.advanceAfter).toBe(8000)
  expect(page!.elements).toMatchObject([
    { x: 96, y: 0, width: 1728, height: 1080, duration: 8000 },
    { fit: 'cover', clip: { muted: true }, time: { start: 200 } },
  ])
  // the whole scene: no time of its own
  expect(page!.elements[0]).not.toHaveProperty('time')
  expect(doc.audio).toMatchObject([{ track: 'voice', start: 3100, duration: 7900 }])
})

it('a scene that holds something stays, and the recording is the next one', () => {
  const doc = video()
  const id = addScreenScene(doc, 'a', { ...take, camera: [], voice: [] })
  expect(doc.pages.map((p) => p.id)).toEqual(['a', id, 'b'])
  expect(doc.pages[1]).toMatchObject({ background: '#112233', advanceAfter: 8000 })
  expect(doc.pages[1]!.elements).toHaveLength(1)
  expect(doc).not.toHaveProperty('audio')
})
