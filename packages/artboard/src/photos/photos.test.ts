// SPDX-License-Identifier: Apache-2.0
// Photos to pages, photos and music to a video (docs/spec/photo-film.md).
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../model'
import type { ArtboardDocument, AudioClip, ImageElement } from '../types'
import { createDocument, createShape, createText } from '../utils/factory'
import { hexToOklch } from '../utils/ramp'
import { beatGrid, msToBeats } from '../video/beats'
import { sceneLength, videoLength } from '../video/model'
import { addPhotos } from './film'
import type { Photo } from './layout'
import { readPhoto } from './read'

type Rgb = [number, number, number]

/** a plain photo with a square subject `at` (0–1 across, down) */
function photo(w: number, h: number, at?: [number, number], ground: Rgb = [70, 90, 60]): Photo {
  const data = new Uint8ClampedArray(w * h * 4)
  const half = Math.min(w, h) * 0.1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const on = at && Math.abs(x - at[0] * w) < half && Math.abs(y - at[1] * h) < half
      data.set([...(on ? [225, 170, 140] : ground), 255], (y * w + x) * 4)
    }
  return { src: `data:image/png;base64,${w}x${h}`, read: readPhoto({ w, h, data }) }
}
const wide = photo(160, 90)
const classic = photo(120, 80)
const tall = photo(80, 120)
const many = (n: number, p: Photo) => Array.from({ length: n }, () => p)

const blank = (kind: ArtboardDocument['kind'], width = 1920, height = 1080): ArtboardDocument => ({
  ...createDocument({ width, height }),
  kind,
})
const song = (more: Partial<AudioClip> = {}): AudioClip => ({
  id: 'song',
  track: 'music',
  src: 'data:audio/mpeg;base64,AAAA',
  name: 'Song',
  start: 0,
  duration: 120_000,
  bpm: 122,
  beatsPerBar: 4,
  ...more,
})
const pictures = (doc: ArtboardDocument) =>
  doc.pages.map((p) => p.elements.filter((el): el is ImageElement => el.type === 'image'))

/** the cuts between the scenes, ms */
function cuts(doc: ArtboardDocument): number[] {
  let at = 0
  return doc.pages.slice(0, -1).map((p) => (at += sceneLength(p)))
}
/** how far from a beat, ms */
function offBeat(doc: ArtboardDocument, ms: number): number {
  const grid = beatGrid(doc)!
  const beats = msToBeats(grid, ms)
  return Math.abs(beats - Math.round(beats)) * grid.beat
}

/** the part of the photo a picture shows along its cut side, 0–1 */
function shown(el: ImageElement): [number, number] {
  const ratio = (el.naturalAspect! * el.height) / el.width
  const share = Math.min(ratio, 1 / ratio)
  const from = (ratio > 1 ? el.cropX : el.cropY) * (1 - share)
  return [from, from + share]
}

