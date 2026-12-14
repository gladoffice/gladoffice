// SPDX-License-Identifier: Apache-2.0
// The pixel art ops of image_apply (docs/spec/image-editor.md, AI → Pixel art ops):
// pixelArt, pencil, setPixels, bucket and imageSize's resample, exact pixels without
// anti-aliasing, each a step inside the batch's one undo step.
import { describe, expect, it } from 'vitest'
import { applyImageOps, imageOpCatalogBody, readImage } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { blank, type Pixels } from '../src/pixels'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, solid } from './harness'

const ok = async (doc: PictureDoc, ops: unknown[]) => {
  const result = await applyImageOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

function colours(p: Pixels): Set<string> {
  const seen = new Set<string>()
  for (let i = 0; i < p.data.length; i += 4) seen.add([...p.data.subarray(i, i + 4)].join(','))
  return seen
}

describe('pixel art ops', () => {
  it('setPixels writes exact colours from a list and from rows with a palette', async () => {
    const doc = new PictureDoc(8, 6)
    await ok(doc, [
      {
        op: 'setPixels',
        pixels: [
          { x: 0, y: 0, color: '#ff0000' },
          { x: 7, y: 5, color: '#00ff0080' },
        ],
      },
      {
        op: 'setPixels',
        x: 2,
        y: 1,
        rows: ['ab.', ' ba'],
        palette: { a: '#123456', b: 'transparent' },
      },
    ])
    const px = doc.layer.pixels
    expect(at(px, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(px, 7, 5)).toEqual([0, 255, 0, 128])
    expect(at(px, 2, 1)).toEqual([18, 52, 86, 255])
    expect(at(px, 3, 1)).toEqual([0, 0, 0, 0])
    expect(at(px, 4, 1)).toEqual([0, 0, 0, 0]) // '.' leaves it
    expect(at(px, 2, 2)).toEqual([0, 0, 0, 0]) // ' ' leaves it
    expect(at(px, 4, 2)).toEqual([18, 52, 86, 255])
    // one undo step for the batch, a named step for each op inside it
    expect(doc.history.steps).toHaveLength(1)
    doc.undo()
    expect(colours(px)).toEqual(new Set(['0,0,0,0']))
  })

  it('setPixels rejects a pixel outside the picture and an unknown character, changing nothing', async () => {
    for (const op of [
      { op: 'setPixels', pixels: [{ x: 8, y: 0, color: '#ffffff' }] },
      { op: 'setPixels', pixels: [{ x: 0, y: 0, color: 'red' }] },
      { op: 'setPixels', x: 6, rows: ['aaa'], palette: { a: '#ffffff' } },
      { op: 'setPixels', rows: ['ab'], palette: { a: '#ffffff' } },
      { op: 'setPixels' },
    ]) {
      const doc = new PictureDoc(8, 6)
      const result = await applyImageOps(doc, [op])
      expect('failure' in result, JSON.stringify(op)).toBe(true)
      expect(doc.history.steps).toHaveLength(0)
      expect(colours(doc.layer.pixels)).toEqual(new Set(['0,0,0,0']))
    }
    const unknown = await applyImageOps(new PictureDoc(8, 6), [
      { op: 'setPixels', rows: ['aa', 'ab'], palette: { a: '#ffffff' } },
    ])
    expect('failure' in unknown && unknown.failure.error).toMatch(/row 2.*column 2|"b"/)
  })

  it('pencil ops paint and erase exact pixels with no gap', async () => {
    const doc = new PictureDoc(20, 10, solid(20, 10, [255, 255, 255, 255]))
    await ok(doc, [
      {
        op: 'pencil',
        points: [
          [0.5, 0.5],
          [19.5, 9.5],
        ],
        color: '#00aa00',
      },
    ])
    expect(colours(doc.layer.pixels)).toEqual(new Set(['255,255,255,255', '0,170,0,255']))
    for (let x = 0; x < 20; x++) {
      let painted = 0
      for (let y = 0; y < 10; y++) if (at(doc.layer.pixels, x, y)[0] === 0) painted++
      expect(painted, `column ${x}`).toBe(1)
    }
    await ok(doc, [{ op: 'pencil', points: [[3, 3]], size: 2, erase: true }])
    expect(at(doc.layer.pixels, 3, 3)).toEqual([0, 0, 0, 0])
    expect(at(doc.layer.pixels, 4, 4)).toEqual([0, 0, 0, 0])
    expect(at(doc.layer.pixels, 5, 5)[3]).toBe(255)
    expect(doc.history.steps).toHaveLength(2)
  })

  // review findings (Codex, 2026-12-04)
  it('a pencil path far outside the picture is clipped, and an unrepresentable one rejected', async () => {
    const doc = new PictureDoc(32, 32)
    const started = performance.now()
    await ok(doc, [
      {
        op: 'pencil',
        points: [
          [-1e9, 16],
          [1e9, 16],
        ],
        color: '#ff0000',
      },
    ])
    // Hang guard: clipped, a few pixels; walked unclipped, two billion steps
    expect(performance.now() - started).toBeLessThan(2000)
    for (const x of [0, 15, 31]) expect(at(doc.layer.pixels, x, 16)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 0, 15)).toEqual([0, 0, 0, 0])
    const huge = await applyImageOps(doc, [
      {
        op: 'pencil',
        points: [
          [1e17, 0],
          [0, 0],
        ],
      },
    ])
    expect('failure' in huge && huge.failure.error).toMatch(/out of range|too far/)
  })

  it('pixelArt is part of the batch: a rejected batch and undo bring the mode back', async () => {
    const doc = new PictureDoc(8, 8)
    const changes: number[] = []
    doc.onChange = () => changes.push(doc.version)
    // alone, it is a step, so the editor hears of it
    await ok(doc, [{ op: 'pixelArt', on: true }])
    expect(doc.pixelArt).toBe(true)
    expect(changes.length).toBeGreaterThan(0)
    doc.undo()
    expect(doc.pixelArt).toBe(false)
    const failed = await applyImageOps(doc, [
      { op: 'pixelArt', on: true },
      { op: 'setPixels', pixels: [{ x: 9, y: 0, color: '#ffffff' }] },
    ])
    expect('failure' in failed).toBe(true)
    expect(doc.pixelArt).toBe(false)
  })

  // review round 2 (Codex, 2026-12-04)
  it('a mode-only batch leaves a saved picture saved, and undo keeps it so', async () => {
    const doc = new PictureDoc(8, 8)
    doc.markSaved()
    await ok(doc, [{ op: 'pixelArt', on: true }])
    expect(doc.pixelArt).toBe(true)
    expect(doc.dirty).toBe(false)
    await ok(doc, [{ op: 'setPixels', pixels: [{ x: 1, y: 1, color: '#ff0000' }] }])
    expect(doc.dirty).toBe(true)
    doc.undo()
    expect(doc.dirty).toBe(false)
    doc.undo()
    expect([doc.pixelArt, doc.dirty]).toEqual([false, false])
  })

  it('a sparse bucket fill keeps only the tiles it fills', async () => {
    const doc = new PictureDoc(1024, 1024)
    doc.layer.pixels.data.set([9, 9, 9, 255], 0)
    doc.layer.pixels.data.set([9, 9, 9, 255], (1024 * 1024 - 1) * 4)
    await ok(doc, [{ op: 'bucket', x: 0, y: 0, color: '#ff0000', tolerance: 0, contiguous: false }])
    expect(at(doc.layer.pixels, 1023, 1023)).toEqual([255, 0, 0, 255])
    expect(doc.history.steps[0]!.bytes).toBeLessThan(4 * 64 * 64 * 4 * 2)
  })

  it('setting a pixel to the colour it has records no step and keeps Redo', async () => {
    const doc = new PictureDoc(4, 4)
    await ok(doc, [{ op: 'setPixels', pixels: [{ x: 1, y: 1, color: '#ff0000' }] }])
    doc.undo()
    expect(doc.history.canRedo).toBe(true)
    await ok(doc, [{ op: 'setPixels', pixels: [{ x: 1, y: 1, color: 'transparent' }] }])
    expect(doc.history.canRedo).toBe(true)
  })

  it('a pencil line near the picture keeps its pixels exactly', async () => {
    const doc = new PictureDoc(4, 4)
    await ok(doc, [
      {
        op: 'pencil',
        points: [
          [0, 0],
          [8, 3],
        ],
        color: '#ff0000',
      },
    ])
    const painted: string[] = []
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) if (at(doc.layer.pixels, x, y)[3]) painted.push(`${x},${y}`)
    // Bresenham from (0, 0) to (8, 3), inside the picture
    expect(painted).toEqual(['0,0', '1,0', '2,1', '3,1'])
  })

  it('setPixels keeps only the tiles it changes, and changes nothing records no step', async () => {
    const doc = new PictureDoc(1024, 1024)
    await ok(doc, [{ op: 'setPixels', pixels: [{ x: 500, y: 500, color: '#ff0000' }] }])
    expect(doc.history.steps[0]!.bytes).toBeLessThan(64 * 1024)
    await ok(doc, [{ op: 'setPixels', rows: ['.'] }])
    expect(doc.history.steps).toHaveLength(1)
  })

  it('bucket fills exact colour without anti-aliasing', async () => {
    const doc = new PictureDoc(10, 4, solid(10, 4, [255, 255, 255, 255]))
    // a near-white pixel: tolerance 0 in pixel art mode leaves it
    doc.layer.pixels.data.set([250, 250, 250, 255], (1 * 10 + 5) * 4)
    await ok(doc, [
      { op: 'pixelArt', on: true },
      { op: 'bucket', x: 0, y: 0, color: '#0000ff' },
    ])
    expect(at(doc.layer.pixels, 9, 3)).toEqual([0, 0, 255, 255])
    expect(at(doc.layer.pixels, 5, 1)).toEqual([250, 250, 250, 255])
    // outside the picture is rejected
    const out = await applyImageOps(doc, [{ op: 'bucket', x: 10, y: 0 }])
    expect('failure' in out).toBe(true)
  })

  it('imageSize with nearest makes no new colours', async () => {
    const src = blank(4, 4)
    for (let i = 0; i < 16; i++) src.data.set(i % 3 ? [200, 0, 0, 255] : [0, 0, 200, 255], i * 4)
    const doc = new PictureDoc(4, 4, { ...src, data: new Uint8ClampedArray(src.data) })
    await ok(doc, [{ op: 'imageSize', width: 12, resample: 'nearest' }])
    expect([doc.width, doc.height]).toEqual([12, 12])
    expect(colours(doc.layer.pixels)).toEqual(colours(src))
  })

  it('pixelArt sets the defaults of the later ops and image_read shows it', async () => {
    const doc = new PictureDoc(4, 4)
    expect(readImage(doc)).not.toMatch(/pixel art/)
    await ok(doc, [
      { op: 'pixelArt', on: true },
      { op: 'imageSize', width: 8 },
    ])
    expect(doc.pixelArt).toBe(true)
    expect(readImage(doc)).toMatch(/pixel art: on/)
    // its default resampling was nearest: still only the one colour (transparent)
    expect(colours(doc.layer.pixels)).toEqual(new Set(['0,0,0,0']))
    // the ops are a group of the guide with their fields
    const topics = opGroupTopics(imageOpCatalogBody())
    expect(topics.map((t) => t.name)).toContain('pixel')
    const guide = readGuide(topics, { topic: 'pixel' }).output
    for (const word of ['pixelArt', 'pencil', 'setPixels', 'bucket', 'palette'])
      expect(guide).toContain(word)
  })
})
