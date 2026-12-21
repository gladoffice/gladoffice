// SPDX-License-Identifier: Apache-2.0
// Video and audio (docs/spec/editors.md, Video and audio): the .glad format.
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createDocument } from '../utils/factory'
import type { MediaElement } from '../types'
import { createMedia, drawableMediaSrc, mediaAccept, mediaExtension } from './media'

describe('a clip drawn to a canvas', () => {
  it('plays a data clip from one blob URL of its bytes, other URLs as they are', async () => {
    const src = 'data:video/webm;base64,GkXfow=='
    const url = drawableMediaSrc(src)
    expect(url).toMatch(/^blob:/)
    expect(drawableMediaSrc(src)).toBe(url)
    const blob = await (await fetch(url)).blob()
    expect(blob.type).toBe('video/webm')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
    expect(drawableMediaSrc('blob:http://x/1')).toBe('blob:http://x/1')
    expect(drawableMediaSrc('assets/clip.mp4')).toBe('assets/clip.mp4')
  })
})

describe('media elements keep their bytes and options in gladoffice', () => {
  it('round-trips and drops what is unsafe', () => {
    const doc = createDocument({ name: 'm', width: 800, height: 600 })
    const video = createMedia({
      kind: 'video',
      src: 'data:video/mp4;base64,AAAA',
      mimeType: 'video/mp4',
      poster: 'data:image/jpeg;base64,/9j/',
    })
    video.volume = 0.5
    doc.pages[0].elements.push(video)
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0]).toEqual(video)

    const raw = JSON.parse(serializeDoc(doc))
    Object.assign(raw.pages[0].elements[0], {
      poster: 'javascript:alert(1)',
      volume: 7,
      loop: 'yes',
    })
    const fixed = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as MediaElement
    expect(fixed.poster).toBeUndefined()
    expect(fixed.volume).toBeUndefined()
    expect(fixed.loop).toBeUndefined()
    // media must come from the document itself
    raw.pages[0].elements[0].src = 'https://example.com/clip.mp4'
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).toThrow()
  })

  it('knows the files it accepts', () => {
    expect(mediaExtension('video/mp4')).toBe('mp4')
    expect(mediaExtension('audio/mpeg')).toBe('mp3')
    expect(mediaAccept('audio')).toContain('.mp3')
    expect(mediaAccept('audio')).not.toContain('.mp4')
  })
})
