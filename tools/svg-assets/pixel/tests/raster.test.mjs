// SPDX-License-Identifier: Apache-2.0
// node --test tools/svg-assets/pixel/tests/raster.test.mjs
// The PNG and APNG of a pixel asset (svg-asset-library.md section 15, Pictures): decoded here
// with node:zlib and compared with the pixels read back from the asset's SVG.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { readPixelFrames } from '../../lib/pixel.mjs'
import { parseXml } from '../../lib/xml.mjs'
import { collectPx, compilePx, loadPalettes, paletteColours } from '../px.mjs'
import { rasterPx } from '../raster.mjs'

const palettes = loadPalettes()
const SOURCES = fileURLToPath(new URL('../../../../apps/svg/pixel-sources/', import.meta.url))

const px = (body, header = {}) => {
  const h = {
    id: 'objects-test-pixel',
    name: 'Test',
    tags: 'a, b, c',
    category: 'objects',
    view: 'icon',
    grid: '3x2',
    palette: 'meadow-24',
    author: 'test',
    ...header,
  }
  return `${Object.entries(h)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')}\nlegend:\n  . = none\n  K = ink\n  G = grass.light\n${body}`
}

/** A PNG or APNG decoded: size, loop count, frames ({ rgba, delay: [num, den] }). */
function decodePng(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunks = []
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at)
    chunks.push({
      type: bytes.toString('latin1', at + 4, at + 8),
      data: bytes.subarray(at + 8, at + 8 + length),
    })
    at += 12 + length
  }
  assert.equal(chunks[0].type, 'IHDR')
  assert.equal(chunks.at(-1).type, 'IEND')
  const ihdr = chunks[0].data
  const width = ihdr.readUInt32BE(0)
  const height = ihdr.readUInt32BE(4)
  assert.deepEqual([...ihdr.subarray(8)], [8, 6, 0, 0, 0], '8-bit RGBA, not interlaced')
  const actl = chunks.find((c) => c.type === 'acTL')
  const unfilter = (data, w, h) => {
    const raw = inflateSync(data)
    assert.equal(raw.length, (w * 4 + 1) * h)
    const out = Buffer.alloc(w * h * 4)
    for (let y = 0; y < h; y++) {
      assert.equal(raw[y * (w * 4 + 1)], 0, 'filter 0 on every row')
      raw.copy(out, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1))
    }
    return out
  }
  if (!actl) {
    const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data))
    return { width, height, plays: null, frames: [{ rgba: unfilter(idat, width, height) }] }
  }
  const frames = []
  let sequence = 0
  let current = null
  for (const c of chunks) {
    if (c.type === 'fcTL') {
      assert.equal(c.data.readUInt32BE(0), sequence++)
      assert.equal(c.data.readUInt32BE(4), width)
      assert.equal(c.data.readUInt32BE(8), height)
      assert.equal(c.data.readUInt32BE(12), 0)
      assert.equal(c.data.readUInt32BE(16), 0)
      assert.equal(c.data[24], 0, 'dispose none')
      assert.equal(c.data[25], 0, 'blend source')
      current = { parts: [], delay: [c.data.readUInt16BE(20), c.data.readUInt16BE(22)] }
      frames.push(current)
    } else if (c.type === 'IDAT') {
      assert.ok(current, 'the default image is the first frame')
      current.parts.push(c.data)
    } else if (c.type === 'fdAT') {
      assert.equal(c.data.readUInt32BE(0), sequence++)
      current.parts.push(c.data.subarray(4))
    }
  }
  assert.equal(actl.data.readUInt32BE(0), frames.length)
  return {
    width,
    height,
    plays: actl.data.readUInt32BE(4),
    frames: frames.map((f) => ({
      rgba: unfilter(Buffer.concat(f.parts), width, height),
      delay: f.delay,
    })),
  }
}

/** The frames of an asset's SVG as RGBA, by frame name (null for a still). */
function svgFrames(svg, paletteId, [w, h]) {
  const root = parseXml(svg).root
  const { frames, problems } = readPixelFrames(root, [w, h], palettes[paletteId])
  assert.deepEqual(problems, [])
  const colours = paletteColours(palettes[paletteId])
  return new Map(
    frames.map((f) => {
      const rgba = Buffer.alloc(w * h * 4)
      f.pixels.forEach((row, y) =>
        row.forEach((ref, x) => {
          if (ref === null) return
          const hex = colours.get(ref)
          const o = (y * w + x) * 4
          rgba[o] = parseInt(hex.slice(1, 3), 16)
          rgba[o + 1] = parseInt(hex.slice(3, 5), 16)
          rgba[o + 2] = parseInt(hex.slice(5, 7), 16)
          rgba[o + 3] = 255
        }),
      )
      return [f.name, rgba]
    }),
  )
}