describe('photo pages', () => {
  it("a crop keeps the subject at the photo's edge", () => {
    for (const [p, at] of [
      [photo(200, 90, [0.9, 0.5]), 0.9],
      [photo(200, 90, [0.1, 0.5]), 0.1],
      [photo(120, 90, [0.5, 0.12]), 0.12],
      [photo(120, 90, [0.5, 0.88]), 0.88],
    ] as const) {
      const doc = blank('deck')
      addPhotos(doc, [p])
      const [el] = pictures(doc)[0]!
      expect([el!.width, el!.height]).toEqual([1920, 1080])
      const [from, to] = shown(el!)
      expect(from).toBeLessThan(Math.max(0, at - 0.1) + 0.001)
      expect(to).toBeGreaterThan(Math.min(1, at + 0.1) - 0.001)
    }
  })

  it('a crop keeps a head over a busy floor', () => {
    // a plain head on a plain wall, checks under it
    const [w, h] = [80, 120]
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const head = Math.hypot(x - 40, y - 18) < 9
        const check = y > 60 ? ((x >> 2) + (y >> 2)) % 2 : 0
        const v: Rgb = head ? [225, 170, 140] : check ? [30, 30, 34] : [205, 205, 200]
        data.set([...v, 255], (y * w + x) * 4)
      }
    const person = { src: 'data:image/png;base64,P', read: readPhoto({ w, h, data }) }
    const doc = blank('deck')
    addPhotos(doc, [person, person])
    for (const el of pictures(doc)[0]!) expect(shown(el)[0]).toBeLessThan(9 / 120)
  })

  it('a photo the page would cut too much is shown whole', () => {
    const doc = blank('deck')
    addPhotos(doc, [tall, wide])
    const [el] = pictures(doc)[0]!
    expect(el!.width / el!.height).toBeCloseTo(80 / 120, 2)
    expect(el!.height).toBe(1080)
    expect(el!.x).toBe(600)
  })

  it('portrait photos stand side by side in a landscape page', () => {
    const doc = blank('deck')
    addPhotos(doc, [wide, ...many(3, tall)])
    const [, row] = pictures(doc)
    expect(row).toHaveLength(3)
    expect(row!.map((el) => el.height)).toEqual([1080, 1080, 1080])
    expect(row![0]!.x).toBe(0)
    expect(row![2]!.x + row![2]!.width).toBe(1920)
    expect(row![1]!.x).toBeGreaterThan(row![0]!.x + row![0]!.width)
  })

  it('landscape photos stand under one another in a portrait page', () => {
    const doc = blank('deck', 1080, 1920)
    addPhotos(doc, many(2, photo(100, 90)))
    const [column] = pictures(doc)
    expect(column!.map((el) => el.width)).toEqual([1080, 1080])
    expect(column![1]!.y + column![1]!.height).toBe(1920)
  })

  it('four portraits make two pages of two', () => {
    const doc = blank('deck')
    addPhotos(doc, many(4, tall))
    expect(pictures(doc).map((p) => p.length)).toEqual([2, 2])
  })

  it('the colours come from the photos', () => {
    const page = (ground: Rgb) => {
      const doc = blank('deck')
      addPhotos(doc, [photo(80, 120, undefined, ground)], { title: 'Sea' })
      const title = doc.pages[0]!.elements.find((el) => el.type === 'text')!
      return { ground: doc.pages[0]!.background as string, ink: (title as { color: string }).color }
    }
    const blue = page([30, 80, 170])
    const [l, , hue] = hexToOklch(blue.ground)
    expect(l).toBeLessThan(0.3)
    expect(Math.abs(hue - hexToOklch('#1e50aa')[2])).toBeLessThan(15)
    expect(hexToOklch(blue.ink)[0]).toBeGreaterThan(0.9)
    const pale = page([235, 228, 215])
    expect(hexToOklch(pale.ground)[0]).toBeGreaterThan(0.9)
    expect(hexToOklch(pale.ink)[0]).toBeLessThan(0.3)
  })

  it('a deck gets pages without times', () => {
    const doc = blank('deck')
    addPhotos(doc, [wide, tall, tall], { music: undefined })
    for (const page of doc.pages) {
      expect(page.advanceAfter).toBeUndefined()
      expect(page.camera).toBeUndefined()
      expect(page.elements.every((el) => !el.animation && !el.time)).toBe(true)
    }
  })

  it('an empty document is replaced, another is added to', () => {
    const doc = blank('design')
    addPhotos(doc, [wide])
    expect(doc.pages).toHaveLength(1)
    addPhotos(doc, [classic, wide])
    expect(doc.pages).toHaveLength(3)
    // notes, comments and a chosen background are the user's; an empty title is not
    const noted = blank('deck')
    noted.pages[0]!.notes = 'Welcome everybody'
    addPhotos(noted, [wide])
    expect(noted.pages).toHaveLength(2)
    const fresh = blank('deck')
    fresh.pages[0]!.elements = [{ ...createText({ text: '' }), placeholder: 'title' }]
    addPhotos(fresh, [wide])
    expect(fresh.pages).toHaveLength(1)
    const mine = blank('design')
    mine.pages[0]!.elements = [createShape({ id: 'mine' })]
    addPhotos(mine, [wide])
    expect(mine.pages.map((p) => p.elements[0]!.id)[0]).toBe('mine')
  })
})

