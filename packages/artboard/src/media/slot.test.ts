// SPDX-License-Identifier: Apache-2.0
// Slots for the user's material (docs/spec/video.md, 11, Slots).
import { describe, expect, it } from 'vitest'
import type { ImageElement, MediaElement } from '../types'
import { createImage } from '../utils/factory'
import { becomeVideo, isSlot, newImageSource, sanitizeSlot } from './slot'

const slot = (over: Partial<ImageElement> = {}): ImageElement =>
  createImage({
    id: 's',
    src: '',
    x: 10,
    y: 20,
    width: 640,
    height: 360,
    rotation: 3,
    name: 'Product clip',
    slot: 'video',
    ...over,
  })

const VIDEO = { src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }

describe('slots', () => {
  it('a video filling a slot keeps its box, effects, time and clip', () => {
    const frame = slot({
      opacity: 0.8,
      time: { start: 500, end: 3000 },
      animations: [{ effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 }],
      clipShape: { circle: [40, 50, 50] },
      blend: 'screen',
      filters: { ...createImage().filters, grayscale: 100 },
      mask: 'heart',
    })
    const list = [frame]
    const media = becomeVideo(frame, {
      ...VIDEO,
      poster: 'data:image/jpeg;base64,BB',
      duration: 4000,
    })
    expect(list[0]).toBe(media)
    expect(media).toMatchObject({
      id: 's',
      type: 'media',
      kind: 'video',
      src: VIDEO.src,
      mimeType: 'video/mp4',
      poster: 'data:image/jpeg;base64,BB',
      duration: 4000,
      fit: 'cover',
      x: 10,
      y: 20,
      width: 640,
      height: 360,
      rotation: 3,
      opacity: 0.8,
      name: 'Product clip',
      time: { start: 500, end: 3000 },
      clipShape: { circle: [40, 50, 50] },
      blend: 'screen',
    })
    expect(media.animations).toHaveLength(1)
    for (const key of ['slot', 'filters', 'mask', 'cropX', 'radius', 'flipH'])
      expect(media).not.toHaveProperty(key)
  })

  it("a slot's corner radius becomes the video's clip shape", () => {
    expect(becomeVideo(slot({ radius: 24 }), VIDEO).clipShape).toEqual({
      inset: [0, 0, 0, 0],
      round: 24,
    })
    expect(becomeVideo(slot({ radius: 'circle' }), VIDEO).clipShape).toEqual({
      ellipse: [50, 50, 50, 50],
    })
    expect(becomeVideo(slot(), VIDEO).clipShape).toBeUndefined()
  })

  it('a slot is a frame of a known kind, empty or holding a sample', () => {
    expect(isSlot(slot())).toBe(true)
    expect(isSlot(slot({ src: 'data:image/png;base64,AA' }))).toBe(true)
    expect(isSlot(slot({ slot: undefined }))).toBe(false)
    expect(isSlot(slot({ slot: 'clip' as never }))).toBe(false)
  })

  it('the reader keeps a slot only on an image', () => {
    const empty = slot()
    sanitizeSlot(empty)
    expect(empty.slot).toBe('video')
    const sample = slot({ src: 'data:image/png;base64,AA' })
    sanitizeSlot(sample)
    expect(sample.slot).toBe('video')
    const odd = slot({ slot: 'clip' as never })
    sanitizeSlot(odd)
    expect(odd).not.toHaveProperty('slot')
    const media = { ...VIDEO, type: 'media', fit: 'contain' } as unknown as MediaElement
    sanitizeSlot(media)
    expect(media).not.toHaveProperty('fit')
    const cover = { ...VIDEO, type: 'media', fit: 'cover' } as unknown as MediaElement
    sanitizeSlot(cover)
    expect(cover.fit).toBe('cover')
  })

  it('a new source ends the slot, and a video source makes the frame a video', () => {
    const picture = slot()
    picture.src = 'data:image/png;base64,AA'
    newImageSource(picture)
    expect(picture.type).toBe('image')
    expect(picture).not.toHaveProperty('slot')
    const video = slot()
    video.src = VIDEO.src
    newImageSource(video)
    expect(video as unknown as MediaElement).toMatchObject({
      type: 'media',
      ...VIDEO,
      fit: 'cover',
    })
  })
})