/** The APNG frames an asset's first clip should give: [frame name, slots]. */
function expectedSlots(asset) {
  const merge = (names) => {
    const out = []
    for (const name of names)
      if (out.at(-1)?.[0] === name) out.at(-1)[1]++
      else out.push([name, 1])
    return out
  }
  // the first clip that moves, else every frame once
  for (const names of Object.values(asset.clips)) if (merge(names).length > 1) return merge(names)
  return merge(asset.frames.map((f) => f.name))
}

/** Checks a `.px` text's raster against its SVG; returns the decoded picture. */
function checkAgainstSvg(text) {
  const { asset, svg } = compilePx(text, palettes)
  assert.ok(svg)
  const r = rasterPx(text, palettes)
  const png = decodePng(r.png)
  assert.deepEqual([png.width, png.height], asset.grid)
  const frames = svgFrames(svg, asset.palette, asset.grid)
  const slots = asset.frames.length > 1 ? expectedSlots(asset) : [[null, 1]]
  if (slots.length === 1) {
    assert.equal(asset.frames.length, 1, `${asset.id}: every animated asset is an APNG`)
    assert.equal(png.plays, null, `${asset.id}: a still is a PNG`)
    assert.ok(png.frames[0].rgba.equals(frames.get(slots[0][0])), `${asset.id}: pixels`)
  } else {
    assert.equal(png.plays, 0, `${asset.id}: loops forever`)
    assert.equal(png.frames.length, slots.length, `${asset.id}: frame count`)
    slots.forEach(([name, n], i) => {
      assert.ok(png.frames[i].rgba.equals(frames.get(name)), `${asset.id}: frame ${name}`)
      assert.deepEqual(png.frames[i].delay, [n, asset.fps], `${asset.id}: delay of ${name}`)
    })
  }
  return png
}

const animated = (clip, frames) =>
  px(frames.map(([name, rows]) => `frame ${name}\n${rows}`).join('\n'), {
    fps: 8,
    clip,
  })

test("a still pixel asset becomes a PNG at its grid size whose pixels are the SVG's", () => {
  const png = checkAgainstSvg(px('pixels\nKG.\n.GK'))
  assert.equal(png.frames.length, 1)
})

test("an animated pixel asset becomes a looping APNG of its first clip, each frame the SVG's frame group, delays from the fps", () => {
  const text = animated('walk = a b c\nclip: other = c c', [
    ['a', 'K..\n...'],
    ['b', '.K.\n...'],
    ['c', '..K\n...'],
  ])
  const png = checkAgainstSvg(text)
  assert.equal(png.frames.length, 3)
  assert.deepEqual(
    png.frames.map((f) => f.delay),
    [
      [1, 8],
      [1, 8],
      [1, 8],
    ],
  )
})

test('consecutive repeats of a frame merge into one APNG frame', () => {
  const png = checkAgainstSvg(
    animated('idle = b b b a b', [
      ['a', 'K..\n...'],
      ['b', '.K.\n...'],
    ]),
  )
  assert.deepEqual(
    png.frames.map((f) => f.delay),
    [
      [3, 8],
      [1, 8],
      [1, 8],
    ],
  )
})

test('a first clip that holds one frame is passed over for the next clip that moves', () => {
  const frames = [
    ['a', 'K..\n...'],
    ['b', '.K.\n...'],
    ['c', '..K\n...'],
  ]
  const next = checkAgainstSvg(animated('idle = b\nclip: open = b c a', frames))
  assert.equal(next.plays, 0)
  assert.equal(next.frames.length, 3)
  // no clip moves: every frame once, in file order
  const all = checkAgainstSvg(animated('idle = b\nclip: rest = c c', frames))
  assert.deepEqual(
    all.frames.map((f) => f.delay),
    [
      [1, 8],
      [1, 8],
      [1, 8],
    ],
  )
})

test('the transparent pixels stay transparent', () => {
  const png = decodePng(rasterPx(px('pixels\nK..\n..G'), palettes).png)
  const alpha = [...png.frames[0].rgba].filter((_, i) => i % 4 === 3)
  assert.deepEqual(alpha, [255, 0, 0, 0, 0, 255])
  // fully transparent: colour bytes are zero too
  assert.deepEqual([...png.frames[0].rgba.subarray(4, 8)], [0, 0, 0, 0])
})

test('every library pixel asset rasterises to the pixels of its SVG', () => {
  const files = collectPx([SOURCES])
  assert.ok(files.length >= 394, `${files.length} pixel sources`)
  for (const file of files) checkAgainstSvg(readFileSync(file, 'utf8'))
})

test('a second run gives the same bytes', () => {
  const text = animated('walk = a b', [
    ['a', 'K..\n...'],
    ['b', '.K.\n...'],
  ])
  assert.ok(rasterPx(text, palettes).png.equals(rasterPx(text, palettes).png))
  const [first] = collectPx([SOURCES])
  const source = readFileSync(first, 'utf8')
  assert.ok(rasterPx(source, palettes).png.equals(rasterPx(source, palettes).png))
})