describe('the photo film', () => {
  it('every cut is on a beat', () => {
    for (const more of [{}, { bpm: 90, beatsPerBar: 3 }, { bpm: 171.4 }, { bpm: 60 }]) {
      const doc = blank('video')
      const made = addPhotos(doc, [wide, classic, tall, tall, tall, wide], { music: song(more) })
      expect(made.bpm).toBe(song(more).bpm)
      expect(doc.pages).toHaveLength(4)
      for (const cut of cuts(doc)) expect(offBeat(doc, cut)).toBeLessThan(1)
      expect(sceneLength(doc.pages[1]!)).toBeGreaterThan(1000)
      expect(sceneLength(doc.pages[1]!)).toBeLessThan(4200)
    }
  })

  it('cuts do not drift over a long film', () => {
    const doc = blank('video')
    addPhotos(doc, many(150, wide), { music: song({ bpm: 137.3, duration: 600_000 }) })
    expect(offBeat(doc, cuts(doc).at(-1)!)).toBeLessThan(1)
  })

  it('photos of one page appear on beats', () => {
    const doc = blank('video')
    addPhotos(doc, [wide, tall, tall, tall], { music: song() })
    const from = cuts(doc)[0]!
    const starts = pictures(doc)[1]!.map((el) => el.time?.start ?? 0)
    expect(starts[0]).toBe(0)
    expect(starts[1]).toBeGreaterThan(0)
    expect(starts[2]).toBeGreaterThan(starts[1]!)
    for (const s of starts) expect(offBeat(doc, from + s)).toBeLessThan(1)
    expect(starts[2]).toBeLessThan(sceneLength(doc.pages[1]!) / 2 + 10)
  })

  it('the music ends with the film', () => {
    const doc = blank('video')
    addPhotos(doc, many(5, wide), { music: song() })
    const [clip] = doc.audio!
    expect(clip!.start + clip!.duration).toBe(videoLength(doc))
    expect(clip!.fadeOut).toBe(1000)
    expect(clip!.loop).toBeUndefined()
  })

  it('a short piece repeats', () => {
    const doc = blank('video')
    addPhotos(doc, many(12, wide), { music: song({ duration: 8000 }) })
    expect(doc.audio![0]).toMatchObject({ loop: true, duration: videoLength(doc) })
  })

  it('more photos than the music has room for change faster', () => {
    const film = (duration: number) => {
      const doc = blank('video')
      addPhotos(doc, many(20, wide), { music: song({ bpm: 120, duration }) })
      return doc
    }
    expect(sceneLength(film(120_000).pages[3]!)).toBe(2000)
    expect(sceneLength(film(30_000).pages[3]!)).toBe(1000)
    expect(videoLength(film(30_000))).toBeLessThanOrEqual(30_000)
  })

  it('music with a pickup is cut at its bars', () => {
    const doc = blank('video')
    // the first bar begins 700 ms into the file
    addPhotos(doc, many(4, wide), { music: song({ bpm: 120, pieceStart: 1300 }) })
    for (const cut of cuts(doc)) expect((cut - 700) % 2000).toBe(0)
  })

  it('without a beat photos change evenly', () => {
    const doc = blank('video')
    const made = addPhotos(doc, many(4, wide), { music: song({ bpm: undefined }) })
    expect(made.bpm).toBeUndefined()
    expect(doc.pages.map(sceneLength)).toEqual([2400, 2400, 2400, 4800])
  })

  it('goes on after older scenes and their music', () => {
    const doc = blank('video')
    doc.pages[0]!.elements = [createShape()]
    doc.audio = [song({ duration: 5000 })]
    addPhotos(doc, many(3, wide), { music: song() })
    expect(doc.pages).toHaveLength(4)
    expect(sceneLength(doc.pages[0]!)).toBe(5000)
    expect(doc.audio).toHaveLength(1)
    expect(doc.audio[0]!.duration).toBe(videoLength(doc))
    for (const cut of cuts(doc).slice(1)) expect(offBeat(doc, cut)).toBeLessThan(1)
  })

  it('is cut to the music a video has', () => {
    const doc = blank('video')
    doc.audio = [song({ duration: 5000, bpm: 100 })]
    expect(addPhotos(doc, many(6, wide)).bpm).toBe(100)
    expect(doc.audio).toEqual([
      expect.objectContaining({ id: 'song', loop: true, duration: videoLength(doc) }),
    ])
    for (const cut of cuts(doc)) expect(offBeat(doc, cut)).toBeLessThan(1)
  })

  it('is cut to its own clip, whatever other music has a tempo', () => {
    const doc = blank('video')
    const last = song({ id: 'last', bpm: 100, start: 0 })
    doc.audio = [song({ id: 'first', bpm: 171, duration: 3000 }), last]
    expect(addPhotos(doc, many(4, wide)).bpm).toBe(100)
    for (const cut of cuts(doc)) expect(offBeat({ ...doc, audio: [last] }, cut)).toBeLessThan(1)
  })

  it('every photo of a page is seen, one beat each', () => {
    for (const pieceStart of [0, 1300]) {
      const doc = blank('video')
      addPhotos(doc, [wide, tall, tall, tall, wide], {
        beats: 1,
        music: song({ bpm: 120, pieceStart }),
      })
      const page = doc.pages[1]!
      for (const el of page.elements)
        expect(page.advanceAfter! - (el.time?.start ?? 0)).toBeGreaterThanOrEqual(499)
    }
  })

  it('refuses a film over 30 minutes and leaves the document', () => {
    const doc = blank('video')
    const before = structuredClone(doc)
    expect(() => addPhotos(doc, many(200, wide), { music: song(), beats: 32 })).toThrow(
      '30 minutes',
    )
    expect(doc).toEqual(before)
  })

  it('a film survives save and reopen unchanged', () => {
    const doc = blank('video')
    addPhotos(doc, [classic, tall, tall, wide, photo(200, 60)], { title: 'A day', music: song() })
    const again = parseGladOfficeFile(serializeDoc(doc))
    expect(again.pages).toEqual(JSON.parse(JSON.stringify(doc.pages)))
    expect(again.audio).toEqual(doc.audio)
  })
})
